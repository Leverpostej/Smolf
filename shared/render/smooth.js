// Smoothed terrain edges (SPEC 1.16): marching squares over the tile grid. Pure geometry, so
// it runs in Node tests. Physics always uses whole tiles; this only changes what is drawn.
//
// Samples sit at tile centers; a cell spans four neighbouring centers. Each cell becomes a
// polygon cut at edge midpoints, so a square corner is cut by a diagonal at most
// 0.354 tile from it: the drawn edge stays within half a tile of the physics boundary.
// Saddles (two diagonal tiles) stay split, matching tiles that only touch at a corner.

import { CONFIG } from '../config.js';

/**
 * Terrain draw order: grass is the base fill; each later layer is drawn with a mask that also
 * includes every layer after it, so two non-grass terrains never leave a grass gap between them.
 */
export const BASE_TERRAIN = 'grass';
export const LAYER_ORDER = ['ice', 'sand', 'water'];

/** Mask for layer k: tiles whose terrain is that layer or any later one. */
export function layerMask(map, k) {
  const ids = LAYER_ORDER.slice(k).map((name) => CONFIG.TERRAIN[name].id);
  return (i) => ids.includes(map.terrain[i]);
}

// cell-local corner and midpoint positions (0..1)
const TL = [0, 0], TR = [1, 0], BR = [1, 1], BL = [0, 1];
const T = [0.5, 0], R = [1, 0.5], B = [0.5, 1], L = [0, 0.5];

// case = tl*8 + tr*4 + br*2 + bl*1 -> filled polygons in the cell
export const CASES = [
  [],
  [[L, B, BL]],
  [[B, R, BR]],
  [[L, R, BR, BL]],
  [[T, TR, R]],
  [[T, TR, R], [L, B, BL]],
  [[T, TR, BR, B]],
  [[L, T, TR, BR, BL]],
  [[TL, T, L]],
  [[TL, T, B, BL]],
  [[TL, T, L], [B, R, BR]],
  [[TL, T, R, BR, BL]],
  [[TL, TR, R, L]],
  [[TL, TR, R, B, BL]],
  [[TL, TR, BR, B, L]],
  [[TL, TR, BR, BL]],
];

/**
 * Polygons (world px) covering the smoothed region where inMask(tileIndex) is true, for the
 * cells that overlap the world rect [x0, x1) x [y0, y1). Tiles outside the map copy the
 * nearest edge tile, so regions run cleanly off the border.
 */
export function smoothPolygons(map, inMask, x0, y0, x1, y1) {
  const t = CONFIG.TILE;
  const W = map.tilesW, H = map.tilesH;
  const at = (tx, ty) => inMask(Math.min(H - 1, Math.max(0, ty)) * W + Math.min(W - 1, Math.max(0, tx)));
  // cell (i, j) spans tile centers i..i+1, j..j+1, i.e. world x from (i + 0.5) t to (i + 1.5) t
  const i0 = Math.max(-1, Math.floor(x0 / t - 1.5)), i1 = Math.min(W - 1, Math.ceil(x1 / t - 0.5));
  const j0 = Math.max(-1, Math.floor(y0 / t - 1.5)), j1 = Math.min(H - 1, Math.ceil(y1 / t - 0.5));
  const polys = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const c = (at(i, j) ? 8 : 0) | (at(i + 1, j) ? 4 : 0) | (at(i + 1, j + 1) ? 2 : 0) | (at(i, j + 1) ? 1 : 0);
      if (c === 0) continue;
      const ox = (i + 0.5) * t, oy = (j + 0.5) * t;
      for (const poly of CASES[c]) polys.push(poly.map(([u, v]) => [ox + u * t, oy + v * t]));
    }
  }
  return polys;
}

/** Point in a polygon (even-odd), for tests and tools. */
export function pointInPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
