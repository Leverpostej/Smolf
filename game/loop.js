// Fixed-timestep driver: accumulates real time, runs whole sim steps, never skips or
// merges them. A per-frame cap spreads catch-up (e.g. after a hidden tab) over several frames.
// `speed` is the fast-forward factor: it only changes how many steps run per frame.

import { CONFIG } from '../shared/config.js';
import { step, isShotDone } from '../shared/sim/index.js';

const MAX_STEPS_PER_FRAME = 24; // UI pacing only; 3x real time while catching up

export class FixedLoop {
  constructor(state) {
    this.state = state;
    this.acc = 0;
    this.speed = 1; // fast-forward factor (UI): steps per real second = speed / DT
    this.prev = state.balls.map((b) => [b.x, b.y]); // positions before the latest step
  }

  /** Call right after a shot is fired, so the shot starts from a clean accumulator. */
  shotStarted() {
    this.acc = 0;
    this.snapshot();
  }

  snapshot() {
    this.state.balls.forEach((b, i) => { this.prev[i] = [b.x, b.y]; });
  }

  /** Advance by real elapsed seconds. Returns the interpolation factor 0..1. */
  advance(seconds) {
    if (isShotDone(this.state)) {
      this.acc = 0;
      this.snapshot();
      return 1;
    }
    this.acc += seconds * this.speed;
    let n = 0;
    while (this.acc >= CONFIG.DT && n < MAX_STEPS_PER_FRAME * this.speed) {
      this.snapshot();
      step(this.state);
      this.acc -= CONFIG.DT;
      n++;
      if (isShotDone(this.state)) { this.acc = 0; this.snapshot(); return 1; }
    }
    return Math.min(1, this.acc / CONFIG.DT);
  }

  /** Interpolated render position of ball i. */
  ballPos(i, alpha) {
    const b = this.state.balls[i], p = this.prev[i];
    return [p[0] + (b.x - p[0]) * alpha, p[1] + (b.y - p[1]) * alpha];
  }
}
