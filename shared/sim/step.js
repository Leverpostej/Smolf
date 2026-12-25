// step(state): advance exactly one fixed step (SPEC 1.4). Deterministic: read SPEC 1.2
// before changing anything here. Two balls: terrain, zones, hole, water, obstacles, ball vs ball.

import { CONFIG } from '../config.js';
import { BALL, STEPS, round256 } from './constants.js';
import { collidePolygon, collideBorder, collideBalls } from './collide.js';
import { applyZones, underEnabledArrow, resetZones } from './zones.js';
import { applySurface, applyHolePull, checkHoleCapture, checkWater } from './terrain.js';
import { returnToPreShot } from './state.js';
import { resolveTurn } from './rules.js';

// fastest speed any ball can reach within one step (SPEC 1.4, reachableSpeed)
const STEP_GAIN = (CONFIG.SUPER_ARROW.accel + CONFIG.HOLE_PULL_ACCEL) * CONFIG.DT;

function speedOf(b) {
  return Math.sqrt(b.vx * b.vx + b.vy * b.vy);
}

function capSpeed(b) {
  const s = speedOf(b);
  if (s > CONFIG.MAX_SPEED) {
    b.vx *= CONFIG.MAX_SPEED / s;
    b.vy *= CONFIG.MAX_SPEED / s;
  }
}

const inPlay = (b) => b.state === BALL.MOVING || b.state === BALL.RESTING;

/**
 * One ball against the world: border and walls in array order, then live obstacles by
 * ascending id with shapes in listed order. `impacts[i]` collects the largest impact on
 * obstacle i during this substep (damage is applied once, afterwards). Returns true on contact.
 */
function collideWorld(state, b, impacts) {
  const map = state.map;
  const e = CONFIG.WALL_RESTITUTION;
  const onWall = (hit) => {
    if (hit.impact > 0) state.events.push({ type: 'wallHit', x: hit.x, y: hit.y, speed: hit.impact });
  };
  let touched = collideBorder(b, map.width, map.height, e, onWall);
  const walls = map.walls;
  for (let i = 0; i < walls.length; i++) {
    const hit = collidePolygon(b, walls[i], e);
    if (hit) { touched = true; onWall(hit); }
  }
  for (let i = 0; i < map.obstacles.length; i++) {
    if (!state.obstacles[i].alive) continue;
    const o = map.obstacles[i];
    for (let k = 0; k < o.shapes.length; k++) {
      const hit = collidePolygon(b, o.shapes[k], o.restitution);
      if (!hit) continue;
      touched = true;
      if (hit.impact > impacts[i]) impacts[i] = hit.impact;
    }
  }
  return touched;
}

/** A resting ball that gets struck starts moving (its settle and pin timers restart). */
function wake(b) {
  if (b.state !== BALL.RESTING) return;
  b.state = BALL.MOVING;
  b.settleSteps = 0;
  b.pinX = b.x; b.pinY = b.y; b.pinSteps = 0;
}

/**
 * Collision passes (SPEC 1.4 stage 6): each in-play ball against the world in index order,
 * then ball vs ball. Repeats until nothing touches, at most MAX_COLLISION_PASSES times.
 */
function collideAll(state, impacts) {
  const balls = state.balls;
  for (let pass = 0; pass < CONFIG.MAX_COLLISION_PASSES; pass++) {
    let touched = false;
    for (let p = 0; p < balls.length; p++) {
      if (inPlay(balls[p]) && collideWorld(state, balls[p], impacts)) touched = true;
    }
    const a = balls[0], b = balls[1];
    if (inPlay(a) && inPlay(b)) {
      const hit = collideBalls(a, b, CONFIG.BALL_RESTITUTION);
      if (hit) {
        touched = true;
        wake(a);
        wake(b);
        if (hit.impact > 0) state.events.push({ type: 'ballHit', x: hit.x, y: hit.y, speed: hit.impact });
      }
    }
    if (!touched) break;
  }
}

/** Damage from this substep's impacts (SPEC 1.5), in ascending id order. */
function applyDamage(state, impacts) {
  const map = state.map;
  for (let i = 0; i < impacts.length; i++) {
    const impact = impacts[i];
    if (impact <= 0) continue;
    const o = map.obstacles[i], live = state.obstacles[i];
    const damage = impact * CONFIG.DAMAGE_PER_SPEED; // every hit counts, however slow
    live.health = Math.max(0, live.health - damage);
    state.events.push({ type: 'obstacleHit', id: o.id, obstacleType: o.type, x: o.x, y: o.y, speed: impact, damage });
    if (live.health <= 0) {
      state.events.push({ type: 'obstacleSmashed', id: o.id, obstacleType: o.type, x: o.x, y: o.y, speed: impact });
    }
  }
}

/** Stage 7: obstacles whose health reached zero leave (their last bounce already happened). */
function removeSmashed(state) {
  for (let i = 0; i < state.obstacles.length; i++) {
    const live = state.obstacles[i];
    if (live.alive && live.health <= 0) live.alive = false;
  }
}

function substep(state, h) {
  const balls = state.balls;
  for (let p = 0; p < balls.length; p++) {
    if (balls[p].state !== BALL.MOVING) continue;
    applyZones(state, p, h);     // 1-2: cell lookup, boost on entry, arrow force
    applySurface(state, p, h);   // 1, 3: tile lookup, damping then rolling
    applyHolePull(state, p, h);  // 4
  }
  for (let p = 0; p < balls.length; p++) { // 5: cap and move
    const b = balls[p];
    if (b.state !== BALL.MOVING) continue;
    capSpeed(b);
    b.x += b.vx * h;
    b.y += b.vy * h;
  }
  const impacts = new Array(state.obstacles.length).fill(0);
  collideAll(state, impacts); // 6
  applyDamage(state, impacts);
  removeSmashed(state); // 7
  for (let p = 0; p < balls.length; p++) { // 8: hole capture, then water
    if (balls[p].state !== BALL.MOVING) continue;
    if (!checkHoleCapture(state, p)) checkWater(state, p, returnToPreShot);
  }
}

function settleBookkeeping(state) {
  for (let p = 0; p < state.balls.length; p++) {
    const b = state.balls[p];
    if (b.state !== BALL.MOVING) continue;
    if (underEnabledArrow(state, b.cell)) {
      b.settleSteps = 0;
      const dx = b.x - b.pinX, dy = b.y - b.pinY;
      if (dx * dx + dy * dy < CONFIG.PIN_MOVE_EPS * CONFIG.PIN_MOVE_EPS) b.pinSteps++;
      else { b.pinX = b.x; b.pinY = b.y; b.pinSteps = 0; }
      if (b.pinSteps >= STEPS.PIN) { b.vx = 0; b.vy = 0; b.state = BALL.RESTING; } // pinned
      continue;
    }
    b.pinX = b.x; b.pinY = b.y; b.pinSteps = 0;
    if (speedOf(b) < CONFIG.SETTLE_SPEED) b.settleSteps++;
    else b.settleSteps = 0;
    if (b.settleSteps >= STEPS.SETTLE) { // settled
      b.vx = 0;
      b.vy = 0;
      b.x = round256(b.x);
      b.y = round256(b.y);
      b.state = BALL.RESTING;
    }
  }
}

function endShot(state, timedOut) {
  for (const b of state.balls) {
    if (b.state === BALL.MOVING || b.state === BALL.RESTING) {
      b.vx = 0;
      b.vy = 0;
      b.x = round256(b.x);
      b.y = round256(b.y);
      b.state = BALL.RESTING;
      b.settleSteps = 0;
    }
  }
  const shooterBall = state.balls[state.shooter];
  if (shooterBall && shooterBall.state === BALL.RESTING && !shooterBall.touchedWater) shooterBall.hasLanded = true;
  resetZones(state);
  state.shotActive = false;
  state.events.push(timedOut ? { type: 'shotEnded', timedOut: true } : { type: 'shotEnded' });
  resolveTurn(state);
}

/** Advances one fixed step. Does nothing when no shot is running. */
export function step(state) {
  if (!state.shotActive) return;
  state.step++;
  state.shotStep++;

  let fastest = 0;
  for (const b of state.balls) if (b.state === BALL.MOVING) fastest = Math.max(fastest, speedOf(b));
  const reachable = Math.min(CONFIG.MAX_SPEED, fastest * CONFIG.BOOST_FACTOR + STEP_GAIN);
  const n = Math.min(CONFIG.MAX_SUBSTEPS, Math.max(1, Math.ceil((reachable * CONFIG.DT) / CONFIG.MAX_SUBSTEP_DIST)));
  const h = CONFIG.DT / n;
  for (let s = 0; s < n; s++) substep(state, h);

  settleBookkeeping(state);

  if (state.shotStep >= STEPS.MAX_SHOT) { endShot(state, true); return; }
  if (!state.balls.some((b) => b.state === BALL.MOVING)) endShot(state, false);
}
