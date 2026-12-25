// Small DOM helpers shared by the screens and menus.

export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export const button = (text, onClick, cls = '') => {
  const b = el('button', `btn ${cls}`.trim(), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/** "★★☆" style row; a perfect clear (the sim's "gold") makes all three platinum. */
export function starRow(stars, platinum, cls = '') {
  const row = el('div', `stars ${cls}`.trim());
  for (let i = 0; i < 3; i++) row.append(el('span', platinum ? 'star on plat' : i < stars ? 'star on' : 'star', '★'));
  return row;
}

