// Per-frame world drawing with art and fallbacks (SPEC 1.15, 1.16): walls, zones, hole, flag,
// obstacle sprites and balls. All in world px; the caller sets the camera transform.
// Shared by the game and the editor.

import { CONFIG } from '../config.js';
import { decodeZone } from '../map/zones.js';
import { patternFor } from './terrain.js';
import { framePieces } from './frame.js';
import { drawZoneIcon, drawObstacle as drawObstacleFallback } from './placeholder.js';

const Z = CONFIG.ZONE_CELL;
const R = CONFIG.BALL_RADIUS;
const ART_SCALE = 0.5;
const ZONE_KEY = { boost: 'boost', arrow: 'arrow', superArrow: 'superArrow' };

const fallback = (entry, c) => (entry && entry.fallbackColor) || c;

/** True if a world rect overlaps the view rect { x0, y0, x1, y1 }. */
export function visible(view, x0, y0, x1, y1) {
  return x1 >= view.x0 && x0 <= view.x1 && y1 >= view.y0 && y0 <= view.y1;
}

export function drawWalls(ctx, map, bundle, view) {
  const m = bundle.manifest.walls || {};
  ctx.fillStyle = bundle.wall ? patternFor(ctx, bundle.wall) : fallback(m, '#888');
  ctx.strokeStyle = m.outlineColor || 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const [x0, y0, x1, y1] of framePieces(map)) { // stone frame along the open edges
    if (!visible(view, x0, y0, x1, y1)) continue;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }
  for (const wall of map.walls) {
    const b = wall.bounds;
    if (!visible(view, b[0], b[1], b[2], b[3])) continue;
    ctx.beginPath();
    wall.points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawSpark(ctx, x, y, t) {
  const r = 3 + 1.5 * Math.sin(t);
  ctx.save();
  ctx.strokeStyle = '#fff6b0';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.restore();
}

/**
 * Zones in the view. disabled(cell) says whether an arrow cell is switched off right now
 * (pass null in the editor). Disabled arrows use the "off" art and get a twinkling spark.
 */
export function drawZones(ctx, map, bundle, view, disabled, time) {
  const mz = bundle.manifest.zones || {};
  const cx0 = Math.max(0, Math.floor(view.x0 / Z)), cx1 = Math.min(map.zonesW - 1, Math.floor(view.x1 / Z));
  const cy0 = Math.max(0, Math.floor(view.y0 / Z)), cy1 = Math.min(map.zonesH - 1, Math.floor(view.y1 / Z));
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const cell = cy * map.zonesW + cx;
      const zone = decodeZone(map.zones[cell]);
      if (zone.kind === 'none') continue;
      const off = zone.kind !== 'boost' && disabled !== null && disabled(cell);
      const key = off ? (zone.kind === 'arrow' ? 'arrowDisabled' : 'superArrowDisabled') : ZONE_KEY[zone.kind];
      const entry = bundle.zones[key];
      const dir = zone.kind === 'boost' ? 0 : zone.dir;
      const img = entry && entry.dirs[dir];
      const x = cx * Z + Z / 2, y = cy * Z + Z / 2;
      if (img) {
        const scale = (mz[key] && mz[key].scale) || ART_SCALE;
        const w = img.width * scale, h = img.height * scale;
        ctx.save();
        ctx.translate(x, y);
        if (entry.rotate[dir]) ctx.rotate((entry.rotate[dir] * Math.PI) / 4);
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.restore();
      } else {
        const color = off ? fallback(mz.arrowDisabled, '#8a8a86') : fallback(mz[ZONE_KEY[zone.kind]], '#ff0');
        drawZoneIcon(ctx, x, y, zone, color);
      }
      if (off) drawSpark(ctx, cx * Z + Z * (0.7 + 0.1 * Math.sin((time + cell) * 4.2)), cy * Z + Z * (0.28 + 0.1 * Math.cos((time + cell) * 5.4)), time * 6 + cell);
    }
  }
  ctx.imageSmoothingEnabled = smooth;
}

/** One hole (cup) at hole = { x, y }. */
export function drawHole(ctx, hole, bundle) {
  const { x, y } = hole;
  const m = bundle.manifest.hole || {};
  if (bundle.hole) {
    const s = m.scale || ART_SCALE, w = bundle.hole.width * s, h = bundle.hole.height * s;
    ctx.drawImage(bundle.hole, x - w / 2, y - h / 2, w, h);
    return;
  }
  ctx.fillStyle = fallback(m, '#111');
  ctx.beginPath();
  ctx.arc(x, y, CONFIG.HOLE_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** The flag stands in the hole; it is y-sorted with obstacles and balls at the hole's y. */
export function drawFlag(ctx, hole, bundle) {
  const { x, y } = hole;
  const m = bundle.manifest.hole || {};
  if (bundle.flag) {
    const s = m.flagScale || ART_SCALE;
    const [ax, ay] = m.flagAnchor || [0, bundle.flag.height];
    ctx.drawImage(bundle.flag, x - ax * s, y - ay * s, bundle.flag.width * s, bundle.flag.height * s);
    return;
  }
  ctx.strokeStyle = '#f4f4f4';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 40); ctx.stroke();
  ctx.fillStyle = '#e02020';
  ctx.beginPath(); ctx.moveTo(x, y - 40); ctx.lineTo(x + 16, y - 34); ctx.lineTo(x, y - 28); ctx.closePath(); ctx.fill();
}

/** World-space bounds of an obstacle as drawn (sprite or footprint), for culling. */
export function obstacleBounds(o, bundle) {
  const art = bundle.obstacles[o.type];
  const m = (bundle.manifest.obstacles || {})[o.type] || {};
  if (art && art.img) {
    const s = m.scale || ART_SCALE, [ax, ay] = m.anchor || [art.img.width / 2, art.img.height];
    const w = art.img.width * s;
    return [o.x - w, o.y - ay * s, o.x + w, o.y + (art.img.height - ay) * s];
  }
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const sh of o.shapes) b = [Math.min(b[0], sh.bounds[0]), Math.min(b[1], sh.bounds[1]), Math.max(b[2], sh.bounds[2]), Math.max(b[3], sh.bounds[3])];
  return [b[0] - 10, b[1] - 10, b[2] + 10, b[3] + 10]; // room for the label
}

/** An obstacle sprite at its ground anchor. flash: 0..1 white; pop: 0..1 smash pop or -1. */
export function drawObstacle(ctx, o, bundle, flash = 0, pop = -1) {
  const art = bundle.obstacles[o.type];
  if (!art || !art.img) { drawObstacleFallback(ctx, o, bundle.manifest, flash, pop); return; }
  const m = (bundle.manifest.obstacles || {})[o.type] || {};
  const s = m.scale || ART_SCALE;
  const [ax, ay] = m.anchor || [art.img.width / 2, art.img.height];
  ctx.save();
  ctx.translate(o.x, o.y);
  if (pop >= 0) { const k = 1 + 0.4 * pop; ctx.scale(k, k); ctx.globalAlpha = 1 - pop; }
  if (o.flipX) ctx.scale(-1, 1);
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  const w = art.img.width * s, h = art.img.height * s;
  ctx.drawImage(art.img, -ax * s, -ay * s, w, h);
  if (flash > 0) {
    ctx.globalAlpha *= flash;
    ctx.drawImage(art.white, -ax * s, -ay * s, w, h);
  }
  ctx.imageSmoothingEnabled = smooth;
  ctx.restore();
}

/** Ball i at (x, y): its sprite (or a shaded circle) over a soft ground shadow. */
/** Ball i at (x, y). image: optional replacement drawn at the sprite's size (the rolled look). */
export function drawBall(ctx, bundle, i, x, y, image = null) {
  ctx.beginPath();
  ctx.ellipse(x + 2, y + R * 0.75, R * 0.9, R * 0.45, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fill();
  const img = bundle.balls[i];
  const m = (bundle.manifest.balls || [])[i] || {};
  if (img) {
    const s = m.scale || ART_SCALE, w = img.width * s, h = img.height * s;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image || img, x - w / 2, y - h / 2, w, h);
    ctx.imageSmoothingEnabled = smooth;
    return;
  }
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.fillStyle = fallback(m, '#fff');
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x - R * 0.35, y - R * 0.35, R * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fill();
}
