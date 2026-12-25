// Stage 1 checks: no tunneling, wall reflection, settling, preview line, aim input.
// Run: node tests/stage1.test.mjs
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { makeMap, runShot, putBall } from './helpers.mjs';
import { CONFIG } from '../shared/config.js';
import { createState, fireShot, step, isShotDone, BALL } from '../shared/sim/index.js';
import { collidePolygon } from '../shared/sim/collide.js';
import { castPreview, previewLength } from '../game/preview.js';
import { aimFromDrag } from '../game/aim.js';
import { AimInput } from '../game/input.js';

const R = CONFIG.BALL_RADIUS;
const e = CONFIG.WALL_RESTITUTION;

function shotFrom(map, x, y, vx, vy) {
  const state = createState(map, 0);
  putBall(state, 0, x, y); // tests may position the ball directly
  assert.ok(fireShot(state, 0, vx, vy));
  return state;
}

// ---------------------------------------------------------------- tunneling
test('max-power shot straight at a 2 px wall never passes through', () => {
  const map = makeMap({ walls: [[[400, 0], [402, 0], [402, 640], [400, 640]]] });
  const state = shotFrom(map, 200, 320, CONFIG.MAX_LAUNCH_SPEED, 0);
  let maxX = 0;
  runShot(state, (s) => { maxX = Math.max(maxX, s.balls[0].x); });
  assert.ok(maxX <= 400 - R + 1e-9, `ball center reached ${maxX}`);
});

test('a ball at MAX_SPEED cannot tunnel through thin walls at any angle', () => {
  const walls = [[[400, 0], [402, 0], [402, 640], [400, 640]], [[100, 500], [500, 100], [501.5, 101.5], [101.5, 501.5]].map((p) => p.map(Math.round))];
  const map = makeMap({ walls: [walls[0]] });
  for (let deg = -80; deg <= 80; deg += 10) {
    const rad = (deg * Math.PI) / 180;
    const state = shotFrom(map, 300, 320, 1, 0);
    state.balls[0].vx = Math.cos(rad) * CONFIG.MAX_SPEED; // force max speed (test only)
    state.balls[0].vy = Math.sin(rad) * CONFIG.MAX_SPEED;
    runShot(state, (s) => assert.ok(s.balls[0].x <= 400 - R + 1e-9, `angle ${deg}: x=${s.balls[0].x}`));
  }
});

test('a fast ball never passes a thin diagonal wall', () => {
  const map = makeMap({ walls: [[[100, 500], [500, 100], [502, 102], [102, 502]]] });
  for (let deg = 0; deg <= 90; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const state = shotFrom(map, 120, 120, Math.round(Math.cos(rad) * 1000), Math.round(Math.sin(rad) * 1000));
    runShot(state, (s) => assert.ok(s.balls[0].x + s.balls[0].y < 601, `angle ${deg} crossed the wall`));
  }
});

// ---------------------------------------------------------------- reflection
test('45 degree wall hit: tangential speed kept, normal speed reversed and scaled by e', () => {
  const map = makeMap({ walls: [[[0, 400], [640, 400], [640, 416], [0, 416]]] });
  const state = shotFrom(map, 100, 200, 500, 500);
  let before = null, after = null;
  while (!isShotDone(state) && !after) {
    const b = state.balls[0];
    const v0 = [b.vx, b.vy];
    step(state);
    if (state.events.some((ev) => ev.type === 'wallHit')) { before = v0; after = [b.vx, b.vy]; }
    state.events.length = 0;
  }
  assert.ok(after, 'the ball hit the wall');
  assert.ok(after[0] > 0 && after[1] < 0, 'mirrored: keeps going right, now moving up');
  // surface friction scales both components equally, so the slope ratio isolates the bounce
  const ratio = (after[1] / after[0]) / (before[1] / before[0]);
  assert.ok(Math.abs(ratio + e) < 1e-9, `slope ratio ${ratio}, expected ${-e}`);
  const inDeg = (Math.atan2(before[1], before[0]) * 180) / Math.PI;
  const outDeg = (Math.atan2(-after[1], after[0]) * 180) / Math.PI;
  console.log(`       in ${inDeg.toFixed(2)} deg, out ${outDeg.toFixed(2)} deg (atan(e) = ${(Math.atan(e) * 180 / Math.PI).toFixed(2)})`);
});

test('collidePolygon: edge hit uses edge normal, corner hit uses corner direction', () => {
  const poly = makeMap({ walls: [[[200, 200], [300, 200], [300, 300], [200, 300]]] }).walls[0];
  const edge = { x: 250, y: 191, vx: 0, vy: 100 };
  const hit = collidePolygon(edge, poly, e);
  assert.ok(hit && Math.abs(edge.vy + 100 * e) < 1e-9 && edge.vx === 0 && edge.y === 190);
  const corner = { x: 300 + 6, y: 200 - 6, vx: -100, vy: 100 }; // toward the top-right corner
  collidePolygon(corner, poly, e);
  assert.ok(Math.abs(corner.vx - 100 * e) < 1e-9 && Math.abs(corner.vy + 100 * e) < 1e-9, 'bounces straight back');
  const inside = { x: 205, y: 250, vx: 0, vy: 0 };
  collidePolygon(inside, poly, e);
  assert.equal(inside.x, 200 - R, 'pushed out through the nearest edge');
});

// ---------------------------------------------------------------- settling
test('a shot settles, rounds the position to 1/256 px and marks the ball landed', () => {
  const state = createState(makeMap(), 0);
  putBall(state, 0, 100, 100, false);
  fireShot(state, 0, 300, 200);
  const steps = runShot(state);
  const b = state.balls[0];
  assert.equal(b.state, BALL.RESTING);
  assert.equal(b.vx, 0);
  assert.equal(b.x * 256, Math.round(b.x * 256));
  assert.ok(b.hasLanded);
  assert.ok(steps < 25 * 120, 'ended before the safety net');
  assert.ok(state.events.some((ev) => ev.type === 'shotEnded'));
});

test('fireShot rejects bad input', () => {
  const state = createState(makeMap(), 0);
  assert.equal(fireShot(state, 0, 100, 0), false, 'ball not placed yet');
  putBall(state, 0, 100, 100);
  assert.equal(fireShot(state, 1, 100, 0), false, 'not your turn');
  assert.equal(fireShot(state, 0, 100.5, 0), false, 'non-integer');
  assert.equal(fireShot(state, 0, 0, 0), false, 'zero');
  const M = CONFIG.MAX_LAUNCH_SPEED;
  assert.equal(fireShot(state, 0, M, M), false, 'too fast');
  assert.equal(fireShot(state, 0, Math.floor(M * 0.7071), Math.floor(M * 0.7071)), true);
  assert.equal(fireShot(state, 0, 100, 0), false, 'shot already running');
});

// ---------------------------------------------------------------- preview
test('preview length scales with power: 192 px at 100%, 96 px at 50%', () => {
  assert.equal(previewLength(100), 192);
  assert.equal(previewLength(50), 96);
  const map = makeMap();
  assert.equal(castPreview(map, 200, 100, 1, 0, previewLength(50)).length, 96);
  assert.equal(castPreview(map, 620, 100, 1, 0, previewLength(50)).length, 20, 'still stops at the border');
});

test('preview is 192 px in open space at full power and stops at a wall face and the border', () => {
  const map = makeMap({ walls: [[[260, 300], [280, 300], [280, 340], [260, 340]]] });
  const open = castPreview(map, 200, 100, 1, 0);
  assert.equal(open.length, 192);
  assert.equal(open.blocked, false);
  const wall = castPreview(map, 200, 320, 1, 0);
  assert.ok(Math.abs(wall.x - 260) < 1e-9 && wall.blocked, `stopped at ${wall.x}`);
  const border = castPreview(map, 600, 100, 1, 0);
  assert.ok(Math.abs(border.x - 640) < 1e-9 && border.blocked);
  const c = Math.SQRT1_2;
  assert.ok(Math.abs(castPreview(map, 300, 100, c, c).length - 192) < 1e-9);
});

// ---------------------------------------------------------------- aiming
test('aim: dead zone, opposite direction, snapping and integer velocity', () => {
  assert.equal(aimFromDrag(100, 100, 105, 103), null, 'inside the dead zone');
  const DZ = CONFIG.DEAD_ZONE_SCREEN_PX, PULL = CONFIG.MAX_PULL_SCREEN_PX, MIN = CONFIG.MIN_POWER_PCT;
  const half = DZ + (PULL - DZ) * Math.pow((50 - MIN) / (100 - MIN), 1 / CONFIG.POWER_CURVE);
  const a = aimFromDrag(300, 300, 300 - half, 300); // pull left -> launch right at 50%
  assert.equal(a.power, 50);
  assert.equal(a.angleDeg, 0);
  assert.deepEqual([a.vx, a.vy], [CONFIG.MAX_LAUNCH_SPEED / 2, 0]);
  assert.equal(aimFromDrag(0, 0, DZ, 0).power, MIN, 'just past the dead zone is the minimum power');
  const low = [];
  for (let d = DZ; d <= DZ + 40; d++) low.push(aimFromDrag(0, 0, d, 0).power);
  for (let p = MIN; p <= 10; p++) assert.ok(low.includes(p), `${p}% can be aimed`);
  const full = aimFromDrag(0, 0, 0, 1000); // pull down far -> launch up at 100%
  assert.equal(full.power, 100);
  assert.equal(full.angleDeg, 90);
  assert.deepEqual([full.vx, full.vy], [0, -CONFIG.MAX_LAUNCH_SPEED]);
  for (let k = 0; k < 200; k++) {
    const r = aimFromDrag(0, 0, Math.cos(k) * (20 + k), Math.sin(k) * (20 + k));
    assert.ok(Number.isInteger(r.vx) && Number.isInteger(r.vy));
    assert.equal(r.angleDeg * 2, Math.round(r.angleDeg * 2), '0.5 degree steps');
    assert.ok(r.power >= CONFIG.MIN_POWER_PCT && Number.isInteger(r.power));
  }
});

function fakeElement() {
  const handlers = {};
  return {
    handlers,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    setPointerCapture() {},
    fire(type, id, x, y) { handlers[type]({ pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: y }); },
  };
}

test('a tap does not fire; a drag does; a second finger cancels', () => {
  const el = fakeElement();
  const fired = [];
  new AimInput(el, { canAim: () => true, onFire: (aim) => fired.push(aim) });
  el.fire('pointerdown', 1, 100, 100);
  el.fire('pointerup', 1, 103, 102);
  assert.equal(fired.length, 0, 'tap');
  el.fire('pointerdown', 1, 100, 100);
  el.fire('pointermove', 1, 40, 100);
  el.fire('pointerup', 1, 40, 100);
  assert.equal(fired.length, 1, 'drag');
  assert.ok(fired[0].vx > 0 && fired[0].vy === 0);
  el.fire('pointerdown', 1, 100, 100);
  el.fire('pointermove', 1, 40, 100);
  el.fire('pointerdown', 2, 300, 300);
  el.fire('pointerup', 1, 40, 100);
  el.fire('pointerup', 2, 300, 300);
  assert.equal(fired.length, 1, 'second finger cancelled the shot');
});

run();
