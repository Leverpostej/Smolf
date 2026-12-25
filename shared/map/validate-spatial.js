// Spatial warnings for a map that already passed the error checks (SPEC 1.13).

import { CONFIG } from '../config.js';
import { convexOverlap, rectPoly, bounds, clearance } from './geometry.js';
import { isArrowCode, ZONE_BOOST } from './zones.js';

const T = CONFIG.TILE;
const R = CONFIG.BALL_RADIUS;
const WATER = CONFIG.TERRAIN.water.id;
const PLACEMENT_STEP = 4; // px between sampled placement spots

const warn = (code, message, at) => (at ? { code, message, at } : { code, message });

/** True if a resting ball could be placed with its center at (x, y). */
export function placementClear(rt, x, y) {
  if (x < R || y < R || x > rt.width - R || y > rt.height - R) return false;
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  if (!rt.startZone[ty * rt.tilesW + tx]) return false;
  if (rt.terrain[ty * rt.tilesW + tx] === WATER) return false;
  for (const wall of rt.walls) if (clearance(wall.points, x, y) < R + 1) return false;
  for (const o of rt.obstacles) for (const s of o.shapes) if (clearance(s.points, x, y) < R + 1) return false;
  return true;
}

/** True if the start zone has two clear spots a ball apart (room for both balls). */
export function startZoneRoom(rt) {
  const spots = [];
  for (let ty = 0; ty < rt.tilesH; ty++) {
    for (let tx = 0; tx < rt.tilesW; tx++) {
      if (!rt.startZone[ty * rt.tilesW + tx]) continue;
      for (let oy = PLACEMENT_STEP / 2; oy < T; oy += PLACEMENT_STEP) {
        for (let ox = PLACEMENT_STEP / 2; ox < T; ox += PLACEMENT_STEP) {
          const x = tx * T + ox, y = ty * T + oy;
          if (placementClear(rt, x, y)) spots.push([x, y]);
        }
      }
    }
  }
  const min2 = (2 * R) * (2 * R);
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) {
      const dx = spots[i][0] - spots[j][0], dy = spots[i][1] - spots[j][1];
      if (dx * dx + dy * dy >= min2) return true;
    }
  }
  return false;
}

function tileAt(rt, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= rt.tilesW || ty >= rt.tilesH) return -1;
  return rt.terrain[ty * rt.tilesW + tx];
}

function waterTilesUnder(rt, points) {
  const [x0, y0, x1, y1] = bounds(points);
  const hits = [];
  for (let ty = Math.max(0, Math.floor(y0 / T)); ty <= Math.min(rt.tilesH - 1, Math.floor(y1 / T)); ty++) {
    for (let tx = Math.max(0, Math.floor(x0 / T)); tx <= Math.min(rt.tilesW - 1, Math.floor(x1 / T)); tx++) {
      if (tileAt(rt, tx, ty) === WATER && convexOverlap(points, rectPoly(tx * T, ty * T, T, T))) hits.push([tx, ty]);
    }
  }
  return hits;
}

export function spatialWarnings(rt) {
  const out = [];

  // start zone
  if (!startZoneRoom(rt)) out.push(warn('START_TOO_SMALL', 'The start zone has no room for two balls.'));
  let touchesWater = null, touchesWall = null;
  for (let ty = 0; ty < rt.tilesH && !(touchesWater && touchesWall); ty++) {
    for (let tx = 0; tx < rt.tilesW; tx++) {
      if (!rt.startZone[ty * rt.tilesW + tx]) continue;
      const at = { x: tx * T + T / 2, y: ty * T + T / 2 };
      if (!touchesWater) {
        for (let dy = -1; dy <= 1 && !touchesWater; dy++) {
          for (let dx = -1; dx <= 1; dx++) if (tileAt(rt, tx + dx, ty + dy) === WATER) { touchesWater = at; break; }
        }
      }
      if (!touchesWall) {
        const tile = rectPoly(tx * T, ty * T, T, T);
        if (rt.walls.some((wl) => convexOverlap(wl.points, tile, true))) touchesWall = at;
      }
    }
  }
  if (touchesWater) out.push(warn('START_TOUCHES_WATER', 'The start zone touches water.', touchesWater));
  if (touchesWall) out.push(warn('START_TOUCHES_WALL', 'The start zone touches a wall.', touchesWall));

  // arrows on water
  for (let cy = 0; cy < rt.zonesH; cy++) {
    for (let cx = 0; cx < rt.zonesW; cx++) {
      if (!isArrowCode(rt.zones[cy * rt.zonesW + cx])) continue;
      let wet = false;
      for (let k = 0; k < 4; k++) if (tileAt(rt, cx * 2 + (k & 1), cy * 2 + (k >> 1)) === WATER) wet = true;
      if (wet) out.push(warn('ARROW_ON_WATER', `Arrow cell (${cx}, ${cy}) is on water.`, { x: cx * 2 * T + T, y: cy * 2 * T + T }));
    }
  }
  // a boost on water does nothing useful either (the ball sinks first)
  for (let cy = 0; cy < rt.zonesH; cy++) {
    for (let cx = 0; cx < rt.zonesW; cx++) {
      if (rt.zones[cy * rt.zonesW + cx] !== ZONE_BOOST) continue;
      let wet = false;
      for (let k = 0; k < 4; k++) if (tileAt(rt, cx * 2 + (k & 1), cy * 2 + (k >> 1)) === WATER) wet = true;
      if (wet) out.push(warn('BOOST_ON_WATER', `Boost cell (${cx}, ${cy}) is on water.`, { x: cx * 2 * T + T, y: cy * 2 * T + T }));
    }
  }

  // obstacles
  const holes = rt.holes || [];
  const holePolys = holes.map((h) => {
    // 16-gon around the hole, good enough for an overlap warning (no trig needed)
    const pts = [], r = CONFIG.HOLE_RADIUS, c = 0.9238795325112867, s = 0.3826834323650898, d = 0.7071067811865476;
    const ring = [[1, 0], [c, s], [d, d], [s, c], [0, 1], [-s, c], [-d, d], [-c, s], [-1, 0], [-c, -s], [-d, -d], [-s, -c], [0, -1], [s, -c], [d, -d], [c, -s]];
    for (const [ux, uy] of ring) pts.push([h.x + ux * r, h.y + uy * r]);
    return pts;
  });
  // two holes whose pulls overlap tug the ball both ways
  const reach = 2 * CONFIG.HOLE_PULL_RADIUS;
  for (let i = 0; i < holes.length; i++) {
    for (let j = i + 1; j < holes.length; j++) {
      const dx = holes[i].x - holes[j].x, dy = holes[i].y - holes[j].y;
      if (dx * dx + dy * dy < reach * reach) out.push(warn('HOLES_CLOSE', `Holes ${i + 1} and ${j + 1} are so close their pulls overlap.`, holes[i]));
    }
  }
  rt.obstacles.forEach((o, i) => {
    const at = { x: o.x, y: o.y };
    if (o.shapes.some((s) => waterTilesUnder(rt, s.points).length > 0)) out.push(warn('OBSTACLE_ON_WATER', `Obstacle ${o.id} overlaps water.`, at));
    if (o.shapes.some((s) => rt.walls.some((wl) => convexOverlap(s.points, wl.points)))) out.push(warn('OBSTACLE_ON_WALL', `Obstacle ${o.id} overlaps a wall.`, at));
    holePolys.forEach((poly, k) => {
      if (o.shapes.some((s) => convexOverlap(s.points, poly))) out.push(warn('OBSTACLE_ON_HOLE', `Obstacle ${o.id} overlaps ${holes.length > 1 ? `hole ${k + 1}` : 'the hole'}.`, at));
    });
    for (let j = i + 1; j < rt.obstacles.length; j++) {
      const p = rt.obstacles[j];
      if (o.shapes.some((s) => p.shapes.some((q) => convexOverlap(s.points, q.points)))) {
        out.push(warn('OBSTACLE_OVERLAP', `Obstacles ${o.id} and ${p.id} overlap.`, at));
      }
    }
  });
  return out;
}
