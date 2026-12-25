// Auto-trace: collision shapes from an obstacle sprite (decided 2026-12-21: collision uses the
// full drawn shape). Pure, so the Node tool and the editor's type designer share it.
//
// Solid pixels (alpha >= threshold; soft shadows fall below it) become convex integer polygons
// in world px around the ground anchor, ready for data/obstacle-types.json. One convex outline
// fits compact sprites. If it would cover a lot of empty space (a thin trunk under a wide
// canopy, a gap between wheels), the sprite is cut into up to maxParts pieces, each cut picked
// to waste the least area. Corners are rounded outward, so every solid pixel stays covered.

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Convex hull (Andrew's monotone chain), collinear points dropped. */
export function convexHull(points) {
  const pts = [...new Map(points.map((p) => [`${p[0]},${p[1]}`, p])).values()]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export function polygonArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(a) / 2;
}

/**
 * Per-row lookups over the solid mask, so a region's hull costs O(rows), not O(pixels):
 * count prefix sums, and the next solid column at or after x / the last one before x.
 */
function index(mask, w, h) {
  const W = w + 1;
  const pre = new Int32Array(h * W), next = new Int32Array(h * W), prev = new Int32Array(h * W);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) pre[y * W + x + 1] = pre[y * W + x] + mask[y * w + x];
    next[y * W + w] = w;
    for (let x = w - 1; x >= 0; x--) next[y * W + x] = mask[y * w + x] ? x : next[y * W + x + 1];
    prev[y * W] = -1;
    for (let x = 1; x <= w; x++) prev[y * W + x] = mask[y * w + x - 1] ? x - 1 : prev[y * W + x - 1];
  }
  return { W, pre, next, prev };
}

/**
 * Pixel region [r0, r1) x [c0, c1): its solid pixel count and the hull of their corners
 * (in pixel units), from each row's leftmost and rightmost solid pixel.
 */
function regionHull(ix, r0, r1, c0, c1) {
  const { W, pre, next, prev } = ix;
  const pts = [];
  let count = 0;
  for (let y = r0; y < r1; y++) {
    const n = pre[y * W + c1] - pre[y * W + c0];
    if (!n) continue;
    count += n;
    const lo = next[y * W + c0], hi = prev[y * W + c1];
    pts.push([lo, y], [lo, y + 1], [hi + 1, y], [hi + 1, y + 1]);
  }
  const hull = convexHull(pts);
  return { count, hull, area: hull.length >= 3 ? polygonArea(hull) : 0, r0, r1, c0, c1 };
}

/**
 * The cut (a row or a column) of a region that leaves the least hull area, or null. With
 * lookahead, each half may be cut once more when scoring, so a cut that only pays off with a
 * second one (under a car's body, then between its wheels) is still found.
 */
function bestCut(ix, reg, lookahead) {
  let best = null;
  const score = (part) => {
    if (!lookahead) return part.area;
    const c = bestCut(ix, part, false);
    return c ? Math.min(part.area, c.cost) : part.area;
  };
  const consider = (a, b) => {
    if (a.count === 0 || b.count === 0) return;
    const cost = score(a) + score(b);
    if (!best || cost < best.cost) best = { cost, parts: [a, b] };
  };
  for (let y = reg.r0 + 1; y < reg.r1; y++) {
    consider(regionHull(ix, reg.r0, y, reg.c0, reg.c1), regionHull(ix, y, reg.r1, reg.c0, reg.c1));
  }
  for (let x = reg.c0 + 1; x < reg.c1; x++) {
    consider(regionHull(ix, reg.r0, reg.r1, reg.c0, x), regionHull(ix, reg.r0, reg.r1, x, reg.c1));
  }
  return best;
}

/**
 * image: { width, height, alpha(x, y) -> 0..255 }.
 * options: anchor [ax, ay] image px on the ground point; scale world px per image px;
 *          threshold alpha for "solid" (default 200); maxParts (default 4);
 *          minFill: stop splitting once solid area / shape area reaches this (default 0.8).
 * Returns { shapes: [[[x, y], ...], ...] (integer world px, anchor at 0,0), fill, solidArea, shapeArea }.
 */
export function traceShapes(image, { anchor, scale = 0.5, threshold = 200, maxParts = 4, minFill = 0.8 } = {}) {
  const { width: w, height: h } = image;
  const [ax, ay] = anchor || [w / 2, h];
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = image.alpha(x, y) >= threshold ? 1 : 0;

  const ix = index(mask, w, h);
  let regions = [regionHull(ix, 0, h, 0, w)];
  if (regions[0].count === 0) throw new Error('the sprite has no solid pixels (check the alpha threshold)');
  const solid = regions[0].count;
  const fillOf = (regs) => solid / regs.reduce((s, r) => s + r.area, 0);
  while (regions.length < maxParts && fillOf(regions) < minFill) {
    // split the piece that wastes the most area, if a cut actually helps
    const order = regions.map((r, i) => [r.area - r.count, i]).sort((a, b) => b[0] - a[0]);
    let split = false;
    for (const [, i] of order) {
      const cut = bestCut(ix, regions[i], regions.length + 2 <= maxParts);
      if (!cut || cut.cost > regions[i].area * 0.92) continue; // under 8% saved: not worth a seam
      regions.splice(i, 1, ...cut.parts);
      split = true;
      break;
    }
    if (!split) break;
  }

  // to world px around the anchor; each corner adds its integer neighbours, so rounding grows
  // the shape outward and never uncovers a solid pixel
  const shapes = regions.map((r) => {
    const pts = [];
    for (const [px, py] of r.hull) {
      const x = (px - ax) * scale, y = (py - ay) * scale;
      for (const nx of [Math.floor(x), Math.ceil(x)]) for (const ny of [Math.floor(y), Math.ceil(y)]) pts.push([nx + 0, ny + 0]);
    }
    return convexHull(pts);
  });
  const shapeArea = shapes.reduce((s, p) => s + polygonArea(p), 0);
  const solidArea = solid * scale * scale;
  return { shapes, fill: solidArea / shapeArea, solidArea, shapeArea };
}
