// Determinism: replay recorded shots stepping one at a time, in uneven chunks, and through
// the game's FixedLoop with uneven frame times; all must agree, and match the golden file.
// Run: node tests/determinism.test.mjs   (UPDATE_GOLDEN=1 rewrites the golden file)
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test, run } from './harness.mjs';
import { readJson, TYPES, runShot, putBall, practice, takeTurn } from './helpers.mjs';
import { loadMap } from '../shared/map/loader.js';
import { createState, placeBall, fireShot, step, isShotDone, hashState, BALL } from '../shared/sim/index.js';
import { FixedLoop } from '../game/loop.js';

const MAP = loadMap(readJson('../maps/test-01.json'), TYPES).runtime;
const FIXTURE = readJson('./fixtures/shots-test-01.json');
const SHOTS = FIXTURE.shots;
const FEATURES = readJson('./fixtures/features-test-01.json').scenarios;
const GOLDEN_URL = new URL('./golden/determinism.json', import.meta.url);

// The recorded shots are practice: ball 0 only, with no budget, so turns are handed back.
function playAll(advanceShot) {
  const state = practice(createState(MAP, 0));
  const hashes = [];
  for (const [vx, vy] of SHOTS) {
    takeTurn(state, 0);
    if (state.balls[0].state === BALL.UNPLACED) assert.ok(placeBall(state, 0, ...FIXTURE.place), 'placed');
    if (state.balls[0].state === BALL.SUNK) break;
    assert.ok(fireShot(state, 0, vx, vy), `shot ${vx},${vy} accepted`);
    advanceShot(state);
    assert.ok(isShotDone(state));
    state.events.length = 0;
    hashes.push(hashState(state));
  }
  return hashes;
}

function playFeatures(advanceShot) {
  return FEATURES.map((sc) => {
    const state = createState(MAP, 0);
    putBall(state, 0, ...sc.start);
    assert.ok(fireShot(state, 0, ...sc.shot), sc.name);
    advanceShot(state);
    const seen = new Set(state.events.map((ev) => ev.type));
    for (const type of sc.expect) assert.ok(seen.has(type), `${sc.name}: expected a ${type} event`);
    return hashState(state);
  });
}

const STYLES = {
  oneAtATime: (s) => runShot(s),
  unevenChunks: (s) => {
    let i = 0;
    while (!isShotDone(s)) { for (let k = 0; k < CHUNKS[i % CHUNKS.length]; k++) step(s); i++; }
  },
  fixedLoop: (s) => {
    const loop = new FixedLoop(s);
    loop.shotStarted();
    let i = 0;
    while (!isShotDone(s)) loop.advance(FRAMES[i++ % FRAMES.length]);
  },
};

const oneAtATime = () => playAll((s) => runShot(s));

const CHUNKS = [1, 7, 3, 50, 2, 13, 120, 5, 1, 64];
const FRAMES = [0.016, 0.017, 0.033, 0.004, 0.25, 0.016, 2.5, 0.008, 0.1, 0.0167];
const unevenChunks = () => playAll((s) => {
  let i = 0;
  while (!isShotDone(s)) { for (let k = 0; k < CHUNKS[i % CHUNKS.length]; k++) step(s); i++; }
});

const viaFixedLoop = () => playAll((s) => {
  const loop = new FixedLoop(s);
  loop.shotStarted();
  let i = 0;
  while (!isShotDone(s)) loop.advance(FRAMES[i++ % FRAMES.length]);
});

test('one-at-a-time, uneven chunks and FixedLoop give identical hashes', () => {
  const a = oneAtATime();
  assert.deepEqual(unevenChunks(), a);
  assert.deepEqual(viaFixedLoop(), a);
});

test('feature shots (ice, sand, boost, arrows, water, hole) agree across stepping styles', () => {
  const a = playFeatures(STYLES.oneAtATime);
  assert.deepEqual(playFeatures(STYLES.unevenChunks), a);
  assert.deepEqual(playFeatures(STYLES.fixedLoop), a);
});

test('the same shot gives the same final hash 100 times in a row', () => {
  const [vx, vy] = SHOTS[0];
  let first = null;
  for (let i = 0; i < 100; i++) {
    const state = createState(MAP, 0);
    placeBall(state, 0, ...FIXTURE.place);
    fireShot(state, 0, vx, vy);
    runShot(state);
    const h = hashState(state);
    if (first === null) first = h;
    assert.equal(h, first, `run ${i}`);
  }
});

test('hashes match the golden file', () => {
  const hashes = oneAtATime();
  const features = playFeatures(STYLES.oneAtATime);
  const data = { map: MAP.id, shots: SHOTS.length, hashes, features };
  if (process.env.UPDATE_GOLDEN) {
    writeFileSync(GOLDEN_URL, JSON.stringify(data, null, 2) + '\n');
    console.log('       golden file rewritten');
    return;
  }
  let golden;
  try { golden = readJson('./golden/determinism.json'); } catch {
    assert.fail('no golden file yet: run with UPDATE_GOLDEN=1 once, then commit it');
  }
  assert.deepEqual(hashes, golden.hashes, 'physics changed: update the golden file only on purpose (UPDATE_GOLDEN=1)');
  assert.deepEqual(features, golden.features, 'feature shots changed: update the golden file only on purpose');
});

run();
