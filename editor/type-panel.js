// The type designer's right-hand panel (fields for the selected type) and the New type dialog.
import { MAX_PALETTE } from './type-model.js';
import { typeNameProblem } from './type-format.js';
import { CONFIG } from '../shared/config.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const btn = (text, onClick, cls = 'btn small') => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/**
 * ctx: { model, name, image, sel, edit(label, fn) (one undo step), selectShape(i), deleteShape(),
 *        trace(), revert(), remove(), status(text) }
 */
export function renderPanel(root, ctx) {
  const { model, name } = ctx;
  const t = model.type(name), art = model.art(name) || {};
  const out = [];
  if (!t) { root.replaceChildren(el('div', 'hint', 'Pick a type on the left, or make a new one.')); return; }
  out.push(el('div', 'title', t.label || name));
  const field = (label, input) => { const f = el('label', 'field'); f.append(el('span', '', label), input); out.push(f); return input; };
  const input = (type, value, extra = {}) => Object.assign(el('input'), { type, value: value ?? '', ...extra });
  const onChange = (inp, label, apply) => inp.addEventListener('change', () => ctx.edit(label, () => apply(inp.value)));
  const num = (v) => (v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  field('Name (id)', input('text', name, { readOnly: true, title: 'Maps refer to the type by this name, so it cannot change' }));
  onChange(field('Label', input('text', t.label || '', { maxLength: 40 })), 'Change label', (v) => { t.label = v.trim() || name; });
  onChange(field('Health', input('number', t.health, { min: 0, step: 0.05 })), 'Change health', (v) => { const n = num(v); if (n !== null && n >= 0) t.health = n; });
  onChange(field('Bounce', input('number', t.restitution, { min: 0, max: 1.5, step: 0.05, title: 'Restitution: how much speed the ball keeps when it bounces off' })),
    'Change bounce', (v) => { const n = num(v); if (n !== null && n >= 0) t.restitution = n; });

  out.push(el('h3', '', 'Sprite'));
  onChange(field('File', input('text', art.file || '', { placeholder: 'obstacles/name.png', title: 'Path under assets/' })),
    'Change sprite file', (v) => { ensureArt(model, name).file = v.trim(); });
  onChange(field('Scale', input('number', art.scale ?? 0.5, { min: 0.05, step: 0.025, title: 'World px per image px. Re-run Auto-trace after changing it.' })),
    'Change scale', (v) => { const n = num(v); if (n && n > 0) ensureArt(model, name).scale = n; });
  const ax = input('number', art.anchor ? art.anchor[0] : '', { step: 1 }), ay = input('number', art.anchor ? art.anchor[1] : '', { step: 1 });
  const pair = el('div', 'pair');
  pair.append(ax, ay);
  field('Anchor', pair).title = 'Ground point in image px (x, y). Move anchor mode drags it.';
  for (const inp of [ax, ay]) {
    inp.addEventListener('change', () => {
      const a = [num(ax.value), num(ay.value)];
      if (a[0] === null || a[1] === null) return;
      ctx.edit('Move anchor', () => {
        if (art.anchor) model.moveAnchor(name, a); else ensureArt(model, name).anchor = a.map(Math.round);
      });
    });
  }
  const img = ctx.image;
  const size = img ? `${img.width} × ${img.height} image px → ${Math.round(img.width * (art.scale || 0.5))} × ${Math.round(img.height * (art.scale || 0.5))} world px (the ball is ${CONFIG.BALL_RADIUS * 2})`
    : 'No sprite loaded: the game draws a plain shape in the fallback colour.';
  out.push(el('div', 'hint', size));
  onChange(field('Fallback', input('color', art.fallbackColor || '#999999')), 'Change fallback colour', (v) => { ensureArt(model, name).fallbackColor = v; });

  out.push(el('h3', '', `Smash colours (${(art.palette || []).length}/${MAX_PALETTE})`));
  const pal = el('div', 'palette');
  (art.palette || []).forEach((c, i) => {
    const sw = btn('', () => ctx.edit('Remove colour', () => { art.palette.splice(i, 1); }), 'sw');
    sw.style.background = c;
    sw.title = `${c}: click to remove`;
    pal.append(sw);
  });
  if ((art.palette || []).length < MAX_PALETTE) {
    const add = input('color', '#ffffff', { title: 'Add a colour' });
    add.addEventListener('change', () => ctx.edit('Add colour', () => { const a = ensureArt(model, name); (a.palette = a.palette || []).push(add.value); }));
    pal.append(add);
  }
  out.push(pal, el('div', 'hint', 'Or use Pick colours and click the sprite.'));

  out.push(el('h3', '', 'Collision shapes'));
  const list = el('div', 'shape-list');
  list.append(el('div', 'hint', `${t.shapes.length} convex shape${t.shapes.length === 1 ? '' : 's'}: ${t.shapes.map((s) => s.length).join(' + ') || 'none'} corners`));
  t.shapes.forEach((s, i) => list.append(btn(`#${i + 1}`, () => ctx.selectShape(i), `btn small${i === ctx.sel ? ' on' : ''}`)));
  out.push(list);
  const row = el('div', 'side-row');
  row.append(btn('Auto-trace', ctx.trace));
  if (ctx.sel >= 0) row.append(btn('Delete shape', ctx.deleteShape));
  out.push(row);

  if (model.footprintChanged(name)) {
    const n = el('div', 'notice');
    n.textContent = `Footprint changed. Maps with a ${t.label || name} will play differently: bump their mapVersion when you ship this, so old saves are not compared with the new layout.`;
    out.push(n);
  }
  const problems = model.problems().filter((p) => p.startsWith(`${name}:`));
  if (problems.length) {
    const n = el('div', 'notice bad');
    n.textContent = problems.map((p) => p.slice(name.length + 2)).join('. ');
    out.push(n);
  }
  const end = el('div', 'side-row');
  if (!model.isNew(name) && model.changedNames().includes(name)) end.append(btn('Revert to file', ctx.revert));
  if (model.isNew(name)) end.append(btn('Delete type', ctx.remove));
  out.push(end);
  root.replaceChildren(...out);
}

function ensureArt(model, name) {
  if (!model.manifest.obstacles[name]) model.manifest.obstacles[name] = { scale: 0.5, fallbackColor: '#999999', palette: [] };
  return model.manifest.obstacles[name];
}

/** New type dialog: onCreate({ name, label, file, localFile }). */
export function newTypeDialog(existing, onCreate) {
  const root = document.getElementById('dialog');
  const p = el('form', 'dlg');
  p.append(el('h2', '', 'New obstacle type'));
  const field = (label, inp) => { const l = el('label'); l.append(el('span', '', label), inp); p.append(l); return inp; };
  const label = field('Label', Object.assign(el('input'), { type: 'text', placeholder: 'Garden bench', maxLength: 40, required: true }));
  const name = field('Name (id)', Object.assign(el('input'), { type: 'text', placeholder: 'bench', maxLength: 32 }));
  const sprite = field('Sprite', Object.assign(el('input'), { type: 'file', accept: 'image/png,image/webp' }));
  const file = field('Path', Object.assign(el('input'), { type: 'text', placeholder: 'obstacles/bench.png' }));
  const note = el('div', 'hint', 'Pick the PNG to preview and trace it here. Copy the file into assets/ at the path above before the game can show it.');
  const err = el('div', 'error');
  p.append(note, err);
  let nameTouched = false, pathTouched = false;
  name.addEventListener('input', () => { nameTouched = true; sync(); });
  file.addEventListener('input', () => { pathTouched = true; });
  label.addEventListener('input', () => sync());
  sprite.addEventListener('change', () => sync());
  function sync() {
    if (!nameTouched) name.value = label.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '');
    if (!pathTouched) {
      const f = sprite.files[0];
      file.value = `obstacles/${f ? f.name : `${name.value || 'name'}.png`}`;
    }
  }
  const row = el('div', 'row');
  const close = () => { root.hidden = true; root.replaceChildren(); };
  row.append(btn('Cancel', close, 'btn'));
  const ok = el('button', 'btn primary', 'Create');
  ok.type = 'submit';
  row.append(ok);
  p.append(row);
  p.addEventListener('submit', (e) => {
    e.preventDefault();
    const problem = typeNameProblem(name.value, existing);
    if (problem) { err.textContent = problem; return; }
    close();
    onCreate({ name: name.value, label: label.value.trim() || name.value, file: file.value.trim(), localFile: sprite.files[0] || null });
  });
  root.replaceChildren(p);
  root.hidden = false;
  label.focus();
}
