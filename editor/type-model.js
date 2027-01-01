// The type designer's data: the obstacle-types file and the asset manifest as loaded, edited in
// place, and the originals to compare against (to flag changed footprints). Edits touch only the
// fields the designer knows, so anything else in either file survives an export. No DOM.
import { formatTypes, formatAssets, sameShapes, typeNameProblem } from './type-format.js';
import { convexProblem } from '../shared/map/geometry.js';

const clone = (v) => JSON.parse(JSON.stringify(v));
export const MAX_PALETTE = 5;
export const DEFAULT_TYPE = { health: 0.1, restitution: 0.7 };

export class TypeModel {
  constructor(typesFile, manifest) {
    this.file = clone(typesFile);
    this.manifest = clone(manifest);
    if (!this.manifest.obstacles) this.manifest.obstacles = {};
    this.original = clone(typesFile);
    this.originalArt = clone(this.manifest.obstacles);
  }

  names() { return Object.keys(this.file.types); }
  type(name) { return this.file.types[name]; }
  art(name) { return this.manifest.obstacles[name] || null; }

  /** Everything the designer edits for one type, for undo snapshots. */
  snapshot(name) {
    return { type: clone(this.file.types[name] || null), art: clone(this.manifest.obstacles[name] || null) };
  }

  restore(name, snap) {
    if (snap.type) this.file.types[name] = clone(snap.type); else delete this.file.types[name];
    if (snap.art) this.manifest.obstacles[name] = clone(snap.art); else delete this.manifest.obstacles[name];
  }

  /** New type at the end of both files. Returns an error message or null. */
  create(name, { label, file, anchor, scale = 0.5, shapes, palette = [], fallbackColor = '#999999' }) {
    const problem = typeNameProblem(name, this.file.types);
    if (problem) return problem;
    this.file.types[name] = { label: label || name, ...DEFAULT_TYPE, shapes: clone(shapes), hitSound: null, smashSound: null };
    const art = {};
    if (file) art.file = file;
    if (anchor) art.anchor = anchor.slice();
    art.scale = scale;
    art.fallbackColor = fallbackColor;
    art.palette = palette.slice(0, MAX_PALETTE);
    this.manifest.obstacles[name] = art;
    return null;
  }

  /** Deletes a type from both files. */
  remove(name) {
    delete this.file.types[name];
    delete this.manifest.obstacles[name];
  }

  /**
   * Moves the ground anchor to `anchor` (image px). The shapes move the other way, so they stay
   * over the same pixels of the sprite; positions are rounded to whole world px.
   */
  moveAnchor(name, anchor, fromAnchor = null, fromShapes = null) {
    const art = this.art(name), t = this.type(name);
    const old = fromAnchor || art.anchor;
    const s = art.scale || 0.5;
    const dx = Math.round((anchor[0] - old[0]) * s), dy = Math.round((anchor[1] - old[1]) * s);
    t.shapes = (fromShapes || t.shapes).map((sh) => sh.map((p) => [p[0] - dx, p[1] - dy]));
    art.anchor = [Math.round(anchor[0]), Math.round(anchor[1])];
  }

  footprintChanged(name) {
    const was = this.original.types[name];
    return !!was && !sameShapes(was.shapes, this.file.types[name].shapes);
  }

  isNew(name) { return !this.original.types[name]; }

  /** Types that differ from the loaded files in any way (new ones included). */
  changedNames() {
    return this.names().filter((n) => this.isNew(n)
      || JSON.stringify(this.original.types[n]) !== JSON.stringify(this.file.types[n])
      || JSON.stringify(this.originalArt[n] ?? null) !== JSON.stringify(this.manifest.obstacles[n] ?? null));
  }

  removedNames() { return Object.keys(this.original.types).filter((n) => !this.file.types[n]); }

  /** Problems that would make the game refuse the exported types file. */
  problems() {
    const out = [];
    for (const name of this.names()) {
      const t = this.file.types[name];
      if (!(typeof t.health === 'number' && t.health >= 0)) out.push(`${name}: health must be 0 or more`);
      if (!(typeof t.restitution === 'number' && t.restitution >= 0)) out.push(`${name}: bounce must be 0 or more`);
      if (!t.shapes.length) out.push(`${name}: needs at least one collision shape`);
      t.shapes.forEach((sh, i) => { const p = convexProblem(sh); if (p) out.push(`${name}: shape ${i + 1} ${p}`); });
    }
    return out;
  }

  exportTypes() { return formatTypes(this.file); }
  exportAssets() { return formatAssets(this.manifest); }

  /** Draft for localStorage: the two edited sections only. */
  toDraft() { return { types: this.file.types, obstacles: this.manifest.obstacles }; }

  applyDraft(d) {
    this.file.types = clone(d.types);
    this.manifest.obstacles = clone(d.obstacles);
  }
}

/** The most used opaque colours of an image (RGBA bytes), as #rrggbb, most common first. */
export function commonColours(rgba, count = 3) {
  const tally = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 200) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (r + g + b < 90) continue; // the dark outline is not a smash colour
    const key = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    tally.set(key, (tally.get(key) || 0) + 1);
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, count).map((e) => e[0]);
}
