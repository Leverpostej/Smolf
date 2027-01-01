// Stage 7: the audio stub hears every sim event (SPEC 1.11), and fast-forward never changes results.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test, run } from './harness.mjs';
import { readJson, TYPES, practice, takeTurn } from './helpers.mjs';
import { EVENT_TYPES, HANDLED_TYPES, AudioManager, shotSound, impactSound, clipTrim } from '../game/audio.js';
import { CONFIG } from '../shared/config.js';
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

/** A manager whose play() records calls instead of making sound. */
function recorder(opts = {}) {
  const a = new AudioManager(TYPES, opts);
  const calls = [];
  a.play = (name, o = {}) => calls.push({ name, ...o });
  return { a, calls };
}

test('softer shots are quieter, lighter and duller; 100% plays the recording as it is', () => {
  const full = shotSound(1), half = shotSound(0.5), tap = shotSound(0.05);
  assert.equal(full.volume, 1);
  assert.equal(full.rate, 1);
  assert.ok(tap.volume < half.volume && half.volume < full.volume);
  assert.ok(tap.rate > half.rate && half.rate > full.rate);
  assert.ok(tap.cutoff < half.cutoff && half.cutoff < full.cutoff);
  const { a, calls } = recorder();
  a.handle({ type: 'shotFired', player: 0, vx: CONFIG.MAX_LAUNCH_SPEED * 0.3, vy: 0 });
  assert.equal(calls[0].name, 'shoot');
  assert.equal(calls[0].volume, shotSound(0.3).volume);
});

test('bounces scale with impact speed, and a gentle slide along a wall is silent', () => {
  assert.ok(impactSound(100).volume < impactSound(600).volume);
  const { a, calls } = recorder();
  a.handle({ type: 'wallHit', x: 0, y: 0, speed: 5 });
  assert.equal(calls.length, 0);
  a.handle({ type: 'wallHit', x: 0, y: 0, speed: 400 });
  assert.equal(calls[0].name, 'bounce');
});

test('a smash plays the type\'s own sound when it has one, else the generic smash', () => {
  const { a, calls } = recorder();
  a.handle({ type: 'obstacleSmashed', obstacleType: 'gnome', speed: 300 });
  assert.equal(calls[0].name, 'smash');
  a.types = { ...a.types, gnome: { ...a.types.gnome, smashSound: 'gnome-pop' } };
  a.buffers.set('gnome-pop', {});
  a.handle({ type: 'obstacleSmashed', obstacleType: 'gnome', speed: 300 });
  assert.equal(calls[1].name, 'gnome-pop');
  a.buffers.delete('gnome-pop'); // named but not loaded (missing file): fall back
  a.handle({ type: 'obstacleSmashed', obstacleType: 'gnome', speed: 300 });
  assert.equal(calls[2].name, 'smash');
});

test('sand sounds only when rolling into sand fast enough; arrows and boosts have their own', () => {
  let speed = 400;
  const { a, calls } = recorder({ ballSpeed: () => speed });
  a.handle({ type: 'terrainChanged', player: 0, from: CONFIG.TERRAIN.grass.id, to: CONFIG.TERRAIN.ice.id });
  assert.equal(calls.length, 0);
  a.handle({ type: 'terrainChanged', player: 0, from: CONFIG.TERRAIN.grass.id, to: CONFIG.TERRAIN.sand.id });
  assert.equal(calls[0].name, 'sand');
  speed = 10;
  a.handle({ type: 'terrainChanged', player: 0, from: CONFIG.TERRAIN.grass.id, to: CONFIG.TERRAIN.sand.id });
  assert.equal(calls.length, 1, 'too slow to kick up sand');
  a.handle({ type: 'boostTriggered', player: 0, cell: 3 });
  a.handle({ type: 'arrowEntered', player: 0, cell: 4, kind: 'arrow' });
  a.handle({ type: 'arrowEntered', player: 0, cell: 5, kind: 'superArrow' });
  assert.deepEqual(calls.slice(1).map((c) => c.name), ['zap', 'wind', 'wind']);
  assert.ok(calls[3].volume > calls[2].volume && calls[3].rate < calls[2].rate, 'a super arrow is a bigger, deeper gust');
});

test('the manifest names a sound for every sound the game plays, and every file exists', () => {
  const manifest = readJson('../data/assets.json');
  for (const name of ['shoot', 'bounce', 'place', 'water', 'hole', 'smash', 'wind', 'zap', 'sand', 'star', 'platinum', 'ping', 'noStars']) {
    const file = manifest.sounds[name];
    assert.ok(file, `sounds.${name}`);
    assert.ok(readFileSync(new URL(`../${manifest.basePath}${file}`, import.meta.url)).length > 1000, file);
  }
});

test('a clip\'s leading silence is skipped and its level evened out', () => {
  const rate = 1000;
  const d = new Float32Array(1000);
  for (let i = 500; i < 600; i++) d[i] = i % 2 ? 0.2 : -0.2; // silence for 0.5 s, then the sound
  const t = clipTrim([d], rate);
  assert.ok(Math.abs(t.offset - (0.5 - 0.012)) < 1e-9, `offset ${t.offset}`);
  assert.ok(Math.abs(t.gain * 0.2 - 0.13) < 1e-6, `levelled by loudness: gain ${t.gain}`);
  const quiet = new Float32Array(1000).map((_, i) => (i % 2 ? 0.01 : -0.01));
  assert.equal(clipTrim([quiet], rate).gain, 3, 'quiet clips get louder, at most x3');
  const spiky = new Float32Array(1000); spiky[10] = 0.9; spiky[11] = -0.9; // one loud click, little else
  assert.ok(clipTrim([spiky], rate).gain * 0.9 <= 0.98 + 1e-9, 'never pushed past clipping');
  assert.deepEqual(clipTrim([new Float32Array(10)], rate), { offset: 0, gain: 1 }, 'an all-silent clip is left alone');
  const early = new Float32Array(1000).map((_, i) => (i < 100 ? (i % 2 ? 0.2 : -0.2) : 0)); // sound from sample 0
  assert.ok(Math.abs(clipTrim([early], rate).gain * 0.2 - 0.13) < 1e-6, 'a clip that starts at once is measured the same');
});

test('a ball hitting the other ball sounds like the wall bounce; stars climb do, re, mi', () => {
  const { a, calls } = recorder();
  a.handle({ type: 'wallHit', x: 0, y: 0, speed: 400 });
  a.handle({ type: 'ballHit', x: 0, y: 0, speed: 400 });
  assert.deepEqual(calls.map((c) => [c.name, c.rate, c.volume]), [['bounce', impactSound(400).rate, calls[0].volume], ['bounce', impactSound(400).rate, calls[0].volume]]);
  calls.length = 0;
  a.star(0); a.star(1); a.star(2);
  assert.deepEqual(calls.map((c) => c.rate), [1, 9 / 8, 5 / 4]);
});

run();
