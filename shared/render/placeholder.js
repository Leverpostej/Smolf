// Placeholder map drawing (Stage 0): flat colored tiles, outlined polygons, circles.
// Draws in world px; the caller sets up the canvas transform. Real art arrives in Stage 5.

import { CONFIG } from '../config.js';
import { decodeZone, DIRS } from '../map/zones.js';

const T = CONFIG.TILE;
const Z = CONFIG.ZONE_CELL;
const TERRAIN_NAMES = Object.keys(CONFIG.TERRAIN).sort((a, b) => CONFIG.TERRAIN[a].id - CONFIG.TERRAIN[b].id);

function color(entry, fallback) {
  return (entry && entry.fallbackColor) || fallback;
}

function terrainColors(assets) {
  return TERRAIN_NAMES.map((name) => color(assets.terrain && assets.terrain[name], '#f0f'));
}

export function drawTerrainTile(ctx, rt, assets, tx, ty) {
  ctx.fillStyle = terrainColors(assets)[rt.terrain[ty * rt.tilesW + tx]];
  ctx.fillRect(tx * T, ty * T, T, T);
}

export function drawTerrain(ctx, rt, assets) {
  const colors = terrainColors(assets);
  for (let ty = 0; ty < rt.tilesH; ty++) {
    for (let tx = 0; tx < rt.tilesW; tx++) {
      ctx.fillStyle = colors[rt.terrain[ty * rt.tilesW + tx]];
      ctx.fillRect(tx * T, ty * T, T, T);
    }
  }
}

export function drawStartZone(ctx, rt, assets) {
  const on = (tx, ty) => tx >= 0 && ty >= 0 && tx < rt.tilesW && ty < rt.tilesH && rt.startZone[ty * rt.tilesW + tx] === 1;
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  for (let ty = 0; ty < rt.tilesH; ty++) {
    for (let tx = 0; tx < rt.tilesW; tx++) {
      if (!on(tx, ty)) continue;
      ctx.fillRect(tx * T, ty * T, T / 2, T / 2);
      ctx.fillRect(tx * T + T / 2, ty * T + T / 2, T / 2, T / 2);
    }
  }
  ctx.strokeStyle = (assets.startZone && assets.startZone.borderColor) || '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let ty = 0; ty < rt.tilesH; ty++) {
    for (let tx = 0; tx < rt.tilesW; tx++) {
      if (!on(tx, ty)) continue;
      const x = tx * T, y = ty * T;
      if (!on(tx, ty - 1)) { ctx.moveTo(x, y); ctx.lineTo(x + T, y); }
      if (!on(tx, ty + 1)) { ctx.moveTo(x, y + T); ctx.lineTo(x + T, y + T); }
      if (!on(tx - 1, ty)) { ctx.moveTo(x, y); ctx.lineTo(x, y + T); }
      if (!on(tx + 1, ty)) { ctx.moveTo(x + T, y); ctx.lineTo(x + T, y + T); }
    }
  }
  ctx.stroke();
}

function arrowHead(ctx, cx, cy, dx, dy, size) {
  const px = -dy, py = dx; // perpendicular
  ctx.moveTo(cx + dx * size, cy + dy * size);
  ctx.lineTo(cx - dx * size * 0.4 + px * size * 0.7, cy - dy * size * 0.4 + py * size * 0.7);
  ctx.lineTo(cx - dx * size * 0.4 - px * size * 0.7, cy - dy * size * 0.4 - py * size * 0.7);
  ctx.closePath();
}

/** One zone icon centered at (x, y) in world px. zone: decodeZone() result. */
export function drawZoneIcon(ctx, x, y, zone, fill) {
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (zone.kind === 'boost') {
    ctx.arc(x, y, Z * 0.3, 0, Math.PI * 2);
  } else {
    const [dx, dy] = DIRS[zone.dir];
    if (zone.kind === 'arrow') arrowHead(ctx, x, y, dx, dy, Z * 0.32);
    else { arrowHead(ctx, x - dx * 6, y - dy * 6, dx, dy, Z * 0.26); arrowHead(ctx, x + dx * 6, y + dy * 6, dx, dy, Z * 0.26); }
  }
  ctx.fill();
  ctx.stroke();
}

export function drawZones(ctx, rt, assets) {
  const zc = assets.zones || {};
  for (let cy = 0; cy < rt.zonesH; cy++) {
    for (let cx = 0; cx < rt.zonesW; cx++) {
      const zone = decodeZone(rt.zones[cy * rt.zonesW + cx]);
      if (zone.kind === 'none') continue;
      drawZoneIcon(ctx, cx * Z + Z / 2, cy * Z + Z / 2, zone, color(zc[zone.kind], '#ff0'));
    }
  }
}

function polyPath(ctx, points) {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
}

export function drawWalls(ctx, rt, assets) {
  ctx.fillStyle = color(assets.walls, '#888');
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 2;
  for (const wall of rt.walls) { polyPath(ctx, wall.points); ctx.fill(); ctx.stroke(); }
}

export function drawHole(ctx, hole, assets) {
  const { x, y } = hole;
  ctx.fillStyle = color(assets.hole, '#111');
  ctx.beginPath();
  ctx.arc(x, y, CONFIG.HOLE_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath(); // flag pole + pennant
  ctx.moveTo(x, y); ctx.lineTo(x, y - 40);
  ctx.stroke();
  ctx.fillStyle = '#e02020';
  ctx.beginPath(); ctx.moveTo(x, y - 40); ctx.lineTo(x + 16, y - 34); ctx.lineTo(x, y - 28); ctx.closePath(); ctx.fill();
}

/**
 * One obstacle with fallback visuals: its footprint filled with the type color and a label.
 * flash: 0..1 white overlay. pop: 0..1 progress of the smash pop (grows and fades), or -1.
 */
export function drawObstacle(ctx, o, assets, flash = 0, pop = -1) {
  const oc = (assets.obstacles && assets.obstacles[o.type]) || {};
  ctx.save();
  if (pop >= 0) {
    const s = 1 + 0.4 * pop;
    ctx.globalAlpha = 1 - pop;
    ctx.translate(o.x, o.y);
    ctx.scale(s, s);
    ctx.translate(-o.x, -o.y);
  }
  ctx.fillStyle = color(oc, '#c0c');
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1.5;
  for (const sh of o.shapes) { polyPath(ctx, sh.points); ctx.fill(); ctx.stroke(); }
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flash})`;
    for (const sh of o.shapes) { polyPath(ctx, sh.points); ctx.fill(); }
  }
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(o.type, o.x, o.y);
  ctx.restore();
}

export function drawObstacles(ctx, rt, assets) {
  const sorted = rt.obstacles.slice().sort((a, b) => a.y - b.y || a.id - b.id);
  for (const o of sorted) drawObstacle(ctx, o, assets);
}

/** Draws the map in 1.16 order. With withObstacles = false the caller draws them (y-sorted). */
export function drawMap(ctx, rt, assets, withObstacles = true) {
  ctx.fillStyle = rt.backgroundColor || '#000';
  ctx.fillRect(0, 0, rt.width, rt.height);
  drawTerrain(ctx, rt, assets);
  drawStartZone(ctx, rt, assets);
  drawZones(ctx, rt, assets);
  drawWalls(ctx, rt, assets);
  for (const h of rt.holes) drawHole(ctx, h, assets);
  if (withObstacles) drawObstacles(ctx, rt, assets);
}
