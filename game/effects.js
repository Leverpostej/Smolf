// Visual effects driven by sim events (SPEC 1.11): hit flash and dust, smash burst + pop +
// shake, combo counter, water splash, and small rings for sinks, ball hits, boosts and arrows
// switching off. Rendering code, so Math.random is fine here. Particles come from a fixed pool.
import { CONFIG } from '../shared/config.js';

const MAX_PARTICLES = 400;
const MAX_STREAKS = 160;      // wind streaks and sparks (short moving lines)
const SPARK_COLORS = ['#ffffff', '#fff6a0', '#ffd23a', '#ffb020'];
const FLOAT_S = 0.9;          // "x2" text over a combo smash
const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLASH_S = 0.1;
const POP_S = 0.16;
const SHAKE_S = 0.25;
const RIPPLE_S = 0.9;
const SPLASH_COLORS = ['#ffffff', '#cfe9ff', '#7fb6ff', '#3375c5'];

export class Effects {
  /** assets: the manifest; map: the runtime map (for zone cell positions). */
  constructor(assets, map = null) {
    this.assets = assets;
    this.map = map;
    this.shotSmashes = 0;      // obstacles smashed by the running shot
    this.combo = null;         // set at a shot's end when it smashed 2 or more: { count }
    this.floats = [];          // { x, y, start, text }
    this.time = 0;
    this.flashes = new Map();   // obstacle id -> { until, strength }
    this.pops = [];             // { id, start }
    this.ripples = [];          // { x, y, start, delay, dur, color, r0, r1, width }
    this.shake = { until: 0, amp: 0 };
    this.streaks = [];          // { x, y, vx, vy, life, max, len, width, color, drag }
    this.pool = [];
    for (let i = 0; i < MAX_PARTICLES; i++) this.pool.push({ live: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff' });
  }

  palette(type) {
    const o = this.assets.obstacles && this.assets.obstacles[type];
    return (o && o.palette && o.palette.length && o.palette) || [(o && o.fallbackColor) || '#ccc', '#fff'];
  }

  handle(ev) {
    switch (ev.type) {
      case 'shotFired':
        this.shotSmashes = 0;
        break;
      case 'obstacleHit': {
        const strength = Math.max(0.08, Math.min(0.9, ev.speed / 500)); // soft taps barely register
        this.flashes.set(ev.id, { until: this.time + FLASH_S, strength });
        if (ev.speed > 120) this.burst(ev.x, ev.y - 6, this.palette(ev.obstacleType), ev.speed * 0.2, 3 + Math.floor(ev.speed / 150));
        break;
      }
      case 'obstacleSmashed': {
        this.pops.push({ id: ev.id, start: this.time });
        this.burst(ev.x, ev.y, this.palette(ev.obstacleType), ev.speed);
        this.ring(ev.x, ev.y - 6, { color: '#fff6d8', r0: 6, r1: 34, dur: 0.35, width: 3 });
        const amp = Math.min(9, 2 + ev.speed / 120);
        if (!REDUCED_MOTION && (amp > this.shake.amp || this.time > this.shake.until)) this.shake = { until: this.time + SHAKE_S, amp };
        this.shotSmashes++;
        if (this.shotSmashes >= 2) this.floats.push({ x: ev.x, y: ev.y - 30, start: this.time, text: `x${this.shotSmashes}` });
        break;
      }
      case 'shotEnded':
        if (this.shotSmashes >= 2) this.combo = { count: this.shotSmashes };
        this.shotSmashes = 0;
        break;
      case 'waterSplash':
        this.splash(ev.x, ev.y);
        break;
      case 'holeSink':
        this.ring(ev.x, ev.y, { color: '#ffd84a', r0: 8, r1: 40, dur: 0.6, width: 3 });
        this.ring(ev.x, ev.y, { color: '#ffffff', r0: 4, r1: 26, dur: 0.5, width: 2, delay: 0.12 });
        this.burst(ev.x, ev.y, ['#ffd84a', '#fff6c0', '#ffffff'], 60, 18);
        break;
      case 'ballHit':
        this.burst(ev.x, ev.y, ['#ffffff', '#e6e6e6'], ev.speed * 0.3, 4 + Math.floor(ev.speed / 120));
        break;
      case 'wallHit':
        if (ev.speed > 250) this.burst(ev.x, ev.y, ['#d8d2c0', '#a8a294'], ev.speed * 0.15, 3);
        break;
      case 'boostTriggered': {
        const [x, y] = this.cellCenter(ev.cell);
        this.ring(x, y, { color: '#ffd84a', r0: 10, r1: 30, dur: 0.4, width: 3, flat: false });
        this.sparks(x, y, 22);
        break;
      }
      case 'arrowDisabled': {
        const [x, y] = this.cellCenter(ev.cell);
        this.ring(x, y, { color: '#9a9a9a', r0: 18, r1: 6, dur: 0.45, width: 3, flat: false });
        this.burst(x, y, ['#bdbdbd', '#8a8a8a'], 20, 8);
        break;
      }
      default:
        break;
    }
  }

  /** The combo of the shot that just ended ({ count }), once; null if none. */
  takeCombo() {
    const c = this.combo;
    this.combo = null;
    return c;
  }

  cellCenter(cell) {
    const Z = CONFIG.ZONE_CELL, w = this.map ? this.map.zonesW : 1;
    return [(cell % w) * Z + Z / 2, Math.floor(cell / w) * Z + Z / 2];
  }

  /** An expanding (or shrinking) ring; flat rings are squashed like the water ripples. */
  ring(x, y, { color, r0, r1, dur, width = 2, delay = 0, flat = true }) {
    this.ripples.push({ x, y, start: this.time, delay, dur, color, r0, r1, width, flat });
  }

  burst(x, y, colors, speed, count = 0) {
    const n = count || Math.min(44, 16 + Math.floor(speed / 25));
    for (let i = 0; i < n; i++) {
      const p = this.pool.find((q) => !q.live);
      if (!p) return; // pool exhausted: hard cap
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * (120 + speed * 0.25);
      p.live = true;
      p.x = x + (Math.random() - 0.5) * 10;
      p.y = y - 4 + (Math.random() - 0.5) * 8;
      p.vx = Math.cos(a) * v;
      p.vy = Math.sin(a) * v;
      p.max = p.life = 0.45 + Math.random() * 0.45;
      p.size = 2 + Math.random() * 2.5;
      p.color = colors[i % colors.length];
      p.gravity = 0;
    }
  }

  /** Dust grains from (x, y): velocity(k) gives each its [vx, vy]; they settle back down. */
  dust(x, y, n, velocity, colors) {
    for (let k = 0; k < n; k++) {
      const p = this.pool.find((q) => !q.live);
      if (!p) return;
      const [vx, vy] = velocity(k);
      Object.assign(p, { live: true, x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 4, vx, vy,
        gravity: 140, size: 2.5 + Math.random() * 2.5, color: colors[k % colors.length] });
      p.max = p.life = 0.45 + Math.random() * 0.4;
    }
  }

  /** A short moving line: a wind streak or a spark. Its tail trails behind it by len. */
  streak(x, y, vx, vy, { len = 8, life = 0.4, width = 1.5, color = '#fff', drag = 0 } = {}) {
    if (this.streaks.length >= MAX_STREAKS) return;
    this.streaks.push({ x, y, vx, vy, life, max: life, len, width, color, drag });
  }

  /** Boost: bright sparks flying out in every direction, fast and short-lived. */
  sparks(x, y, n) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, v = 160 + Math.random() * 260;
      this.streak(x + Math.cos(a) * 6, y + Math.sin(a) * 6, Math.cos(a) * v, Math.sin(a) * v, {
        len: 5 + Math.random() * 7, life: 0.18 + Math.random() * 0.22, width: 2,
        color: SPARK_COLORS[k % SPARK_COLORS.length], drag: 5 });
    }
  }

  /** Water splash: droplets thrown up and out (they fall back), plus two ripple rings. */
  splash(x, y) {
    for (let i = 0; i < 26; i++) {
      const p = this.pool.find((q) => !q.live);
      if (!p) break;
      const a = Math.random() * Math.PI * 2;
      const v = 30 + Math.random() * 90;
      p.live = true;
      p.x = x + Math.cos(a) * 4;
      p.y = y + Math.sin(a) * 3;
      p.vx = Math.cos(a) * v;
      p.vy = Math.sin(a) * v * 0.6 - (60 + Math.random() * 90); // up, then gravity pulls it back
      p.gravity = 320;
      p.max = p.life = 0.45 + Math.random() * 0.35;
      p.size = 2 + Math.random() * 2;
      p.color = SPLASH_COLORS[i % SPLASH_COLORS.length];
    }
    this.ring(x, y, { color: '#e8f4ff', r0: 6, r1: 28, dur: RIPPLE_S });
    this.ring(x, y, { color: '#e8f4ff', r0: 6, r1: 28, dur: RIPPLE_S, delay: 0.22 });
  }

  update(seconds) {
    this.time += seconds;
    const drag = Math.exp(-4 * seconds);
    for (const p of this.pool) {
      if (!p.live) continue;
      p.life -= seconds;
      if (p.life <= 0) { p.live = false; continue; }
      p.x += p.vx * seconds;
      p.y += p.vy * seconds;
      if (p.gravity) p.vy += p.gravity * seconds;
      p.vx *= drag;
      p.vy *= drag;
    }
    for (const s of this.streaks) {
      s.life -= seconds;
      s.x += s.vx * seconds;
      s.y += s.vy * seconds;
      if (s.drag) { const k = Math.exp(-s.drag * seconds); s.vx *= k; s.vy *= k; }
    }
    this.streaks = this.streaks.filter((s) => s.life > 0);
    for (const [id, f] of this.flashes) if (this.time > f.until) this.flashes.delete(id);
    this.pops = this.pops.filter((p) => this.time - p.start < POP_S);
    this.ripples = this.ripples.filter((r) => this.time - r.start < r.dur + r.delay);
    this.floats = this.floats.filter((f) => this.time - f.start < FLOAT_S);
  }

  /** White-flash strength 0..1 for an obstacle right now. */
  flash(id) {
    const f = this.flashes.get(id);
    if (!f) return 0;
    return f.strength * Math.max(0, (f.until - this.time) / FLASH_S);
  }

  /** Smash pops in progress: [{ id, t }] with t going 0 -> 1. */
  activePops() {
    return this.pops.map((p) => ({ id: p.id, t: (this.time - p.start) / POP_S }));
  }

  /** Screen-space camera offset in px. */
  shakeOffset() {
    if (this.time >= this.shake.until) return [0, 0];
    const k = (this.shake.until - this.time) / SHAKE_S;
    const a = this.shake.amp * k;
    return [(Math.random() * 2 - 1) * a, (Math.random() * 2 - 1) * a];
  }

  drawParticles(ctx) {
    for (const r of this.ripples) {
      const t = (this.time - r.start - r.delay) / r.dur;
      if (t < 0) continue;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - t) * (1 - t));
      ctx.globalAlpha = 0.85 * (1 - t);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, rad, r.flat ? rad * 0.64 : rad, 0, 0, Math.PI * 2); // flat: seen from above at an angle
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.font = '900 16px system-ui, sans-serif';
    for (const f of this.floats) {
      const t = (this.time - f.start) / FLOAT_S;
      const y = f.y - 22 * t;
      ctx.globalAlpha = Math.min(1, 2.5 * (1 - t));
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2b2a1f';
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = '#ffd84a';
      ctx.fillText(f.text, f.x, y);
    }
    ctx.lineCap = 'round';
    for (const s of this.streaks) {
      const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy) || 1;
      const t = s.life / s.max;
      ctx.globalAlpha = Math.min(1, t * 2) * (s.alpha || 1);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - (s.vx / sp) * s.len, s.y - (s.vy / sp) * s.len);
      ctx.stroke();
    }
    for (const p of this.pool) {
      if (!p.live) continue;
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.5);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  liveParticles() {
    return this.pool.reduce((n, p) => n + (p.live ? 1 : 0), 0);
  }
}
