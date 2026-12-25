// Sand dust (display only): a puff when a rolling ball runs onto sand, and a trail of grains
// kicked up behind it while it moves fast through sand. Reads the sim state, never changes it.
import { CONFIG } from '../shared/config.js';
import { terrainAt } from '../shared/map/runtime.js';
import { BALL } from '../shared/sim/index.js';

const SAND = CONFIG.TERRAIN.sand.id;
export const SAND_COLORS = ['#f2e8b0', '#8c7c3c', '#d8c67a', '#6d6030', '#fff6cf'];
export const ENTER_MIN_SPEED = 40;  // px/s: slower than this rolls onto sand without a puff
export const TRAIL_MIN_SPEED = 140; // px/s: faster than this leaves a trail in sand
const TRAIL_PER_PX = 0.2;           // grains per px travelled at speed

export class SandDust {
  /** effects: the Effects instance (owns the particle pool); rt: the runtime map. */
  constructor(effects, rt) {
    this.fx = effects;
    this.rt = rt;
    this.onSand = [];  // per ball: was it on sand last frame
    this.carry = [];   // per ball: fractional grains owed to the trail
  }

  /** Call once a frame with the sim state and each ball's drawn position. */
  update(state, positions, seconds) {
    state.balls.forEach((b, i) => {
      const moving = b.state === BALL.MOVING;
      const [x, y] = positions[i] || [b.x, b.y];
      const sand = moving && terrainAt(this.rt, b.x, b.y) === SAND;
      const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (sand && !this.onSand[i] && speed >= ENTER_MIN_SPEED) this.puff(x, y, b.vx, b.vy, speed);
      if (sand && speed >= TRAIL_MIN_SPEED) {
        this.carry[i] = (this.carry[i] || 0) + speed * seconds * TRAIL_PER_PX * Math.min(2, speed / 400);
        const n = Math.floor(this.carry[i]);
        this.carry[i] -= n;
        if (n > 0) this.trail(x, y, b.vx, b.vy, speed, n);
      } else this.carry[i] = 0;
      this.onSand[i] = sand;
    });
  }

  /** Entering sand: a spray thrown forward and to the sides, bigger for faster balls. */
  puff(x, y, vx, vy, speed) {
    const dx = vx / speed, dy = vy / speed;
    const n = Math.min(40, 14 + Math.floor(speed / 25));
    this.fx.dust(x + dx * 6, y + 6, n, (k) => {
      const side = (Math.random() - 0.5) * 2.2;
      const v = 40 + Math.random() * (40 + speed * 0.35);
      return [(dx - dy * side) * v, (dy + dx * side) * v - 30];
    }, SAND_COLORS);
  }

  /** Moving fast in sand: grains kicked back and out behind the ball. */
  trail(x, y, vx, vy, speed, n) {
    const dx = vx / speed, dy = vy / speed;
    this.fx.dust(x - dx * 8, y + 6, n, () => {
      const side = (Math.random() - 0.5) * 1.6;
      const v = 20 + Math.random() * (20 + speed * 0.12);
      return [(-dx - dy * side) * v, (-dy + dx * side) * v - 18];
    }, SAND_COLORS);
  }

  /** A resync or restart: forget what each ball was on. */
  reset() {
    this.onSand = [];
    this.carry = [];
  }
}
