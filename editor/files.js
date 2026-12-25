// Files: Save (download), Open (picker and drag-and-drop), the autosaved draft in localStorage,
// and the New map / restore dialogs. Maps are written with the shared pretty-printer, so a
// saved file looks like the shipped ones.
import { formatMap } from '../shared/map/format.js';
import { docToJson, cleanSize, slugify, DEFAULTS, MIN_TILES } from './doc.js';
import { CONFIG } from '../shared/config.js';

export const DRAFT_KEY = 'smashgolf-editor.draft';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function downloadMap(doc) {
  const text = formatMap(docToJson(doc));
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `${doc.meta.id || 'map'}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Reads a dropped or picked file as JSON. Throws a readable Error. */
export async function readMapFile(file) {
  let json;
  try { json = JSON.parse(await file.text()); } catch { throw new Error(`${file.name} is not valid JSON.`); }
  return json;
}

export function saveDraft(doc) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), map: docToJson(doc) }));
    return true;
  } catch { return false; }
}

export function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    return d && d.map ? d : null;
  } catch { return null; }
}

/** Shows a dialog panel; returns a close() function. */
function show(panel) {
  const root = document.getElementById('dialog');
  root.replaceChildren(panel);
  root.hidden = false;
  const first = panel.querySelector('input, button.primary');
  if (first) first.focus();
  return () => { root.hidden = true; root.replaceChildren(); };
}

function button(text, onClick, cls = '') {
  const b = el('button', `btn ${cls}`.trim(), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** New map dialog: onCreate({ name, author, tilesW, tilesH, backgroundColor }); cancellable unless `required`. */
export function newMapDialog({ author = '', required = false }, onCreate, onCancel = () => {}) {
  const p = el('form', 'dlg');
  p.append(el('h2', '', 'New map'));
  const field = (label, input) => { const l = el('label'); l.append(el('span', '', label), input); p.append(l); return input; };
  const input = (type, value, extra = {}) => Object.assign(el('input'), { type, value, ...extra });
  const name = field('Name', input('text', 'Untitled', { maxLength: 40, required: true }));
  const by = field('Author', input('text', author, { maxLength: 40 }));
  const range = { min: MIN_TILES, max: CONFIG.MAX_TILES, step: 2 };
  const w = field('Width (tiles)', input('number', 64, range));
  const h = field('Height (tiles)', input('number', 64, range));
  const bg = field('Background', input('color', DEFAULTS.backgroundColor));
  const note = el('div', 'hint');
  const err = el('div', 'error');
  const update = () => {
    note.textContent = `Map id: ${slugify(name.value)} · ${cleanSize(w.value)} × ${cleanSize(h.value)} tiles`
      + ` (${cleanSize(w.value) * CONFIG.TILE} × ${cleanSize(h.value) * CONFIG.TILE} px)`;
  };
  [name, w, h].forEach((i) => i.addEventListener('input', update));
  update();
  p.append(note, err);
  const row = el('div', 'row');
  let close = null;
  if (!required) row.append(button('Cancel', () => { close(); onCancel(); }));
  const create = el('button', 'btn primary', 'Create');
  create.type = 'submit';
  row.append(create);
  p.append(row);
  p.addEventListener('submit', (e) => {
    e.preventDefault();
    const tw = Number(w.value), th = Number(h.value);
    if (!name.value.trim()) { err.textContent = 'Give the map a name.'; return; }
    if (!(tw >= MIN_TILES && th >= MIN_TILES && tw <= CONFIG.MAX_TILES && th <= CONFIG.MAX_TILES)) {
      err.textContent = `Width and height must be from ${MIN_TILES} to ${CONFIG.MAX_TILES} tiles.`;
      return;
    }
    close();
    onCreate({ name: name.value.trim(), author: by.value.trim(), tilesW: cleanSize(tw), tilesH: cleanSize(th), backgroundColor: bg.value });
  });
  close = show(p);
}

/** Restore prompt on load: onRestore() or onDiscard(). */
export function restoreDialog(draft, onRestore, onDiscard) {
  const p = el('div', 'dlg');
  p.append(el('h2', '', 'Restore your draft?'));
  const when = new Date(draft.savedAt);
  p.append(el('div', '', `"${draft.map.name}" was autosaved ${when.toLocaleString()}.`));
  const row = el('div', 'row');
  let close = null;
  row.append(button('Start a new map', () => { close(); onDiscard(); }), button('Restore', () => { close(); onRestore(); }, 'primary'));
  p.append(row);
  close = show(p);
}

/** A short message dialog with one OK button. */
export function messageDialog(title, text) {
  const p = el('div', 'dlg');
  p.append(el('h2', '', title), el('div', '', text));
  const row = el('div', 'row');
  let close = null;
  row.append(button('OK', () => close(), 'primary'));
  p.append(row);
  close = show(p);
}

/** A yes/no dialog: onYes() runs when the primary button is pressed. */
export function confirmDialog(title, text, yesLabel, onYes, noLabel = 'Cancel') {
  const p = el('div', 'dlg');
  p.append(el('h2', '', title), el('div', '', text));
  const row = el('div', 'row');
  let close = null;
  row.append(button(noLabel, () => close()), button(yesLabel, () => { close(); onYes(); }, 'primary'));
  p.append(row);
  close = show(p);
}

export const TESTMAP_KEY = 'smashgolf-editor.testmap';

/** Hands the map to the game (index.html?testmap=1) in one reused tab. False if storage failed. */
export function openTestPlay(doc) {
  try {
    localStorage.setItem(TESTMAP_KEY, JSON.stringify({ savedAt: Date.now(), map: docToJson(doc) }));
  } catch { return false; }
  window.open('../index.html?testmap=1', 'smolf-testplay');
  return true;
}
