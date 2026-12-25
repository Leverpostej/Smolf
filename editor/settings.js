// Map settings panel: name, id, author, background, shot limit, star thresholds (with the
// obstacle count each one means) and mapVersion with a Bump button. Every change is an undo step.
import { slugify, obstaclesFor, metaCommand } from './doc.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class SettingsPanel {
  /** env: { doc(), history, onMeta(key) } */
  constructor(root, env) {
    this.root = root;
    this.env = env;
  }

  set(key, value) {
    const doc = this.env.doc();
    const before = doc.meta[key];
    if (JSON.stringify(before) === JSON.stringify(value)) return;
    const cmd = metaCommand(doc, key, before, value, (k) => { this.refresh(); this.env.onMeta(k); });
    cmd.redo();
    this.env.history.push(cmd);
  }

  build() {
    const doc = this.env.doc();
    const f = el('div', 'settings');
    const field = (label, input, note) => {
      const l = el('label', 'field');
      l.append(el('span', '', label), input);
      f.append(l);
      if (note) f.append(note);
      return input;
    };
    const text = (key, max, clean = (v) => v) => {
      const i = Object.assign(el('input'), { type: 'text', maxLength: max });
      i.addEventListener('change', () => { this.set(key, clean(i.value.trim())); });
      this.inputs[key] = i;
      return i;
    };
    this.inputs = {};
    this.notes = [];
    field('Name', text('name', 40));
    field('Id', text('id', 40, slugify));
    field('Author', text('author', 40));
    const bg = Object.assign(el('input'), { type: 'color' });
    bg.addEventListener('input', () => this.set('backgroundColor', bg.value));
    this.inputs.backgroundColor = field('Background', bg);
    const shots = Object.assign(el('input'), { type: 'number', min: 1, max: 999 });
    shots.addEventListener('change', () => {
      const n = Math.max(1, Math.round(Number(shots.value) || 1));
      this.set('shotLimit', n);
    });
    this.inputs.shotLimit = field('Shots', shots);

    f.append(el('div', 'sub', 'Stars when this much is smashed'));
    this.th = [0, 1, 2].map((k) => {
      const i = Object.assign(el('input'), { type: 'number', min: 1, max: 100 });
      i.addEventListener('change', () => {
        const t = this.env.doc().meta.starThresholds.slice();
        t[k] = Math.max(1, Math.min(100, Math.round(Number(i.value) || 1)));
        this.set('starThresholds', t);
      });
      const note = el('div', 'note');
      this.notes.push(note);
      const pct = el('span', 'pct-wrap');
      pct.append(i, document.createTextNode(' %'));
      field('★'.repeat(k + 1), pct, note);
      return i;
    });

    const ver = el('div', 'version-row');
    this.verText = el('span');
    const bump = el('button', 'btn small', 'Bump');
    bump.type = 'button';
    bump.title = 'Raise mapVersion after changing a published map, so saved stars start fresh';
    bump.addEventListener('click', () => this.set('mapVersion', this.env.doc().meta.mapVersion + 1));
    ver.append(this.verText, bump);
    f.append(ver);
    this.root.replaceChildren(f);
    this.refresh();
    return doc;
  }

  /** Puts the doc's values into the fields (except the one being typed in) and updates the notes. */
  refresh() {
    if (!this.inputs) return;
    const m = this.env.doc().meta;
    const put = (input, v) => { if (document.activeElement !== input) input.value = v; };
    put(this.inputs.name, m.name);
    put(this.inputs.id, m.id);
    put(this.inputs.author, m.author);
    put(this.inputs.backgroundColor, m.backgroundColor);
    put(this.inputs.shotLimit, m.shotLimit);
    this.th.forEach((i, k) => put(i, m.starThresholds[k]));
    this.verText.textContent = `mapVersion ${m.mapVersion}`;
    this.refreshCounts();
  }

  /** "80% of 12 = 10 obstacles": changes as obstacles are added or removed. */
  refreshCounts() {
    if (!this.notes) return;
    const doc = this.env.doc();
    const n = doc.obstacles.length;
    doc.meta.starThresholds.forEach((t, k) => {
      const need = obstaclesFor(t, n);
      this.notes[k].textContent = n ? `${t}% of ${n} = ${need} obstacle${need === 1 ? '' : 's'}` : 'no obstacles yet';
    });
  }
}
