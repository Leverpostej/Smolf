// Shared test helpers: load files, build small custom maps, run shots to completion.
import { readFileSync } from 'node:fs';
import { encodeRuns } from '../shared/map/rle.js';
import { loadMap } from '../shared/map/loader.js';
import { step, isShotDone, BALL } from '../shared/sim/index.js';
import { syncLookups } from '../shared/sim/state.js';

export const readJson = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
export const TYPES = readJson('../data/obstacle-types.json');

/**
 * A map with a start zone at tiles (1..4, 1..4) and one far-away gnome.
 * terrain: flat array of terrain ids, or fn(tx, ty) -> id. zones: fn(cx, cy) -> code.
 * types: obstacle types file (defaults to data/obstacle-types.json).
 */
export function makeMap({
  tilesW = 40, tilesH = 40, walls = [], obstacles, terrain, zones, hole, holes, types = TYPES,
  shotLimit = 99, starThresholds = [10, 20, 30],
} = {}) {
  const grid = (w, h, fn) => { const g = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.push(fn(x, y)); return g; };
  const t = typeof terrain === 'function' ? grid(tilesW, tilesH, terrain) : terrain || new Array(tilesW * tilesH).fill(0);
  const z = zones ? grid(tilesW / 2, tilesH / 2, zones) : new Array((tilesW / 2) * (tilesH / 2)).fill(0);
  const start = grid(tilesW, tilesH, (x, y) => (x >= 1 && x <= 4 && y >= 1 && y <= 4 ? 1 : 0));
  const map = {
    format: 'smashgolf-map', formatVersion: 2, id: 'test-custom', name: 'Custom', author: 'tests',
    mapVersion: 1, backgroundColor: '#000', world: { tilesW, tilesH }, shotLimit,
    starThresholds,
    terrain: { runs: encodeRuns(t) },
    zones: { runs: encodeRuns(z) },
    startZone: { runs: encodeRuns(start) },
    walls: walls.map((points) => ({ points })),
    obstacles: obstacles || [{ id: 1, type: 'gnome', x: tilesW * 16 - 24, y: tilesH * 16 - 24, flipX: false }],
    holes: holes || [hole || { x: tilesW * 16 - 40, y: 40 }],
  };
  return loadMap(map, types).runtime;
}

/** Test-only: put ball p at (x, y) as resting, bypassing placement rules. */
export function putBall(state, p, x, y, hasLanded = true) {
  state.turn = p; // test setup: it is now this player's turn
  const b = state.balls[p];
  b.x = x;
  b.y = y;
  b.state = BALL.RESTING;
  b.hasLanded = hasLanded;
  syncLookups(state, b);
}

/** Steps until the shot ends. onStep(state) runs after every step. Returns steps taken. */
export function runShot(state, onStep) {
  let n = 0;
  while (!isShotDone(state)) {
    step(state);
    n++;
    if (onStep) onStep(state);
    if (n > 100000) throw new Error('shot never ended');
  }
  return n;
}

/** data/obstacle-types.json plus extra types for tests. */
export function typesWith(extra) {
  return { version: 1, types: { ...TYPES.types, ...extra } };
}

/**
 * Practice mode for physics tests: one player shoots again and again. Turns the budget off;
 * call takeTurn(state, p) before each shot to hand the turn back.
 */
export function practice(state) {
  state.shotLimit = Number.MAX_SAFE_INTEGER;
  return state;
}

export function takeTurn(state, p) {
  state.turn = p;
  state.finalShot = null;
}
