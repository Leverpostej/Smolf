// Sound (SPEC 1.11). The manager hears every drained sim event and plays a sound for it with the
// Web Audio API. Sounds are named in data/assets.json "sounds" (name -> file under basePath);
// any that fail to load simply stay silent, so the game runs with every sound missing.
// Obstacle types may name their own hitSound and smashSound (names from that list); a smash
// without one plays the generic "smash". Nothing in shared/sim ever calls into this file.

import { CONFIG } from '../shared/config.js';

/** Every event the sim emits (SPEC 1.11). tests/audio.test.mjs keeps this in step with the sim. */
export const EVENT_TYPES = [
  'shotFired', 'ballPlaced', 'obstacleHit', 'obstacleSmashed', 'wallHit', 'ballHit', 'waterSplash',
  'holeSink', 'terrainChanged', 'boostTriggered', 'arrowEntered', 'arrowDisabled', 'shotEnded',
  'finalShotGranted', 'mapEnded',
];

const IMPACT_FULL = 900;     // px/s: impacts this fast or faster play at full volume
const BOUNCE_MIN_SPEED = 25; // px/s: softer wall touches make no sound (a ball sliding along a wall)
const SAND_MIN_SPEED = 60;   // px/s: rolling into sand slower than this is silent
const MIN_GAP_S = 0.04;      // the same sound never restarts faster than this (fast-forward, rattles)
const MAX_VOICES = 14;       // sounds playing at once; extra ones are dropped
const WIND_GAP_S = 0.9;      // arrows: one gust at a time (the clip's length), however many arrow cells
const SAND_ID = CONFIG.TERRAIN.sand.id;
const ONSET_LEVEL = 0.03;    // of the clip's peak: where a recording's sound starts
const PRE_ROLL_S = 0.012;    // kept before that onset, so the attack is not clipped
const TARGET_LOUDNESS = 0.13; // every clip is levelled so its loudest 100 ms has this RMS (at most x3 louder)

/**
 * Volume per sound (0..1), after levelling. Made-up sounds sit lower: hiss, whoosh and high
 * tones sound louder to the ear than a thump at the same level. Tune by ear here.
 */
export const SOUND_VOLUME = {
  shoot: 1, bounce: 1, smash: 1, place: 0.8, water: 0.9, hole: 1,
  wind: 0.2, windSuper: 0.3, zap: 0.45, sand: 0.5, ping: 0.25, star: 0.6, platinum: 0.65, noStars: 0.55,
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const SCALE = [1, 9 / 8, 5 / 4]; // results stars: do, re, mi (the clip is do)

/**
 * Where a clip's sound starts (s, the leading silence to skip) and the gain that levels it.
 * channels: Float32Arrays. Recordings often begin with half a second of silence; played as is,
 * every bounce would be late.
 */
export function clipTrim(channels, sampleRate) {
  let peak = 0;
  for (const d of channels) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak <= 0) return { offset: 0, gain: 1 };
  const w = Math.max(1, Math.round(0.1 * sampleRate)); // loudest 100 ms window, first channel
  const d0 = channels[0];
  let acc = 0, loud = 0;
  for (let i = 0; i < d0.length; i++) {
    acc += d0[i] * d0[i];
    if (i >= w) acc -= d0[i - w] * d0[i - w];
    loud = Math.max(loud, acc / Math.min(w, d0.length)); // a full window, even at the start
  }
  loud = Math.sqrt(loud);
  let first = Infinity;
  for (const d of channels) {
    for (let i = 0; i < d.length && i < first; i++) if (Math.abs(d[i]) >= peak * ONSET_LEVEL) { first = i; break; }
  }
  const offset = Math.max(0, first / sampleRate - PRE_ROLL_S);
  return { offset, gain: Math.min(3, TARGET_LOUDNESS / loud, 0.98 / peak) };
}

/**
 * How a shot sounds at a power (0..1 of MAX_LAUNCH_SPEED). The recording is a 100% shot, so softer
 * shots are quieter, a little higher (a lighter tap) and duller (a low-pass filter).
 */
export function shotSound(power) {
  const p = clamp01(power);
  return { volume: 0.18 + 0.82 * Math.pow(p, 0.8), rate: 1.25 - 0.25 * p, cutoff: 900 + 17000 * Math.pow(p, 1.6) };
}

/** How an impact sounds at a speed (px/s): the same idea as shotSound, scaled for bounces. */
export function impactSound(speed) {
  const p = clamp01((speed || 0) / IMPACT_FULL);
  return { volume: 0.12 + 0.88 * Math.pow(p, 0.9), rate: 1.2 - 0.25 * p, cutoff: 1200 + 16000 * Math.pow(p, 1.4) };
}

export class AudioManager {
  /**
   * types: data/obstacle-types.json; manifest: data/assets.json (its "sounds" and basePath);
   * muted: the saved setting. ballSpeed(player) -> px/s, for events that carry no speed.
   */
  constructor(types, { muted = false, manifest = null, ballSpeed = () => 0 } = {}) {
    this.types = (types && types.types) || {};
    this.muted = muted;
    this.ballSpeed = ballSpeed;
    this.handled = 0;         // events seen (debug)
    this.buffers = new Map(); // name -> { buf: AudioBuffer, offset (s), gain }
    this.last = new Map();    // name -> time it last started (s)
    this.voices = 0;
    this.ctx = null;
    const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (Ctx && manifest && manifest.sounds) {
      try { this.ctx = new Ctx(); } catch { this.ctx = null; }
      if (this.ctx) {
        this.load(manifest);
        this.unlockOnGesture();
      }
    }
  }

  load(manifest) {
    const base = manifest.basePath || '';
    for (const [name, file] of Object.entries(manifest.sounds)) {
      fetch(base + file)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then((data) => new Promise((ok, fail) => this.ctx.decodeAudioData(data, ok, fail)))
        .then((buf) => {
          const chans = [];
          for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
          this.buffers.set(name, { buf, ...clipTrim(chans, buf.sampleRate) });
        })
        .catch(() => { /* a missing or undecodable sound stays silent */ });
    }
  }

  /** Browsers start audio suspended until the player touches the page. */
  unlockOnGesture() {
    const resume = () => {
      if (this.ctx.state !== 'suspended') return;
      this.ctx.resume().catch(() => {});
    };
    for (const t of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(t, resume, { capture: true, passive: true });
  }

  setMuted(on) {
    this.muted = !!on;
  }

  /** Called with every drained sim event. */
  handle(ev) {
    const h = HANDLERS[ev.type];
    if (!h) return;
    this.handled++;
    h(this, ev);
  }

  /**
   * Plays a named sound. opts: { volume 0..1, rate (1 = as recorded), cutoff (Hz low-pass),
   * gap (s, the shortest restart for this name), vary (random pitch spread, e.g. 0.06) }.
   */
  play(name, { volume = 1, rate = 1, cutoff = 0, gap = MIN_GAP_S, vary = 0 } = {}) {
    if (this.muted || !name || !this.ctx) return;
    const clip = this.buffers.get(name);
    if (!clip || this.voices >= MAX_VOICES || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < gap) return;
    this.last.set(name, now);
    const src = this.ctx.createBufferSource();
    src.buffer = clip.buf;
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * vary);
    const gain = this.ctx.createGain();
    gain.gain.value = clamp01(volume) * clip.gain;
    let node = src;
    if (cutoff > 0) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = Math.min(cutoff, this.ctx.sampleRate / 2 - 100);
      node.connect(f);
      node = f;
    }
    node.connect(gain);
    gain.connect(this.ctx.destination);
    this.voices++;
    src.onended = () => { this.voices--; };
    src.start(0, clip.offset);
  }

  /** The obstacle type's own sound for key (hitSound | smashSound), else fallback. */
  obstacleSound(ev, key, fallback) {
    const t = this.types[ev.obstacleType];
    const name = (t && t[key] && this.buffers.has(t[key])) ? t[key] : fallback;
    const s = impactSound(ev.speed);
    if (key === 'smashSound') this.play(name, { volume: SOUND_VOLUME.smash * (0.55 + 0.45 * s.volume), rate: 1, vary: 0.07, gap: 0.03 });
    else this.play(name, { ...s, volume: s.volume * SOUND_VOLUME.bounce, vary: 0.05 });
  }

  /** The local player put the ball down in the start zone (a UI moment: the sim only places it at the shot). */
  placed() { this.play('place', { volume: SOUND_VOLUME.place, gap: 0.08 }); }

  /** It is the local player's turn: a subtle ping. */
  turn() { this.play('ping', { volume: SOUND_VOLUME.ping, gap: 0.5 }); }

  /** Results screen: star i (0, 1, 2) pops in. */
  star(i) { this.play('star', { volume: SOUND_VOLUME.star, rate: SCALE[i] || 1, gap: 0 }); }

  /** Results screen: the stars turn platinum. */
  platinum() { this.play('platinum', { volume: SOUND_VOLUME.platinum, gap: 0 }); }

  /** Results screen: no stars at all. */
  noStars() { this.play('noStars', { volume: SOUND_VOLUME.noStars, rate: 0.9, gap: 0 }); }
}

// One handler per event. Empty ones have no sound on purpose.
const HANDLERS = {
  shotFired(a, ev) { const s = shotSound(Math.hypot(ev.vx, ev.vy) / CONFIG.MAX_LAUNCH_SPEED); a.play('shoot', { ...s, volume: s.volume * SOUND_VOLUME.shoot }); },
  ballPlaced() {}, // the sim places the ball at the shot; the sound plays on the tap (placed())
  obstacleHit(a, ev) { a.obstacleSound(ev, 'hitSound', 'bounce'); },
  obstacleSmashed(a, ev) { a.obstacleSound(ev, 'smashSound', 'smash'); },
  wallHit(a, ev) { if (ev.speed >= BOUNCE_MIN_SPEED) a.play('bounce', { ...impactSound(ev.speed), vary: 0.04 }); },
  ballHit(a, ev) { if (ev.speed >= BOUNCE_MIN_SPEED) a.play('bounce', { ...impactSound(ev.speed), volume: impactSound(ev.speed).volume * SOUND_VOLUME.bounce, vary: 0.04 }); }, // the wall bounce
  waterSplash(a) { a.play('water', { volume: SOUND_VOLUME.water }); },
  holeSink(a) { a.play('hole', { volume: SOUND_VOLUME.hole }); },
  terrainChanged(a, ev) {
    if (ev.to !== SAND_ID) return;
    const speed = a.ballSpeed(ev.player);
    if (speed >= SAND_MIN_SPEED) a.play('sand', { volume: SOUND_VOLUME.sand * (0.4 + 0.6 * clamp01(speed / 700)), vary: 0.08, gap: 0.15 });
  },
  boostTriggered(a) { a.play('zap', { volume: SOUND_VOLUME.zap, vary: 0.05, gap: 0.08 }); },
  arrowEntered(a, ev) {
    const sup = ev.kind === 'superArrow';
    a.play('wind', { volume: sup ? SOUND_VOLUME.windSuper : SOUND_VOLUME.wind, rate: sup ? 0.85 : 1, vary: 0.04, gap: WIND_GAP_S });
  },
  arrowDisabled() {},
  shotEnded() {},
  finalShotGranted() {},
  mapEnded() {},
};

export const HANDLED_TYPES = Object.keys(HANDLERS);
