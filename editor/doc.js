// The map being edited: plain data with the grids decoded into typed arrays, plus conversion to
// and from the map file (SPEC 1.13). No DOM, so Node tests use it too. Grids always go through
// the shared RLE; the editor never writes its own format.
import { CONFIG } from '../shared/config.js';
import { encodeRuns, decodeRuns } from '../shared/map/rle.js';
import { FORMAT, FORMAT_VERSION } from '../shared/map/validate.js';
import { buildRuntime, holesOf } from '../shared/map/runtime.js';

export const MIN_TILES = 16;
export const DEFAULTS = { shotLimit: 10, starThresholds: [40, 80, 100], backgroundColor: '#5f7f10' };

/** "Snowy Hills!" -> "snowy-hills" (the map id: lowercase letters, digits and dashes). */
export function slugify(name) {
  const s = String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'untitled';
}

/** Even, clamped to 16..MAX_TILES. */
export function cleanSize(n) {
  const v = Math.round(Number(n) || MIN_TILES);
  const even = v % 2 ? v + 1 : v;
  return Math.max(MIN_TILES, Math.min(CONFIG.MAX_TILES, even));
}

/** A fresh map: all grass, nothing placed yet. */
export function newDoc({ name = 'Untitled', author = '', tilesW = 64, tilesH = 64, backgroundColor = DEFAULTS.backgroundColor } = {}) {
  const w = cleanSize(tilesW), h = cleanSize(tilesH);
  return {
    meta: {
      id: slugify(name), name: String(name), author: String(author), mapVersion: 1, backgroundColor,
      shotLimit: DEFAULTS.shotLimit, starThresholds: DEFAULTS.starThresholds.slice(),
    },
    tilesW: w, tilesH: h,
    terrain: new Uint8Array(w * h),
    startZone: new Uint8Array(w * h),
    zones: new Uint8Array((w / 2) * (h / 2)),
    walls: [],
    obstacles: [],
    holes: [],
  };
}

/** Reads a map file object (any validity: the editor opens broken maps so they can be fixed). */
export function docFromJson(map) {
  if (!map || typeof map !== 'object' || !map.world) throw new Error('That file is not a Smolf map.');
  const w = cleanSize(map.world.tilesW), h = cleanSize(map.world.tilesH);
  const grid = (key, total) => {
    try { return Uint8Array.from(decodeRuns(map[key].runs, total)); } catch { return new Uint8Array(total); }
  };
  return {
    meta: {
      id: typeof map.id === 'string' ? map.id : slugify(map.name),
      name: String(map.name ?? 'Untitled'), author: String(map.author ?? ''),
      mapVersion: Number.isInteger(map.mapVersion) ? map.mapVersion : 1,
      backgroundColor: map.backgroundColor || DEFAULTS.backgroundColor,
      shotLimit: Number.isInteger(map.shotLimit) ? map.shotLimit : DEFAULTS.shotLimit,
      starThresholds: Array.isArray(map.starThresholds) ? map.starThresholds.slice() : DEFAULTS.starThresholds.slice(),
    },
    tilesW: w, tilesH: h,
    terrain: grid('terrain', w * h),
    startZone: grid('startZone', w * h),
    zones: grid('zones', (w / 2) * (h / 2)),
    walls: Array.isArray(map.walls) ? JSON.parse(JSON.stringify(map.walls)) : [],
    obstacles: Array.isArray(map.obstacles) ? JSON.parse(JSON.stringify(map.obstacles)) : [],
    holes: (holesOf(map) || []).filter((h) => h && Number.isInteger(h.x) && Number.isInteger(h.y)).map((h) => ({ x: h.x, y: h.y })),
  };
}

/** The map file object (always the newest format), keys in the same order as the shipped maps. */
export function docToJson(doc) {
  const m = doc.meta;
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    id: m.id,
    name: m.name,
    author: m.author,
    mapVersion: m.mapVersion,
    backgroundColor: m.backgroundColor,
    world: { tilesW: doc.tilesW, tilesH: doc.tilesH },
    shotLimit: m.shotLimit,
    starThresholds: m.starThresholds.slice(),
    terrain: { runs: encodeRuns(doc.terrain) },
    zones: { runs: encodeRuns(doc.zones) },
    startZone: { runs: encodeRuns(doc.startZone) },
    walls: JSON.parse(JSON.stringify(doc.walls)),
    obstacles: JSON.parse(JSON.stringify(doc.obstacles)),
    holes: doc.holes.map((h) => ({ x: h.x, y: h.y })),
  };
}

/**
 * Runtime form for the shared renderers. The grids are the doc's own arrays, so painting shows
 * up without a rebuild; rebuild after walls, obstacles or the hole change.
 */
export function docRuntime(doc, types) {
  const json = docToJson(doc);
  const known = types && types.types ? types.types : types;
  json.obstacles = json.obstacles.filter((o) => known && known[o.type]);
  json.walls = json.walls.filter((w) => Array.isArray(w.points) && w.points.length >= 3);
  const rt = buildRuntime(json, types);
  rt.terrain = doc.terrain;
  rt.startZone = doc.startZone;
  rt.zones = doc.zones;
  rt.holes = doc.holes;
  return rt;
}

/** Fewest smashed obstacles out of `total` that reach `pct` percent, as the sim counts it. */
export function obstaclesFor(pct, total) {
  if (total === 0) return 0;
  for (let s = 0; s <= total; s++) if (Math.floor((100 * s) / total) >= pct) return s;
  return total;
}

/** An undo step that changes one meta field. */
export function metaCommand(doc, key, before, after, onChange) {
  const copy = (v) => (Array.isArray(v) ? v.slice() : v);
  return {
    label: `Change ${key}`,
    undo() { doc.meta[key] = copy(before); onChange(key); },
    redo() { doc.meta[key] = copy(after); onChange(key); },
  };
}
