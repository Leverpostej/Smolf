// Convex polygon helpers. Polygons are arrays of [x, y]. "Clockwise on screen"
// (y down) means a positive doubled signed area as computed by area2().
// Only + - * / and Math.sqrt / abs / min / max, so results match everywhere.

/** Doubled signed area; > 0 means clockwise on screen. */
export function area2(points) {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s;
}

/**
 * Returns null if `points` is a simple convex polygon with at least 3 vertices,
 * otherwise a short reason. Collinear vertices are allowed; spikes are not.
 */
export function convexProblem(points) {
  if (!Array.isArray(points) || points.length < 3) return 'needs at least 3 points';
  for (const p of points) {
    if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      return 'points must be [x, y] numbers';
    }
  }
  const n = points.length;
  let sign = 0;
  let xFlips = 0, yFlips = 0, lastDx = 0, lastDy = 0, firstDx = 0, firstDy = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n], c = points[(i + 2) % n];
    const dx1 = b[0] - a[0], dy1 = b[1] - a[1];
    const dx2 = c[0] - b[0], dy2 = c[1] - b[1];
    if (dx1 === 0 && dy1 === 0) return 'has repeated points';
    const cross = dx1 * dy2 - dy1 * dx2;
    if (cross === 0 && dx1 * dx2 + dy1 * dy2 < 0) return 'folds back on itself';
    if (cross !== 0) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return 'is concave';
    }
    // a simple convex polygon changes x and y direction at most twice each
    if (dx1 !== 0) {
      const sx = dx1 > 0 ? 1 : -1;
      if (lastDx !== 0 && sx !== lastDx) xFlips++;
      if (firstDx === 0) firstDx = sx;
      lastDx = sx;
    }
    if (dy1 !== 0) {
      const sy = dy1 > 0 ? 1 : -1;
      if (lastDy !== 0 && sy !== lastDy) yFlips++;
      if (firstDy === 0) firstDy = sy;
      lastDy = sy;
    }
  }
  if (lastDx !== 0 && firstDx !== lastDx) xFlips++;
  if (lastDy !== 0 && firstDy !== lastDy) yFlips++;
  if (sign === 0 || area2(points) === 0) return 'has no area';
  if (xFlips > 2 || yFlips > 2) return 'crosses itself';
  return null;
}

/** Copy of `points` wound clockwise on screen. */
export function clockwise(points) {
  const pts = points.map((p) => [p[0], p[1]]);
  return area2(pts) < 0 ? pts.reverse() : pts;
}

/** Outward unit normal of each edge i (points[i] -> points[i+1]) of a clockwise polygon. */
export function edgeNormals(points) {
  const normals = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    normals.push([dy / len, -dx / len]);
  }
  return normals;
}

/** Strictly inside a clockwise convex polygon. */
export function pointInConvex(points, x, y) {
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 0) return false;
  }
  return true;
}

/** Distance from (x, y) to the polygon boundary. */
export function distToBoundary(points, x, y) {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = ((x - a[0]) * dx + (y - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const ex = a[0] + t * dx - x, ey = a[1] + t * dy - y;
    best = Math.min(best, Math.sqrt(ex * ex + ey * ey));
  }
  return best;
}

/** Signed clearance: negative when (x, y) is inside the polygon. */
export function clearance(points, x, y) {
  const d = distToBoundary(points, x, y);
  return pointInConvex(points, x, y) ? -d : d;
}

function project(points, ax, ay) {
  let min = Infinity, max = -Infinity;
  for (const p of points) {
    const v = p[0] * ax + p[1] * ay;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

/** Separating-axis test for two convex polygons. `touching` counts contact as overlap. */
export function convexOverlap(a, b, touching = false) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const ax = q[1] - p[1], ay = p[0] - q[0];
      const [amin, amax] = project(a, ax, ay);
      const [bmin, bmax] = project(b, ax, ay);
      if (touching ? (amax < bmin || bmax < amin) : (amax <= bmin || bmax <= amin)) return false;
    }
  }
  return true;
}

/** Axis-aligned rectangle as a clockwise polygon. */
export function rectPoly(x, y, w, h) {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** [minX, minY, maxX, maxY] */
export function bounds(points) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
  }
  return [x0, y0, x1, y1];
}
