// Stage 2 checks: terrain friction, water, placement, zones, pinning, hole.
// Run: node tests/stage2.test.mjs
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { makeMap, runShot, putBall, practice, takeTurn } from './helpers.mjs';
import { inWater } from '../shared/sim/terrain.js';
import { CONFIG } from '../shared/config.js';
import { createState, placeBall, fireShot, isValidPlacement, BALL } from '../shared/sim/index.js';

const R = CONFIG.BALL_RADIUS;
const ICE = 1, SAND = 2, WATER = 3;
const E_ARROW = 2, BOOST = 1;
const countOf = (state, type) => state.events.filter((ev) => ev.type === type).length;

function pathLength(map, start, shot) {
  const state = createState(map, 0);
  putBall(state, 0, ...start);
  fireShot(state, 0, ...shot);
  let len = 0, px = start[0], py = start[1];
  runShot(state, (s) => { const b = s.balls[0]; len += Math.hypot(b.x - px, b.y - py); px = b.x; py = b.y; });
  return len;
}

// ---------------------------------------------------------------- terrain
test('the same shot travels farthest on ice, less on grass, least on sand', () => {
  const big = (t) => makeMap({ tilesW: 200, tilesH: 40, terrain: (x, y) => (x <= 5 && y <= 5 ? 0 : t) });
  const shot = [300, 0];
  const ice = pathLength(big(ICE), [200, 320], shot);
  const grass = pathLength(big(0), [200, 320], shot);
  const sand = pathLength(big(SAND), [200, 320], shot);
  console.log(`       ice ${ice.toFixed(0)} px, grass ${grass.toFixed(0)} px, sand ${sand.toFixed(0)} px`);
  assert.ok(ice > grass && grass > sand);
});

// ---------------------------------------------------------------- water
const stripMap = () => makeMap({ terrain: (x) => (x === 20 ? WATER : 0) });

test('a fast ball crossing a one-tile water strip still ends up in the water', () => {
  const state = createState(stripMap(), 0);
  putBall(state, 0, 100, 320);
  fireShot(state, 0, CONFIG.MAX_LAUNCH_SPEED, 0);
  runShot(state);
  assert.equal(countOf(state, 'waterSplash'), 1);
  assert.deepEqual([state.balls[0].x, state.balls[0].y], [100, 320], 'returned to its pre-shot spot');
});

test('a ball may go slightly into water: it splashes only WATER_INSET px in', () => {
  const map = makeMap({ terrain: (x) => (x >= 20 && x <= 27 ? WATER : 0) }); // water from x = 320
  const m = CONFIG.WATER_INSET;
  assert.equal(inWater(map, 320 + m - 1, 200), false, 'just inside the edge: dry');
  assert.equal(inWater(map, 320 + m, 200), true, 'WATER_INSET px in: wet');
  // a slow ball that rolls to a stop with its center 3 px over the edge stays in play
  let x = 0;
  for (let v = 40; v <= 400; v += 2) { // find the shot that stops closest past the edge, still dry
    const s = createState(map, 0);
    putBall(s, 0, 250, 200);
    fireShot(s, 0, v, 0);
    runShot(s);
    if (s.events.some((ev) => ev.type === 'waterSplash')) break;
    x = s.balls[0].x;
  }
  assert.ok(x > 320 && x < 320 + m, `rested ${(x - 320).toFixed(2)} px over the edge without splashing`);
});

test('first shot into water makes the ball unplaced; a later water shot returns it', () => {
  const map = makeMap({ terrain: (x) => (x === 10 ? WATER : 0) });
  const state = practice(createState(map, 0));
  assert.ok(placeBall(state, 0, 48, 48));
  fireShot(state, 0, 800, 0);
  runShot(state);
  assert.equal(state.balls[0].state, BALL.UNPLACED);
  assert.equal(state.balls[0].hasLanded, false);
  takeTurn(state, 0);
  assert.ok(placeBall(state, 0, 40, 60), 're-placeable');
  fireShot(state, 0, 0, 200); // a dry shot lands the ball
  runShot(state);
  assert.equal(state.balls[0].hasLanded, true);
  const spot = [state.balls[0].x, state.balls[0].y];
  takeTurn(state, 0);
  fireShot(state, 0, 1000, 0);
  runShot(state);
  assert.equal(countOf(state, 'waterSplash'), 2);
  assert.equal(state.balls[0].state, BALL.RESTING);
  assert.deepEqual([state.balls[0].x, state.balls[0].y], spot);
});

// ---------------------------------------------------------------- placement
test('placement: start zone only, inside the world, not on water, clear of walls', () => {
  const map = makeMap({ walls: [[[60, 16], [80, 16], [80, 80], [60, 80]]], terrain: (x, y) => (x === 1 && y === 4 ? WATER : 0) });
  const state = createState(map, 0);
  assert.equal(isValidPlacement(state, 0, 30, 30), true);
  assert.equal(isValidPlacement(state, 0, 30.5, 30), false, 'integers only');
  assert.equal(isValidPlacement(state, 0, 200, 200), false, 'outside the start zone');
  assert.equal(isValidPlacement(state, 0, 24, 72), false, 'on water');
  assert.equal(isValidPlacement(state, 0, 50, 40), false, 'too close to a wall');
  assert.equal(isValidPlacement(state, 0, 49, 40), true, 'exactly R + 1 from the wall');
  assert.equal(placeBall(state, 1, 30, 30), false, 'not your turn');
  assert.equal(placeBall(state, 0, 200, 200), false);
  assert.ok(placeBall(state, 0, 30, 30));
  assert.equal(placeBall(state, 0, 40, 40), false, 'already placed');
  assert.equal(state.events.filter((e) => e.type === 'ballPlaced').length, 1);
});

// ---------------------------------------------------------------- zones
test('boost multiplies speed on entry and a boosted ball still cannot tunnel a thin wall', () => {
  const map = makeMap({ zones: (cx, cy) => (cx === 8 && cy === 10 ? BOOST : 0), walls: [[[300, 0], [302, 0], [302, 640], [300, 640]]] });
  const state = createState(map, 0);
  putBall(state, 0, 200, 336);
  fireShot(state, 0, 1000, 0);
  let maxX = 0;
  runShot(state, (s) => { maxX = Math.max(maxX, s.balls[0].x); });
  assert.ok(countOf(state, 'boostTriggered') >= 1, 'boosts on every entry');
  assert.ok(maxX <= 300 - R + 1e-9, `reached ${maxX}`);
});

test('a ball resting on a boost does nothing when shot slower than BOOST_MIN_SPEED leaves', () => {
  const map = makeMap({ zones: (cx, cy) => (cy === 10 ? BOOST : 0) });
  const state = createState(map, 0);
  putBall(state, 0, 200, 336);
  fireShot(state, 0, 0, 20); // stays inside the boost row: no entry, no boost
  runShot(state);
  assert.equal(countOf(state, 'boostTriggered'), 0);
});

const pinMap = () => makeMap({ zones: (cx, cy) => (cx >= 6 && cx <= 12 ? E_ARROW : 0), walls: [[[416, 0], [432, 0], [432, 640], [416, 640]]] });

test('a ball held against a wall by a weak arrow ends the shot after about one second', () => {
  const state = createState(pinMap(), 0);
  putBall(state, 0, 416 - R - 1, 336);
  fireShot(state, 0, 20, 0);
  const seconds = runShot(state) / 120;
  console.log(`       shot ended after ${seconds.toFixed(2)} s`);
  assert.ok(seconds >= 1 && seconds <= 1.3, `${seconds} s`);
  assert.ok(!state.events.some((ev) => ev.timedOut), 'not the safety net');
  assert.ok(state.balls[0].x > 416 - R - 0.5, 'still against the wall');
});

test('a ball pushed into a wall from afar bounces, then gets pinned (no safety net)', () => {
  const state = createState(pinMap(), 0);
  putBall(state, 0, 300, 336);
  fireShot(state, 0, 60, 0);
  const seconds = runShot(state) / 120;
  assert.ok(seconds < 10 && !state.events.some((ev) => ev.timedOut), `${seconds} s`);
});

test('three entries into one arrow cell within 4 s disable it until the shot ends', () => {
  const cell = 10 * 20 + 9;
  const map = makeMap({
    terrain: () => ICE,
    zones: (cx, cy) => (cx === 9 && cy === 10 ? E_ARROW : 0),
    walls: [[[184, 0], [200, 0], [200, 640], [184, 640]], [[440, 0], [456, 0], [456, 640], [440, 640]]],
  });
  const state = createState(map, 0);
  putBall(state, 0, 250, 336);
  fireShot(state, 0, 800, 0);
  let entriesAtDisable = -1, accelAfter = false, prevV = null, inCellAfterDisable = false;
  runShot(state, (s) => {
    const b = s.balls[0];
    if (entriesAtDisable < 0 && s.zoneState.disabled[cell]) entriesAtDisable = countOf(s, 'arrowEntered');
    if (entriesAtDisable >= 0 && b.cell === cell && prevV !== null) {
      inCellAfterDisable = true;
      if (Math.abs(b.vx) > Math.abs(prevV) + 1e-9) accelAfter = true;
    }
    prevV = b.vx;
  });
  assert.equal(entriesAtDisable, CONFIG.ARROW.disableEntries);
  assert.equal(countOf(state, 'arrowDisabled'), 1);
  assert.ok(inCellAfterDisable && !accelAfter, 'a disabled cell exerts no force');
  assert.equal(state.zoneState.disabled[cell], 0, 're-enabled at shot end');
  assert.equal(state.zoneState.entries[cell], null, 'counters reset');
});

// ---------------------------------------------------------------- hole
const holeMap = () => makeMap({ hole: { x: 320, y: 320 } });
function holeShot(start, shot) {
  const state = createState(holeMap(), 0);
  putBall(state, 0, ...start);
  fireShot(state, 0, ...shot);
  let minY = Infinity, bent = 0;
  runShot(state, (s) => { minY = Math.min(minY, s.balls[0].y); bent = Math.min(bent, s.balls[0].vx); });
  return { state, minY, bent, sunk: state.balls[0].state === BALL.SUNK };
}

test('a slow ball sinks, a fast ball on the same line skips over', () => {
  const slow = holeShot([320, 500], [0, -300]);
  assert.ok(slow.sunk, 'slow putt sinks');
  assert.equal(countOf(slow.state, 'holeSink'), 1);
  const fast = holeShot([320, 500], [0, -1000]);
  assert.ok(fast.minY < 300, 'fast ball passes over the hole');
  // it may come back off the far wall and drop in then, but never on the first pass
  const types = fast.state.events.map((e) => e.type);
  if (fast.sunk) assert.ok(types.indexOf('wallHit') !== -1 && types.indexOf('wallHit') < types.indexOf('holeSink'), 'skipped on the first pass');
});

test('with several holes a ball sinks in whichever it reaches, and the event says which', () => {
  const map = makeMap({ holes: [{ x: 160, y: 320 }, { x: 320, y: 320 }] });
  const state = createState(map, 0);
  putBall(state, 0, 320, 500);
  fireShot(state, 0, 0, -300);
  runShot(state);
  assert.equal(state.balls[0].state, BALL.SUNK);
  const sink = state.events.find((e) => e.type === 'holeSink');
  assert.deepEqual([sink.hole, sink.x, sink.y], [1, 320, 320]);
  // rolls over the first hole too fast, then drops into the second one further on
  const two = createState(makeMap({ holes: [{ x: 320, y: 420 }, { x: 320, y: 160 }] }), 0);
  putBall(two, 0, 320, 600);
  fireShot(two, 0, 0, -900); // faster than HOLE_MAX_CAPTURE_SPEED (700) at the first hole
  let passedFirst = false;
  runShot(two, (s) => { if (s.balls[0].y < 400) passedFirst = true; });
  assert.ok(passedFirst, 'skipped the near hole');
  const ev = two.events.filter((e) => e.type === 'holeSink');
  if (ev.length) assert.equal(ev[0].hole, 1, 'any later sink is into the far hole');
});

test('a grazing ball is bent by the pull but not sunk', () => {
  const graze = holeShot([320 + 24, 500], [0, -400]);
  assert.ok(!graze.sunk);
  assert.ok(graze.bent < -1, `pulled sideways toward the hole (min vx ${graze.bent.toFixed(2)})`);
});

run();
