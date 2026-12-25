// Placement test (SPEC 1.8): start zone, inside the world, not on water, clear of walls,
// live obstacles and the other ball.

import { CONFIG } from '../config.js';
import { clearance } from '../map/geometry.js';
import { BALL } from './constants.js';

const R = CONFIG.BALL_RADIUS;
const T = CONFIG.TILE;
const WATER = CONFIG.TERRAIN.water.id;

export function isValidPlacement(state, player, x, y) {
  const map = state.map;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < R || y < R || x > map.width - R || y > map.height - R) return false;
  const i = Math.floor(y / T) * map.tilesW + Math.floor(x / T);
  if (map.startZone[i] !== 1 || map.terrain[i] === WATER) return false;
  return spotIsClear(state, player, x, y);
}

/** Clear of walls, live obstacles and the other in-play ball (no start-zone rule). */
export function spotIsClear(state, player, x, y) {
  const map = state.map;
  if (x < R || y < R || x > map.width - R || y > map.height - R) return false;
  if (map.terrain[Math.floor(y / T) * map.tilesW + Math.floor(x / T)] === WATER) return false;
  for (let i = 0; i < map.walls.length; i++) {
    if (clearance(map.walls[i].points, x, y) < R + 1) return false;
  }
  for (let i = 0; i < state.obstacles.length; i++) {
    const o = state.obstacles[i];
    if (!o.alive) continue;
    const shapes = map.obstacles[i].shapes;
    for (let k = 0; k < shapes.length; k++) if (clearance(shapes[k].points, x, y) < R + 1) return false;
  }
  for (let p = 0; p < state.balls.length; p++) {
    if (p === player) continue;
    const b = state.balls[p];
    if (b.state !== BALL.RESTING && b.state !== BALL.MOVING) continue;
    const dx = b.x - x, dy = b.y - y;
    if (dx * dx + dy * dy < 4 * R * R) return false;
  }
  return true;
}
