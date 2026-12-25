// Ball collisions (SPEC 1.5). Pure functions; mutate the ball in place.
// A ball is { x, y, vx, vy }. Polygons are runtime polygons { points, normals, bounds }.
// Return value: null when there is no overlap, else { impact, x, y } where impact is the
// approach speed -(v·n) before reflection (0 if already separating) and x, y the contact point.

import { CONFIG } from '../config.js';

const R = CONFIG.BALL_RADIUS;

/** Overlap response along unit normal (nx, ny) with penetration depth `overlap`. */
function respond(ball, nx, ny, overlap, e, cx, cy) {
  const vn = ball.vx * nx + ball.vy * ny;
  let impact = 0;
  if (vn < 0) {
    impact = -vn;
    const k = (1 + e) * vn;
    ball.vx -= k * nx;
    ball.vy -= k * ny;
  }
  ball.x += nx * overlap;
  ball.y += ny * overlap;
  return { impact, x: cx, y: cy };
}

/** Ball vs convex polygon (clockwise on screen, outward edge normals). */
export function collidePolygon(ball, poly, e) {
  const b = poly.bounds;
  const x = ball.x, y = ball.y;
  if (x + R <= b[0] || x - R >= b[2] || y + R <= b[1] || y - R >= b[3]) return null;
  const pts = poly.points, nrm = poly.normals, n = pts.length;

  // signed distance of the center beyond each edge
  let maxSep = -Infinity, maxI = 0;
  for (let i = 0; i < n; i++) {
    const sep = (x - pts[i][0]) * nrm[i][0] + (y - pts[i][1]) * nrm[i][1];
    if (sep > maxSep) { maxSep = sep; maxI = i; }
  }
  if (maxSep >= R) return null;

  if (maxSep <= 0) {
    // center inside: leave through the edge with the smallest penetration
    const nx = nrm[maxI][0], ny = nrm[maxI][1];
    return respond(ball, nx, ny, R - maxSep, e, x - maxSep * nx, y - maxSep * ny);
  }

  // center outside: closest point on the boundary
  let best = Infinity, bx = 0, by = 0, bi = 0, onEdge = false;
  for (let i = 0; i < n; i++) {
    const a = pts[i], c = pts[i + 1 < n ? i + 1 : 0];
    const dx = c[0] - a[0], dy = c[1] - a[1];
    let t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
    let inner = true;
    if (t <= 0) { t = 0; inner = false; } else if (t >= 1) { t = 1; inner = false; }
    const px = a[0] + t * dx, py = a[1] + t * dy;
    const d2 = (x - px) * (x - px) + (y - py) * (y - py);
    if (d2 < best) { best = d2; bx = px; by = py; bi = i; onEdge = inner; }
  }
  const dist = Math.sqrt(best);
  if (dist >= R) return null;
  let nx, ny;
  if (onEdge) { nx = nrm[bi][0]; ny = nrm[bi][1]; }           // edge hit: edge normal
  else { nx = (x - bx) / dist; ny = (y - by) / dist; }          // corner hit: corner-to-center
  return respond(ball, nx, ny, R - dist, e, bx, by);
}

/**
 * Ball vs the four implicit world-border walls. Calls onHit(contact) for each side touched.
 * Returns true if the ball overlapped any side.
 */
export function collideBorder(ball, width, height, e, onHit) {
  let touched = false;
  const sides = [
    [ball.x < R, 1, 0, R - ball.x, 0, ball.y],
    [ball.x > width - R, -1, 0, ball.x - (width - R), width, ball.y],
    [ball.y < R, 0, 1, R - ball.y, ball.x, 0],
    [ball.y > height - R, 0, -1, ball.y - (height - R), ball.x, height],
  ];
  for (const [hit, nx, ny, overlap, cx, cy] of sides) {
    if (!hit) continue;
    touched = true;
    onHit(respond(ball, nx, ny, overlap, e, cx, cy));
  }
  return touched;
}

/**
 * Ball vs ball, equal mass (SPEC 1.5). n points from a to b. If they approach, exchange the
 * impulse j = (1 + e) * ((va - vb)·n) / 2; then each ball moves out by half the overlap.
 * Returns null when apart, else { impact, x, y } with the contact midpoint.
 */
export function collideBalls(a, b, e) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= 4 * R * R) return null;
  const d = Math.sqrt(d2);
  const nx = d === 0 ? 1 : dx / d, ny = d === 0 ? 0 : dy / d; // coincident centers: push along +x
  const approach = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  let impact = 0;
  if (approach > 0) {
    impact = approach;
    const j = ((1 + e) * approach) / 2;
    a.vx -= j * nx; a.vy -= j * ny;
    b.vx += j * nx; b.vy += j * ny;
  }
  const half = (2 * R - d) / 2;
  a.x -= nx * half; a.y -= ny * half;
  b.x += nx * half; b.y += ny * half;
  return { impact, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
