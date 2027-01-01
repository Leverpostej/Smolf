// Terrain friction (SPEC 1.3, 1.4 stage 3), hole pull and capture (1.6), water (1.8).

import { CONFIG } from '../config.js';
import { BALL } from './constants.js';

const T = CONFIG.TILE;
const WATER = CONFIG.TERRAIN.water.id;
// surfaces indexed by terrain id
const SURFACES = [];
for (const name of Object.keys(CONFIG.TERRAIN)) SURFACES[CONFIG.TERRAIN[name].id] = CONFIG.TERRAIN[name];

export function terrainAt(map, x, y) {
  return map.terrain[Math.floor(y / T) * map.tilesW + Math.floor(x / T)];
}

function speedOf(b) {
  return Math.sqrt(b.vx * b.vx + b.vy * b.vy);
}

/** Looks up the tile under the ball, emits terrainChanged, applies damping then rolling. */
export function applySurface(state, p, h) {
  const b = state.balls[p];
  const t = terrainAt(state.map, b.x, b.y);
  if (t !== b.terrain) {
    state.events.push({ type: 'terrainChanged', player: p, from: b.terrain, to: t });
    b.terrain = t;
  }
  const surface = SURFACES[t];
  if (surface.hazard) return; // water: handled by the water check
  const keep = 1 - surface.damping * h;
  b.vx *= keep;
  b.vy *= keep;
  const s = speedOf(b);
  if (s === 0) return;
  const ns = s - surface.rolling * h;
  if (ns <= 0) { b.vx = 0; b.vy = 0; return; }
  b.vx *= ns / s;
  b.vy *= ns / s;
}

/** Every hole in reach pulls the ball (holes in map order, so the sum is the same everywhere). */
export function applyHolePull(state, p, h) {
  const b = state.balls[p];
  for (const hole of state.map.holes) {
    const dx = hole.x - b.x, dy = hole.y - b.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= CONFIG.HOLE_PULL_RADIUS || d === 0) continue;
    const a = CONFIG.HOLE_PULL_ACCEL * (1 - d / CONFIG.HOLE_PULL_RADIUS) * h;
    b.vx += (a * dx) / d;
    b.vy += (a * dy) / d;
  }
}

/** Returns true if the ball sank (into the first hole, in map order, that catches it). */
export function checkHoleCapture(state, p) {
  const b = state.balls[p];
  const s = speedOf(b);
  if (s >= CONFIG.HOLE_MAX_CAPTURE_SPEED) return false;
  const limit = CONFIG.HOLE_CAPTURE_RADIUS * (1 - s / CONFIG.HOLE_MAX_CAPTURE_SPEED);
  const holes = state.map.holes;
  for (let i = 0; i < holes.length; i++) {
    const dx = holes[i].x - b.x, dy = holes[i].y - b.y;
    if (dx * dx + dy * dy >= limit * limit) continue;
    b.state = BALL.SUNK;
    b.vx = 0;
    b.vy = 0;
    state.events.push({ type: 'holeSink', player: p, hole: i, x: holes[i].x, y: holes[i].y });
    return true;
  }
  return false;
}

/** Terrain at (x, y), with points outside the world reading the nearest edge tile. */
function terrainClamped(map, x, y) {
  const tx = Math.min(map.tilesW - 1, Math.max(0, Math.floor(x / T)));
  const ty = Math.min(map.tilesH - 1, Math.max(0, Math.floor(y / T)));
  return map.terrain[ty * map.tilesW + tx];
}

/** The ball center is at least WATER_INSET px into water on every axis (SPEC 1.8). */
export function inWater(map, x, y) {
  const m = CONFIG.WATER_INSET;
  return terrainClamped(map, x, y) === WATER
    && terrainClamped(map, x - m, y) === WATER && terrainClamped(map, x + m, y) === WATER
    && terrainClamped(map, x, y - m) === WATER && terrainClamped(map, x, y + m) === WATER;
}

/**
 * Water check: a ball whose center is WATER_INSET px into water leaves play at once. It becomes unplaced if
 * it has never landed, otherwise it returns to its pre-shot spot as resting.
 * resetSpot does the return (with the SPEC 1.8 spiral search if the spot is taken).
 */
export function checkWater(state, p, resetSpot) {
  const b = state.balls[p];
  if (!inWater(state.map, b.x, b.y)) return false;
  state.events.push({ type: 'waterSplash', player: p, x: b.x, y: b.y });
  b.touchedWater = true;
  b.vx = 0;
  b.vy = 0;
  if (!b.hasLanded) {
    b.state = BALL.UNPLACED;
    return true;
  }
  resetSpot(state, p);
  return true;
}
