// One map being played (hot-seat or online): sim state, fixed-step loop, placement and
// shooting, event draining and the camera target. UI code reaches the sim only through placeBall
// and fireShot. Online, `local` is this device's player and `gate()` says whether the network
// lets it aim now; remote shots arrive through the net session, which calls shotStarted().

import { CONFIG } from '../shared/config.js';
import { createState, placeBall, fireShot, isShotDone, isValidPlacement, BALL } from '../shared/sim/index.js';
import { FixedLoop } from './loop.js';
import { Effects } from './effects.js';
import { SandDust } from './sanddust.js';
import { WindFx } from './windfx.js';

/** Bounding box of the start zone in world px: [x0, y0, x1, y1]. */
function startZoneBox(rt) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let ty = 0; ty < rt.tilesH; ty++) {
    for (let tx = 0; tx < rt.tilesW; tx++) {
      if (rt.startZone[ty * rt.tilesW + tx] !== 1) continue;
      x0 = Math.min(x0, tx); y0 = Math.min(y0, ty); x1 = Math.max(x1, tx + 1); y1 = Math.max(y1, ty + 1);
    }
  }
  return [x0 * CONFIG.TILE, y0 * CONFIG.TILE, x1 * CONFIG.TILE, y1 * CONFIG.TILE];
}

const SNAP_PX = 24; // a placement tap this close to a valid spot snaps onto it
const inPlay = (b) => b.state === BALL.RESTING || b.state === BALL.MOVING;

// Water return (presentation only; the sim already put the ball back when it splashed):
// the ball is hidden while the splash plays, then reappears at the splash spot and slides
// back to its spot. The turn is handed over only after this finishes.
const WATER_HIDE_S = 1.0;
const WATER_SLIDE_S = 0.6;
const ease = (t) => 1 - (1 - t) * (1 - t) * (1 - t);

export class Match {
  /** { rt, assets, firstShooter, names: [string, string], local (online: 0 or 1), gate() } */
  constructor({ rt, assets, firstShooter, names, local = null, gate = null }) {
    this.rt = rt;
    this.names = names;
    this.state = createState(rt, firstShooter);
    this.loop = new FixedLoop(this.state);
    this.effects = new Effects(assets, rt);
    this.sandDust = new SandDust(this.effects, rt);
    this.windFx = new WindFx(this.effects, rt);
    this.startBox = startZoneBox(rt);
    this.startCenter = [(this.startBox[0] + this.startBox[2]) / 2, (this.startBox[1] + this.startBox[3]) / 2];
    this.pending = null; // { x, y, valid }: where an unplaced ball would go; locks when the drag starts
    this.paused = false; // true while a banner (pass the device) is up
    this.clock = 0;      // seconds of real time since the match began
    this.waterAnims = []; // { p, sx, sy, t0 }
    this.local = local;   // null in hot-seat
    this.gate = gate;
  }

  /** Online: is it this device's player's turn? (Always true in hot-seat.) */
  myTurn() {
    return this.local === null || this.state.turn === this.local;
  }

  /** A remote shot was applied to the sim. */
  shotStarted() {
    this.loop.shotStarted();
  }

  /** The sim state was replaced by the host's (resync or rejoin): restart smoothing and effects. */
  adopted() {
    this.loop.acc = 0;
    this.loop.snapshot();
    this.waterAnims = [];
    this.pending = null;
    this.sandDust.reset();
    this.windFx.reset();
  }

  /** True while a presentation sequence (a water return) still plays. */
  busy() {
    return this.waterAnims.length > 0;
  }

  /**
   * Where ball i is drawn: { x, y, alpha } or null if it is not drawn. Follows the sim, except
   * during a water return.
   */
  ballDisplay(i, alpha) {
    const b = this.state.balls[i];
    const anim = this.waterAnims.find((a) => a.p === i);
    if (anim) {
      const t = this.clock - anim.t0;
      if (t < WATER_HIDE_S) return null;
      const k = ease(Math.min(1, (t - WATER_HIDE_S) / WATER_SLIDE_S));
      const [tx, ty] = inPlay(b) ? this.loop.ballPos(i, alpha) : [b.preShotX, b.preShotY];
      const fade = inPlay(b) ? 1 : 1 - Math.max(0, (k - 0.6) / 0.4); // a never-landed ball fades away
      return { x: anim.sx + (tx - anim.sx) * k, y: anim.sy + (ty - anim.sy) * k, alpha: fade };
    }
    if (!inPlay(b)) return null;
    const [x, y] = this.loop.ballPos(i, alpha);
    return { x, y, alpha: 1 };
  }

  /** Whose turn the HUD shows: the shooter until a water return has finished. */
  shownTurn() {
    return this.busy() && this.state.shooter >= 0 ? this.state.shooter : this.state.turn;
  }

  activeBall() { return this.state.balls[this.state.turn]; }

  placing() {
    const s = this.state;
    return isShotDone(s) && !s.ended && this.activeBall().state === BALL.UNPLACED;
  }

  canAim() {
    const s = this.state;
    if (this.paused || this.busy() || !isShotDone(s) || s.ended || !this.myTurn()) return false;
    if (this.gate && !this.gate()) return false;
    return this.activeBall().state === BALL.RESTING || (this.placing() && this.pending !== null && this.pending.valid);
  }

  /** A tap at world (wx, wy): moves the ball to be placed. */
  /** snap: how far (world px) a tap may miss and still snap onto a valid spot. True if the ball was put down. */
  tap(wx, wy, snap = SNAP_PX) {
    if (this.paused || !this.placing() || !this.myTurn()) return false;
    const spot = this.nearestPlacement(Math.round(wx), Math.round(wy), snap);
    if (spot) this.pending = { x: spot[0], y: spot[1], valid: true }; // a tap that misses the zone does nothing
    return !!spot;
  }

  /**
   * The valid placement closest to (x, y): the spot itself, else the nearest one within
   * SNAP_PX (a tap at the zone's edge, or where the ball would touch a wall). Null if none.
   */
  nearestPlacement(x, y, snap = SNAP_PX) {
    const ok = (px, py) => isValidPlacement(this.state, this.state.turn, px, py);
    if (ok(x, y)) return [x, y];
    for (let r = 1; r <= snap; r++) {
      let best = null, bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; // this ring only
          const d = dx * dx + dy * dy;
          if (d < bestD && ok(x + dx, y + dy)) { best = [x + dx, y + dy]; bestD = d; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** Fires the aimed shot. Returns { placement, vx, vy } if it fired (to send online), else null. */
  fire(aim) {
    const s = this.state;
    if (!this.canAim()) return null;
    let placement = null;
    if (this.placing()) {
      if (!placeBall(s, s.turn, this.pending.x, this.pending.y)) return null;
      placement = [this.pending.x, this.pending.y];
      this.pending = null;
    }
    if (!fireShot(s, s.turn, aim.vx, aim.vy)) return null;
    this.loop.shotStarted();
    return { placement, vx: aim.vx, vy: aim.vy };
  }

  /** Advances the sim by real seconds. Returns { alpha, events } with this frame's events. */
  advance(seconds) {
    const alpha = this.loop.advance(this.paused ? 0 : seconds);
    this.clock += seconds;
    const events = this.state.events.slice();
    this.state.events.length = 0;
    for (const ev of events) {
      this.effects.handle(ev);
      if (ev.type === 'waterSplash') {
        this.waterAnims = this.waterAnims.filter((a) => a.p !== ev.player);
        this.waterAnims.push({ p: ev.player, sx: ev.x, sy: ev.y, t0: this.clock });
      }
    }
    this.waterAnims = this.waterAnims.filter((a) => this.clock - a.t0 < WATER_HIDE_S + WATER_SLIDE_S);
    if (seconds > 0 && !this.paused) {
      const shown = this.state.balls.map((b, i) => this.loop.ballPos(i, alpha));
      this.sandDust.update(this.state, shown, Math.min(seconds, 0.1));
      this.windFx.update(this.state, shown, Math.min(seconds, 0.1));
    }
    this.effects.update(Math.min(seconds, 0.1));
    return { alpha, events };
  }

  /** Where the aim and preview start: the active ball, or the placement spot. */
  aimOrigin(alpha) {
    const b = this.activeBall();
    if (inPlay(b)) return this.loop.ballPos(this.state.turn, alpha);
    if (this.placing() && this.pending) return [this.pending.x, this.pending.y];
    return null;
  }

  /**
   * Camera target: during a shot the shooter's ball while it moves, then any ball still moving
   * (a knocked partner ball); between shots the active ball, or the start zone while placing.
   */
  cameraTarget(alpha, fallback) {
    const s = this.state;
    for (const a of this.waterAnims) { // follow a water return: the splash, then the slide back
      const d = this.ballDisplay(a.p, alpha);
      return d ? [d.x, d.y] : [a.sx, a.sy];
    }
    if (!isShotDone(s)) {
      if (s.balls[s.shooter].state === BALL.MOVING) return this.loop.ballPos(s.shooter, alpha);
      const other = s.balls.findIndex((b) => b.state === BALL.MOVING);
      if (other >= 0) return this.loop.ballPos(other, alpha);
    }
    if (s.ended) return fallback;
    const b = this.activeBall();
    if (b.state === BALL.UNPLACED) return this.startCenter;
    return inPlay(b) ? this.loop.ballPos(s.turn, alpha) : fallback;
  }
}
