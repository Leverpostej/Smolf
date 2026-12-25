// Shot preview line: a ray from the ball, as long as PREVIEW_LENGTH times the power, that stops at walls and the map border
// only (ignores obstacles, terrain, zones and balls; shows no bounce). Pure.

import { CONFIG } from '../shared/config.js';

/** Preview length in world px for a power percentage (0..100). */
export function previewLength(power) {
  return (CONFIG.PREVIEW_LENGTH * power) / 100;
}

/** Smallest t in (0, maxT] where the ray p + t*d crosses segment a-b, else Infinity. */
function raySegment(px, py, dx, dy, a, b, maxT) {
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const denom = dx * ey - dy * ex;
  if (denom === 0) return Infinity;
  const wx = a[0] - px, wy = a[1] - py;
  const t = (wx * ey - wy * ex) / denom;
  const u = (wx * dy - wy * dx) / denom;
  return t > 0 && t <= maxT && u >= 0 && u <= 1 ? t : Infinity;
}

/**
 * map: runtime map. (x, y): ball center. (dirX, dirY): unit launch direction.
 * Returns { x, y, length, blocked }.
 */
export function castPreview(map, x, y, dirX, dirY, maxLength = CONFIG.PREVIEW_LENGTH) {
  let t = maxLength;
  // world border
  if (dirX > 0) t = Math.min(t, (map.width - x) / dirX);
  if (dirX < 0) t = Math.min(t, -x / dirX);
  if (dirY > 0) t = Math.min(t, (map.height - y) / dirY);
  if (dirY < 0) t = Math.min(t, -y / dirY);
  // walls
  for (const wall of map.walls) {
    const pts = wall.points;
    for (let i = 0; i < pts.length; i++) {
      t = Math.min(t, raySegment(x, y, dirX, dirY, pts[i], pts[(i + 1) % pts.length], t));
    }
  }
  t = Math.max(0, t);
  return { x: x + dirX * t, y: y + dirY * t, length: t, blocked: t < maxLength };
}
