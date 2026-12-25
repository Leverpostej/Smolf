// Stage 4 rules suite (SPEC 1.8, 1.10): drives the sim through every turn and map-end rule,
// ball vs ball, knocked balls, results and stars, and checks that saves never downgrade.
// Run: node tests/rules.test.mjs
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { makeMap, runShot, putBall } from './helpers.mjs';
import { CONFIG } from '../shared/config.js';
import { createState, placeBall, fireShot, getResult, resolveTurn, hashState, BALL } from '../shared/sim/index.js';
import { returnToPreShot } from '../shared/sim/state.js';
import { createSave } from '../game/save.js';

const R = CONFIG.BALL_RADIUS;
const WATER = CONFIG.TERRAIN.water.id;
const HOLE = { x: 600, y: 40 }; // makeMap's default hole

/** Test setup: put ball p at (x, y) as resting without changing whose turn it is. */
function setBall(state, p, x, y) {
  const turn = state.turn;
  putBall(state, p, x, y);
  state.turn = turn;
}
/** Fires for whoever's turn it is and runs the shot to its end. */
function shoot(state, vx, vy) {
  const p = state.turn;
  assert.ok(fireShot(state, p, vx, vy), `player ${p} may shoot`);
  runShot(state);
  return state;
}
/** A gentle putt that sinks ball p from 40 px left of the hole. */
function sinkFor(state, p) {
  setBall(state, p, HOLE.x - 40, HOLE.y);
  return shoot(state, 120, 0);
}
const events = (state, type) => state.events.filter((ev) => ev.type === type);
const lastResult = (state) => events(state, 'mapEnded')[0].result;

// ---------------------------------------------------------------- ball vs ball
test('a moving ball knocks a resting ball (billiard shot), both keep in play', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 0, 200, 300);
  setBall(state, 1, 300, 300);
  shoot(state, 600, 0);
  const b0 = state.balls[0], b1 = state.balls[1];
  assert.equal(events(state, 'ballHit').length, 1);
  assert.ok(b1.x > 330, `struck ball rolled on (x=${b1.x})`);
  assert.ok(b0.x < 300 - 2 * R + 6, `striker nearly stopped (x=${b0.x})`);
  assert.ok(Math.abs(b1.y - 300) < 1e-9, 'head-on: no sideways drift');
});

test('a glancing hit splits the balls apart at an angle', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 0, 200, 300);
  setBall(state, 1, 300, 312);
  shoot(state, 600, 0);
  assert.ok(state.balls[1].y > 330, 'struck ball goes down-right');
  assert.ok(state.balls[0].y < 300, 'striker goes up-right');
});

test('sunk and unplaced balls are not collided with', () => {
  const state = createState(makeMap(), 0); // ball 1 is unplaced at (0, 0)
  setBall(state, 0, 40, 40);
  shoot(state, -300, -300);
  assert.equal(events(state, 'ballHit').length, 0);
});

// ---------------------------------------------------------------- turns
test('turns alternate and every normal shot uses budget', () => {
  const state = createState(makeMap(), 1);
  setBall(state, 0, 100, 300);
  setBall(state, 1, 100, 400);
  shoot(state, 100, 0);
  assert.equal(state.turn, 0);
  assert.equal(fireShot(state, 1, 100, 0), false, 'not your turn');
  shoot(state, 100, 0);
  assert.equal(state.turn, 1);
  assert.equal(state.shotsUsed, 2);
});

test('early sink: the partner gets one free final shot, then the map ends', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 1, 100, 400);
  sinkFor(state, 0);
  assert.equal(state.balls[0].state, BALL.SUNK);
  assert.deepEqual(events(state, 'finalShotGranted').map((e) => e.player), [1]);
  assert.equal(state.finalShot, 1);
  assert.equal(state.turn, 1);
  assert.equal(state.ended, false);
  shoot(state, 100, 0);
  assert.equal(state.shotsUsed, 1, 'the final shot is free');
  assert.equal(state.ended, true);
  assert.equal(lastResult(state).bothSunk, false);
  assert.equal(fireShot(state, 1, 100, 0), false, 'nothing after the map ends');
});

test('the final shot can sink the other ball', () => {
  const state = createState(makeMap(), 1);
  setBall(state, 0, 100, 400);
  sinkFor(state, 1);
  assert.equal(state.turn, 0);
  sinkFor(state, 0);
  assert.equal(state.ended, true);
  assert.equal(lastResult(state).bothSunk, true);
  assert.equal(state.shotsUsed, 1);
});

test('the budget running out ends the map', () => {
  const state = createState(makeMap({ shotLimit: 2 }), 0);
  setBall(state, 0, 100, 300);
  setBall(state, 1, 100, 400);
  shoot(state, 100, 0);
  assert.equal(state.ended, false);
  shoot(state, 100, 0);
  assert.equal(state.ended, true);
  assert.equal(events(state, 'mapEnded').length, 1);
  assert.equal(fireShot(state, state.turn, 100, 0), false);
});

test('a sink on the last budgeted shot still grants the final shot', () => {
  const state = createState(makeMap({ shotLimit: 1 }), 0);
  setBall(state, 1, 100, 400);
  sinkFor(state, 0);
  assert.equal(state.ended, false);
  assert.equal(state.finalShot, 1);
  shoot(state, 100, 0);
  assert.equal(state.ended, true);
  assert.equal(state.shotsUsed, 1);
});

test('a partner ball knocked into the hole counts as sunk; the final shot may go to the shooter', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 1, HOLE.x - 26, HOLE.y);
  setBall(state, 0, HOLE.x - 86, HOLE.y);
  shoot(state, 200, 0);
  assert.equal(state.balls[1].state, BALL.SUNK);
  assert.equal(state.balls[0].state, BALL.RESTING);
  assert.deepEqual(events(state, 'holeSink').map((e) => e.player), [1]);
  assert.equal(state.finalShot, 0, 'the remaining ball belongs to the player who just shot');
  assert.equal(state.turn, 0);
  assert.ok(fireShot(state, 0, 100, 0), 'same player shoots again');
});

test('both balls sinking on one shot ends the map with no final shot', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 1, HOLE.x - 21, HOLE.y + 15);
  setBall(state, 0, HOLE.x - 120, HOLE.y);
  shoot(state, 180, 0);
  assert.equal(events(state, 'holeSink').length, 2);
  assert.equal(events(state, 'finalShotGranted').length, 0);
  assert.equal(state.ended, true);
  assert.equal(lastResult(state).bothSunk, true);
});

test('a partner ball knocked into water returns to its pre-shot spot at no extra cost', () => {
  const map = makeMap({ terrain: (x, y) => (x >= 20 && x <= 22 && y >= 15 && y <= 22 ? WATER : 0) });
  const state = createState(map, 0);
  setBall(state, 1, 300, 300);
  setBall(state, 0, 220, 300);
  shoot(state, 700, 0);
  assert.deepEqual(events(state, 'waterSplash').map((e) => e.player), [1]);
  const b0 = state.balls[0], b1 = state.balls[1];
  assert.equal(b1.state, BALL.RESTING);
  // the striker stopped right behind (300, 300), so the spiral search picked the nearest clear spot
  assert.deepEqual([b1.x, b1.y], [304, 296]);
  assert.ok(Math.hypot(b1.x - b0.x, b1.y - b0.y) >= 2 * R, 'clear of the striker');
  assert.equal(state.shotsUsed, 1);
  assert.equal(state.turn, 1, 'play goes on; a water reset never ends the map');
  assert.equal(state.ended, false);
});

test('both balls in the water on one shot: each returns to its own free pre-shot spot', () => {
  const map = makeMap({ terrain: (x, y) => (x >= 20 && x <= 22 && y >= 15 && y <= 22 ? WATER : 0) });
  const state = createState(map, 0);
  setBall(state, 1, 300, 300);
  setBall(state, 0, 220, 312); // glancing: both balls carry on into the water
  shoot(state, 700, 0);
  assert.deepEqual(events(state, 'waterSplash').map((e) => e.player), [1, 0]);
  assert.deepEqual([state.balls[1].x, state.balls[1].y], [300, 300]);
  assert.deepEqual([state.balls[0].x, state.balls[0].y], [220, 312]);
  assert.equal(state.shotsUsed, 1);
});

test('spiral search: an occupied pre-shot spot moves to the first clear spot, in fixed order', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 0, 200, 200);
  setBall(state, 1, 300, 300);
  state.balls[1].preShotX = 200;
  state.balls[1].preShotY = 200;
  returnToPreShot(state, 1);
  // rings 0-3 are all within 2R of the other ball; on ring 4, dy = -4, dx = -4 comes first
  // and is 22.6 px away, so it wins
  assert.deepEqual([state.balls[1].x, state.balls[1].y], [184, 184]);
  assert.equal(state.balls[1].state, BALL.RESTING);
});

test('an unplaced final shooter places the ball and takes the free shot', () => {
  const state = createState(makeMap(), 0); // ball 1 was never placed
  sinkFor(state, 0);
  assert.equal(state.finalShot, 1);
  assert.equal(state.balls[1].state, BALL.UNPLACED);
  assert.equal(fireShot(state, 1, 100, 0), false, 'must place first');
  assert.ok(placeBall(state, 1, 48, 48));
  shoot(state, 100, 0);
  assert.equal(state.ended, true);
  assert.equal(state.shotsUsed, 1);
});

test('resolveTurn runs once per shot; calling it again changes nothing', () => {
  const state = createState(makeMap(), 0);
  setBall(state, 0, 100, 300);
  setBall(state, 1, 100, 400);
  shoot(state, 100, 0);
  const before = hashState(state);
  resolveTurn(state);
  resolveTurn(state);
  assert.equal(hashState(state), before);
});

// ---------------------------------------------------------------- results
test('gold needs every obstacle smashed and both balls sunk', () => {
  const gnome = { id: 1, type: 'gnome', x: 300, y: 300, flipX: false };
  // (a) full clear and both sunk: gold
  let state = createState(makeMap({ obstacles: [gnome] }), 0);
  setBall(state, 0, 300, 400);
  shoot(state, 0, -700); // smashes the gnome
  assert.equal(state.obstacles[0].alive, false);
  sinkFor(state, 1);
  sinkFor(state, 0);
  let r = lastResult(state);
  assert.deepEqual([r.smashed, r.total, r.smashPct, r.stars, r.bothSunk, r.gold], [1, 1, 100, 3, true, true]);
  // (b) both sunk without the clear: no gold
  state = createState(makeMap({ obstacles: [gnome] }), 0);
  sinkFor(state, 0);
  sinkFor(state, 1);
  r = lastResult(state);
  assert.deepEqual([r.smashed, r.bothSunk, r.gold, r.stars], [0, true, false, 0]);
  // (c) full clear but the budget ran out with no ball sunk: no gold
  state = createState(makeMap({ obstacles: [gnome], shotLimit: 1 }), 0);
  setBall(state, 0, 300, 400);
  shoot(state, 0, -700);
  r = lastResult(state);
  assert.deepEqual([r.smashed, r.total, r.gold, r.stars], [1, 1, false, 3]);
});

test('star thresholds: an entry counts when smashPct reaches it exactly; smashPct floors', () => {
  const obstacles = [];
  for (let i = 0; i < 10; i++) obstacles.push({ id: i + 1, type: 'gnome', x: 40 + i * 50, y: 560, flipX: false });
  const state = createState(makeMap({ obstacles, starThresholds: [30, 60, 100] }), 0);
  const starsAt = (k) => {
    state.obstacles.forEach((o, i) => { o.alive = i >= k; });
    return getResult(state).stars;
  };
  assert.deepEqual([0, 2, 3, 5, 6, 9, 10].map(starsAt), [0, 0, 1, 1, 2, 2, 3]);
  const three = createState(makeMap({ obstacles: obstacles.slice(0, 3), starThresholds: [33, 66, 100] }), 0);
  three.obstacles[0].alive = false;
  assert.deepEqual([getResult(three).smashPct, getResult(three).stars], [33, 1]);
  three.obstacles[1].alive = false;
  assert.deepEqual([getResult(three).smashPct, getResult(three).stars], [66, 2]);
});

// ---------------------------------------------------------------- saves
function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
}

test('saves keep the best stars, gold and fewest shots, and never downgrade', () => {
  const s = createSave(memoryStorage());
  assert.equal(s.get('xmas-01', 1), null);
  assert.equal(s.record('xmas-01', 1, { stars: 2, gold: false, shotsUsed: 9 }).improved, true);
  assert.equal(s.record('xmas-01', 1, { stars: 3, gold: true, shotsUsed: 12 }).improved, true);
  const worse = s.record('xmas-01', 1, { stars: 1, gold: false, shotsUsed: 10 });
  assert.equal(worse.improved, false);
  assert.deepEqual(s.get('xmas-01', 1), { stars: 3, gold: true, bestShots: 9, plays: 3 });
  s.record('xmas-01', 2, { stars: 0, gold: false, shotsUsed: 5 });
  assert.equal(s.get('xmas-01', 1).stars, 3, 'versions are kept apart');
  assert.equal(s.get('xmas-01', 2).stars, 0);
});

test('export then import restores saves, merging without downgrading', () => {
  const a = createSave(memoryStorage());
  a.record('xmas-01', 1, { stars: 3, gold: true, shotsUsed: 8 });
  a.setSetting('passBanner', false);
  const json = a.exportAll();
  const b = createSave(memoryStorage());
  b.record('xmas-01', 1, { stars: 1, gold: false, shotsUsed: 6 });
  assert.equal(b.importAll(json), 1);
  assert.deepEqual(b.get('xmas-01', 1), { stars: 3, gold: true, bestShots: 6, plays: 2 });
  assert.equal(b.getSettings().passBanner, false);
  assert.throws(() => b.importAll('{nope'), /not valid JSON/);
  assert.throws(() => b.importAll('{"format":"other"}'), /not a Smolf save/);
});

test('reset erases every record and setting; the online id never travels in an export', () => {
  const store = memoryStorage();
  store.setItem('other.app', '1');
  const s = createSave(store);
  s.record('xmas-01', 1, { stars: 2, gold: false, shotsUsed: 4 });
  s.setSetting('netId', 'ABC');
  s.setSetting('name', 'Ann');
  assert.equal(JSON.parse(s.exportAll()).settings.netId, undefined);
  assert.equal(JSON.parse(s.exportAll()).settings.name, 'Ann');
  assert.equal(s.resetAll(), true);
  assert.equal(s.get('xmas-01', 1), null);
  assert.deepEqual(s.getSettings(), {});
  assert.equal(store.getItem('other.app'), '1', 'other sites\' keys are left alone');
});

test('a storage that throws (private browsing) never crashes the game', () => {
  const boom = () => { throw new Error('denied'); };
  const s = createSave({ getItem: boom, setItem: boom, removeItem: boom, key: boom, get length() { return boom(); } });
  assert.equal(s.get('xmas-01', 1), null);
  assert.equal(s.record('xmas-01', 1, { stars: 2, gold: false, shotsUsed: 4 }).saved, false);
  assert.equal(typeof s.exportAll(), 'string');
  assert.deepEqual(s.getSettings(), {});
});

run();
