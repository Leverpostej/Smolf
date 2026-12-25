// The build-mode catalog along the bottom: category tabs, a search box, and a long sideways
// scrolling grid of item buttons. Typing in the search looks through every category at once.
// Plain DOM; what an item does is up to onPick.

/** Categories in tab order. `ready: false` items can be browsed but not used yet. */
export const CATEGORIES = [
  { id: 'terrain', label: 'Terrain' },
  { id: 'zones', label: 'Zones' },
  { id: 'start', label: 'Start zone' },
  { id: 'hole', label: 'Hole' },
  { id: 'walls', label: 'Walls' },
  { id: 'obstacles', label: 'Obstacles' },
];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Case- and accent-insensitive "every word appears" match. */
export function matches(item, query) {
  const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const hay = fold(`${item.label} ${item.id} ${(item.keywords || []).join(' ')}`);
  return fold(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

export class Catalog {
  /**
   * root: the #catalog element. items: [{ id, cat, label, keywords, thumb() -> Element, tag }].
   * onPick(item) when an item is chosen; options(item) -> Element for the right-hand panel.
   */
  constructor(root, items, { onPick, options }) {
    this.root = root;
    this.items = items;
    this.onPick = onPick;
    this.options = options;
    this.tab = 'terrain';
    this.selected = null;
    this.query = '';
    this.tabsEl = root.querySelector('.tabs');
    this.itemsEl = root.querySelector('.items');
    this.noteEl = root.querySelector('.shelf-note');
    this.optsEl = root.querySelector('.options');
    this.search = root.querySelector('.search');
    this.search.addEventListener('input', () => { this.query = this.search.value.trim(); this.render(); });
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.search.value = ''; this.query = ''; this.render(); this.search.blur(); }
      if (e.key === 'Enter') { const first = this.visible()[0]; if (first) this.pick(first); }
    });
    // the mouse wheel scrolls the long grid sideways
    this.itemsEl.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { this.itemsEl.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    this.render();
  }

  visible() {
    if (this.query) return this.items.filter((it) => matches(it, this.query));
    return this.items.filter((it) => it.cat === this.tab);
  }

  setTab(id) {
    this.tab = id;
    this.query = '';
    this.search.value = '';
    this.render();
    this.itemsEl.scrollLeft = 0;
  }

  pick(item) {
    this.selected = item.id;
    if (!this.query) this.tab = item.cat;
    this.onPick(item);
    this.render();
  }

  /** Select by id from outside (keyboard shortcuts). */
  select(id) {
    const item = this.items.find((it) => it.id === id);
    if (item) this.pick(item);
  }

  render() {
    this.tabsEl.replaceChildren(...CATEGORIES.map((c) => {
      const b = el('button', c.id === this.tab && !this.query ? 'on' : '');
      b.type = 'button';
      b.append(document.createTextNode(c.label), el('span', 'count', String(this.items.filter((it) => it.cat === c.id).length)));
      b.addEventListener('click', () => this.setTab(c.id));
      return b;
    }));
    const list = this.visible();
    this.noteEl.textContent = this.query
      ? `${list.length} found in all categories`
      : (CATEGORIES.find((c) => c.id === this.tab) || {}).label + ` · ${list.length} items`;
    if (!list.length) {
      this.itemsEl.replaceChildren(el('div', 'empty-shelf', `Nothing matches "${this.query}".`));
    } else {
      this.itemsEl.replaceChildren(...list.map((it) => {
        const b = el('button', `item${it.id === this.selected ? ' on' : ''}`);
        b.type = 'button';
        b.title = it.title || it.label;
        const thumb = el('div', 'thumb');
        thumb.append(it.thumb());
        b.append(thumb, el('div', 'label', it.label));
        if (it.tag) b.append(el('span', 'tag', it.tag));
        const n = it.badge ? it.badge() : 0;
        if (n) b.append(el('span', 'badge', String(n)));
        b.addEventListener('click', () => this.pick(it));
        return b;
      }));
    }
    const sel = this.items.find((it) => it.id === this.selected);
    this.optsEl.replaceChildren(this.options(sel || null));
  }

  /** Redraw just the options panel (tool settings changed). */
  refreshOptions() {
    const sel = this.items.find((it) => it.id === this.selected);
    this.optsEl.replaceChildren(this.options(sel || null));
  }
}
