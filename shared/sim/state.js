// Sim state creation and the shot-input functions (SPEC 1.4, 1.8, 1.10).
// State is plain data: numbers, booleans, arrays and plain objects.

import { CONFIG } from '../config.js';
import { BALL, round256 } from './constants.js';
import { isValidPlacement, spotIsClear } from './placement.js';
import { createZoneState, cellAt } from './zones.js';
import { terrainAt } from './terrain.js';

function newBall() {
  return {
    state: BALL.UNPLACED,
    x: 0, y: 0, vx: 0, vy: 0,
    preShotX: 0, preShotY: 0,
    hasLanded: false,
    touchedWater: false, // during the current shot
    terrain: -1,         // terrain id under the center (for terrainChanged)
    cell: -1,            // zone cell index under the center (for entries)
    settleSteps: 0,      // consecutive steps under SETTLE_SPEED
    pinX: 0, pinY: 0, pinSteps: 0, // pinned-under-arrow tracking
  };
}

/** `map` is the runtime form from loadMap(). */
export function createState(map, firstShooter) {
  return {
    map,
    step: 0,             // total steps simulated
    shotStep: 0,         // steps since the current shot started
    shotActive: false,
    shooter: -1,
    shotsUsed: 0,
    shotLimit: map.shotLimit,
    turn: firstShooter,
    finalShot: null,
    shotWasFinal: false, // the running (or last) shot is the free final shot
    turnPending: false,  // a shot ended and resolveTurn has not run yet
    ended: false,
    balls: [newBall(), newBall()],
    // live obstacle state, same order as map.obstacles (ascending id)
    obstacles: map.obstacles.map((o) => ({ id: o.id, alive: true, health: o.health })),
    zoneState: createZoneState(map),
    events: [],
  };
}

/** Puts a resting ball's lookups (terrain, zone cell) in sync with its position. */
export function syncLookups(state, b) {
  b.terrain = terrainAt(state.map, b.x, b.y);
  b.cell = cellAt(state.map, b.x, b.y);
}

const SPIRAL_STEP = 4; // px between spiral search spots (SPEC 1.8)

/**
 * Fixed spiral search (SPEC 1.8) around (x0, y0): ring r = 0 (the spot itself), 1, 2, ...;
 * dy from -r to r, then dx from -r to r, in SPIRAL_STEP px, keeping offsets on the ring.
 * Returns the first clear spot inside the world, or null if there is none.
 */
export function findResetSpot(state, p, x0, y0) {
  const map = state.map;
  const maxRing = Math.ceil(Math.max(map.width, map.height) / SPIRAL_STEP);
  for (let r = 0; r <= maxRing; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = x0 + dx * SPIRAL_STEP, y = y0 + dy * SPIRAL_STEP;
        if (spotIsClear(state, p, x, y)) return [x, y];
      }
    }
  }
  return null;
}

/** Returns a ball to its pre-shot spot (or the nearest clear spot) after a water splash. */
export function returnToPreShot(state, p) {
  const b = state.balls[p];
  const spot = findResetSpot(state, p, b.preShotX, b.preShotY);
  b.vx = 0;
  b.vy = 0;
  b.settleSteps = 0;
  if (!spot) { b.state = BALL.UNPLACED; return; } // no room anywhere: placed again next turn
  b.x = spot[0];
  b.y = spot[1];
  b.state = BALL.RESTING;
  syncLookups(state, b);
}

/** Places an unplaced ball for the player whose turn it is. Returns true if valid. */
export function placeBall(state, player, x, y) {
  if (state.ended || state.shotActive || player !== state.turn) return false;
  const b = state.balls[player];
  if (!b || b.state !== BALL.UNPLACED) return false;
  if (!isValidPlacement(state, player, x, y)) return false;
  b.x = x;
  b.y = y;
  b.vx = 0;
  b.vy = 0;
  b.state = BALL.RESTING;
  syncLookups(state, b);
  state.events.push({ type: 'ballPlaced', player, x, y });
  return true;
}

/** Fires a shot with integer launch velocity. Returns true if accepted. */
export function fireShot(state, player, vx, vy) {
  if (state.ended || state.shotActive || player !== state.turn) return false;
  if (!Number.isInteger(vx) || !Number.isInteger(vy) || (vx === 0 && vy === 0)) return false;
  const limit = CONFIG.MAX_LAUNCH_SPEED + 1; // +1 absorbs per-axis rounding in the UI
  if (vx * vx + vy * vy > limit * limit) return false;
  const ball = state.balls[player];
  if (ball.state !== BALL.RESTING) return false;

  for (const b of state.balls) {
    if (b.state === BALL.RESTING || b.state === BALL.MOVING) {
      b.x = round256(b.x);
      b.y = round256(b.y);
      b.preShotX = b.x;
      b.preShotY = b.y;
      b.touchedWater = false;
      syncLookups(state, b);
    }
  }
  ball.vx = vx;
  ball.vy = vy;
  ball.state = BALL.MOVING;
  ball.settleSteps = 0;
  ball.pinX = ball.x;
  ball.pinY = ball.y;
  ball.pinSteps = 0;
  state.shotActive = true;
  state.shotStep = 0;
  state.shooter = player;
  state.shotWasFinal = state.finalShot === player;
  state.turnPending = true;
  if (!state.shotWasFinal) state.shotsUsed++;
  state.events.push({ type: 'shotFired', player, vx, vy });
  return true;
}

/** True when no shot is running (the last shot has ended). */
export function isShotDone(state) {
  return !state.shotActive;
}
