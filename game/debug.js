// Debug overlay (key D, SPEC 1.16): collision polygons in red, tile grid, zone cells,
// ball radius, current state hash, FPS and a live event log. Key C separately draws the
// collision footprints over the sprites, for tuning footprints against the art.

import { CONFIG } from '../shared/config.js';
import { BALL, hashState } from '../shared/sim/index.js';

const LOG_LINES = 14;

function fmt(v) {
  return typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(1) : String(v);
}

export class DebugOverlay {
  constructor() {
    this.enabled = false;
    this.footprints = false;
    this.log = [];
    this.fps = 0;
    this.stats = { chunks: 0, sprites: 0 };
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'd' || e.key === 'D') this.enabled = !this.enabled;
      if (e.key === 'c' || e.key === 'C') this.footprints = !this.footprints;
    });
  }

  /** Call once per frame with the real frame time, for the FPS readout. */
  tick(seconds) {
    if (seconds <= 0) return;
    const k = Math.min(1, seconds * 2); // ~0.5 s smoothing
    this.fps += (1 / seconds - this.fps) * k;
  }

  /** Footprints over the sprites (key C): filled translucent shapes and the ground anchors. */
  drawFootprints(ctx, view) {
    const { map, camera, loop } = view;
    const px = 1 / camera.zoom;
    ctx.save();
    map.obstacles.forEach((o, i) => {
      if (!loop.state.obstacles[i].alive) return;
      ctx.fillStyle = 'rgba(255,40,40,0.35)';
      ctx.strokeStyle = '#ff2020';
      ctx.lineWidth = 1.5 * px;
      for (const sh of o.shapes) {
        ctx.beginPath();
        sh.points.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = '#ffff00';
      ctx.beginPath();
      ctx.moveTo(o.x - 4 * px, o.y); ctx.lineTo(o.x + 4 * px, o.y);
      ctx.moveTo(o.x, o.y - 4 * px); ctx.lineTo(o.x, o.y + 4 * px);
      ctx.stroke();
    });
    ctx.restore();
  }

  /** Feed every drained sim event here. */
  record(ev) {
    const parts = Object.keys(ev).filter((k) => k !== 'type').map((k) => `${k}=${fmt(ev[k])}`);
    this.log.push(`${ev.type} ${parts.join(' ')}`);
    if (this.log.length > LOG_LINES) this.log.shift();
  }

  drawWorld(ctx, view) {
    if (this.footprints) this.drawFootprints(ctx, view);
    if (!this.enabled) return;
    const { map, camera, loop, alpha } = view;
    const px = 1 / camera.zoom;
    const r = camera.viewRect();
    const grid = (step) => {
      const x0 = Math.max(0, Math.floor(r.x0 / step) * step), x1 = Math.min(map.width, r.x1);
      const y0 = Math.max(0, Math.floor(r.y0 / step) * step), y1 = Math.min(map.height, r.y1);
      ctx.beginPath();
      for (let x = x0; x <= x1; x += step) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      for (let y = y0; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.stroke();
    };
    ctx.save();
    ctx.lineWidth = px;
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    grid(CONFIG.TILE);
    ctx.strokeStyle = 'rgba(0,0,90,0.45)';
    ctx.lineWidth = 1.5 * px;
    grid(CONFIG.ZONE_CELL);

    ctx.strokeStyle = '#ff2020';
    ctx.lineWidth = 2 * px;
    const polys = [...map.walls, ...map.obstacles.flatMap((o) => o.shapes)];
    for (const poly of polys) {
      ctx.beginPath();
      poly.points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.stroke();
    }
    ctx.font = `${10 * px}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    map.obstacles.forEach((o, i) => {
      const live = loop.state.obstacles[i];
      if (!live.alive) return;
      const top = o.shapes.reduce((m, sh) => Math.min(m, sh.bounds[1]), Infinity);
      const label = `#${o.id} ${live.health.toFixed(1)}`;
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(label, o.x, top - 4 * px);
      ctx.fillText(label, o.x, top - 4 * px);
    });
    ctx.strokeStyle = '#ff2020';
    ctx.lineWidth = 2 * px;
    loop.state.balls.forEach((b, i) => {
      if (b.state !== BALL.RESTING && b.state !== BALL.MOVING) return;
      const [x, y] = loop.ballPos(i, alpha);
      ctx.beginPath();
      ctx.arc(x, y, CONFIG.BALL_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 1.5 * px, 0, Math.PI * 2);
      ctx.fillStyle = '#ff2020';
      ctx.fill();
    });
    ctx.restore();
  }

  drawScreen(ctx) {
    if (!this.enabled) return;
    const state = this.state;
    const ballLine = (b, i) =>
      `ball${i} x=${b.x.toFixed(2)} y=${b.y.toFixed(2)} v=${Math.hypot(b.vx, b.vy).toFixed(1)} state=${b.state} landed=${b.hasLanded ? 1 : 0}`;
    const lines = [
      `hash ${hashState(state)}  step ${state.step}  shotStep ${state.shotStep}`,
      ...state.balls.map(ballLine),
      `shots ${state.shotsUsed}/${state.shotLimit}  turn ${state.turn}  final ${state.finalShot}  ended ${state.ended}`,
      `fps ${this.fps.toFixed(0)}  chunks ${this.stats.chunks}  sprites ${this.stats.sprites}  particles ${this.effects ? this.effects.liveParticles() : 0}`,
      'C: footprints over sprites',
      '',
      ...this.log,
    ];
    ctx.save();
    ctx.font = '11px ui-monospace, monospace';
    ctx.textBaseline = 'top';
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    const top = 76; // below the HUD
    ctx.fillRect(8, top, w, lines.length * 14 + 8);
    ctx.fillStyle = '#d8ffd0';
    lines.forEach((l, i) => ctx.fillText(l, 14, top + 4 + i * 14));
    ctx.restore();
  }
}
