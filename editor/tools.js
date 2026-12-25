// Runs the selected item on the map: grid tools (terrain, zones, start zone) paint through a
// GridEdit so a stroke is one undo step; the hole tool adds, drags and removes holes (flags).
import { CONFIG } from '../shared/config.js';
import { GridEdit } from './history.js';
import { brushTiles, paintLine, fillRect, floodFill, tileBounds } from './terrain-tool.js';

const T = CONFIG.TILE;

/** Dimensions of a doc grid: [width, height, cell px]. */
export function gridDims(doc, grid) {
  return grid === 'zones' ? [doc.tilesW / 2, doc.tilesH / 2, CONFIG.ZONE_CELL] : [doc.tilesW, doc.tilesH, T];
}

const GRAB = CONFIG.HOLE_RADIUS + 6; // px from a hole's centre that still grabs it

/** An undo step from one list of holes to another. */
export function holesCommand(doc, label, before, after, onChange) {
  const copy = (list) => list.map((h) => ({ x: h.x, y: h.y }));
  const b = copy(before), a = copy(after);
  return {
    label,
    undo() { doc.holes = copy(b); onChange(); },
    redo() { doc.holes = copy(a); onChange(); },
  };
}

/** Index of the hole nearest (x, y) within grabbing distance, or -1. */
export function holeAt(holes, x, y) {
  let best = -1, bestD = GRAB * GRAB;
  holes.forEach((h, i) => {
    const d = (h.x - x) ** 2 + (h.y - y) ** 2;
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

export class ToolRunner {
  /**
   * env: { doc(), tool, view, history, layers, status(text), onGrid(grid, indices), onHole() }
   */
  constructor(env) {
    this.env = env;
    this.stroke = null;
    this.selectedHole = -1; // the hole last placed or dragged (Delete removes it)
  }

  get busy() { return !!this.stroke; }

  /** Hover preview: the brush footprint, or the hole's circles at the cursor. */
  hover(p) {
    const { tool, view } = this.env;
    const doc = this.env.doc();
    const item = tool.item;
    if (this.stroke) return;
    view.preview = null;
    if (!p || !item || !item.ready) return;
    if (item.grid && tool.mode === 'brush') {
      const [w, h, cell] = gridDims(doc, item.grid);
      view.preview = { cells: brushTiles(w, h, Math.floor(p.x / cell), Math.floor(p.y / cell), Math.min(tool.size, item.maxSize)), w, cell };
    } else if (item.point === 'hole' && !item.erase && holeAt(doc.holes, p.x, p.y) < 0) {
      view.preview = { hole: { x: Math.round(p.x), y: Math.round(p.y) } };
    }
  }

  handle(phase, p) {
    const { tool, view, layers, status } = this.env;
    const doc = this.env.doc();
    const item = tool.item;
    if (phase === 'down') {
      if (!item) return status('Pick something from the catalog first.');
      if (!item.ready) return status(`${item.label}: placing this arrives in editor stage ${item.stage}.`);
      if (layers.locked[item.layer]) return status(`The ${item.layer === 'startZone' ? 'start zone' : item.layer} layer is locked.`);
      if (item.point === 'hole') return this.holeDown(doc, item, p);
      return this.gridDown(doc, item, p);
    }
    if (!this.stroke) return;
    if (this.stroke.hole) return this.holeMove(doc, phase, p);
    const s = this.stroke;
    const at = [Math.floor(p.x / s.cell), Math.floor(p.y / s.cell)];
    if (phase === 'move') {
      if (s.a) view.preview = { rect: [s.a[0], s.a[1], at[0], at[1]], cell: s.cell };
      else {
        this.changed(item.grid, paintLine(s.edit, s.w, s.h, s.last, at, Math.min(tool.size, item.maxSize), s.value));
        s.last = at;
      }
      view.dirty = true;
      return;
    }
    if (phase === 'up' && s.a) this.changed(item.grid, fillRect(s.edit, s.w, s.h, s.a, at, s.value));
    if (phase === 'cancel') { const c = s.edit.command(); if (c) c.undo(); } else this.commit(s.edit);
    this.stroke = null;
    view.preview = null;
    view.dirty = true;
  }

  gridDown(doc, item, p) {
    const { tool, view } = this.env;
    const [w, h, cell] = gridDims(doc, item.grid);
    const at = [Math.floor(p.x / cell), Math.floor(p.y / cell)];
    const value = item.value();
    const edit = new GridEdit(doc[item.grid], item.label, (indices) => this.changed(item.grid, indices));
    const base = { edit, w, h, cell, value };
    if (tool.mode === 'fill' && item.modes.includes('fill')) {
      this.changed(item.grid, floodFill(edit, w, h, at[0], at[1], value));
      this.commit(edit);
    } else if (tool.mode === 'rect') {
      this.stroke = { ...base, a: at };
      view.preview = { rect: [at[0], at[1], at[0], at[1]], cell };
    } else {
      this.stroke = { ...base, last: at };
      this.changed(item.grid, paintLine(edit, w, h, null, at, Math.min(tool.size, item.maxSize), value));
      view.preview = null;
    }
    view.dirty = true;
  }

  /** Hole tool: click a hole to drag it, empty ground to add one. Remove hole: click one to remove it. */
  holeDown(doc, item, p) {
    const { status } = this.env;
    const k = holeAt(doc.holes, p.x, p.y);
    if (item.erase) {
      if (k < 0) { status('Click a flag to remove it.'); return; }
      this.removeHole(doc, k);
      return;
    }
    const before = doc.holes.map((h) => ({ ...h }));
    if (k >= 0) {
      this.stroke = { hole: true, index: k, before, label: 'Move hole' };
    } else {
      if (doc.holes.length >= CONFIG.MAX_HOLES) { status(`A map can have at most ${CONFIG.MAX_HOLES} holes.`); return; }
      doc.holes.push({ x: 0, y: 0 });
      this.stroke = { hole: true, index: doc.holes.length - 1, before, label: 'Place hole', placing: true };
    }
    this.selectedHole = this.stroke.index;
    this.holeMove(doc, 'move', p);
  }

  holeMove(doc, phase, p) {
    const { view, history } = this.env;
    const s = this.stroke;
    if (phase === 'cancel') { doc.holes = s.before; this.env.onHole(); this.stroke = null; return; }
    const x = Math.max(0, Math.min(doc.tilesW * T - 1, Math.round(p.x)));
    const y = Math.max(0, Math.min(doc.tilesH * T - 1, Math.round(p.y)));
    doc.holes[s.index] = { x, y };
    view.preview = null;
    this.env.onHole();
    if (phase === 'up') {
      this.stroke = null;
      const moved = JSON.stringify(s.before) !== JSON.stringify(doc.holes);
      if (s.placing || moved) history.push(holesCommand(doc, s.label, s.before, doc.holes, () => this.env.onHole()));
    }
  }

  /** Removes hole k as one undo step. */
  removeHole(doc, k) {
    const before = doc.holes.map((h) => ({ ...h }));
    doc.holes = doc.holes.filter((_, i) => i !== k);
    this.selectedHole = -1;
    this.env.history.push(holesCommand(doc, 'Remove hole', before, doc.holes, () => this.env.onHole()));
    this.env.onHole();
    this.env.status(doc.holes.length ? `Hole removed. ${doc.holes.length} left.` : 'Hole removed. The map needs at least one.');
  }

  changed(grid, indices) {
    if (!indices || !indices.length) return;
    this.env.onGrid(grid, indices);
  }

  commit(edit) {
    const cmd = edit.command();
    if (cmd) this.env.history.push(cmd);
  }
}

/** World-px bounds of changed cells of a grid, for redrawing. */
export function cellBounds(doc, grid, indices) {
  const [w, , cell] = gridDims(doc, grid);
  return tileBounds(indices, w, cell);
}
