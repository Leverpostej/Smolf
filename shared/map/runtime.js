// Builds the runtime form of a structurally valid map (SPEC 1.13 -> sim/render).
// Use loadMap() from loader.js unless the map was already validated.

import { CONFIG } from '../config.js';
import { decodeRuns } from './rle.js';
import { clockwise, edgeNormals, bounds } from './geometry.js';

/** The map's holes as a list: format 2 stores "holes", format 1 one "hole". null if missing. */
export function holesOf(map) {
  if (map.formatVersion >= 2) return Array.isArray(map.holes) ? map.holes : null;
  return map.hole ? [map.hole] : null;
}

export function typeTable(types) {
  return types && types.types ? types.types : types;
}

/** A convex wall or shape: clockwise points, edge normals and bounds. */
export function polygon(points) {
  const pts = clockwise(points);
  return { points: pts, normals: edgeNormals(pts), bounds: bounds(pts) }; // bounds: [minX, minY, maxX, maxY]
}

/** World-space shapes of one obstacle (flipX negates x and reverses winding). */
export function obstacleShapes(obstacle, type) {
  return type.shapes.map((shape) => {
    let local = shape.map((p) => [obstacle.flipX ? -p[0] : p[0], p[1]]);
    if (obstacle.flipX) local = local.reverse();
    return polygon(local.map((p) => [p[0] + obstacle.x, p[1] + obstacle.y]));
  });
}

export function buildRuntime(map, types) {
  const table = typeTable(types);
  const { tilesW, tilesH } = map.world;
  const zonesW = tilesW / 2, zonesH = tilesH / 2;
  const obstacles = map.obstacles
    .map((o) => {
      const t = table[o.type];
      return {
        id: o.id, type: o.type, x: o.x, y: o.y, flipX: !!o.flipX,
        health: t.health, restitution: t.restitution,
        shapes: obstacleShapes(o, t),
      };
    })
    .sort((a, b) => a.id - b.id);
  return {
    id: map.id,
    name: map.name,
    author: map.author,
    mapVersion: map.mapVersion,
    backgroundColor: map.backgroundColor,
    shotLimit: map.shotLimit,
    starThresholds: map.starThresholds.slice(),
    tilesW, tilesH,
    width: tilesW * CONFIG.TILE,
    height: tilesH * CONFIG.TILE,
    zonesW, zonesH,
    terrain: decodeRuns(map.terrain.runs, tilesW * tilesH),
    startZone: decodeRuns(map.startZone.runs, tilesW * tilesH),
    zones: decodeRuns(map.zones.runs, zonesW * zonesH),
    walls: map.walls.map((w) => polygon(w.points)),
    obstacles,
    holes: holesOf(map).map((h) => ({ x: h.x, y: h.y })), // fixed order: the sim checks them in this order
  };
}

/** Terrain id of the tile containing pixel (x, y); -1 outside the world. */
export function terrainAt(rt, x, y) {
  const tx = Math.floor(x / CONFIG.TILE), ty = Math.floor(y / CONFIG.TILE);
  if (tx < 0 || ty < 0 || tx >= rt.tilesW || ty >= rt.tilesH) return -1;
  return rt.terrain[ty * rt.tilesW + tx];
}

export function startZoneAt(rt, x, y) {
  const tx = Math.floor(x / CONFIG.TILE), ty = Math.floor(y / CONFIG.TILE);
  if (tx < 0 || ty < 0 || tx >= rt.tilesW || ty >= rt.tilesH) return 0;
  return rt.startZone[ty * rt.tilesW + tx];
}
