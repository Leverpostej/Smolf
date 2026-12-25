// Saved progress (Stage 4): best stars, gold and fewest shots per map id and map version,
// in localStorage under the prefix smashgolf.v1. A worse result never overwrites a better
// one. Every storage call is wrapped, so private browsing or a full disk cannot crash the game.

export const PREFIX = 'smashgolf.v1.';
const MAP_PREFIX = `${PREFIX}map.`;
const SETTINGS_KEY = `${PREFIX}settings`;
const EXPORT_FORMAT = 'smashgolf-save';

/** Merges two records for the same map version: each field keeps its best value. */
export function mergeRecord(a, b) {
  if (!a) return { ...b };
  if (!b) return { ...a };
  return {
    stars: Math.max(a.stars, b.stars),
    gold: a.gold || b.gold,
    bestShots: Math.min(a.bestShots, b.bestShots),
    plays: (a.plays || 0) + (b.plays || 0),
  };
}

function validRecord(r) {
  return r && Number.isInteger(r.stars) && r.stars >= 0 && r.stars <= 3
    && typeof r.gold === 'boolean' && Number.isInteger(r.bestShots) && r.bestShots >= 0;
}

/** storage: anything with getItem, setItem, removeItem, key(i) and length (localStorage). */
export function createSave(storage) {
  const safe = (fn, fallback) => {
    try { return fn(); } catch { return fallback; }
  };
  const read = (key) => safe(() => {
    const raw = storage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  }, null);
  const write = (key, value) => safe(() => { storage.setItem(key, JSON.stringify(value)); return true; }, false);
  const keys = () => safe(() => {
    const out = [];
    for (let i = 0; i < storage.length; i++) out.push(storage.key(i));
    return out.filter((k) => k && k.startsWith(PREFIX));
  }, []);

  /** Entry for a map: { versions: { [mapVersion]: record } }, or one version's record. */
  function get(mapId, mapVersion) {
    const entry = read(MAP_PREFIX + mapId);
    if (!entry || typeof entry.versions !== 'object') return null;
    if (mapVersion === undefined) return entry;
    return entry.versions[String(mapVersion)] || null;
  }

  /**
   * Records a finished map (a getResult() object). Returns { record, improved, saved }:
   * the stored best record, whether anything got better, and whether storage worked.
   */
  function record(mapId, mapVersion, result) {
    const entry = get(mapId) || { versions: {} };
    const before = entry.versions[String(mapVersion)] || null;
    const incoming = { stars: result.stars, gold: !!result.gold, bestShots: result.shotsUsed, plays: 1 };
    const after = mergeRecord(before, incoming);
    const improved = !before || after.stars > before.stars || (after.gold && !before.gold)
      || after.bestShots < before.bestShots;
    entry.versions[String(mapVersion)] = after;
    const saved = write(MAP_PREFIX + mapId, entry);
    return { record: after, improved, saved };
  }

  /** All saved data as a JSON string. */
  function exportAll() {
    const maps = {};
    for (const k of keys()) {
      if (!k.startsWith(MAP_PREFIX)) continue;
      const entry = read(k);
      if (entry) maps[k.slice(MAP_PREFIX.length)] = entry;
    }
    const { netId, ...settings } = read(SETTINGS_KEY) || {}; // the online id belongs to this device
    return JSON.stringify({ format: EXPORT_FORMAT, version: 1, maps, settings }, null, 2);
  }

  /**
   * Merges an export into storage (never downgrading anything already saved).
   * Returns the number of map versions imported. Throws Error with a readable message on bad input.
   */
  function importAll(json) {
    let data;
    try { data = typeof json === 'string' ? JSON.parse(json) : json; } catch { throw new Error('That file is not valid JSON.'); }
    if (!data || data.format !== EXPORT_FORMAT || typeof data.maps !== 'object') {
      throw new Error('That file is not a Smolf save export.');
    }
    if (data.version > 1) throw new Error('That save was made by a newer version of Smolf.');
    let count = 0;
    for (const mapId of Object.keys(data.maps).sort()) {
      const versions = data.maps[mapId] && data.maps[mapId].versions;
      if (!versions || typeof versions !== 'object') continue;
      const entry = get(mapId) || { versions: {} };
      for (const v of Object.keys(versions).sort()) {
        if (!validRecord(versions[v])) continue;
        entry.versions[v] = mergeRecord(entry.versions[v] || null, versions[v]);
        count++;
      }
      if (!write(MAP_PREFIX + mapId, entry)) throw new Error('Could not write to storage (private browsing?).');
    }
    if (data.settings && typeof data.settings === 'object') {
      const { netId, ...incoming } = data.settings;
      write(SETTINGS_KEY, { ...getSettings(), ...incoming });
    }
    return count;
  }

  function getSettings() {
    const s = read(SETTINGS_KEY);
    return s && typeof s === 'object' ? s : {};
  }

  function setSetting(name, value) {
    return write(SETTINGS_KEY, { ...getSettings(), [name]: value });
  }

  /** Erases every saved map record and setting. Returns whether storage allowed it. */
  function resetAll() {
    return safe(() => { for (const k of keys()) storage.removeItem(k); return true; }, false);
  }

  return { get, record, exportAll, importAll, getSettings, setSetting, resetAll };
}

/** The game's save, backed by localStorage when the browser allows it. */
export const save = createSave((() => {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
})() || {
  getItem: () => null, setItem: () => { throw new Error('no storage'); }, removeItem: () => {}, key: () => null, length: 0,
});
