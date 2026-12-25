// Side panels: layers (show/hide and lock), the map's properties, and the live checks from the
// shared validator.
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export const LAYERS = [
  ['terrain', 'Terrain'], ['zones', 'Zones'], ['startZone', 'Start zone'],
  ['walls', 'Walls'], ['obstacles', 'Obstacles'], ['hole', 'Hole'],
];

/** state: { visible: {}, locked: {}, active }, onChange() after a toggle. */
export function renderLayers(root, state, onChange) {
  root.replaceChildren(...LAYERS.map(([id, label]) => {
    const li = el('li', id === state.active ? 'active' : '');
    const eye = el('button', state.visible[id] ? '' : 'off', '👁');
    eye.type = 'button';
    eye.title = state.visible[id] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`;
    eye.addEventListener('click', () => { state.visible[id] = !state.visible[id]; onChange(id, 'visible'); });
    const lock = el('button', state.locked[id] ? '' : 'off', '🔒');
    lock.type = 'button';
    lock.title = state.locked[id] ? `Unlock ${label.toLowerCase()}` : `Lock ${label.toLowerCase()} (no edits)`;
    lock.addEventListener('click', () => { state.locked[id] = !state.locked[id]; onChange(id, 'locked'); });
    li.append(eye, el('span', 'name', label), lock);
    return li;
  }));
}

/** The map's settings, read-only until map settings arrive in stage E2. */
export function renderProps(root, doc, counts) {
  const m = doc.meta;
  const dl = el('dl');
  const row = (k, v) => dl.append(el('dt', '', k), el('dd', '', v));
  row('Name', m.name);
  row('Id', m.id);
  row('Author', m.author || '—');
  row('Size', `${doc.tilesW} × ${doc.tilesH} tiles`);
  row('Shots', String(m.shotLimit));
  row('Stars at', m.starThresholds.map((t) => `${t}%`).join(' / '));
  row('Terrain', counts);
  root.replaceChildren(dl);
}

/** result: { errors, warnings } from validateMap. onJump(at) centres the view on a problem's location. */
export function renderChecks(root, result, onJump = null) {
  const items = [
    ...result.errors.map((e) => ['error', e]),
    ...result.warnings.map((w) => ['warning', w]),
  ];
  if (!items.length) {
    root.replaceChildren(el('div', 'check ok', 'No problems. The game can load this map.'));
    return;
  }
  root.replaceChildren(...items.map(([kind, m]) => {
    const d = el('div', `check ${kind}`);
    d.append(el('b', '', kind === 'error' ? '✖' : '!'), el('span', 'msg', m.message));
    if (m.at && onJump) {
      const j = el('button', 'jump-btn', 'Jump');
      j.type = 'button';
      j.title = 'Show this spot on the map';
      j.addEventListener('click', () => onJump(m.at));
      d.append(j);
    }
    return d;
  }));
}

/** "grass 80% · water 12% · …" */
export function terrainSummary(terrain, names) {
  const n = new Array(names.length).fill(0);
  for (let i = 0; i < terrain.length; i++) n[terrain[i]]++;
  return names.map((name, id) => [name, Math.round((100 * n[id]) / terrain.length)])
    .filter(([, p]) => p > 0).map(([name, p]) => `${name} ${p}%`).join(' · ');
}
