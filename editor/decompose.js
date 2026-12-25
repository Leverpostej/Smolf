// Splits a drawn wall outline into convex pieces: ear clipping into triangles, then
// Hertel-Mehlhorn merging (drop a diagonal whenever the two pieces it separates stay convex),
// which keeps the piece count within 4x the minimum. Every output point is one of the input
// points, so integer outlines give integer pieces. No DOM; exact integer arithmetic.
import { area2, convexProblem } from '../shared/map/geometry.js';

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

/** Drops repeated points and points on a straight line between their neighbours. */
export function cleanOutline(points) {
  let pts = points.filter((p, i) => !same(p, points[(i + 1) % points.length]));
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      if (cross(a, b, c) === 0) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts;
}

function segmentsCross(a, b, c, d) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p, q, r) => cross(p, q, r) === 0 && Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0])
    && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  return on(c, d, a) || on(c, d, b) || on(a, b, c) || on(a, b, d);
}

/** True if no two non-adjacent edges touch. */
export function isSimple(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return false;
    }
  }
  return true;
}

/** Strictly inside or on the edges of triangle abc (any winding). */
function inTriangle(p, a, b, c) {
  const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** Triangles as index triples of a simple polygon wound clockwise on screen (area2 > 0). */
function earClip(pts) {
  const idx = pts.map((_, i) => i);
  const tris = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k - 1 + idx.length) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross(a, b, c) <= 0) continue; // reflex (or flat) corner: not an ear
      let blocked = false;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        if (inTriangle(pts[j], a, b, c)) { blocked = true; break; }
      }
      if (blocked) continue;
      tris.push([i0, i1, i2]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) return null;
  }
  if (idx.length === 3) tris.push(idx.slice());
  return tris;
}

/** Joins two index polygons that share the edge (u, v); null if they do not. */
function join(p, q) {
  for (let i = 0; i < p.length; i++) {
    const u = p[i], v = p[(i + 1) % p.length];
    for (let j = 0; j < q.length; j++) {
      if (q[j] !== v || q[(j + 1) % q.length] !== u) continue;
      // p from v around to u, then q from u around to v (skipping the shared ends)
      const out = [];
      for (let k = 0; k < p.length; k++) out.push(p[(i + 1 + k) % p.length]);
      for (let k = 2; k < q.length; k++) out.push(q[(j + k) % q.length]);
      return out;
    }
  }
  return null;
}

/**
 * Convex pieces of a drawn outline: { pieces: [[[x, y], ...], ...] } or { error } when the
 * outline crosses itself or has no area.
 */
export function decompose(points) {
  let pts = cleanOutline(points.map((p) => [p[0], p[1]]));
  if (pts.length < 3) return { error: 'A wall needs at least 3 corners.' };
  if (!isSimple(pts)) return { error: 'The outline crosses itself. Draw it without crossing lines.' };
  if (area2(pts) === 0) return { error: 'That wall has no area.' };
  if (area2(pts) < 0) pts = pts.reverse();
  if (!convexProblem(pts)) return { pieces: [pts] };
  // the result depends on where clipping starts: try every corner, keep the fewest pieces
  let best = null;
  for (let r = 0; r < pts.length; r++) {
    const rot = pts.slice(r).concat(pts.slice(0, r));
    const pieces = splitFrom(rot);
    if (pieces && (!best || pieces.length < best.length)) best = pieces;
    if (best && best.length === 2) break; // a concave outline never fits in fewer
  }
  if (!best) return { error: 'Could not split that outline. Try a simpler shape.' };
  return { pieces: best };
}

function splitFrom(pts) {
  const tris = earClip(pts);
  if (!tris) return null;
  let polys = tris;
  let merged = true;
  while (merged) {
    merged = false;
    outer:
    for (let a = 0; a < polys.length; a++) {
      for (let b = a + 1; b < polys.length; b++) {
        const j = join(polys[a], polys[b]);
        if (!j) continue;
        const shape = cleanOutline(j.map((i) => pts[i]));
        if (convexProblem(shape)) continue;
        polys[a] = j;
        polys.splice(b, 1);
        merged = true;
        break outer;
      }
    }
  }
  return polys.map((poly) => cleanOutline(poly.map((i) => [pts[i][0], pts[i][1]])));
}

/** Indices of the walls joined to wall `i` through shared edges (the pieces of one drawing). */
export function wallGroup(walls, i) {
  const key = (p) => `${p[0]},${p[1]}`;
  const edges = walls.map((w) => {
    const s = new Set();
    w.points.forEach((p, k) => {
      const q = w.points[(k + 1) % w.points.length];
      s.add(`${key(p)}|${key(q)}`); s.add(`${key(q)}|${key(p)}`);
    });
    return s;
  });
  const out = new Set([i]);
  const todo = [i];
  while (todo.length) {
    const a = todo.pop();
    for (let b = 0; b < walls.length; b++) {
      if (out.has(b)) continue;
      for (const e of edges[a]) if (edges[b].has(e)) { out.add(b); todo.push(b); break; }
    }
  }
  return [...out].sort((x, y) => x - y);
}
