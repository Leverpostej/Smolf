// The type designer's canvas: the sprite at its scale, its ground anchor at the world origin, its
// collision shapes on a 4 px grid, and a radius-10 ball for scale. Modes: edit (drag corners,
// drag shapes, double-click an edge to add a corner), draw (click corners; concave outlines are
// split into convex pieces), anchor (drag the ground point) and pick (click the sprite to take
// a colour). Every finished change is reported through env.commit(label, before).
import { CONFIG } from '../shared/config.js';
import { convexProblem, pointInConvex, clockwise } from '../shared/map/geometry.js';
import { decompose } from './decompose.js';

const GRID = 4;
const snap = (v) => Math.round(v / GRID) * GRID;

export class TypeCanvas {
  /** env: { model, name(), image(), pixels(), begin() -> snapshot, commit(label, before), status(text), onPick(hex), onSelect() } */
  constructor(canvas, stage, env) {
    this.canvas = canvas;
    this.stage = stage;
    this.ctx = canvas.getContext('2d');
    this.env = env;
    this.mode = 'edit';
    this.sel = -1;          // selected shape index
    this.points = [];       // outline being drawn
    this.cursor = null;
    this.hoverCorner = null;
    this.ball = [36, -12];
    this.cam = { x: 0, y: -30, zoom: 4 };
    this.drag = null;
    this.dirty = true;
    this.listen();
    new ResizeObserver(() => this.resize()).observe(stage);
    const loop = () => { if (this.dirty) this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  get type() { return this.env.model.type(this.env.name()); }
  get art() { return this.env.model.art(this.env.name()) || {}; }

  setMode(m) { this.mode = m; this.points = []; this.drag = null; this.dirty = true; }

  resize() {
    const r = this.stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    this.w = r.width; this.h = r.height; this.dpr = dpr;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.dirty = true;
  }

  /** Frames the sprite (or the shapes without art) with room for the ball. */
  fit() {
    if (!this.w) this.resize();
    if (!this.w) return;
    const b = this.bounds();
    const z = Math.min(this.w / (b[2] - b[0] + 90), this.h / (b[3] - b[1] + 60));
    this.cam = { x: (b[0] + b[2]) / 2 + 15, y: (b[1] + b[3]) / 2, zoom: Math.max(1, Math.min(12, z)) };
    this.ball = [snap(b[2] + 22), -12];
    this.dirty = true;
  }

  bounds() {
    const img = this.env.image(), art = this.art, s = art.scale || 0.5;
    if (img) {
      const [ax, ay] = art.anchor || [img.width / 2, img.height];
      return [-ax * s, -ay * s, (img.width - ax) * s, (img.height - ay) * s];
    }
    const pts = (this.type ? this.type.shapes : []).flat();
    if (!pts.length) return [-20, -40, 20, 0];
    return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  }

  toWorld(e) {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left - this.w / 2) / this.cam.zoom + this.cam.x, (e.clientY - r.top - this.h / 2) / this.cam.zoom + this.cam.y];
  }

  /** Shape and corner within a few screen px of q, selected shape first. */
  cornerAt(q) {
    const shapes = this.type ? this.type.shapes : [];
    const r = 7 / this.cam.zoom;
    const order = shapes.map((_, i) => i).sort((a, b) => (b === this.sel) - (a === this.sel));
    for (const i of order) {
      const k = shapes[i].findIndex((p) => Math.abs(p[0] - q[0]) <= r && Math.abs(p[1] - q[1]) <= r);
      if (k >= 0) return { i, k };
    }
    return null;
  }

  shapeAt(q) {
    const shapes = this.type ? this.type.shapes : [];
    for (let i = shapes.length - 1; i >= 0; i--) if (!convexProblem(shapes[i]) && pointInConvex(clockwise(shapes[i]), q[0], q[1])) return i;
    return -1;
  }

  listen() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const before = this.toWorld(e);
      this.cam.zoom = Math.max(0.5, Math.min(24, this.cam.zoom * Math.exp(-e.deltaY * 0.0015)));
      const after = this.toWorld(e);
      this.cam.x += before[0] - after[0];
      this.cam.y += before[1] - after[1];
      this.dirty = true;
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.down(e); });
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('dblclick', (e) => this.dbl(e));
  }

  down(e) {
    const q = this.toWorld(e);
    if (e.button === 1 || e.button === 2 || this.space) { this.drag = { kind: 'pan', x: e.clientX, y: e.clientY }; return; }
    if (e.button !== 0 || !this.type) return;
    const env = this.env;
    if (this.mode === 'pick') { this.pick(q); return; }
    if (this.mode === 'draw') { this.addPoint(q); return; }
    if (this.mode === 'anchor') {
      this.drag = { kind: 'anchor', start: q, anchor: this.art.anchor.slice(), shapes: JSON.parse(JSON.stringify(this.type.shapes)), before: env.begin() };
      return;
    }
    const dx = q[0] - this.ball[0], dy = q[1] - this.ball[1];
    if (dx * dx + dy * dy <= CONFIG.BALL_RADIUS * CONFIG.BALL_RADIUS) { this.drag = { kind: 'ball', off: [dx, dy] }; return; }
    const corner = this.cornerAt(q);
    if (corner) {
      this.sel = corner.i;
      this.drag = { kind: 'corner', ...corner, before: env.begin() };
      env.onSelect();
      return;
    }
    const i = this.shapeAt(q);
    this.sel = i;
    env.onSelect();
    if (i >= 0) this.drag = { kind: 'shape', i, start: [snap(q[0]), snap(q[1])], orig: this.type.shapes[i].map((p) => p.slice()), before: env.begin() };
    this.dirty = true;
  }

  move(e) {
    const q = this.toWorld(e);
    this.cursor = q;
    const g = this.drag;
    this.dirty = true;
    if (!g) { this.hoverCorner = this.mode === 'edit' ? this.cornerAt(q) : null; return; }
    if (g.kind === 'pan') {
      this.cam.x -= (e.clientX - g.x) / this.cam.zoom; this.cam.y -= (e.clientY - g.y) / this.cam.zoom;
      g.x = e.clientX; g.y = e.clientY;
      return;
    }
    if (g.kind === 'ball') { this.ball = [q[0] - g.off[0], q[1] - g.off[1]]; return; }
    const shapes = this.type.shapes;
    if (g.kind === 'corner') {
      const trial = shapes[g.i].map((p) => p.slice());
      trial[g.k] = [snap(q[0]), snap(q[1])];
      if (convexProblem(trial)) { g.refused = true; return; }
      shapes[g.i] = trial;
      return;
    }
    if (g.kind === 'shape') {
      const dx = snap(q[0]) - g.start[0], dy = snap(q[1]) - g.start[1];
      shapes[g.i] = g.orig.map((p) => [p[0] + dx, p[1] + dy]);
      return;
    }
    if (g.kind === 'anchor') {
      const s = this.art.scale || 0.5;
      const prev = this.art.anchor.slice();
      const next = [Math.round(g.anchor[0] + (q[0] - g.start[0]) / s), Math.round(g.anchor[1] + (q[1] - g.start[1]) / s)];
      this.env.model.moveAnchor(this.env.name(), next, g.anchor, g.shapes);
      // the sprite stays put on screen; the ground point is what moves
      this.cam.x -= (next[0] - prev[0]) * s;
      this.cam.y -= (next[1] - prev[1]) * s;
      g.start = [g.start[0] - (next[0] - prev[0]) * s, g.start[1] - (next[1] - prev[1]) * s];
    }
  }

  up() {
    const g = this.drag;
    this.drag = null;
    if (!g || g.kind === 'pan' || g.kind === 'ball') return;
    const label = { corner: 'Move corner', shape: 'Move shape', anchor: 'Move anchor' }[g.kind];
    if (JSON.stringify(g.before) !== JSON.stringify(this.env.begin())) this.env.commit(label, g.before);
    if (g.refused) this.env.status('That corner would make the shape concave, so it stops there. Draw concave parts as two shapes.');
  }

  /** Double-click an edge of the selected shape: add a corner there. */
  dbl(e) {
    if (this.mode !== 'edit' || this.sel < 0 || !this.type) return;
    const q = this.toWorld(e), sh = this.type.shapes[this.sel];
    const r = 6 / this.cam.zoom;
    for (let k = 0; k < sh.length; k++) {
      const a = sh[k], b = sh[(k + 1) % sh.length];
      const vx = b[0] - a[0], vy = b[1] - a[1], len2 = vx * vx + vy * vy;
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * vx + (q[1] - a[1]) * vy) / len2));
      const px = a[0] + vx * t, py = a[1] + vy * t;
      if (Math.hypot(q[0] - px, q[1] - py) > r) continue;
      const p = [snap(q[0]), snap(q[1])];
      const trial = [...sh.slice(0, k + 1), p, ...sh.slice(k + 1)];
      if (sh.some((c) => c[0] === p[0] && c[1] === p[1]) || convexProblem(trial)) { this.env.status('A corner there would make the shape concave.'); return; }
      const before = this.env.begin();
      this.type.shapes[this.sel] = trial;
      this.env.commit('Add corner', before);
      return;
    }
  }

  addPoint(q) {
    const p = [snap(q[0]), snap(q[1])];
    const first = this.points[0], r = 6 / this.cam.zoom;
    if (this.points.length >= 3 && Math.abs(p[0] - first[0]) <= r + 2 && Math.abs(p[1] - first[1]) <= r + 2) { this.finish(); return; }
    const last = this.points[this.points.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) this.points.push(p);
    this.dirty = true;
  }

  /** Closes the outline being drawn and adds it (split into convex pieces). */
  finish() {
    if (this.points.length < 3) { this.env.status('A shape needs at least 3 corners.'); return; }
    const res = decompose(this.points);
    if (res.error) { this.env.status(res.error); return; }
    const before = this.env.begin();
    this.type.shapes.push(...res.pieces);
    this.sel = this.type.shapes.length - 1;
    this.points = [];
    this.env.commit(res.pieces.length > 1 ? `Draw shape (${res.pieces.length} pieces)` : 'Draw shape', before);
    this.env.status(res.pieces.length > 1 ? `Concave outline split into ${res.pieces.length} convex shapes.` : 'Shape added.');
  }

  pick(q) {
    const px = this.env.pixels(), art = this.art;
    if (!px || !art.anchor) return;
    const s = art.scale || 0.5;
    const x = Math.floor(q[0] / s + art.anchor[0]), y = Math.floor(q[1] / s + art.anchor[1]);
    if (x < 0 || y < 0 || x >= px.width || y >= px.height) return;
    const i = (y * px.width + x) * 4;
    if (px.data[i + 3] < 128) { this.env.status('That pixel is see-through. Click on the sprite.'); return; }
    this.env.onPick(`#${[0, 1, 2].map((k) => px.data[i + k].toString(16).padStart(2, '0')).join('')}`);
  }

  /** Keys; true if used. */
  key(e) {
    if (this.mode === 'draw') {
      if (e.key === 'Enter') { this.finish(); return true; }
      if (e.key === 'Escape') { this.points = []; this.dirty = true; return true; }
      if (e.key === 'Backspace') { this.points.pop(); this.dirty = true; return true; }
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.type && this.sel >= 0) {
      const sh = this.type.shapes[this.sel], hc = this.hoverCorner;
      const before = this.env.begin();
      if (hc && hc.i === this.sel && sh.length > 3) {
        const trial = sh.filter((_, k) => k !== hc.k);
        if (convexProblem(trial)) return true;
        this.type.shapes[this.sel] = trial;
        this.hoverCorner = null;
        this.env.commit('Remove corner', before);
      } else {
        this.type.shapes.splice(this.sel, 1);
        this.sel = -1;
        this.env.commit('Delete shape', before);
      }
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- drawing
  draw() {
    this.dirty = false;
    const { ctx, cam } = this;
    const z = cam.zoom;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#5f7f10';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.type) return;
    const s = z * this.dpr;
    ctx.setTransform(s, 0, 0, s, (this.w / 2 - cam.x * z) * this.dpr, (this.h / 2 - cam.y * z) * this.dpr);
    const x0 = cam.x - this.w / 2 / z, x1 = cam.x + this.w / 2 / z, y0 = cam.y - this.h / 2 / z, y1 = cam.y + this.h / 2 / z;
    // grid: 4 px fine lines, 16 px stronger
    ctx.lineWidth = 1 / z;
    for (const [step, color] of [[GRID, 'rgba(0,0,0,0.12)'], [16, 'rgba(0,0,0,0.25)']]) {
      if (step * z < 6) continue;
      ctx.beginPath();
      for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    const img = this.env.image(), art = this.art;
    if (img) {
      const sc = art.scale || 0.5, [ax, ay] = art.anchor || [img.width / 2, img.height];
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, -ax * sc, -ay * sc, img.width * sc, img.height * sc);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([3 / z, 3 / z]);
      ctx.strokeRect(-ax * sc, -ay * sc, img.width * sc, img.height * sc);
      ctx.setLineDash([]);
    }
    // shapes
    this.type.shapes.forEach((sh, i) => {
      const on = i === this.sel;
      ctx.beginPath();
      sh.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.fillStyle = on ? 'rgba(80,170,255,0.32)' : 'rgba(255,70,70,0.3)';
      ctx.strokeStyle = convexProblem(sh) ? '#ff00ff' : on ? '#6cc4ff' : '#ff5a5a';
      ctx.lineWidth = 2 / z;
      ctx.fill();
      ctx.stroke();
      if (this.mode === 'edit') for (const p of sh) handle(ctx, p, z, on ? '#6cc4ff' : '#ffb0b0', this.hoverCorner && this.hoverCorner.i === i && sh[this.hoverCorner.k] === p);
    });
    // outline being drawn
    if (this.mode === 'draw' && (this.points.length || this.cursor)) {
      const cur = this.cursor ? [snap(this.cursor[0]), snap(this.cursor[1])] : null;
      const pts = cur ? [...this.points, cur] : this.points;
      ctx.beginPath();
      pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.strokeStyle = '#ffd84a';
      ctx.lineWidth = 2 / z;
      ctx.stroke();
      this.points.forEach((p, k) => handle(ctx, p, z, k === 0 ? '#fff' : '#ffd84a'));
      if (cur) handle(ctx, cur, z, 'rgba(255,255,255,0.6)');
    }
    // ground anchor
    const r = 7 / z;
    ctx.strokeStyle = this.mode === 'anchor' ? '#ffd84a' : '#fff';
    ctx.lineWidth = 2 / z;
    ctx.beginPath();
    ctx.moveTo(-r * 1.6, 0); ctx.lineTo(r * 1.6, 0); ctx.moveTo(0, -r * 1.6); ctx.lineTo(0, r * 1.6);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2); ctx.stroke();
    // a ball for scale
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5 / z;
    ctx.beginPath(); ctx.arc(this.ball[0], this.ball[1], CONFIG.BALL_RADIUS, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
}

function handle(ctx, p, z, color, big = false) {
  const r = (big ? 5 : 3.5) / z;
  ctx.fillStyle = color;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1 / z;
  ctx.fillRect(p[0] - r, p[1] - r, 2 * r, 2 * r);
  ctx.strokeRect(p[0] - r, p[1] - r, 2 * r, 2 * r);
}
