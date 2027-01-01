// Terrain and start zone drawing (SPEC 1.16): textures from the asset bundle, smoothed edges
// from smooth.js, and a cache of 512 px chunks so only visible chunks are drawn each frame.
// Shared by the game and the editor, so both look identical.

import { CONFIG } from '../config.js';
import { smoothPolygons, layerMask, LAYER_ORDER, BASE_TERRAIN } from './smooth.js';
import { drawVariation } from './variation.js';

export const CHUNK = 512;      // world px per chunk side
const CHUNK_RES = 1;           // canvas px per world px (art is 2 world px per pack pixel)
const BLEED = 2;               // world px each chunk overlaps its neighbours, so no seams show
const ART_SCALE = 0.5;         // default: art drawn at 2x (SPEC 1.15)
const T = CONFIG.TILE;

const patterns = new WeakMap(); // ctx -> Map(img -> pattern)

/** A repeating pattern of img at `scale` world px per image px, anchored at the world origin. */
export function patternFor(ctx, img, scale = ART_SCALE) {
  let m = patterns.get(ctx);
  if (!m) { m = new Map(); patterns.set(ctx, m); }
  const key = img;
  let entry = m.get(key);
  if (!entry || entry.scale !== scale) {
    const p = ctx.createPattern(img, 'repeat');
    if (p.setTransform) p.setTransform(new DOMMatrix().scale(scale));
    entry = { p, scale };
    m.set(key, entry);
  }
  return entry.p;
}

function terrainStyle(ctx, bundle, name) {
  const img = bundle.terrain[name];
  if (img) return patternFor(ctx, img);
  const t = bundle.manifest.terrain && bundle.manifest.terrain[name];
  return (t && t.fallbackColor) || '#f0f';
}

function fillPolys(ctx, polys, style) {
  if (polys.length === 0) return;
  ctx.beginPath();
  for (const p of polys) {
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
    ctx.closePath();
  }
  ctx.fillStyle = style;
  ctx.fill();
}

/** Start zone: exact tiles (placement uses tiles) with the checker pattern and a border. */
function drawStartZone(ctx, map, bundle, x0, y0, x1, y1) {
  const on = (tx, ty) => tx >= 0 && ty >= 0 && tx < map.tilesW && ty < map.tilesH && map.startZone[ty * map.tilesW + tx] === 1;
  const tx0 = Math.max(0, Math.floor(x0 / T)), tx1 = Math.min(map.tilesW - 1, Math.floor(x1 / T));
  const ty0 = Math.max(0, Math.floor(y0 / T)), ty1 = Math.min(map.tilesH - 1, Math.floor(y1 / T));
  const sz = bundle.manifest.startZone || {};
  ctx.beginPath();
  let any = false;
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) if (on(tx, ty)) { ctx.rect(tx * T, ty * T, T, T); any = true; }
  if (!any) return;
  if (bundle.start) {
    ctx.fillStyle = patternFor(ctx, bundle.start);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!on(tx, ty)) continue;
        ctx.fillRect(tx * T, ty * T, T / 2, T / 2);
        ctx.fillRect(tx * T + T / 2, ty * T + T / 2, T / 2, T / 2);
      }
    }
  }
  ctx.strokeStyle = sz.borderColor || '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!on(tx, ty)) continue;
      const x = tx * T, y = ty * T;
      if (!on(tx, ty - 1)) { ctx.moveTo(x, y + 1); ctx.lineTo(x + T, y + 1); }
      if (!on(tx, ty + 1)) { ctx.moveTo(x, y + T - 1); ctx.lineTo(x + T, y + T - 1); }
      if (!on(tx - 1, ty)) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + T); }
      if (!on(tx + 1, ty)) { ctx.moveTo(x + T - 1, y); ctx.lineTo(x + T - 1, y + T); }
    }
  }
  ctx.stroke();
}

/** Draws terrain (base fill, then smoothed layers) and the start zone for a world rect. */
export function drawGround(ctx, map, bundle, x0, y0, x1, y1) {
  ctx.fillStyle = terrainStyle(ctx, bundle, BASE_TERRAIN);
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  LAYER_ORDER.forEach((name, k) => {
    fillPolys(ctx, smoothPolygons(map, layerMask(map, k), x0, y0, x1, y1), terrainStyle(ctx, bundle, name));
  });
  if (bundle.manifest.groundVariation !== false) drawVariation(ctx, map, x0, y0, x1, y1);
  drawStartZone(ctx, map, bundle, x0, y0, x1, y1);
}

/** Lazily rendered 512 px chunks of the ground layer. */
export class GroundChunks {
  constructor(map, bundle) {
    this.map = map;
    this.bundle = bundle;
    this.cols = Math.ceil(map.width / CHUNK);
    this.rows = Math.ceil(map.height / CHUNK);
    this.cache = new Map();
    this.drawnLastFrame = 0;
  }

  chunk(cx, cy) {
    const key = cy * this.cols + cx;
    let c = this.cache.get(key);
    if (c) return c;
    const x0 = cx * CHUNK - BLEED, y0 = cy * CHUNK - BLEED;
    const w = Math.min(CHUNK, this.map.width - cx * CHUNK) + 2 * BLEED;
    const h = Math.min(CHUNK, this.map.height - cy * CHUNK) + 2 * BLEED;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * CHUNK_RES);
    canvas.height = Math.ceil(h * CHUNK_RES);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.scale(CHUNK_RES, CHUNK_RES);
    g.translate(-x0, -y0);
    drawGround(g, this.map, this.bundle, x0, y0, x0 + w, y0 + h);
    c = { canvas, x0, y0, w, h };
    this.cache.set(key, c);
    return c;
  }

  /** Renders every chunk ahead of play, a few at a time. onProgress(done, total). */
  async prerender(onProgress = () => {}) {
    const total = this.cols * this.rows;
    let done = 0;
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        this.chunk(cx, cy);
        onProgress(++done, total);
        if (done % 4 === 0) await new Promise((r) => setTimeout(r, 0)); // let the loading bar paint
      }
    }
  }

  /**
   * Forgets the chunks a terrain or start-zone change in world rect [x0, x1) x [y0, y1) touches
   * (the editor); they are drawn again on next use. Smoothed edges reach one tile further.
   */
  invalidate(x0, y0, x1, y1) {
    const m = CONFIG.TILE + BLEED;
    const cx0 = Math.max(0, Math.floor((x0 - m) / CHUNK)), cx1 = Math.min(this.cols - 1, Math.floor((x1 + m) / CHUNK));
    const cy0 = Math.max(0, Math.floor((y0 - m) / CHUNK)), cy1 = Math.min(this.rows - 1, Math.floor((y1 + m) / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.cache.delete(cy * this.cols + cx);
  }

  /** Draws the chunks that overlap the visible world rect [x0, x1) x [y0, y1). */
  draw(ctx, x0, y0, x1, y1) {
    const cx0 = Math.max(0, Math.floor(x0 / CHUNK)), cx1 = Math.min(this.cols - 1, Math.floor(x1 / CHUNK));
    const cy0 = Math.max(0, Math.floor(y0 / CHUNK)), cy1 = Math.min(this.rows - 1, Math.floor(y1 / CHUNK));
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    let n = 0;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = this.chunk(cx, cy);
        ctx.drawImage(c.canvas, c.x0, c.y0, c.w, c.h);
        n++;
      }
    }
    ctx.imageSmoothingEnabled = smooth;
    this.drawnLastFrame = n;
  }
}
