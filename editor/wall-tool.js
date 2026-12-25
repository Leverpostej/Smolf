// Wall tools. Draw: click corners (8 px grid; hold Shift for 15 degree angles), close on the
// first corner or with Enter; the outline is split into convex pieces at once. Select: click a
// wall to pick its drawing (Alt: one piece), drag inside to move it, drag a corner handle to
// reshape it (refused if a piece would turn concave), C copies it, R mirrors it (Shift+R upside down), Delete removes it. One undo
// step each.
import { decompose, wallGroup } from './decompose.js';
import { convexProblem, clockwise, pointInConvex } from '../shared/map/geometry.js';

const GRID = 8;
const snap = (v) => Math.round(v / GRID) * GRID;
const copyWalls = (walls) => walls.map((w) => ({ points: w.points.map((p) => [p[0], p[1]]) }));

/** An undo step from one walls array to another (walls are small, so snapshots are fine). */
export function wallsCommand(doc, label, before, after, onChange) {
  const b = copyWalls(before), a = copyWalls(after);
  return {
    label,
    undo() { doc.walls = copyWalls(b); onChange(); },
    redo() { doc.walls = copyWalls(a); onChange(); },
  };
}

/** Where a click lands: the 8 px grid, or with Shift a 15 degree ray from the last corner. */
export function snapPoint(p, last, shift) {
  if (shift && last) {
    const dx = p.x - last[0], dy = p.y - last[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    const step = Math.PI / 12;
    const a = Math.round(Math.atan2(dy, dx) / step) * step; // UI code: trig is fine outside the sim
    return [Math.round(last[0] + Math.cos(a) * len), Math.round(last[1] + Math.sin(a) * len)];
  }
  return [snap(p.x), snap(p.y)];
}

export class WallTool {
  /** env: { doc(), view, history, status(text), onWalls() } */
  constructor(env) {
    this.env = env;
    this.points = [];     // corners of the outline being drawn
    this.cursor = null;
    this.selected = [];   // wall indices
    this.drag = null;
  }

  get drawing() { return this.points.length > 0; }

  reset() { this.points = []; this.cursor = null; this.selected = []; this.drag = null; }

  hover(item, p) {
    if (item.id !== 'wall' || !p) { this.cursor = null; return; }
    this.cursor = snapPoint(p, this.points[this.points.length - 1], p.shift);
  }

  handle(item, phase, p) {
    return item.id === 'wall' ? this.draw(phase, p) : this.select(phase, p);
  }

  // ---------------------------------------------------------------- drawing
  draw(phase, p) {
    if (phase !== 'down') return;
    const pt = snapPoint(p, this.points[this.points.length - 1], p.shift);
    const first = this.points[0];
    const near = 10 / this.env.view.cam.zoom;
    if (this.points.length >= 3 && Math.abs(pt[0] - first[0]) <= near && Math.abs(pt[1] - first[1]) <= near) {
      this.finish();
      return;
    }
    const last = this.points[this.points.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) this.points.push(pt);
    this.env.view.dirty = true;
  }

  /** Closes the outline: splits it and adds the pieces as one undo step. */
  finish() {
    const { doc, history, status, onWalls } = this.env;
    if (this.points.length < 3) { status('A wall needs at least 3 corners.'); return; }
    const res = decompose(this.points);
    if (res.error) { status(res.error); return; }
    const d = doc();
    const before = copyWalls(d.walls);
    d.walls.push(...res.pieces.map((points) => ({ points })));
    const n = res.pieces.length;
    history.push(wallsCommand(d, n > 1 ? `Draw wall (${n} pieces)` : 'Draw wall', before, d.walls, onWalls));
    this.points = [];
    onWalls();
    status(n > 1 ? `Wall split into ${n} convex pieces.` : 'Wall added.');
  }

  // ---------------------------------------------------------------- selecting and editing
  hitWall(p) {
    const walls = this.env.doc().walls;
    for (let i = walls.length - 1; i >= 0; i--) {
      if (pointInConvex(clockwise(walls[i].points), p.x, p.y)) return i;
    }
    return -1;
  }

  hitCorner(p) {
    const walls = this.env.doc().walls;
    const r = 9 / this.env.view.cam.zoom;
    for (const i of this.selected) {
      for (const q of walls[i].points) if (Math.abs(q[0] - p.x) <= r && Math.abs(q[1] - p.y) <= r) return [q[0], q[1]];
    }
    return null;
  }

  select(phase, p) {
    const { doc, view, history, status, onWalls } = this.env;
    const d = doc();
    if (phase === 'down') {
      const corner = this.hitCorner(p);
      if (corner) { this.drag = { corner, before: copyWalls(d.walls), at: corner }; return; }
      const i = this.hitWall(p);
      if (i < 0) { this.selected = []; view.dirty = true; return; }
      this.selected = p.alt ? [i] : wallGroup(d.walls, i);
      this.drag = { move: [snap(p.x), snap(p.y)], before: copyWalls(d.walls), delta: [0, 0] };
      view.dirty = true;
      return;
    }
    const g = this.drag;
    if (!g) return;
    if (phase === 'move') {
      if (g.corner) this.moveCorner(d, g, [snap(p.x), snap(p.y)]);
      else {
        const delta = [snap(p.x) - g.move[0], snap(p.y) - g.move[1]];
        if (delta[0] === g.delta[0] && delta[1] === g.delta[1]) return;
        for (const i of this.selected) {
          d.walls[i].points = g.before[i].points.map((q) => [q[0] + delta[0], q[1] + delta[1]]);
        }
        g.delta = delta;
        onWalls();
      }
      return;
    }
    this.drag = null;
    if (phase === 'cancel') { d.walls = copyWalls(g.before); onWalls(); return; }
    const moved = JSON.stringify(g.before) !== JSON.stringify(copyWalls(d.walls));
    if (moved) history.push(wallsCommand(d, g.corner ? 'Move wall corner' : 'Move wall', g.before, d.walls, onWalls));
    if (g.refused) status('That corner move would make a piece concave, so it stops there.');
  }

  /** Moves every corner at g.at (pieces of one drawing share corners) unless a piece turns concave. */
  moveCorner(d, g, to) {
    if (to[0] === g.at[0] && to[1] === g.at[1]) return;
    const trial = copyWalls(d.walls);
    const touched = [];
    trial.forEach((w, i) => w.points.forEach((q) => {
      if (q[0] === g.at[0] && q[1] === g.at[1] && this.selected.includes(i)) { q[0] = to[0]; q[1] = to[1]; touched.push(i); }
    }));
    if (touched.some((i) => convexProblem(trial[i].points))) { g.refused = true; return; }
    d.walls = trial;
    g.at = to;
    this.env.onWalls();
  }

  deleteSelected() {
    const { doc, history, onWalls, status } = this.env;
    if (!this.selected.length) return false;
    const d = doc();
    const before = copyWalls(d.walls);
    const n = this.selected.length;
    d.walls = d.walls.filter((_, i) => !this.selected.includes(i));
    this.selected = [];
    history.push(wallsCommand(d, n > 1 ? `Delete wall (${n} pieces)` : 'Delete wall', before, d.walls, onWalls));
    onWalls();
    status('Wall deleted.');
    return true;
  }

  /** Copies the selection 16 px down and right; the copy becomes the selection, ready to drag. */
  copySelected() {
    const { doc, history, onWalls, status } = this.env;
    if (!this.selected.length) return false;
    const d = doc();
    const before = copyWalls(d.walls);
    const start = d.walls.length;
    for (const i of this.selected) d.walls.push({ points: d.walls[i].points.map((q) => [q[0] + 2 * GRID, q[1] + 2 * GRID]) });
    const n = this.selected.length;
    this.selected = Array.from({ length: n }, (_, k) => start + k);
    history.push(wallsCommand(d, n > 1 ? `Copy wall (${n} pieces)` : 'Copy wall', before, d.walls, onWalls));
    onWalls();
    status('Copied. Drag the copy where you want it.');
    return true;
  }

  /**
   * Mirrors the selection in place: left to right, or top to bottom (vertical). It stays in its
   * own bounding box, corners stay whole numbers, and mirrored convex pieces stay convex.
   */
  mirrorSelected(vertical = false) {
    const { doc, history, onWalls } = this.env;
    if (!this.selected.length) return false;
    const d = doc();
    const before = copyWalls(d.walls);
    const k = vertical ? 1 : 0;
    let lo = Infinity, hi = -Infinity;
    for (const i of this.selected) for (const q of d.walls[i].points) { lo = Math.min(lo, q[k]); hi = Math.max(hi, q[k]); }
    for (const i of this.selected) {
      // reversed, so the winding direction stays as it was
      d.walls[i].points = d.walls[i].points.map((q) => (vertical ? [q[0], lo + hi - q[1]] : [lo + hi - q[0], q[1]])).reverse();
    }
    history.push(wallsCommand(d, vertical ? 'Flip wall' : 'Mirror wall', before, d.walls, onWalls));
    onWalls();
    return true;
  }

  /** Keys while a wall tool is active; true if used. */
  key(item, e) {
    if (item.id === 'wall') {
      if (e.key === 'Enter' && this.drawing) { this.finish(); return true; }
      if (e.key === 'Escape' && this.drawing) { this.points = []; this.env.view.dirty = true; return true; }
      if (e.key === 'Backspace' && this.drawing) { this.points.pop(); this.env.view.dirty = true; return true; }
      return false;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected.length) return this.deleteSelected();
    if (e.key.toLowerCase() === 'c' && this.selected.length) return this.copySelected();
    if (e.key.toLowerCase() === 'r' && this.selected.length) return this.mirrorSelected(e.shiftKey);
    if (e.key === 'Escape' && this.selected.length) { this.selected = []; this.env.view.dirty = true; return true; }
    return false;
  }

  /** Overlay: the outline being drawn, the selection and its corner handles. */
  drawOverlay(ctx, zoom, item) {
    const d = this.env.doc();
    const lw = 2 / zoom;
    if (item && item.id === 'wall') {
      const pts = this.cursor ? [...this.points, this.cursor] : this.points;
      if (pts.length) {
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
        if (pts.length >= 3) { ctx.fillStyle = 'rgba(255,216,74,0.18)'; ctx.fill(); }
        ctx.strokeStyle = '#ffd84a';
        ctx.lineWidth = lw;
        ctx.stroke();
        for (const [k, q] of this.points.entries()) handle(ctx, q, zoom, k === 0 ? '#fff' : '#ffd84a');
      }
      if (this.cursor) handle(ctx, this.cursor, zoom, 'rgba(255,255,255,0.6)');
    }
    if (item && item.id === 'wall:select') {
      for (const i of this.selected) {
        const w = d.walls[i];
        if (!w) continue;
        ctx.beginPath();
        w.points.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
        ctx.closePath();
        ctx.fillStyle = 'rgba(80,170,255,0.25)';
        ctx.fill();
        ctx.strokeStyle = '#6cc4ff';
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      for (const i of this.selected) if (d.walls[i]) for (const q of d.walls[i].points) handle(ctx, q, zoom, '#6cc4ff');
    }
  }
}

function handle(ctx, q, zoom, color) {
  const r = 4 / zoom;
  ctx.fillStyle = color;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1 / zoom;
  ctx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r);
  ctx.strokeRect(q[0] - r, q[1] - r, 2 * r, 2 * r);
}
