// validateMap(map, types) -> { errors, warnings } (SPEC 1.13). Used by game and editor.
// Each issue is { code, message, at? } where `at` is an optional {x, y} in world px.

import { CONFIG } from '../config.js';
import { checkRuns, decodeRuns } from './rle.js';
import { convexProblem, pointInConvex, clockwise } from './geometry.js';
import { ZONE_MAX } from './zones.js';
import { buildRuntime, typeTable, holesOf } from './runtime.js';
import { spatialWarnings } from './validate-spatial.js';

export const FORMAT = 'smashgolf-map';
export const FORMAT_VERSION = 2; // 2 (2026-12-25): "holes" list replaces the single "hole"
export { holesOf };
const WATER = CONFIG.TERRAIN.water.id;
const MAX_TERRAIN = Math.max(...Object.values(CONFIG.TERRAIN).map((t) => t.id));

const isInt = Number.isInteger;

export function validateMap(map, types) {
  const errors = [];
  const warnings = [];
  const err = (code, message, at) => errors.push(at ? { code, message, at } : { code, message });
  const table = typeTable(types) || {};

  if (!map || typeof map !== 'object') {
    err('NOT_A_MAP', 'Map file is not a JSON object.');
    return { errors, warnings };
  }
  if (map.format !== FORMAT) err('FORMAT', `format must be "${FORMAT}".`);
  if (!isInt(map.formatVersion) || map.formatVersion < 1) err('FORMAT_VERSION', `formatVersion must be 1 to ${FORMAT_VERSION}.`);
  else if (map.formatVersion > FORMAT_VERSION) {
    err('FORMAT_TOO_NEW', `This map uses format version ${map.formatVersion}, but this build only reads version ${FORMAT_VERSION}. Update the game.`);
    return { errors, warnings };
  }
  if (typeof map.id !== 'string' || !/^[a-z0-9-]+$/.test(map.id)) err('ID', 'id must use lowercase letters, digits and dashes.');
  if (typeof map.name !== 'string') err('FIELD', 'name must be a string.');
  if (!isInt(map.mapVersion) || map.mapVersion < 1) err('MAP_VERSION', 'mapVersion must be a positive integer.');

  // world and grids
  const w = map.world || {};
  const dimsOk = [w.tilesW, w.tilesH].every((n) => isInt(n) && n % 2 === 0 && n >= 16 && n <= CONFIG.MAX_TILES);
  if (!dimsOk) err('BAD_DIMENSIONS', `world.tilesW and tilesH must be even integers from 16 to ${CONFIG.MAX_TILES}.`);
  let gridsOk = dimsOk;
  if (dimsOk) {
    const tiles = w.tilesW * w.tilesH, cells = (w.tilesW / 2) * (w.tilesH / 2);
    for (const [key, code, total, max] of [
      ['terrain', 'TERRAIN_RUNS', tiles, MAX_TERRAIN],
      ['zones', 'ZONE_RUNS', cells, ZONE_MAX],
      ['startZone', 'START_RUNS', tiles, 1],
    ]) {
      const problem = checkRuns(map[key] && map[key].runs, total, max);
      if (problem) { err(code, `${key}.runs: ${problem}.`); gridsOk = false; }
    }
  }
  const width = dimsOk ? w.tilesW * CONFIG.TILE : 0;
  const height = dimsOk ? w.tilesH * CONFIG.TILE : 0;
  const inWorld = (x, y) => dimsOk && x >= 0 && y >= 0 && x <= width && y <= height;

  // rules
  if (!isInt(map.shotLimit) || map.shotLimit < 1) err('SHOT_LIMIT', 'shotLimit must be an integer of at least 1.');
  const th = map.starThresholds;
  const thOk = Array.isArray(th) && th.length === 3 && th.every((t) => isInt(t) && t >= 1 && t <= 100)
    && th[0] < th[1] && th[1] < th[2];
  if (!thOk) err('THRESHOLDS', 'starThresholds must be three ascending integers from 1 to 100.');

  // walls
  let wallsOk = Array.isArray(map.walls);
  if (!wallsOk) err('FIELD', 'walls must be an array.');
  else map.walls.forEach((wall, i) => {
    const pts = wall && wall.points;
    const problem = convexProblem(pts) || (pts.flat().every(isInt) ? null : 'has non-integer points');
    if (problem) {
      err('CONCAVE_WALL', `Wall ${i} ${problem}.`, Array.isArray(pts) && pts[0] ? { x: pts[0][0], y: pts[0][1] } : undefined);
      wallsOk = false;
    }
  });

  // obstacles
  let obstaclesOk = Array.isArray(map.obstacles);
  if (!obstaclesOk) err('FIELD', 'obstacles must be an array.');
  else {
    if (map.obstacles.length === 0) err('NO_OBSTACLES', 'The map needs at least one obstacle.');
    const seen = new Set();
    for (const o of map.obstacles) {
      const at = o && isInt(o.x) && isInt(o.y) ? { x: o.x, y: o.y } : undefined;
      if (!o || !isInt(o.id) || o.id < 1 || !isInt(o.x) || !isInt(o.y) || typeof o.flipX !== 'boolean') {
        err('BAD_OBSTACLE', `Obstacle ${o && o.id} needs a positive integer id, integer x and y, and a boolean flipX.`, at);
        obstaclesOk = false;
        continue;
      }
      if (seen.has(o.id)) { err('DUPLICATE_ID', `Obstacle id ${o.id} is used more than once.`, at); obstaclesOk = false; }
      seen.add(o.id);
      if (!Object.prototype.hasOwnProperty.call(table, o.type)) {
        err('UNKNOWN_TYPE', `Obstacle ${o.id} has unknown type "${o.type}".`, at);
        obstaclesOk = false;
      }
      if (!inWorld(o.x, o.y)) err('OBSTACLE_OUTSIDE', `Obstacle ${o.id} is outside the world.`, at);
    }
  }

  // holes (flags): 1 to MAX_HOLES
  const list = holesOf(map);
  const name = (i) => (list && list.length > 1 ? `Hole ${i + 1}` : 'The hole');
  let holes = [];
  if (!list || list.length === 0) err('HOLE_MISSING', 'The map needs a hole.');
  else if (list.length > CONFIG.MAX_HOLES) err('TOO_MANY_HOLES', `A map can have at most ${CONFIG.MAX_HOLES} holes.`);
  else {
    list.forEach((h, i) => {
      if (!h || !isInt(h.x) || !isInt(h.y)) { err('BAD_HOLE', `${name(i)} needs integer x and y.`); return; }
      if (!inWorld(h.x, h.y)) { err('HOLE_OUTSIDE', `${name(i)} is outside the world.`, h); return; }
      holes.push([h, i]);
    });
  }

  // checks that need decoded grids and wall shapes
  if (gridsOk) {
    const tiles = w.tilesW * w.tilesH;
    const terrain = decodeRuns(map.terrain.runs, tiles);
    const start = decodeRuns(map.startZone.runs, tiles);
    if (!start.includes(1)) err('EMPTY_START_ZONE', 'The start zone is empty.');
    for (const [hole, k] of holes) {
      if (hole.x >= width || hole.y >= height) continue;
      const t = terrain[Math.floor(hole.y / CONFIG.TILE) * w.tilesW + Math.floor(hole.x / CONFIG.TILE)];
      if (t === WATER) err('HOLE_ON_WATER', `${name(k)} is on water.`, hole);
    }
  }
  if (wallsOk) {
    for (const [hole, k] of holes) {
      map.walls.forEach((wall, i) => {
        if (pointInConvex(clockwise(wall.points), hole.x, hole.y)) err('HOLE_IN_WALL', `${name(k)} is inside wall ${i}.`, hole);
      });
    }
  }

  if (isInt(map.shotLimit) && obstaclesOk && map.shotLimit * 4 < map.obstacles.length) {
    warnings.push({ code: 'SHOT_LIMIT_LOW', message: `shotLimit ${map.shotLimit} is below a quarter of the ${map.obstacles.length} obstacles; probably unwinnable.` });
  }

  if (errors.length === 0) {
    warnings.push(...spatialWarnings(buildRuntime(map, types)));
  }
  return { errors, warnings };
}

/** Checks an obstacle-types file. Returns a list of messages (empty when fine). */
export function validateObstacleTypes(types) {
  const problems = [];
  const table = typeTable(types);
  if (!table || typeof table !== 'object') return ['types must be an object'];
  for (const name of Object.keys(table).sort()) {
    const t = table[name];
    for (const key of ['health', 'restitution']) {
      if (typeof t[key] !== 'number' || !(t[key] >= 0)) problems.push(`${name}.${key} must be a number >= 0`);
    }
    if (!Array.isArray(t.shapes) || t.shapes.length === 0) problems.push(`${name} needs at least one shape`);
    else t.shapes.forEach((s, i) => {
      const p = convexProblem(s);
      if (p) problems.push(`${name} shape ${i} ${p}`);
    });
  }
  return problems;
}
