// Wind over arrows (display only): while a ball rolls over a working arrow or super arrow,
// white streaks blow across the ball in the arrow's direction; a super arrow blows harder.
// Reads the sim state, never changes it.
import { CONFIG } from '../shared/config.js';
import { decodeZone, DIRS } from '../shared/map/zones.js';
import { BALL } from '../shared/sim/index.js';

export const WIND = {
  arrow:      { perSecond: 45, speed: 170, len: [10, 16], alpha: 0.8, width: 2 },
  superArrow: { perSecond: 90, speed: 320, len: [14, 24], alpha: 0.95, width: 2.5 },
};

export class WindFx {
  /** effects: the Effects instance (owns the streaks); rt: the runtime map. */
  constructor(effects, rt) {
    this.fx = effects;
    this.rt = rt;
    this.carry = [];
  }

  /** Call once a frame with the sim state and each ball's drawn position. */
  update(state, positions, seconds) {
    const Z = CONFIG.ZONE_CELL, rt = this.rt;
    state.balls.forEach((b, i) => {
      if (b.state !== BALL.MOVING) { this.carry[i] = 0; return; }
      const cx = Math.floor(b.x / Z), cy = Math.floor(b.y / Z);
      if (cx < 0 || cy < 0 || cx >= rt.zonesW || cy >= rt.zonesH) return;
      const cell = cy * rt.zonesW + cx;
      const zone = decodeZone(rt.zones[cell]);
      const wind = WIND[zone.kind];
      if (!wind || state.zoneState.disabled[cell] !== 0) { this.carry[i] = 0; return; }
      this.carry[i] = (this.carry[i] || 0) + wind.perSecond * seconds;
      const n = Math.floor(this.carry[i]);
      this.carry[i] -= n;
      const [dx, dy] = DIRS[zone.dir];
      const [x, y] = positions[i] || [b.x, b.y];
      for (let k = 0; k < n; k++) this.gust(x, y, dx, dy, wind);
    });
  }

  /** One streak, starting a little upwind of the ball and off to one side. */
  gust(x, y, dx, dy, w) {
    const side = (Math.random() - 0.5) * 34, back = 10 + Math.random() * 14;
    const v = w.speed * (0.8 + Math.random() * 0.4);
    const len = w.len[0] + Math.random() * (w.len[1] - w.len[0]);
    this.fx.streak(x - dx * back - dy * side, y - dy * back + dx * side, dx * v, dy * v,
      { len, life: 0.3 + Math.random() * 0.25, width: w.width, color: '#ffffff' });
    const s = this.fx.streaks[this.fx.streaks.length - 1];
    if (s) s.alpha = w.alpha;
  }

  reset() {
    this.carry = [];
  }
}
