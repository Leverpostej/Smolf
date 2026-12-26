// Pointer input (mouse and touch): slingshot aiming, taps, and camera gestures.
// - One finger / left button: aims when the player may aim, otherwise pans (look around).
// - A release inside the dead zone is a tap (places the ball), never a shot.
// - Two fingers: pan and pinch zoom. A second finger cancels any aim, and nothing fires until
//   every finger has lifted, so pinching and panning never fire a shot.
// - Desktop: wheel zooms at the cursor; middle button or Space + drag pans.

import { aimFromDrag } from './aim.js';

const WHEEL_ZOOM = 0.0015; // zoom factor per wheel delta unit (UI feel only)

export class AimInput {
  /**
   * canAim(): whether the local player may aim right now.
   * onFire(aim): called with the aimFromDrag() result on a valid release.
   * onTap(x, y): a press released inside the dead zone, in px inside the element.
   * onPan(dx, dy): drag the view by screen px. onZoom(factor, clientX, clientY).
   * keyTarget: where Space is watched (window in the browser; null in tests).
   */
  constructor(element, {
    canAim, onFire, onTap = () => {}, onPan = () => {}, onZoom = () => {}, onAimStart = () => {},
    keyTarget = typeof window !== 'undefined' ? window : null,
  }) {
    this.el = element;
    Object.assign(this, { canAim, onFire, onTap, onPan, onZoom, onAimStart });
    this.pointers = new Map(); // pointerId -> [x, y]
    this.drag = null;          // { id, sx, sy, cx, cy, mode: 'aim' | 'pan' | 'idle', moved }
    this.gesture = null;       // two-finger state { cx, cy, dist }
    this.cancelled = false;    // true after a second finger, until all fingers lift
    this.space = false;

    element.addEventListener('pointerdown', (e) => this.down(e));
    element.addEventListener('pointermove', (e) => this.move(e));
    element.addEventListener('pointerup', (e) => this.up(e, true));
    element.addEventListener('pointercancel', (e) => this.up(e, false));
    element.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.onZoom(Math.exp(-e.deltaY * WHEEL_ZOOM), ...this.local(e.clientX, e.clientY));
    }, { passive: false });
    element.addEventListener('auxclick', (e) => e.preventDefault());
    if (keyTarget) {
      keyTarget.addEventListener('keydown', (e) => {
        if (e.code === 'Space') { this.space = true; if (!e.target || e.target.tagName !== 'INPUT') e.preventDefault(); }
      });
      keyTarget.addEventListener('keyup', (e) => { if (e.code === 'Space') this.space = false; });
      keyTarget.addEventListener('blur', () => { this.space = false; });
    }
  }

  /** Current aim for drawing: { drag, aim } or null. */
  current() {
    if (!this.drag || this.drag.mode !== 'aim') return null;
    const d = this.drag;
    return { drag: d, aim: aimFromDrag(d.sx, d.sy, d.cx, d.cy) };
  }

  /** Client px -> px inside the element (taps and zoom centres must match the drawn picture). */
  local(x, y) {
    const r = this.el.getBoundingClientRect ? this.el.getBoundingClientRect() : null;
    return r ? [x - r.left, y - r.top] : [x, y];
  }

  twoFinger() {
    const [a, b] = [...this.pointers.values()];
    return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, dist: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  }

  down(e) {
    const middle = e.pointerType === 'mouse' && e.button === 1;
    if (e.pointerType === 'mouse' && e.button !== 0 && !middle) return;
    if (middle) e.preventDefault();
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    try { this.el.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
    if (this.pointers.size === 2) {
      this.drag = null;
      this.cancelled = true;
      this.gesture = this.twoFinger();
      return;
    }
    if (this.pointers.size > 2 || this.cancelled) return;
    let mode = 'pan';
    if (!middle && !this.space && this.canAim()) mode = 'aim';
    this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, mode, moved: false };
    if (mode === 'aim') this.onAimStart(); // the moment the finger or button goes down
  }

  move(e) {
    if (!this.pointers.has(e.pointerId)) return;
    const [px, py] = this.pointers.get(e.pointerId);
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.gesture && this.pointers.size === 2) {
      const g = this.twoFinger();
      this.onPan(g.cx - this.gesture.cx, g.cy - this.gesture.cy);
      if (this.gesture.dist > 0 && g.dist > 0) this.onZoom(g.dist / this.gesture.dist, ...this.local(g.cx, g.cy));
      this.gesture = g;
      return;
    }
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    d.cx = e.clientX;
    d.cy = e.clientY;
    if (!d.moved && aimFromDrag(d.sx, d.sy, d.cx, d.cy)) d.moved = true; // left the dead zone
    if (d.mode === 'pan' && d.moved) this.onPan(e.clientX - px, e.clientY - py);
  }

  up(e, released) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.gesture = null;
    const d = this.drag;
    if (d && d.id === e.pointerId) {
      this.drag = null;
      if (released && !this.cancelled) {
        const aim = aimFromDrag(d.sx, d.sy, e.clientX, e.clientY);
        if (!aim && !d.moved) this.onTap(...this.local(e.clientX, e.clientY));
        else if (aim && d.mode === 'aim' && this.canAim()) this.onFire(aim);
      }
    }
    if (this.pointers.size === 0) this.cancelled = false;
  }
}
