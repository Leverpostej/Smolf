// Terrain painting on the tile grid: a round brush, a rectangle fill and a flood fill. Each
// writes through a GridEdit (history.js), so a stroke becomes one undo step. No DOM.

/** Tile indices of a round brush of `size` tiles across, centred on tile (tx, ty). */
export function brushTiles(tilesW, tilesH, tx, ty, size) {
  const out = [];
  const r = size / 2;
  const off = size % 2 ? 0 : 0.5; // even sizes centre on a tile corner
  const lo = Math.floor(-r), hi = Math.ceil(r);
  for (let dy = lo; dy <= hi; dy++) {
    for (let dx = lo; dx <= hi; dx++) {
      const cx = dx + 0.5 - off, cy = dy + 0.5 - off;
      if (size > 1 && cx * cx + cy * cy > r * r) continue;
      if (size === 1 && (dx || dy)) continue;
      const x = tx + dx, y = ty + dy;
      if (x >= 0 && y >= 0 && x < tilesW && y < tilesH) out.push(y * tilesW + x);
    }
  }
  return out;
}

/** Paints a brush dab; between two dabs of a drag, fills the gap so fast strokes stay solid. */
export function paintLine(edit, tilesW, tilesH, from, to, size, value) {
  const [x0, y0] = from || to, [x1, y1] = to;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  const touched = new Set();
  for (let k = 0; k <= n; k++) {
    const tx = Math.round(x0 + ((x1 - x0) * k) / n), ty = Math.round(y0 + ((y1 - y0) * k) / n);
    for (const i of brushTiles(tilesW, tilesH, tx, ty, size)) if (edit.set(i, value)) touched.add(i);
  }
  return [...touched];
}

/** Fills the tile rectangle between two corners (inclusive). */
export function fillRect(edit, tilesW, tilesH, a, b, value) {
  const x0 = Math.max(0, Math.min(a[0], b[0])), x1 = Math.min(tilesW - 1, Math.max(a[0], b[0]));
  const y0 = Math.max(0, Math.min(a[1], b[1])), y1 = Math.min(tilesH - 1, Math.max(a[1], b[1]));
  const touched = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (edit.set(y * tilesW + x, value)) touched.push(y * tilesW + x);
  return touched;
}

/** Flood fill from (tx, ty) over the connected tiles of the same terrain (4 neighbours). */
export function floodFill(edit, tilesW, tilesH, tx, ty, value) {
  if (tx < 0 || ty < 0 || tx >= tilesW || ty >= tilesH) return [];
  const grid = edit.grid;
  const start = ty * tilesW + tx;
  const from = grid[start];
  if (from === value) return [];
  const touched = [];
  const stack = [start];
  while (stack.length) {
    const i = stack.pop();
    if (grid[i] !== from) continue;
    edit.set(i, value);
    touched.push(i);
    const x = i % tilesW, y = (i - x) / tilesW;
    if (x > 0) stack.push(i - 1);
    if (x < tilesW - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - tilesW);
    if (y < tilesH - 1) stack.push(i + tilesW);
  }
  return touched;
}

/** World-px bounding box of tile indices: [x0, y0, x1, y1], or null. */
export function tileBounds(indices, tilesW, tile) {
  if (!indices.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of indices) {
    const x = i % tilesW, y = (i - x) / tilesW;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0 * tile, y0 * tile, (x1 + 1) * tile, (y1 + 1) * tile];
}
