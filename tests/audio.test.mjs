// Stage 7: the audio stub hears every sim event (SPEC 1.11), and fast-forward never changes results.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test, run } from './harness.mjs';
import { readJson, TYPES, practice, takeTurn } from './helpers.mjs';
import { EVENT_TYPES, HANDLED_TYPES, AudioManager } from '../game/audio.js';
import { loadMap } from '../shared/map/loader.js';
import { createState, placeBall, fireShot, isShotDone, hashState, BALL } from '../shared/sim/index.js';
import { FixedLoop } from '../game/loop.js';

test('every event the sim emits has an audio handler, and every handler is a sim event', () => {
  const dir = new URL('../shared/sim/', import.meta.url);
  const emitted = new Set();
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/\{ type: '([a-zA-Z]+)'/g)) emitted.add(m[1]); // every event object literal
  }
  assert.ok(emitted.size >= 10, `found ${emitted.size} event types in the sim`);
  assert.deepEqual([...emitted].sort(), [...EVENT_TYPES].sort());
  assert.deepEqual([...HANDLED_TYPES].sort(), [...EVENT_TYPES].sort());
  const spec = readFileSync(new URL('../SPEC.md', import.meta.url), 'utf8');
  for (const t of EVENT_TYPES) assert.ok(spec.includes(t), `${t} is listed in SPEC 1.11`);
});

test('the audio manager takes every event without throwing, muted or not', () => {
  for (const muted of [false, true]) {
    const a = new AudioManager(TYPES, { muted });
    for (const type of EVENT_TYPES) a.handle({ type, obstacleType: 'gnome', speed: 300 });
    assert.equal(a.handled, EVENT_TYPES.length);
  }
});

test('fast-forward only changes how many steps run per frame, never the result', () => {
  const MAP = loadMap(readJson('../maps/test-01.json'), TYPES).runtime;
  const F = readJson('./fixtures/shots-test-01.json');
  const play = (speedOf) => {
    const s = practice(createState(MAP, 0));
    const out = [];
    for (const [i, [vx, vy]] of F.shots.slice(0, 8).entries()) {
      takeTurn(s, 0);
      if (s.balls[0].state === BALL.UNPLACED) placeBall(s, 0, ...F.place);
      fireShot(s, 0, vx, vy);
      const loop = new FixedLoop(s);
      loop.shotStarted();
      let f = 0;
      while (!isShotDone(s)) { loop.speed = speedOf(i, f++); loop.advance(1 / 60); }
      s.events.length = 0;
      out.push(hashState(s));
    }
    return out;
  };
  const normal = play(() => 1);
  assert.deepEqual(play(() => 3), normal, 'x3 the whole time');
  assert.deepEqual(play((i, f) => (f % 7 < 3 ? 3 : 1)), normal, 'switched on and off mid-shot');
});

run();
