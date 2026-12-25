// Frame drawing (SPEC 1.16 order): background, ground chunks (terrain + start zone), zones,
// walls, hole, then obstacles + balls + flag sorted by ground y, particles, aim overlay.
// Only what overlaps the view is drawn.

import { CONFIG } from '../shared/config.js';
import { castPreview, previewLength } from './preview.js';
import { drawWalls, drawZones, drawHole, drawFlag, drawObstacle, drawBall, obstacleBounds, visible } from '../shared/render/world.js';

const R = CONFIG.BALL_RADIUS;
const CULL_MARGIN = 64; // world px around the view still drawn (tall sprites, particles)

/** Placement preview: the ball where the player put it (always a valid spot). */
function drawPending(ctx, bundle, player, pending) {
  drawBall(ctx, bundle, player, pending.x, pending.y);
}

/** Yellow "your turn" ring around the active ball, gently pulsing; screen-constant line width. */
function drawTurnRing(ctx, x, y, zoom, time) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 5);
  ctx.save();
  ctx.lineWidth = 3 / zoom;
  ctx.strokeStyle = '#2b2a1f';
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.arc(x, y, R + 6 + 2 * pulse + 1.5 / zoom, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#ffe27a';
  ctx.beginPath();
  ctx.arc(x, y, R + 6 + 2 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Outline segments [x0, y0, x1, y1] around the start-zone tiles, built once per map. */
const startEdges = new WeakMap();
function startZoneEdges(map) {
  if (startEdges.has(map)) return startEdges.get(map);
  const T = CONFIG.TILE, segs = [];
  const on = (tx, ty) => tx >= 0 && ty >= 0 && tx < map.tilesW && ty < map.tilesH && map.startZone[ty * map.tilesW + tx] === 1;
  for (let ty = 0; ty < map.tilesH; ty++) {
    for (let tx = 0; tx < map.tilesW; tx++) {
      if (!on(tx, ty)) continue;
      const x = tx * T, y = ty * T;
      if (!on(tx, ty - 1)) segs.push([x, y, x + T, y]);
      if (!on(tx, ty + 1)) segs.push([x, y + T, x + T, y + T]);
      if (!on(tx - 1, ty)) segs.push([x, y, x, y + T]);
      if (!on(tx + 1, ty)) segs.push([x + T, y, x + T, y + T]);
    }
  }
  startEdges.set(map, segs);
  return segs;
}

/** Pulsing yellow outline around the start zone while the active player still has to place. */
function drawStartGlow(ctx, map, zoom, time) {
  const segs = startZoneEdges(map);
  const pulse = 0.5 + 0.5 * Math.sin(time * 5);
  ctx.save();
  ctx.lineCap = 'square';
  const path = () => { ctx.beginPath(); for (const [a, b, c, d] of segs) { ctx.moveTo(a, b); ctx.lineTo(c, d); } };
  path();
  ctx.strokeStyle = 'rgba(43,42,31,0.5)';
  ctx.lineWidth = (6 + 2 * pulse) / zoom;
  ctx.stroke();
  ctx.strokeStyle = '#ffe27a';
  ctx.lineWidth = (3 + 1.5 * pulse) / zoom;
  ctx.stroke();
  ctx.restore();
}

/** World-space part: preview line from the ball. */
function drawPreview(ctx, map, bx, by, aim, zoom) {
  // starts at the ball's edge; the power-scaled length is measured from there
  const end = castPreview(map, bx, by, aim.dirX, aim.dirY, R + previewLength(aim.power));
  ctx.save();
  ctx.setLineDash([6 / zoom, 6 / zoom]);
  ctx.lineWidth = 2.5 / zoom;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.moveTo(bx + aim.dirX * R, by + aim.dirY * R);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.setLineDash([]);
  // arrowhead at the end, pointing the way the ball will go
  const L = 15 / zoom, W = 9 / zoom, dx = aim.dirX, dy = aim.dirY;
  const tipX = end.x + dx * L * 0.35, tipY = end.y + dy * L * 0.35;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - dx * L - dy * W, tipY - dy * L + dx * W);
  ctx.lineTo(tipX - dx * L + dy * W, tipY - dy * L - dx * W);
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = 'rgba(40,20,10,0.6)';
  ctx.lineWidth = 1.5 / zoom;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Screen-space part: the power readout beside the ball (no rubber band). */
function drawPowerLabel(ctx, sx, sy, aim, viewW, viewH) {
  const full = aim && aim.power >= 100;
  ctx.save();
  if (aim) {
    const text = `${aim.power}%`;
    ctx.font = 'bold 15px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 14;
    // beside the ball, at right angles to the shot, so it never covers the preview line;
    // of the two sides, the upper one (the right one when the shot is straight up or down)
    let px = -aim.dirY, py = aim.dirX;
    if (py > 0.001 || (Math.abs(py) <= 0.001 && px < 0)) { px = -px; py = -py; }
    const off = w / 2 * Math.abs(px) + 12 * Math.abs(py) + 16;
    const cx = Math.min(viewW - w / 2 - 8, Math.max(w / 2 + 8, sx + px * off));
    const cy = Math.min(viewH - 20, Math.max(20, sy + py * off));
    const tx = cx - w / 2, ty = cy - 12;
    ctx.fillStyle = full ? 'rgba(150,20,10,0.85)' : 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.roundRect(tx, ty, w, 23, 11);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, ty + 12);
  }
  ctx.restore();
}

/**
 * view: { ctx, dpr, camera, map, ground (GroundChunks), bundle (asset bundle), loop, alpha, time,
 *         ballDisplay(i, alpha) -> { x, y, alpha } | null (where each ball is drawn),
 *         ballImage(i, x, y) -> canvas | null (optional: the rolled ball sprite at that spot),
 *         effects, aim (AimInput.current()), pending (placement or null), origin ([x, y] or null),
 *         debug }. Returns the number of sprites drawn (for the debug overlay).
 */
export function drawFrame(view) {
  const { ctx, dpr, camera, map, ground, bundle, loop, alpha } = view;
  const state = loop.state;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = map.backgroundColor || '#1b1f17';
  ctx.fillRect(0, 0, camera.viewW, camera.viewH);

  ctx.save();
  const [shakeX, shakeY] = view.effects.shakeOffset();
  ctx.translate(shakeX, shakeY);
  camera.apply(ctx);
  const rect = camera.viewRect();
  const cull = camera.viewRect(CULL_MARGIN);
  ground.draw(ctx, rect.x0, rect.y0, rect.x1, rect.y1);
  const zs = state.zoneState;
  drawZones(ctx, map, bundle, cull, (cell) => zs.disabled[cell] === true, view.time);
  drawWalls(ctx, map, bundle, cull);
  for (const h of map.holes) drawHole(ctx, h, bundle);

  // obstacles, smash pops, balls and the flag, sorted by ground y (SPEC 1.16)
  const fx = view.effects;
  const items = [];
  map.obstacles.forEach((o, i) => {
    if (!state.obstacles[i].alive) return;
    const b = obstacleBounds(o, bundle);
    if (visible(cull, b[0], b[1], b[2], b[3])) items.push({ y: o.y, k: 1, draw: () => drawObstacle(ctx, o, bundle, fx.flash(o.id)) });
  });
  for (const p of fx.activePops()) {
    const o = map.obstacles.find((q) => q.id === p.id);
    if (o) items.push({ y: o.y, k: 1, draw: () => drawObstacle(ctx, o, bundle, 0.6 * (1 - p.t), p.t) });
  }
  for (let i = 0; i < state.balls.length; i++) {
    const d = view.ballDisplay(i, alpha);
    if (!d || d.alpha <= 0) continue;
    items.push({ y: d.y, k: 2, draw: () => {
      ctx.globalAlpha = d.alpha;
      drawBall(ctx, bundle, i, d.x, d.y, view.ballImage ? view.ballImage(i, d.x, d.y) : null);
      ctx.globalAlpha = 1;
    } });
  }
  for (const h of map.holes) items.push({ y: h.y, k: 0, draw: () => drawFlag(ctx, h, bundle) });
  items.sort((a, b) => a.y - b.y || a.k - b.k);
  for (const it of items) it.draw();
  fx.drawParticles(ctx);
  if (view.startGlow) drawStartGlow(ctx, map, camera.zoom, view.time);
  if (view.pending) drawPending(ctx, bundle, state.turn, view.pending);
  if (view.ringAt) drawTurnRing(ctx, view.ringAt[0], view.ringAt[1], camera.zoom, view.time);
  const origin = view.origin;
  if (origin && view.aim && view.aim.aim) drawPreview(ctx, map, origin[0], origin[1], view.aim.aim, camera.zoom);
  if (view.debug) view.debug.drawWorld(ctx, view);
  ctx.restore();

  if (origin && view.aim) {
    const [sx, sy] = camera.toScreen(origin[0], origin[1]);
    drawPowerLabel(ctx, sx, sy, view.aim.aim, camera.viewW, camera.viewH);
  }
  if (view.debug) view.debug.drawScreen(ctx, view);
  return items.length;
}
