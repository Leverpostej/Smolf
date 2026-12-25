// Smolf obstacle type designer (editor/types.html): pick or create a type, set its ground anchor,
// draw or trace its convex collision shapes over the sprite with a ball for scale, edit health,
// bounce, scale and smash colours, then download obstacle-types.json and assets.json. Edits are
// undoable and autosaved as a draft in this browser.
import { loadAssets } from '../shared/render/assets.js';
import { traceShapes } from '../shared/map/trace.js';
import { History } from './history.js';
import { TypeModel, commonColours } from './type-model.js';
import { TypeCanvas } from './type-canvas.js';
import { renderPanel, newTypeDialog } from './type-panel.js';
import { isTyping } from './view.js';

export const TYPES_DRAFT_KEY = 'smashgolf-editor.types-draft';
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url}`); return r.json(); };

const [typesFile, manifest] = await Promise.all([getJson('../data/obstacle-types.json'), getJson('../data/assets.json')]);
const bundle = await loadAssets(manifest, { root: '../' });
const model = new TypeModel(typesFile, manifest);
const localImages = new Map(); // type name -> Image picked from disk (new types)
const pixelCache = new Map();
let current = null;
let query = '';

const history = new History({ onChange: () => { refresh(); saveDraft(); } });

function image(name = current) {
  if (localImages.has(name)) return localImages.get(name);
  const a = bundle.obstacles[name];
  return a && a.img ? a.img : null;
}

/** RGBA pixels of the current sprite (for colour picking and tracing). */
function pixels(name = current) {
  const img = image(name);
  if (!img) return null;
  const key = `${name}|${img.src || ''}`;
  if (!pixelCache.has(key)) {
    const c = el('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    pixelCache.set(key, g.getImageData(0, 0, c.width, c.height));
  }
  return pixelCache.get(key);
}

// ------------------------------------------------------------------ undo
/** One undo step for a change to type `name` made by fn(). */
function edit(label, fn, name = current) {
  const before = model.snapshot(name);
  fn();
  commit(label, before, name);
}

function commit(label, before, name = current) {
  const after = model.snapshot(name);
  if (JSON.stringify(after) === JSON.stringify(before)) { refresh(); return; }
  history.push({
    label: `${label} (${name})`,
    undo() { model.restore(name, before); show(name, false); },
    redo() { model.restore(name, after); show(name, false); },
  });
}

// ------------------------------------------------------------------ canvas and panels
const canvas = new TypeCanvas($('#type-view'), $('#type-stage'), {
  model,
  name: () => current,
  image: () => image(),
  pixels: () => pixels(),
  begin: () => model.snapshot(current),
  commit: (label, before) => commit(label, before),
  status,
  onPick: (hex) => {
    const art = model.art(current);
    if ((art.palette || []).includes(hex)) { status(`${hex} is already in the palette.`); return; }
    if ((art.palette || []).length >= 5) { status('The palette is full (5 colours). Click a swatch to remove one.'); return; }
    edit('Add colour', () => { (art.palette = art.palette || []).push(hex); });
    status(`Added ${hex}.`);
  },
  onSelect: () => refresh(),
});

const MODE_HINTS = {
  edit: 'Drag a corner or a shape · double-click an edge to add a corner · Del removes the hovered corner, or the selected shape · drag the white ball to compare sizes',
  draw: 'Click corners on the 4 px grid · click the first corner or Enter to close · Backspace undoes a corner · Esc cancels',
  anchor: 'Drag the cross to the point where the object touches the ground; the shapes stay over the sprite',
  pick: 'Click the sprite to add that colour to the smash particles (up to 5)',
};

function setMode(m) {
  canvas.setMode(m);
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('.mode-hint').textContent = MODE_HINTS[m];
}

function status(text) {
  const s = $('#status');
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(status.t);
  status.t = setTimeout(() => s.classList.remove('show'), 2600);
}

/** Switches to type `name`. */
function show(name, fit = true) {
  const changedType = name !== current;
  current = name;
  const img = image(name), art = model.art(name);
  if (img && art && !art.anchor) art.anchor = [Math.round(img.width / 2), img.height];
  if (changedType) canvas.sel = -1;
  if (fit && changedType) canvas.fit();
  canvas.dirty = true;
  refresh();
}

function refresh() {
  renderList();
  renderPanel($('#type-side .body'), {
    model, name: current, image: image(), sel: canvas.sel,
    edit: (label, fn) => edit(label, fn),
    selectShape: (i) => { canvas.sel = i; canvas.dirty = true; refresh(); },
    deleteShape: () => canvas.key({ key: 'Delete' }),
    trace,
    revert: () => edit('Revert to file', () => model.restore(current, { type: model.original.types[current], art: model.originalArt[current] || null })),
    remove: () => {
      const gone = current;
      edit('Delete type', () => model.remove(gone), gone);
      show(model.names()[0]);
    },
    status,
  });
  canvas.dirty = true;
  $('[data-act=undo]').disabled = !history.canUndo;
  $('[data-act=redo]').disabled = !history.canRedo;
  const changed = model.changedNames().length + model.removedNames().length;
  $('#changes').textContent = changed ? `${changed} type${changed === 1 ? '' : 's'} changed · download both files to keep them` : 'No changes';
}

function renderList() {
  const fold = (s) => String(s).toLowerCase();
  const changed = new Set(model.changedNames());
  const items = model.names().filter((n) => !query || fold(`${n} ${model.type(n).label}`).includes(fold(query))).map((n) => {
    const li = el('li');
    const b = el('button', n === current ? 'on' : '');
    b.type = 'button';
    const mini = el('span', 'mini');
    const img = image(n);
    if (img) { const i = img.cloneNode(); i.alt = ''; mini.append(i); } else {
      const d = el('span', 'dot'); d.style.background = (model.art(n) || {}).fallbackColor || '#999'; mini.append(d);
    }
    b.append(mini, el('span', 'nm', model.type(n).label || n));
    if (model.isNew(n)) b.append(el('span', 'mark new', 'NEW'));
    else if (model.footprintChanged(n)) b.append(el('span', 'mark foot', 'footprint'));
    else if (changed.has(n)) b.append(el('span', 'mark edited', '●'));
    b.addEventListener('click', () => show(n));
    li.append(b);
    return li;
  });
  $('#type-list ul').replaceChildren(...items);
  const on = $('#type-list button.on');
  if (on && renderList.scroll) { on.scrollIntoView({ block: 'nearest' }); renderList.scroll = false; }
}

// ------------------------------------------------------------------ tracing, new types
function trace() {
  const px = pixels(), art = model.art(current);
  if (!px || !art) { status('Auto-trace needs a sprite.'); return; }
  let r;
  try {
    r = traceShapes({ width: px.width, height: px.height, alpha: (x, y) => px.data[(y * px.width + x) * 4 + 3] },
      { anchor: art.anchor, scale: art.scale || 0.5 });
  } catch (e) { status(e.message); return; }
  edit('Auto-trace', () => { model.type(current).shapes = r.shapes; });
  canvas.sel = -1;
  status(`Traced ${r.shapes.length} shape${r.shapes.length === 1 ? '' : 's'}; they fill ${Math.round(r.fill * 100)}% of the drawn pixels' outline.`);
}

async function loadLocal(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

async function tryLoad(path) {
  const img = new Image();
  img.src = `../assets/${path}`;
  try { await img.decode(); return img; } catch { return null; }
}

/** Anchor at the bottom middle of the solid pixels. */
function groundAnchor(px) {
  let minX = px.width, maxX = -1, maxY = -1;
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) {
    if (px.data[(y * px.width + x) * 4 + 3] < 200) continue;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return maxX < 0 ? [Math.round(px.width / 2), px.height] : [Math.round((minX + maxX + 1) / 2), maxY + 1];
}

async function createType({ name, label, file, localFile }) {
  let img = null;
  if (localFile) { try { img = await loadLocal(localFile); } catch { status('Could not read that image.'); } }
  if (!img && file) img = await tryLoad(file);
  if (img) localImages.set(name, img);
  const before = model.snapshot(name);
  let anchor = null, shapes = [[[-12, 0], [-12, -24], [12, -24], [12, 0]]], palette = [];
  if (img) {
    const px = pixels(name);
    anchor = groundAnchor(px);
    try {
      shapes = traceShapes({ width: px.width, height: px.height, alpha: (x, y) => px.data[(y * px.width + x) * 4 + 3] }, { anchor, scale: 0.5 }).shapes;
    } catch { /* keep the box */ }
    palette = commonColours(px.data, 3);
  }
  const err = model.create(name, { label, file, anchor, scale: 0.5, shapes, palette, fallbackColor: palette[0] || '#999999' });
  if (err) { status(err); return; }
  commit('New type', before, name);
  renderList.scroll = true;
  show(name);
  status(img ? `Made "${label}": traced its shapes and picked ${palette.length} colours. Check the anchor and scale.` : `Made "${label}" with a box shape: no sprite found at assets/${file}.`);
}

// ------------------------------------------------------------------ files and draft
function download(text, filename) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function exportFile(which) {
  const problems = model.problems();
  if (problems.length) { status(`Fix these first: ${problems.slice(0, 3).join('; ')}`); return; }
  if (which === 'types') download(model.exportTypes(), 'obstacle-types.json');
  else download(model.exportAssets(), 'assets.json');
  const feet = model.names().filter((n) => model.footprintChanged(n));
  status(`Downloaded ${which === 'types' ? 'obstacle-types.json' : 'assets.json'}. Put it in data/.${feet.length ? ` Footprints changed: ${feet.join(', ')}.` : ''}`);
}

function saveDraft() {
  try { localStorage.setItem(TYPES_DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), ...model.toDraft() })); } catch { /* full or private */ }
}

function offerDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(TYPES_DRAFT_KEY) || 'null'); } catch { d = null; }
  if (!d || !d.types) return;
  const same = JSON.stringify(d.types) === JSON.stringify(model.file.types) && JSON.stringify(d.obstacles) === JSON.stringify(model.manifest.obstacles);
  if (same) return;
  const root = $('#dialog');
  const p = el('div', 'dlg');
  p.append(el('h2', '', 'Restore your unsaved type edits?'), el('div', '', `Autosaved ${new Date(d.savedAt).toLocaleString()}. New types need their sprite picked again to show here.`));
  const row = el('div', 'row');
  const close = () => { root.hidden = true; root.replaceChildren(); };
  const b1 = el('button', 'btn', 'Start from the files'); b1.type = 'button';
  b1.addEventListener('click', () => { close(); localStorage.removeItem(TYPES_DRAFT_KEY); });
  const b2 = el('button', 'btn primary', 'Restore'); b2.type = 'button';
  b2.addEventListener('click', () => {
    close();
    model.applyDraft(d);
    show(model.names().includes(current) ? current : model.names()[0]);
  });
  row.append(b1, b2);
  p.append(row);
  root.replaceChildren(p);
  root.hidden = false;
}

// ------------------------------------------------------------------ buttons and keys
const actions = {
  new: () => newTypeDialog(model.file.types, createType),
  undo: () => { const c = history.undo(); if (c) status(`Undid: ${c.label}`); },
  redo: () => { const c = history.redo(); if (c) status(`Redid: ${c.label}`); },
  'export-types': () => exportFile('types'),
  'export-assets': () => exportFile('assets'),
  trace,
  fit: () => canvas.fit(),
};
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]()));
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('#type-list .search').addEventListener('input', (e) => { query = e.target.value.trim(); renderList(); });

window.addEventListener('keydown', (e) => {
  if (!$('#dialog').hidden || isTyping(e)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.code === 'Space') { canvas.space = true; e.preventDefault(); return; }
  if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) actions.redo(); else actions.undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); actions.redo(); return; }
  if (mod) return;
  if (canvas.key(e)) { e.preventDefault(); return; }
  const modes = { e: 'edit', d: 'draw', a: 'anchor', p: 'pick' };
  if (modes[k]) setMode(modes[k]);
  else if (k === 't') trace();
  else if (k === '0') canvas.fit();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') canvas.space = false; });

// ------------------------------------------------------------------ start
setMode('edit');
renderList.scroll = true;
show(new URLSearchParams(location.search).get('type') || model.names()[0]);
requestAnimationFrame(() => canvas.fit());
offerDraft();
window.smolfTypes = { model, canvas, history, actions, show, get current() { return current; } };
