// The editor's map view: camera (pan, zoom), pointer input and drawing with the game's own
// renderers (shared/render), so the map looks exactly as it will in play. Tools get world
// positions through onTool; panning and zooming are handled here.
import { CONFIG } from '../shared/config.js';
import { GroundChunks } from '../shared/render/terrain.js';
import { drawZones, drawWalls, drawHole, drawFlag, drawObstacle, obstacleBounds, visible } from '../shared/render/world.js';

const T = CONFIG.TILE;
const MIN_ZOOM = 0.08, MAX_ZOOM = 6;

export class EditorView {
  /** handlers: { onTool(phase: 'down' | 'move' | 'up', p), onHover(p | null) }, p = { x, y, tx, ty } in world px / tiles */
  constructor(canvas, stage, handlers) {
    this.canvas = canvas;
    this.stage = stage;
    this.ctx = canvas.getContext('2d');
    this.h = handlers;
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.layers = { terrain: true, zones: true, startZone: true, walls: true, obstacles: true, hole: true };
    this.grid = true;
    this.preview = null;   // { cells, w, cell } | { rect: [x0, y0, x1, y1], cell } | { hole: { x, y } }
    this.showHoleRadii = false;
    this.rt = null;
    this.pointers = new Map();
    this.space = false;
    this.drag = null;      // { kind: 'pan' | 'tool' | 'pinch', ... }
    this.dirty = true;
    this.listen();
    new ResizeObserver(() => this.resize()).observe(stage);
    this.flash = null;     // { x, y, until } a spot the checks jumped to
    const loop = () => { if (this.dirty || this.flash) this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  setMap(doc, rt, bundle) {
    this.doc = doc;
    this.rt = rt;
    this.bundle = bundle;
    this.rebuildGround();
    this.dirty = true;
  }

  /** Ground chunks draw terrain and start zone together; a hidden layer is drawn as empty. */
  rebuildGround() {
    const rt = this.rt;
    const blank = new Uint8Array(rt.tilesW * rt.tilesH);
    const view = Object.create(rt);
    Object.defineProperty(view, 'terrain', { get: () => (this.layers.terrain ? rt.terrain : blank) });
    Object.defineProperty(view, 'startZone', { get: () => (this.layers.startZone ? rt.startZone : blank) });
    this.ground = new GroundChunks(view, this.bundle);
    this.dirty = true;
  }

  /** Redraw the ground under a changed world rect [x0, y0, x1, y1]. */
  invalidate(b) {
    if (b && this.ground) this.ground.invalidate(b[0], b[1], b[2], b[3]);
    this.dirty = true;
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.stage.getBoundingClientRect();
    this.w = r.width; this.h2 = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.dpr = dpr;
    this.dirty = true;
  }

  fit() {
    if (!this.rt) return;
    const z = Math.min(this.w / (this.rt.width + 64), this.h2 / (this.rt.height + 64));
    this.cam = { x: this.rt.width / 2, y: this.rt.height / 2, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)) };
    this.dirty = true;
  }

  /** Centres on world (x, y), close enough to see it, and pulses a ring there for a moment. */
  focus(x, y) {
    this.cam.x = x;
    this.cam.y = y;
    this.cam.zoom = Math.max(this.cam.zoom, 1.5);
    this.flash = { x, y, until: performance.now() + 1800 };
    this.dirty = true;
  }

  drawFlash() {
    const f = this.flash, now = performance.now();
    if (now > f.until) { this.flash = null; this.dirty = true; return; }
    const { ctx } = this, z = this.cam.zoom, t = (now % 600) / 600;
    ctx.strokeStyle = `rgba(255,216,74,${1 - t})`;
    ctx.lineWidth = 3 / z;
    ctx.beginPath(); ctx.arc(f.x, f.y, 14 + t * 26, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffd84a';
    ctx.beginPath(); ctx.arc(f.x, f.y, 12, 0, Math.PI * 2); ctx.stroke();
  }

  toWorld(sx, sy) {
    return [(sx - this.w / 2) / this.cam.zoom + this.cam.x, (sy - this.h2 / 2) / this.cam.zoom + this.cam.y];
  }

  point(e) {
    const r = this.canvas.getBoundingClientRect();
    const [x, y] = this.toWorld(e.clientX - r.left, e.clientY - r.top);
    return { x, y, tx: Math.floor(x / T), ty: Math.floor(y / T), shift: e.shiftKey, alt: e.altKey };
  }

  zoomAt(factor, sx, sy) {
    const [wx, wy] = this.toWorld(sx, sy);
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.cam.zoom * factor));
    this.cam.zoom = z;
    this.cam.x = wx - (sx - this.w / 2) / z;
    this.cam.y = wy - (sy - this.h2 / 2) / z;
    this.dirty = true;
  }

  listen() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const amount = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoomAt(Math.exp(-amount * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e, true));
    c.addEventListener('pointerleave', () => { if (!this.drag) this.h.onHover(null); });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isTyping(e)) { this.space = true; this.stage.classList.add('space'); e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') { this.space = false; this.stage.classList.remove('space'); }
    });
  }

  down(e) {
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) { // second finger: a pinch replaces whatever the first started
      if (this.drag && this.drag.kind === 'tool') this.h.onTool('cancel', this.point(e));
      const [a, b] = [...this.pointers.values()];
      this.drag = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mid: [(a.x + b.x) / 2, (a.y + b.y) / 2] };
      return;
    }
    if (e.button === 1 || e.button === 2 || this.space) {
      this.drag = { kind: 'pan', x: e.clientX, y: e.clientY };
      this.stage.classList.add('panning');
      e.preventDefault();
      return;
    }
    if (e.button === 0) {
      this.drag = { kind: 'tool' };
      this.h.onTool('down', this.point(e));
    }
  }

  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = this.drag;
    if (d && d.kind === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y), mid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      this.cam.x -= (mid[0] - d.mid[0]) / this.cam.zoom;
      this.cam.y -= (mid[1] - d.mid[1]) / this.cam.zoom;
      const r = this.canvas.getBoundingClientRect();
      if (d.dist > 0) this.zoomAt(dist / d.dist, mid[0] - r.left, mid[1] - r.top);
      d.dist = dist; d.mid = mid;
      this.dirty = true;
      return;
    }
    if (d && d.kind === 'pan') {
      this.cam.x -= (e.clientX - d.x) / this.cam.zoom;
      this.cam.y -= (e.clientY - d.y) / this.cam.zoom;
      d.x = e.clientX; d.y = e.clientY;
      this.dirty = true;
      return;
    }
    const p = this.point(e);
    this.h.onHover(p);
    if (d && d.kind === 'tool') this.h.onTool('move', p);
  }

  up(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    const d = this.drag;
    if (d && d.kind === 'tool') this.h.onTool(cancelled ? 'cancel' : 'up', this.point(e));
    if (d && (d.kind !== 'pinch' || this.pointers.size === 0)) this.drag = null;
    this.stage.classList.remove('panning');
  }

  draw() {
    this.dirty = false;
    const { ctx, rt, cam } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0e09';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!rt) return;
    const s = cam.zoom * this.dpr;
    ctx.setTransform(s, 0, 0, s, (this.w / 2 - cam.x * cam.zoom) * this.dpr, (this.h2 / 2 - cam.y * cam.zoom) * this.dpr);
    const [x0, y0] = this.toWorld(0, 0), [x1, y1] = this.toWorld(this.w, this.h2);
    const cull = { x0: x0 - 64, y0: y0 - 64, x1: x1 + 64, y1: y1 + 128 };
    ctx.fillStyle = this.doc.meta.backgroundColor;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    this.ground.draw(ctx, Math.max(0, x0), Math.max(0, y0), Math.min(rt.width, x1), Math.min(rt.height, y1));
    const L = this.layers;
    if (L.zones) drawZones(ctx, rt, this.bundle, cull, null, performance.now() / 1000);
    if (L.walls) drawWalls(ctx, rt, this.bundle, cull);
    if (L.hole) for (const h of rt.holes) drawHole(ctx, h, this.bundle);
    const items = [];
    if (L.obstacles) {
      for (const o of rt.obstacles) {
        const b = obstacleBounds(o, this.bundle);
        if (visible(cull, b[0], b[1], b[2], b[3])) items.push({ y: o.y, draw: () => drawObstacle(ctx, o, this.bundle) });
      }
    }
    if (L.hole) for (const h of rt.holes) items.push({ y: h.y, draw: () => drawFlag(ctx, h, this.bundle) });
    items.sort((a, b) => a.y - b.y).forEach((it) => it.draw());
    if (this.grid && cam.zoom >= 0.35) this.drawGrid(Math.max(0, x0), Math.max(0, y0), Math.min(rt.width, x1), Math.min(rt.height, y1));
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.strokeRect(0, 0, rt.width, rt.height);
    this.drawPreview();
    if (this.overlay) this.overlay(ctx, cam.zoom);
    if (this.flash) this.drawFlash();
  }

  drawGrid(x0, y0, x1, y1) {
    const { ctx } = this;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / T) * T; x <= x1; x += T) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
    for (let y = Math.ceil(y0 / T) * T; y <= y1; y += T) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 1 / this.cam.zoom;
    ctx.stroke();
  }

  /** The hole's capture circle (solid) and pull circle (dashed). */
  drawHoleRadii(h) {
    const { ctx } = this, z = this.cam.zoom;
    ctx.lineWidth = 2 / z;
    ctx.strokeStyle = '#ffd84a';
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(h.x, h.y, CONFIG.HOLE_CAPTURE_RADIUS, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([6 / z, 5 / z]);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(h.x, h.y, CONFIG.HOLE_PULL_RADIUS, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }

  drawPreview() {
    const p = this.preview, { ctx } = this;
    if (this.showHoleRadii) for (const h of this.rt.holes) this.drawHoleRadii(h);
    if (!p) return;
    ctx.lineWidth = 2 / this.cam.zoom;
    ctx.strokeStyle = '#ffd84a';
    ctx.fillStyle = 'rgba(255,216,74,0.22)';
    if (p.rect) {
      const c = p.cell || T;
      const [a, b, cc, d] = p.rect;
      const x = Math.min(a, cc) * c, y = Math.min(b, d) * c;
      const w = (Math.abs(cc - a) + 1) * c, h = (Math.abs(d - b) + 1) * c;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    } else if (p.cells) {
      for (const i of p.cells) ctx.fillRect((i % p.w) * p.cell, Math.floor(i / p.w) * p.cell, p.cell, p.cell);
    } else if (p.hole) {
      this.drawHoleRadii(p.hole);
    }
  }
}

export function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
