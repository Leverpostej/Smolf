// Smolf map editor: loads the game's data and art, then wires the catalog, the map view, the
// tools, undo/redo, the map settings, files and the live checks together.
import { CONFIG } from '../shared/config.js';
import { loadAssets } from '../shared/render/assets.js';
import { validateMap } from '../shared/map/validate.js';
import { spatialWarnings, placementClear, startZoneRoom } from '../shared/map/validate-spatial.js';
import { drawBall } from '../shared/render/world.js';
import { newDoc, docFromJson, docToJson, docRuntime } from './doc.js';
import { History } from './history.js';
import { EditorView, isTyping } from './view.js';
import { Catalog } from './catalog.js';
import { buildItems, toolOptions, TERRAIN_NAMES } from './items.js';
import { ToolRunner, cellBounds } from './tools.js';
import { WallTool } from './wall-tool.js';
import { ObstacleTool, runtimeObstacles } from './obstacle-tool.js';
import { polygon } from '../shared/map/runtime.js';
import { convexProblem } from '../shared/map/geometry.js';
import { SettingsPanel } from './settings.js';
import { renderLayers, renderChecks } from './panels.js';
import { downloadMap, readMapFile, saveDraft, loadDraft, newMapDialog, restoreDialog, messageDialog, confirmDialog, openTestPlay } from './files.js';

const T = CONFIG.TILE;
const $ = (s) => document.querySelector(s);
const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url}`); return r.json(); };

const [types, manifest] = await Promise.all([getJson('../data/obstacle-types.json'), getJson('../data/assets.json')]);
const bundle = await loadAssets(manifest, { root: '../' });

let doc = null, rt = null;
const history = new History({ onChange: () => { updateButtons(); changed(); } });
const tool = { item: null, mode: 'brush', size: 3, dir: 0, counts: {}, previewBall: false };
let showShapes = false;
const layers = {
  visible: { terrain: true, zones: true, startZone: true, walls: true, obstacles: true, hole: true },
  locked: { terrain: false, zones: false, startZone: false, walls: false, obstacles: false, hole: false },
  active: 'terrain',
};

// ------------------------------------------------------------------ catalog
const items = buildItems(types, manifest, bundle, tool);
const optionsCtx = {
  tool,
  setMode: (m) => { tool.mode = m; view.preview = null; catalog.refreshOptions(); },
  setSize: (n) => { tool.size = Math.max(1, Math.min(8, n)); catalog.refreshOptions(); },
  setDir: (d) => { tool.dir = ((d % 8) + 8) % 8; catalog.render(); }, // the arrow thumbnails turn too
  startStats,
  wallStats: () => {
    if (!doc) return '';
    const n = doc.walls.length, sel = walls.selected.length;
    return `${n} wall piece${n === 1 ? '' : 's'} in the map${sel ? `, ${sel} selected` : ''}.`;
  },
  obstacleInfo: (item) => {
    const total = doc ? doc.obstacles.length : 0, sel = obstacles.selected.length;
    let size = '';
    if (item.type) {
      const r = obstacles.rect({ type: item.type, x: 0, y: 0, flipX: false });
      size = `About ${Math.round(r[2] - r[0])} × ${Math.round(r[3] - r[1])} px (the ball is ${CONFIG.BALL_RADIUS * 2}).`;
    }
    const here = item.type ? `${tool.counts[item.type] || 0} of this type, ` : '';
    return { size, stats: `${here}${total} obstacle${total === 1 ? '' : 's'} in the map${sel ? `, ${sel} selected` : ''}.`,
      snap: obstacles.snap, flip: obstacles.flip, shapes: showShapes };
  },
  holeStats: () => {
    const n = doc ? doc.holes.length : 0;
    return n ? `${n} hole${n === 1 ? '' : 's'} (at most ${CONFIG.MAX_HOLES}).` : 'No hole yet. The map needs at least one.';
  },
  setPreviewBall: (on) => { tool.previewBall = on; view.dirty = true; },
  setObstacleOption: (key, on) => {
    if (key === 'snap') obstacles.snap = on;
    if (key === 'flip') obstacles.flip = on;
    if (key === 'shapes') showShapes = on;
    view.dirty = true;
    updateButtons();
  },
};
const catalog = new Catalog($('#catalog'), items, {
  onPick: (item) => {
    if (tool.item && tool.item.wall && tool.item.id !== item.id) walls.reset();
    if (tool.item && tool.item.obstacleTool && !item.obstacleTool) obstacles.selected = [];
    tool.item = item;
    if (item.ready && item.grid && !item.modes.includes(tool.mode)) tool.mode = 'brush';
    if (item.ready) layers.active = item.layer;
    view.preview = null;
    view.showHoleRadii = item.point === 'hole';
    view.dirty = true;
    drawLayers();
  },
  options: (item) => toolOptions(item, optionsCtx),
});

/** Start zone tiles, how many a ball can use, and whether two balls fit. */
function startStats() {
  if (!doc) return '';
  let tiles = 0, free = 0;
  for (let i = 0; i < doc.startZone.length; i++) {
    if (!doc.startZone[i]) continue;
    tiles++;
    const x = (i % doc.tilesW) * T + T / 2, y = Math.floor(i / doc.tilesW) * T + T / 2;
    if (placementClear(rt, x, y)) free++;
  }
  if (!tiles) return 'No start zone yet. Paint at least a 2 × 2 patch.';
  const room = startZoneRoom(rt) ? '' : ' ⚠ Not enough room for two balls.';
  return `${tiles} start tile${tiles === 1 ? '' : 's'}, ${free} free for a ball.${room}`;
}

// ------------------------------------------------------------------ view and tools
const view = new EditorView($('#view'), $('#stage'), {
  onHover: (p) => {
    if (!doc) return;
    $('#coords').textContent = p ? `x ${Math.floor(p.x)}  y ${Math.floor(p.y)} px · tile ${p.tx}, ${p.ty}` : '';
    if (tool.item && tool.item.wall) walls.hover(tool.item, p);
    else if (tool.item && tool.item.obstacleTool) obstacles.hover(tool.item, p);
    else runner.hover(p);
    if (!tool.item || !tool.item.obstacleTool) obstacles.cursor = showShapes ? p : null;
    view.dirty = true;
  },
  onTool: (phase, p) => {
    const item = tool.item;
    if (item && item.obstacleTool) {
      if (phase === 'down' && layers.locked.obstacles) return status('The obstacles layer is locked.');
      obstacles.handle(item, phase, p);
      if (phase === 'down' || phase === 'up') catalog.refreshOptions();
      return;
    }
    if (!item || !item.wall) return runner.handle(phase, p);
    if (phase === 'down' && layers.locked.walls) return status('The walls layer is locked.');
    walls.handle(item, phase, p);
    if (phase === 'down' || phase === 'up') catalog.refreshOptions();
  },
});

const walls = new WallTool({
  doc: () => doc, view, history, status,
  onWalls: () => {
    rt.walls = doc.walls.filter((w) => !convexProblem(w.points)).map((w) => polygon(w.points));
    view.dirty = true;
    changed();
  },
});
const obstacles = new ObstacleTool({
  doc: () => doc, types, bundle, manifest, view, history, status,
  labelOf: (type) => (types.types[type] || {}).label || type,
  onObstacles: (live = false) => {
    rt.obstacles = runtimeObstacles(doc, types);
    view.dirty = true;
    if (live) return;
    countObstacles();
    changed();
  },
});
view.overlay = (ctx, zoom) => {
  if (!doc) return;
  walls.drawOverlay(ctx, zoom, tool.item);
  obstacles.drawOverlay(ctx, zoom, tool.item, showShapes, rt);
  if (tool.previewBall && layers.visible.startZone) {
    const spot = previewSpot();
    if (spot) drawBall(ctx, bundle, 0, spot[0], spot[1]);
  }
};

/** Where the scale ball sits: the free start tile nearest the middle of the start zone. */
function previewSpot() {
  let n = 0, sx = 0, sy = 0;
  const tiles = [];
  for (let i = 0; i < doc.startZone.length; i++) {
    if (!doc.startZone[i]) continue;
    const x = (i % doc.tilesW) * T + T / 2, y = Math.floor(i / doc.tilesW) * T + T / 2;
    tiles.push([x, y]); sx += x; sy += y; n++;
  }
  if (!n) return null;
  const cx = sx / n, cy = sy / n;
  const free = tiles.filter(([x, y]) => placementClear(rt, x, y));
  const pool = free.length ? free : tiles;
  return pool.reduce((best, p) => ((p[0] - cx) ** 2 + (p[1] - cy) ** 2 < (best[0] - cx) ** 2 + (best[1] - cy) ** 2 ? p : best));
}

/** Per-type counts for the catalog badges; redraws the shelf only when they changed. */
function countObstacles() {
  const counts = {};
  for (const o of doc.obstacles) counts[o.type] = (counts[o.type] || 0) + 1;
  const same = JSON.stringify(counts) === JSON.stringify(tool.counts);
  tool.counts = counts;
  if (same) catalog.refreshOptions(); else catalog.render();
}

const runner = new ToolRunner({
  doc: () => doc, tool, view, history, layers, status,
  onGrid: (grid, indices) => {
    if (grid === 'zones') view.dirty = true;
    else view.invalidate(cellBounds(doc, grid, indices));
    changed();
  },
  onHole: () => { rt.holes = doc.holes; view.dirty = true; changed(); catalog.refreshOptions(); },
});

const settings = new SettingsPanel($('#props .body'), {
  doc: () => doc, history,
  onMeta: (key) => {
    if (key === 'name') document.title = `${doc.meta.name} · Smolf map editor`;
    view.dirty = true;
  },
});

function status(text) {
  const s = $('#status');
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(status.t);
  status.t = setTimeout(() => s.classList.remove('show'), 2200);
}

// ------------------------------------------------------------------ document, checks, draft
function loadDoc(d) {
  doc = d;
  rt = docRuntime(doc, types);
  walls.reset();
  obstacles.reset();
  view.setMap(doc, rt, bundle);
  view.fit();
  history.clear();
  document.title = `${doc.meta.name} · Smolf map editor`;
  settings.build();
  countObstacles();
  changed(true);
}

let checkTimer = 0, draftTimer = 0;
function changed(now = false) {
  if (!doc) return;
  clearTimeout(checkTimer);
  checkTimer = setTimeout(runChecks, now ? 0 : 250);
  clearTimeout(draftTimer);
  $('#draft-state').textContent = 'Unsaved…';
  draftTimer = setTimeout(() => {
    $('#draft-state').textContent = saveDraft(doc)
      ? `Draft saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Draft not saved';
  }, now ? 0 : 800);
}

/** The shared validator; while it still finds errors, the layout warnings are added by hand. */
function checkDoc() {
  const result = validateMap(docToJson(doc), types);
  if (result.errors.length) {
    const seen = new Set(result.warnings.map((w) => w.message));
    const empty = result.errors.some((e) => e.code === 'EMPTY_START_ZONE'); // "too small" says nothing new then
    for (const w of spatialWarnings(rt)) if (!seen.has(w.message) && !(empty && w.code === 'START_TOO_SMALL')) result.warnings.push(w);
  }
  return result;
}

let lastCheck = { errors: [], warnings: [] };
function runChecks() {
  lastCheck = checkDoc();
  renderChecks($('#validation .body'), lastCheck, (at) => view.focus(at.x, at.y));
  const n = lastCheck.errors.length, play = $('[data-act=test]');
  play.disabled = n > 0;
  play.title = n ? `Fix ${n} error${n === 1 ? '' : 's'} in Checks first` : 'Play this map in the game, in a new tab';
  settings.refresh();
  if (tool.item && (tool.item.grid === 'startZone' || tool.item.wall)) catalog.refreshOptions();
}

function updateButtons() {
  $('[data-act=undo]').disabled = !history.canUndo;
  $('[data-act=redo]').disabled = !history.canRedo;
  $('[data-act=grid]').classList.toggle('on', view.grid);
  $('[data-act=shapes]').classList.toggle('on', showShapes);
}

function drawLayers() {
  renderLayers($('#layers ul'), layers, (id, what) => {
    if (what === 'visible') {
      view.layers[id] = layers.visible[id];
      if (id === 'terrain' || id === 'startZone') view.rebuildGround();
      view.dirty = true;
    }
    drawLayers();
  });
}

function undo() { const c = history.undo(); if (c) status(`Undid: ${c.label}`); }
function redo() { const c = history.redo(); if (c) status(`Redid: ${c.label}`); }

async function openFile(file) {
  try {
    loadDoc(docFromJson(await readMapFile(file)));
    status(`Opened ${file.name}`);
  } catch (e) {
    messageDialog('Could not open the file', e.message);
  }
}

/** Save always works; with errors it asks first, because the game will not load that file. */
function saveMap() {
  const n = checkDoc().errors.length;
  const go = () => { downloadMap(doc); status(`Saved ${doc.meta.id}.json`); };
  if (!n) { go(); return; }
  confirmDialog('This map has errors', `The game will not load it until the ${n} error${n === 1 ? ' is' : 's are'} fixed (see Checks). Save it anyway as a draft?`, 'Save anyway', go);
}

function testPlay() {
  const n = checkDoc().errors.length;
  if (n) { status(`Fix ${n} error${n === 1 ? '' : 's'} in Checks first.`); return; }
  if (openTestPlay(doc)) status('Opened Test Play in another tab.');
  else messageDialog('Could not start Test Play', 'The browser would not store the map (private mode or storage full).');
}

function newMap(required = false) {
  newMapDialog({ author: doc ? doc.meta.author : '', required }, (opts) => loadDoc(newDoc(opts)));
}

// ------------------------------------------------------------------ buttons and keys
const actions = {
  new: () => newMap(), open: () => $('#open-file').click(), save: () => saveMap(), test: () => testPlay(),
  undo, redo, grid: () => { view.grid = !view.grid; view.dirty = true; updateButtons(); }, fit: () => view.fit(),
  shapes: () => { showShapes = !showShapes; view.dirty = true; updateButtons(); catalog.refreshOptions(); },
};
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]()));
$('#open-file').addEventListener('change', (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; });

window.addEventListener('keydown', (e) => {
  if (!$('#dialog').hidden || isTyping(e)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (!mod && tool.item && tool.item.point === 'hole' && (e.key === 'Delete' || e.key === 'Backspace') && runner.selectedHole >= 0 && doc.holes[runner.selectedHole]) {
    e.preventDefault(); runner.removeHole(doc, runner.selectedHole); return;
  }
  if (!mod && tool.item && tool.item.wall && walls.key(tool.item, e)) { e.preventDefault(); catalog.refreshOptions(); return; }
  if (tool.item && tool.item.obstacleTool && !e.altKey && obstacles.key(e, mod)) { e.preventDefault(); catalog.refreshOptions(); return; }
  if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 's') { e.preventDefault(); actions.save(); return; }
  if (mod && k === 'o') { e.preventDefault(); actions.open(); return; }
  if (mod || e.altKey) return;
  const item = tool.item;
  if (k === 'g') actions.grid();
  else if (k === '0') view.fit();
  else if (k === 'r' && item && item.directional) optionsCtx.setDir(tool.dir + (e.shiftKey ? -1 : 1));
  else if (k === 'r') optionsCtx.setMode('rect');
  else if (k === 'b') optionsCtx.setMode('brush');
  else if (k === 'f' && (!item || !item.modes || item.modes.includes('fill'))) optionsCtx.setMode('fill');
  else if (k === 'e') catalog.select(item && item.cat === 'zones' ? 'zone:erase' : item && item.cat === 'start' ? 'start:erase' : item && item.cat === 'hole' ? 'hole:erase' : 'terrain:eraser');
  else if (k === 'h') catalog.select('hole');
  else if (k === 'w') catalog.select('wall');
  else if (k === 'v') catalog.select('wall:select');
  else if (k === 'o') actions.shapes();
  else if (k === '[' || k === ']') optionsCtx.setSize(tool.size + (k === ']' ? 1 : -1));
  else if (k === '/') { e.preventDefault(); $('#catalog .search').focus(); }
  else if (k >= '1' && k <= '4') catalog.select(`terrain:${TERRAIN_NAMES[Number(k) - 1]}`);
});

// drag and drop a map file anywhere
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#drop-hint').hidden = false; });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop-hint').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#drop-hint').hidden = true;
  const f = e.dataTransfer.files[0];
  if (f) openFile(f);
});

// ------------------------------------------------------------------ start
drawLayers();
catalog.select('terrain:water');
updateButtons();
const draft = loadDraft();
if (draft) {
  restoreDialog(draft, () => {
    try { loadDoc(docFromJson(draft.map)); } catch { newMap(true); }
  }, () => newMap(true));
} else {
  newMap(true);
}
window.smolfEditor = { get doc() { return doc; }, get rt() { return rt; }, view, history, catalog, actions, tool, layers, settings, walls, obstacles };
