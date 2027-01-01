// The border frame: stone walls drawn just outside the map's open edges. The sim already bounces
// the ball off the world's edges (collideBorder, at WALL_RESTITUTION), so the frame shows a wall
// exactly where one already acts. A side the author lined with walls of their own is left alone.
// Render only: no sim or map-format change.

export const FRAME = 16;        // world px: the frame's thickness, outside the map
const EDGE_TOL = 4;             // world px: a wall this close to an edge counts as lining it
const COVERED = 0.9;            // a side this much lined by the author's walls gets no frame

/** How much of [0, len) the intervals cover (0..1). */
function coverage(intervals, len) {
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0, end = 0;
  for (const [a, b] of intervals) {
    const lo = Math.max(a, end), hi = Math.min(b, len);
    if (hi > lo) { total += hi - lo; end = hi; }
  }
  return len > 0 ? total / len : 1;
}

/** Which sides the author's walls already line: { top, bottom, left, right } (true = lined). */
export function linedSides(map) {
  const W = map.width, H = map.height;
  const top = [], bottom = [], left = [], right = [];
  for (const wall of map.walls) {
    const [x0, y0, x1, y1] = wall.bounds;
    if (y0 <= EDGE_TOL) top.push([x0, x1]);
    if (y1 >= H - EDGE_TOL) bottom.push([x0, x1]);
    if (x0 <= EDGE_TOL) left.push([y0, y1]);
    if (x1 >= W - EDGE_TOL) right.push([y0, y1]);
  }
  return {
    top: coverage(top, W) >= COVERED, bottom: coverage(bottom, W) >= COVERED,
    left: coverage(left, H) >= COVERED, right: coverage(right, H) >= COVERED,
  };
}

/** The frame's rectangles [x0, y0, x1, y1] for the map's open sides (cheap: a pass over the walls). */
export function framePieces(map) {
  const W = map.width, H = map.height, F = FRAME;
  const lined = linedSides(map);
  const rects = [];
  if (!lined.top) rects.push([-F, -F, W + F, 0]);
  if (!lined.bottom) rects.push([-F, H, W + F, H + F]);
  // the side pieces reach into a corner only when the top or bottom piece is not there to fill it
  if (!lined.left) rects.push([-F, lined.top ? -F : 0, 0, lined.bottom ? H + F : H]);
  if (!lined.right) rects.push([W, lined.top ? -F : 0, W + F, lined.bottom ? H + F : H]);
  return rects;
}
