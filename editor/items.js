// Catalog items (what can be placed) and the tool options panel for the selected item.
// Each ready item says which tool runs it: a grid tool ({ grid, cell, modes, maxSize, value })
// or the hole tool.
import { CONFIG } from '../shared/config.js';
import { ZONE_BOOST, ZONE_ARROW_FIRST, ZONE_SUPER_FIRST, DIR_NAMES } from '../shared/map/zones.js';

const T = CONFIG.TILE, Z = CONFIG.ZONE_CELL;
export const TERRAIN_NAMES = Object.keys(CONFIG.TERRAIN).sort((a, b) => CONFIG.TERRAIN[a].id - CONFIG.TERRAIN[b].id);
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗']; // DIRS order: E, SE, S, SW, W, NW, N, NE

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function imgThumb(img, fallback) {
  if (img) { const i = img.cloneNode(); i.alt = ''; return i; }
  return swatch(null, fallback);
}
function swatch(img, color, text) {
  const d = el('div', 'swatch', text);
  d.style.backgroundColor = color || '#999';
  if (img) d.style.backgroundImage = `url("${img.src}")`;
  return d;
}

/** Every catalog item. tool.dir is read when a zone item paints. */
export function buildItems(types, manifest, bundle, tool) {
  const terrainColor = (n) => (manifest.terrain[n] || {}).fallbackColor;
  const zoneImg = (key, dir = 0) => bundle.zones[key] && bundle.zones[key].dirs[dir];
  const tiles = (grid, layer, value, extra = {}) => ({ ready: true, grid, layer, cell: T, modes: ['brush', 'rect', 'fill'], maxSize: 8, value: () => value, ...extra });
  const zone = (value, extra = {}) => ({ ready: true, grid: 'zones', layer: 'zones', cell: Z, modes: ['brush', 'rect'], maxSize: 4, value, ...extra });
  const items = [
    ...TERRAIN_NAMES.map((n, id) => ({
      id: `terrain:${n}`, cat: 'terrain', label: n[0].toUpperCase() + n.slice(1), keywords: ['paint', 'ground'],
      ...tiles('terrain', 'terrain', id), thumb: () => swatch(bundle.terrain[n], terrainColor(n)),
    })),
    { id: 'terrain:eraser', cat: 'terrain', label: 'Eraser', keywords: ['grass', 'clear'], title: 'Paints grass back',
      ...tiles('terrain', 'terrain', 0), thumb: () => swatch(bundle.terrain.grass, terrainColor('grass'), '⌫') },
    { id: 'zone:boost', cat: 'zones', label: 'Boost', keywords: ['speed', 'zone'], ...zone(() => ZONE_BOOST), thumb: () => imgThumb(zoneImg('boost')) },
    { id: 'zone:arrow', cat: 'zones', label: 'Arrow', keywords: ['push', 'zone'], directional: true,
      ...zone(() => ZONE_ARROW_FIRST + tool.dir), thumb: () => imgThumb(zoneImg('arrow', tool.dir)) },
    { id: 'zone:super', cat: 'zones', label: 'Super arrow', keywords: ['push', 'zone', 'strong'], directional: true,
      ...zone(() => ZONE_SUPER_FIRST + tool.dir), thumb: () => imgThumb(zoneImg('superArrow', tool.dir)) },
    { id: 'zone:erase', cat: 'zones', label: 'Clear zone', keywords: ['eraser', 'remove'], ...zone(() => 0), thumb: () => swatch(null, '#e7dfc3', '⌫') },
    { id: 'start:paint', cat: 'start', label: 'Start zone', keywords: ['tee', 'begin'], ...tiles('startZone', 'startZone', 1),
      thumb: () => swatch(bundle.start, '#cfe8b0') },
    { id: 'start:erase', cat: 'start', label: 'Clear start', keywords: ['eraser', 'remove', 'tee'], ...tiles('startZone', 'startZone', 0),
      thumb: () => swatch(null, '#e7dfc3', '⌫') },
    { id: 'hole', cat: 'hole', label: 'Hole', keywords: ['cup', 'flag', 'goal'], ready: true, point: 'hole', layer: 'hole',
      thumb: () => imgThumb(bundle.flag || bundle.hole) },
    { id: 'hole:erase', cat: 'hole', label: 'Remove hole', keywords: ['cup', 'flag', 'delete', 'eraser'], ready: true, point: 'hole', erase: true, layer: 'hole',
      thumb: () => swatch(null, '#e7dfc3', '⌫') },
    { id: 'wall', cat: 'walls', label: 'Draw wall', keywords: ['stone', 'polygon'], ready: true, wall: true, layer: 'walls',
      thumb: () => swatch(bundle.wall, '#999') },
    { id: 'wall:select', cat: 'walls', label: 'Select walls', keywords: ['move', 'edit', 'delete', 'stone'], ready: true, wall: true, layer: 'walls',
      thumb: () => swatch(null, '#dfe8f2', '⬚') },
    { id: 'obstacle:select', cat: 'obstacles', label: 'Select obstacles', keywords: ['move', 'edit', 'delete', 'flip'], ready: true,
      obstacleTool: true, layer: 'obstacles', thumb: () => el('div', 'ring-thumb') },
    ...Object.entries(types.types).map(([name, t]) => ({
      id: `obstacle:${name}`, cat: 'obstacles', label: t.label || name, keywords: [name, 'obstacle'], ready: true,
      obstacleTool: true, type: name, layer: 'obstacles', badge: () => (tool.counts ? tool.counts[name] || 0 : 0),
      thumb: () => imgThumb(bundle.obstacles[name] && bundle.obstacles[name].img, (manifest.obstacles[name] || {}).fallbackColor),
    })),
  ];
  for (const it of items) {
    if (!it.ready) it.tag = it.stage;
    if (it.grid === 'terrain' && it.id !== 'terrain:eraser') it.key = String(TERRAIN_NAMES.indexOf(it.id.slice(8)) + 1);
  }
  return items;
}

/**
 * Right-hand options for the selected item. ctx: { tool, setMode(m), setSize(n), setDir(d), startStats() -> text }.
 */
export function toolOptions(item, ctx) { // ctx also: wallStats() -> text
  const box = el('div');
  if (!item) {
    box.append(el('h3', '', 'Pick something'), el('div', 'hint', 'Choose an item from the catalog, or search for it.'));
    return box;
  }
  box.append(el('h3', '', item.label));
  if (!item.ready) {
    box.append(el('div', 'hint', `Placing this arrives in editor stage ${item.stage}.`));
    return box;
  }
  const { tool } = ctx;
  const hints = [];
  if (item.grid) {
    const seg = el('div', 'seg');
    for (const [mode, label, key] of [['brush', 'Brush', 'B'], ['rect', 'Rectangle', 'R'], ['fill', 'Fill', 'F']]) {
      if (!item.modes.includes(mode)) continue;
      const b = el('button', tool.mode === mode ? 'on' : '', label);
      b.type = 'button';
      b.title = item.directional && key === 'R' ? label : `${label} (${key})`; // R rotates arrows instead
      b.addEventListener('click', () => ctx.setMode(mode));
      seg.append(b);
    }
    box.append(seg);
    if (tool.mode === 'brush') {
      const size = Math.min(tool.size, item.maxSize);
      const unit = item.cell === T ? 'tile' : 'cell';
      const l = el('label', '', `Brush size: ${size} ${unit}${size > 1 ? 's' : ''}`);
      const r = Object.assign(el('input'), { type: 'range', min: 1, max: item.maxSize, value: size });
      r.addEventListener('input', () => ctx.setSize(Number(r.value)));
      l.append(r);
      box.append(l);
      hints.push('<kbd>[</kbd> <kbd>]</kbd> size');
    }
  }
  if (item.directional) {
    const pick = el('div', 'dirs');
    // compass layout: NW N NE / W . E / SW S SE
    for (const d of [5, 6, 7, 4, -1, 0, 3, 2, 1]) {
      if (d < 0) { pick.append(el('span')); continue; }
      const b = el('button', tool.dir === d ? 'on' : '', ARROWS[d]);
      b.type = 'button';
      b.title = DIR_NAMES[d];
      b.addEventListener('click', () => ctx.setDir(d));
      pick.append(b);
    }
    box.append(el('div', 'hint', 'Direction'), pick);
    hints.push('<kbd>R</kbd> rotate (<kbd>Shift</kbd> back)');
  }
  if (item.grid === 'startZone') {
    box.append(el('div', 'stats', ctx.startStats()));
    const l = el('label', 'opt-check');
    const c = Object.assign(el('input'), { type: 'checkbox', checked: !!tool.previewBall });
    c.addEventListener('change', () => ctx.setPreviewBall(c.checked));
    l.append(c, document.createTextNode(' Show a ball for scale'));
    box.append(l);
  }
  if (item.id === 'wall') {
    box.append(el('div', 'hint', 'Click corners on the 8 px grid; hold Shift for 15° angles. Click the first corner or press Enter to close; Backspace removes the last corner, Esc cancels. Concave shapes are split into convex pieces.'));
  }
  if (item.id === 'wall:select') {
    box.append(el('div', 'hint', 'Click a wall to select it (Alt: one piece). Drag inside to move it, drag a corner to reshape it. C makes a copy to drag elsewhere. R mirrors it left to right (Shift+R: upside down). Delete removes it.'));
  }
  if (item.wall) box.append(el('div', 'stats', ctx.wallStats()));
  if (item.obstacleTool) {
    const o = ctx.obstacleInfo(item);
    box.append(el('div', 'stats', o.size ? `${o.size} ${o.stats}` : o.stats));
    const row = el('div', 'opt-checks');
    for (const [key, label] of [['snap', 'Snap to 4 px'], ['flip', 'Place flipped (F)'], ['shapes', 'Show collision shapes (O)']]) {
      const l = el('label', 'opt-check');
      const c = Object.assign(el('input'), { type: 'checkbox', checked: o[key] });
      c.addEventListener('change', () => ctx.setObstacleOption(key, c.checked));
      l.append(c, document.createTextNode(` ${label}`));
      row.append(l);
    }
    box.append(row);
    hints.push(item.type ? 'click: place · drag: move' : 'box-drag: select · <kbd>Shift</kbd> adds');
    hints.push('<kbd>C</kbd> copy · <kbd>Del</kbd> remove · arrows nudge');
  }
  if (item.point === 'hole') {
    box.append(el('div', 'stats', ctx.holeStats()));
    box.append(el('div', 'hint', item.erase ? 'Click a flag to remove it.'
      : `Click to add a hole; drag a hole to move it; Delete removes the last one you touched. A ball may sink in any hole. Circles: where it catches a slow ball (${CONFIG.HOLE_CAPTURE_RADIUS} px) and where it pulls (${CONFIG.HOLE_PULL_RADIUS} px).`));
  }
  if (item.grid === 'terrain') hints.push('<kbd>1</kbd>–<kbd>4</kbd> terrain · <kbd>E</kbd> eraser');
  if (!item.obstacleTool) hints.push('move: <kbd>Space</kbd>-drag, middle or right mouse');
  const h = el('div', 'hint');
  h.innerHTML = hints.join(' · ');
  box.append(h);
  return box;
}
