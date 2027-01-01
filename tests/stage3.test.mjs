// Stage 3 checks: obstacle bounces (edge, corner), damage and smashing, id order, removal,
// chains and tunneling. Run: node tests/stage3.test.mjs
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { makeMap, runShot, putBall, typesWith, TYPES as REAL_TYPES } from './helpers.mjs';
import { CONFIG } from '../shared/config.js';
import { createState, fireShot, hashState, step, isShotDone } from '../shared/sim/index.js';

const R = CONFIG.BALL_RADIUS;
const TYPES = typesWith({
  block: { label: 'block', health: 1e6, restitution: 0.5, shapes: [[[-8, -6], [8, -6], [8, 6], [-8, 6]]] },
  slabH: { label: 'h', health: 1e6, restitution: 0.5, shapes: [[[-50, -6], [50, -6], [50, 6], [-50, 6]]] },
  slabV: { label: 'v', health: 1e6, restitution: 0.5, shapes: [[[-6, -50], [6, -50], [6, 50], [-6, 50]]] },
  plank: { label: 'plank', health: 1e6, restitution: 0.5, shapes: [[[-320, -1], [320, -1], [320, 1], [-320, 1]]] }, // spans the 640 px map
});
const ob = (id, type, x, y) => ({ id, type, x, y, flipX: false });
const ofType = (state, t) => state.events.filter((ev) => ev.type === t);

/** Fires one shot and records the velocity right before and after the first obstacle hit. */
function shoot(obstacles, start, shot) {
  const state = createState(makeMap({ obstacles, types: TYPES }), 0);
  putBall(state, 0, ...start);
  assert.ok(fireShot(state, 0, ...shot));
  let before = null, after = null, all = [];
  while (!isShotDone(state)) {
    const b = state.balls[0];
    const v0 = [b.vx, b.vy];
    const n = state.events.length;
    step(state);
    if (!after && state.events.slice(n).some((ev) => ev.type === 'obstacleHit')) { before = v0; after = [b.vx, b.vy]; }
  }
  all = state.events;
  return { state, before, after, events: all };
}
const deg = (v) => (Math.atan2(v[1], v[0]) * 180) / Math.PI;

// ---------------------------------------------------------------- bounces
test('head-on edge hit bounces straight back', () => {
  const { after, before } = shoot([ob(1, 'block', 320, 320)], [320, 420], [0, -500]);
  assert.ok(after[1] > 0 && Math.abs(after[0]) < 1e-9, `after ${after}`);
  assert.ok(after[1] < -before[1], 'slower than before');
});

test('glancing edge hit keeps sideways speed and flips the normal part', () => {
  const { after, before } = shoot([ob(1, 'block', 320, 320)], [250, 420], [400, -500]);
  assert.ok(after[0] > 0 && after[1] > 0);
  const ratio = (after[1] / after[0]) / (before[1] / before[0]);
  assert.ok(Math.abs(ratio + 0.5) < 1e-9, `normal part scaled by the type's restitution (${ratio})`);
});

test('a corner strike leaves at a clearly different angle than an edge strike', () => {
  // corner (328, 326) approached along the diagonal -> bounces back along the diagonal
  const corner = shoot([ob(1, 'block', 320, 320)], [428, 426], [-500, -500]);
  // same velocity onto the flat bottom edge -> keeps moving left, now downward
  const edge = shoot([ob(1, 'block', 320, 320)], [420, 436], [-500, -500]);
  assert.ok(corner.after[0] > 0 && corner.after[1] > 0, `corner ${corner.after}`);
  assert.ok(edge.after[0] < 0 && edge.after[1] > 0, `edge ${edge.after}`);
  const diff = Math.abs(deg(corner.after) - deg(edge.after));
  console.log(`       corner leaves at ${deg(corner.after).toFixed(1)} deg, edge at ${deg(edge.after).toFixed(1)} deg`);
  assert.ok(diff > 30);
});

test('the gnome collides with its full drawn shape: a ball cannot pass through its head', () => {
  // gnome at (320, 320): its hat reaches 44 px above the anchor; fire across at head height
  for (const y of [282, 290, 300]) {
    const { state, after } = shoot([ob(1, 'gnome', 320, 320)], [200, y], [300, 0]);
    assert.equal(ofType(state, 'obstacleHit').length >= 1, true, `hit at y=${y}`);
    assert.ok(after[0] < 0, `bounced back at y=${y}`);
  }
  // above the hat tip the ball passes
  const { state } = shoot([ob(1, 'gnome', 320, 320)], [200, 264], [300, 0]);
  assert.equal(ofType(state, 'obstacleHit').length, 0);
});

// ---------------------------------------------------------------- damage
test('a hard shot smashes a gnome and still bounces off it, slower', () => {
  const { state, before, after } = shoot([ob(1, 'gnome', 320, 320)], [320, 420], [0, -600]);
  assert.equal(ofType(state, 'obstacleSmashed').length, 1);
  assert.equal(state.obstacles[0].alive, false);
  assert.ok(after[1] > 0, 'bounced back');
  assert.ok(Math.hypot(...after) < Math.hypot(...before), 'reduced speed');
});

test('with the current values every obstacle type smashes on one slow tap and bounces at 0.7', () => {
  for (const [name, t] of Object.entries(REAL_TYPES.types)) assert.deepEqual([t.health, t.restitution], [0.1, 0.7], name);
  const { state } = shoot([ob(1, 'gnome', 320, 320)], [320, 360], [0, -90]); // arrives at about 50 px/s
  assert.equal(ofType(state, 'obstacleHit').length, 1);
  assert.equal(ofType(state, 'obstacleSmashed').length, 1, 'one tap smashes it');
  assert.equal(state.obstacles[0].alive, false);
});

test('every hit does damage, even a slow one: speed x DAMAGE_PER_SPEED', () => {
  const { state } = shoot([ob(1, 'tree', 320, 320)], [320, 345], [0, -60]);
  const hits = ofType(state, 'obstacleHit');
  assert.ok(hits.length >= 1 && hits.every((h) => h.damage > 0));
  for (const h of hits) assert.equal(h.damage, h.speed * CONFIG.DAMAGE_PER_SPEED);
  assert.ok(state.obstacles[0].health < 70);
});

test('a smashed obstacle cannot be hit twice', () => {
  const map = makeMap({ obstacles: [ob(1, 'gnome', 320, 320)] });
  const state = createState(map, 0);
  putBall(state, 0, 320, 420);
  fireShot(state, 0, 0, -600);
  runShot(state);
  assert.equal(state.obstacles[0].alive, false);
  state.events.length = 0;
  putBall(state, 0, 320, 420);
  fireShot(state, 0, 0, -600);
  let minY = Infinity;
  runShot(state, (s) => { minY = Math.min(minY, s.balls[0].y); });
  assert.equal(ofType(state, 'obstacleHit').length, 0);
  assert.ok(minY < 300, 'rolled straight through where the gnome was');
});

test('two obstacles hit in the same step resolve in id order, whatever the map order', () => {
  const a = ob(1, 'slabV', 194, 350), b = ob(2, 'slabH', 250, 306);
  const run1 = shoot([b, a], [260, 372], [-500, -500]);
  const run2 = shoot([a, b], [260, 372], [-500, -500]);
  const ids = run1.events.filter((ev) => ev.type === 'obstacleHit').map((ev) => ev.id);
  assert.deepEqual(ids.slice(0, 2), [1, 2], 'both struck in one step, id 1 first');
  assert.deepEqual(run1.events, run2.events);
  assert.equal(hashState(run1.state), hashState(run2.state));
});

test('chain: a ball smashes a gnome, bounces off it and hits a tree', () => {
  const state = createState(makeMap({ obstacles: [ob(1, 'gnome', 320, 320), ob(2, 'tree', 420, 420)] }), 0);
  putBall(state, 0, 230, 420);
  fireShot(state, 0, 600, -600);
  runShot(state);
  const seq = state.events.filter((ev) => ev.type.startsWith('obstacle')).map((ev) => `${ev.type}:${ev.id}`);
  assert.deepEqual(seq.slice(0, 3), ['obstacleHit:1', 'obstacleSmashed:1', 'obstacleHit:2']);
  assert.ok(state.obstacles[1].health < 70, 'the tree took damage');
});

// ---------------------------------------------------------------- tunneling
test('a maximum-speed ball cannot tunnel through a 2 px obstacle', () => {
  const map = makeMap({ obstacles: [ob(1, 'plank', 320, 300)], types: TYPES });
  for (let d = -80; d <= 80; d += 10) {
    const state = createState(map, 0);
    putBall(state, 0, 320, 450);
    fireShot(state, 0, 0, -100);
    const rad = ((d - 90) * Math.PI) / 180;
    state.balls[0].vx = Math.cos(rad) * CONFIG.MAX_SPEED; // force max speed (test only)
    state.balls[0].vy = Math.sin(rad) * CONFIG.MAX_SPEED;
    runShot(state, (s) => assert.ok(s.balls[0].y >= 301 + R - 1e-9, `angle ${d}: y=${s.balls[0].y}`));
  }
});

run();
