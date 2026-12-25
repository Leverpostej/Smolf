// Obstacle tools. With a type picked: click empty ground to place one at its ground anchor (and
// keep dragging to move it), click an obstacle to select and drag it. With Select: click or
// box-drag to select (Shift adds). F flips, Delete removes, C (or Ctrl/Cmd+D) duplicates, arrow keys
// nudge, Ctrl/Cmd+A selects all. Optional 4 px snap. Ids go up and are never reused in a session.
import { CONFIG } from '../shared/config.js';
import { obstacleShapes, typeTable } from '../shared/map/runtime.js';
import { pointInConvex } from '../shared/map/geometry.js';
import { drawObstacle } from '../shared/render/world.js';

const SNAP = 4;
const ART_SCALE = 0.5;
const copyObs = (list) => list.map((o) => ({ ...o }));

/** An undo step from one obstacles array to another. */
export function obstaclesCommand(doc, label, before, after, onChange) {
  const b = copyObs(before), a = copyObs(after);
  return {
    label,
    undo() { doc.obstacles = copyObs(b); onChange(); },
    redo() { doc.obstacles = copyObs(a); onChange(); },
  };
}

/** Runtime obstacles (sorted by id, with world shapes) for the renderers and checks. */
export function runtimeObstacles(doc, types) {
  const table = typeTable(types);
  return doc.obstacles.filter((o) => table[o.type]).map((o) => {
    const t = table[o.type];
    return { id: o.id, type: o.type, x: o.x, y: o.y, flipX: !!o.flipX, health: t.health, restitution: t.restitution, shapes: obstacleShapes(o, t) };
  }).sort((a, b) => a.id - b.id);
}

export class ObstacleTool {
  /** env: { doc(), types, bundle, manifest, view, history, status(text), onObstacles(), labelOf(type) } */
  constructor(env) {
    this.env = env;
    this.selected = [];
    this.nextId = 1;
    this.snap = true;
    this.flip = false;      // placement preview flipped
    this.cursor = null;
    this.drag = null;
    this.masks = new Map(); // type -> { w, h, alpha } for pixel-exact clicks
  }

  /** After a map is opened: ids continue above the highest one in it. */
  reset() {
    this.selected = [];
    this.drag = null;
    const ids = this.env.doc().obstacles.map((o) => o.id).filter(Number.isInteger);
    this.nextId = Math.max(1, ...ids.map((i) => i + 1));
  }

  takeId() {
    const ids = this.env.doc().obstacles.map((o) => o.id).filter(Number.isInteger);
    const id = Math.max(this.nextId, ...ids.map((i) => i + 1));
    this.nextId = id + 1;
    return id;
  }

  at(v) { return this.snap ? Math.round(v / SNAP) * SNAP : Math.round(v); }
  byId(id) { return this.env.doc().obstacles.find((o) => o.id === id); }

  // ---------------------------------------------------------------- geometry
  art(type) {
    const { bundle, manifest } = this.env;
    const a = bundle.obstacles && bundle.obstacles[type];
    if (!a || !a.img) return null;
    const m = (manifest.obstacles || {})[type] || {};
    const s = m.scale || ART_SCALE;
    const [ax, ay] = m.anchor || [a.img.width / 2, a.img.height];
    return { img: a.img, s, ax, ay };
  }

  /** World rect [x0, y0, x1, y1] the sprite covers (or the footprint without art). */
  rect(o) {
    const art = this.art(o.type);
    if (art) {
      const left = -art.ax * art.s, right = (art.img.width - art.ax) * art.s;
      const [l, r] = o.flipX ? [-right, -left] : [left, right];
      return [o.x + l, o.y - art.ay * art.s, o.x + r, o.y + (art.img.height - art.ay) * art.s];
    }
    const t = typeTable(this.env.types)[o.type];
    if (!t) return [o.x - 10, o.y - 20, o.x + 10, o.y];
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const sh of obstacleShapes(o, t)) b = [Math.min(b[0], sh.bounds[0]), Math.min(b[1], sh.bounds[1]), Math.max(b[2], sh.bounds[2]), Math.max(b[3], sh.bounds[3])];
    return b;
  }

  mask(type) {
    if (this.masks.has(type)) return this.masks.get(type);
    let m = null;
    const art = this.art(type);
    if (art && typeof document !== 'undefined') {
      try {
        const c = document.createElement('canvas');
        c.width = art.img.width; c.height = art.img.height;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(art.img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        const alpha = new Uint8Array(c.width * c.height);
        for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
        m = { w: c.width, h: c.height, alpha };
      } catch { m = null; }
    }
    this.masks.set(type, m);
    return m;
  }

  /** Does world point p land on obstacle o (its drawn pixels, or its footprint without art)? */
  hits(o, p) {
    const r = this.rect(o);
    if (p.x < r[0] || p.x > r[2] || p.y < r[1] || p.y > r[3]) return false;
    const art = this.art(o.type), m = art && this.mask(o.type);
    if (m) {
      const lx = Math.floor(((p.x - o.x) * (o.flipX ? -1 : 1)) / art.s + art.ax), ly = Math.floor((p.y - o.y) / art.s + art.ay);
      // a little slack so thin parts are still easy to grab
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = lx + dx, y = ly + dy;
        if (x >= 0 && y >= 0 && x < m.w && y < m.h && m.alpha[y * m.w + x] > 40) return true;
      }
      return false;
    }
    const t = typeTable(this.env.types)[o.type];
    return !!t && obstacleShapes(o, t).some((sh) => pointInConvex(sh.points, p.x, p.y));
  }

  /** The obstacle drawn on top at p (lower on screen draws later), or null. */
  hit(p) {
    const list = this.env.doc().obstacles.slice().sort((a, b) => b.y - a.y || b.id - a.id);
    return list.find((o) => this.hits(o, p)) || null;
  }

  // ---------------------------------------------------------------- pointer
  hover(item, p) { this.cursor = p && item.obstacleTool ? p : null; }

  handle(item, phase, p) {
    const { doc, history, onObstacles } = this.env;
    const d = doc();
    if (phase === 'down') {
      const hit = this.hit(p);
      if (hit && p.shift) {
        this.selected = this.selected.includes(hit.id) ? this.selected.filter((i) => i !== hit.id) : [...this.selected, hit.id];
        this.env.view.dirty = true;
        return;
      }
      if (hit) {
        if (!this.selected.includes(hit.id)) this.selected = [hit.id];
        this.startMove(d, p, 'Move obstacle');
        return;
      }
      if (item.type) {
        const before = copyObs(d.obstacles);
        const o = { id: this.takeId(), type: item.type, x: this.at(p.x), y: this.at(p.y), flipX: this.flip };
        d.obstacles.push(o);
        this.selected = [o.id];
        this.startMove(d, p, `Place ${this.env.labelOf(item.type)}`, before);
        onObstacles();
        return;
      }
      if (!p.shift) this.selected = [];
      this.drag = { kind: 'box', a: [p.x, p.y], b: [p.x, p.y], base: this.selected.slice() };
      this.env.view.dirty = true;
      return;
    }
    const g = this.drag;
    if (!g) return;
    if (phase === 'move') {
      if (g.kind === 'box') { g.b = [p.x, p.y]; this.boxSelect(g); return; }
      const dx = p.x - g.start[0], dy = p.y - g.start[1];
      for (const [id, [x, y]] of g.orig) {
        const o = this.byId(id);
        if (o) { o.x = this.at(x + dx); o.y = this.at(y + dy); }
      }
      onObstacles(true);
      return;
    }
    this.drag = null;
    if (g.kind === 'box') { this.env.view.dirty = true; return; }
    if (phase === 'cancel') { d.obstacles = copyObs(g.before); onObstacles(); return; }
    const after = JSON.stringify(d.obstacles);
    if (g.placing || after !== JSON.stringify(g.before)) history.push(obstaclesCommand(d, g.label, g.before, d.obstacles, onObstacles));
    onObstacles();
  }

  startMove(d, p, label, before = null) {
    this.drag = {
      kind: 'move', label, placing: !!before, start: [p.x, p.y],
      before: before || copyObs(d.obstacles),
      orig: new Map(this.selected.map((id) => { const o = this.byId(id); return [id, [o.x, o.y]]; })),
    };
    this.env.view.dirty = true;
  }

  boxSelect(g) {
    const x0 = Math.min(g.a[0], g.b[0]), x1 = Math.max(g.a[0], g.b[0]);
    const y0 = Math.min(g.a[1], g.b[1]), y1 = Math.max(g.a[1], g.b[1]);
    const inside = this.env.doc().obstacles.filter((o) => {
      const r = this.rect(o);
      return r[0] <= x1 && r[2] >= x0 && r[1] <= y1 && r[3] >= y0;
    }).map((o) => o.id);
    this.selected = [...new Set([...g.base, ...inside])];
    this.env.view.dirty = true;
  }

  // ---------------------------------------------------------------- edits on the selection
  change(label, fn) {
    const { doc, history, onObstacles } = this.env;
    const d = doc();
    const before = copyObs(d.obstacles);
    fn(d);
    history.push(obstaclesCommand(d, label, before, d.obstacles, onObstacles));
    onObstacles();
  }

  flipSelected() {
    if (!this.selected.length) {
      this.flip = !this.flip;
      this.env.view.dirty = true;
      return true;
    }
    this.change('Flip obstacle', () => { for (const id of this.selected) { const o = this.byId(id); o.flipX = !o.flipX; } });
    return true;
  }

  deleteSelected() {
    if (!this.selected.length) return false;
    const n = this.selected.length;
    const gone = new Set(this.selected);
    this.change(n > 1 ? `Delete ${n} obstacles` : 'Delete obstacle', (d) => { d.obstacles = d.obstacles.filter((o) => !gone.has(o.id)); });
    this.selected = [];
    return true;
  }

  duplicateSelected() {
    if (!this.selected.length) return false;
    const copies = [];
    this.change(this.selected.length > 1 ? `Duplicate ${this.selected.length} obstacles` : 'Duplicate obstacle', (d) => {
      for (const id of this.selected) {
        const o = this.byId(id);
        const c = { ...o, id: this.takeId(), x: o.x + 16, y: o.y + 16 };
        d.obstacles.push(c);
        copies.push(c.id);
      }
    });
    this.selected = copies;
    this.env.view.dirty = true;
    return true;
  }

  nudge(dx, dy) {
    if (!this.selected.length) return false;
    this.change('Nudge obstacle', () => { for (const id of this.selected) { const o = this.byId(id); o.x += dx; o.y += dy; } });
    return true;
  }

  /** Keys for the obstacle tools (mod: Ctrl or Cmd held); true if used. */
  key(e, mod) {
    const k = e.key.toLowerCase();
    if (mod && k === 'd') return this.duplicateSelected();
    if (mod && k === 'a') { this.selected = this.env.doc().obstacles.map((o) => o.id); this.env.view.dirty = true; return true; }
    if (mod) return false;
    if (k === 'c') return this.duplicateSelected();
    if (k === 'f') return this.flipSelected();
    if (k === 'delete' || k === 'backspace') return this.deleteSelected();
    if (k === 'escape' && this.selected.length) { this.selected = []; this.env.view.dirty = true; return true; }
    const step = (this.snap ? SNAP : 1) * (e.shiftKey ? 4 : 1);
    const dirs = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (dirs[k]) return this.nudge(...dirs[k]);
    return false;
  }

  // ---------------------------------------------------------------- drawing
  drawOverlay(ctx, zoom, item, showShapes, rt) {
    const lw = 1.5 / zoom;
    if (showShapes) {
      ctx.fillStyle = 'rgba(255,70,70,0.28)';
      ctx.strokeStyle = 'rgba(255,90,90,0.95)';
      ctx.lineWidth = lw;
      for (const o of rt.obstacles) for (const sh of o.shapes) polyPath(ctx, sh.points, true);
    }
    for (const id of this.selected) {
      const o = this.byId(id);
      if (!o) continue;
      const r = this.rect(o);
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.strokeStyle = '#6cc4ff';
      ctx.lineWidth = 2 / zoom;
      ctx.strokeRect(r[0] - 2 / zoom, r[1] - 2 / zoom, r[2] - r[0] + 4 / zoom, r[3] - r[1] + 4 / zoom);
      ctx.setLineDash([]);
      ctx.fillStyle = '#6cc4ff';
      ctx.beginPath(); ctx.arc(o.x, o.y, 3 / zoom, 0, Math.PI * 2); ctx.fill();
    }
    const g = this.drag;
    if (g && g.kind === 'box') {
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.strokeStyle = '#fff';
      ctx.fillStyle = 'rgba(108,196,255,0.15)';
      ctx.lineWidth = lw;
      const x = Math.min(g.a[0], g.b[0]), y = Math.min(g.a[1], g.b[1]);
      ctx.fillRect(x, y, Math.abs(g.b[0] - g.a[0]), Math.abs(g.b[1] - g.a[1]));
      ctx.strokeRect(x, y, Math.abs(g.b[0] - g.a[0]), Math.abs(g.b[1] - g.a[1]));
      ctx.setLineDash([]);
    }
    const c = this.cursor;
    if (!c) return;
    if (item && item.type && !g && !this.hit(c)) {
      const t = typeTable(this.env.types)[item.type];
      const ghost = { id: 0, type: item.type, x: this.at(c.x), y: this.at(c.y), flipX: this.flip };
      ghost.shapes = t ? obstacleShapes(ghost, t) : [];
      ctx.save();
      ctx.globalAlpha = 0.6;
      drawObstacle(ctx, ghost, this.env.bundle);
      ctx.restore();
      if (showShapes) {
        ctx.strokeStyle = 'rgba(255,90,90,0.95)';
        ctx.lineWidth = lw;
        for (const sh of ghost.shapes) polyPath(ctx, sh.points, false);
      }
    }
    if (showShapes) { // a ball for scale
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = lw;
      ctx.setLineDash([3 / zoom, 3 / zoom]);
      ctx.beginPath(); ctx.arc(c.x, c.y, CONFIG.BALL_RADIUS, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function polyPath(ctx, pts, fill) {
  ctx.beginPath();
  pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
  ctx.closePath();
  if (fill) ctx.fill();
  ctx.stroke();
}
