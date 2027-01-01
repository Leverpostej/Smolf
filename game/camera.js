// Camera: follows a target with easing, clamps to the map, and supports free look (pan and
// zoom by the player). Zoom is a factor on top of a base scale that fits ~744 world px on the
// screen's short side: 1 is the default view, MAX_ZOOM the closest, and the minimum is
// whichever is smaller of "the whole map fits" and 0.4. UI only; never touches the sim.

import { FRAME } from '../shared/render/frame.js';

const FOLLOW_RATE = 6;   // 1/s, how quickly the camera catches up to its target
const ZOOM_RATE = 8;     // 1/s, how quickly the zoom eases to its target
const VIEW_WORLD = 744;  // world px across the short side of the screen at zoom 1 (was 440; 30% further out twice, 2026-12-21)
const BASE_MIN = 0.35, BASE_MAX = 1.48; // the old 0.6 and 2.5, scaled the same way
const MAX_ZOOM = 2, MIN_ZOOM_CAP = 0.4;
const EDGE = FRAME;      // world px the view may show beyond each map edge: the border frame

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.z = 1;            // current zoom factor
    this.targetZ = 1;      // zoom factor being eased to
    this.base = 1;         // css px per world px at zoom 1
    this.viewW = 1;
    this.viewH = 1;
    this.free = false;     // true while the player looks around; auto-follow is paused
    this.map = null;
  }

  get zoom() { return this.base * this.z; }

  setMap(map) {
    this.map = map;
    this.clampZoom();
  }

  resize(viewW, viewH) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.base = Math.max(BASE_MIN, Math.min(BASE_MAX, Math.min(viewW, viewH) / VIEW_WORLD));
    this.clampZoom();
    this.clamp();
  }

  /** Zoom factor at which the whole map (or a w x h world rect) fits the view. */
  fitZoom(w = this.map.width + 2 * EDGE, h = this.map.height + 2 * EDGE) {
    return Math.min(this.viewW / w, this.viewH / h) / this.base;
  }

  minZoom() {
    return this.map ? Math.min(this.fitZoom(), MIN_ZOOM_CAP) : MIN_ZOOM_CAP;
  }

  clampZoom() {
    const lo = this.minZoom();
    this.z = Math.max(lo, Math.min(MAX_ZOOM, this.z));
    this.targetZ = Math.max(lo, Math.min(MAX_ZOOM, this.targetZ));
  }

  clamp() {
    const map = this.map;
    if (!map) return;
    const halfW = this.viewW / (2 * this.zoom), halfH = this.viewH / (2 * this.zoom);
    const W = map.width + 2 * EDGE, H = map.height + 2 * EDGE; // the map plus its frame
    this.x = W <= 2 * halfW ? map.width / 2 : Math.max(halfW - EDGE, Math.min(map.width + EDGE - halfW, this.x));
    this.y = H <= 2 * halfH ? map.height / 2 : Math.max(halfH - EDGE, Math.min(map.height + EDGE - halfH, this.y));
  }

  jumpTo(x, y, z = this.targetZ) {
    this.x = x;
    this.y = y;
    this.z = this.targetZ = z;
    this.clampZoom();
    this.clamp();
  }

  /** Eases toward (x, y) and the target zoom. With free look on, only the zoom eases. */
  follow(x, y, seconds) {
    const kz = 1 - Math.exp(-ZOOM_RATE * seconds);
    this.z += (this.targetZ - this.z) * kz;
    if (!this.free) {
      const k = 1 - Math.exp(-FOLLOW_RATE * seconds);
      this.x += (x - this.x) * k;
      this.y += (y - this.y) * k;
    }
    this.clampZoom();
    this.clamp();
  }

  /** Back to following, at zoom z (default 1). */
  recenter(z = 1) {
    this.free = false;
    this.targetZ = z;
    this.clampZoom();
  }

  /** Free look: the whole map. */
  overview() {
    this.free = true;
    this.targetZ = this.fitZoom();
    this.clampZoom();
    this.x = this.map.width / 2;
    this.y = this.map.height / 2;
  }

  /** Free look: drag the world by a screen delta. */
  panBy(dx, dy) {
    this.free = true;
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }

  /** Free look: zoom by a factor, keeping the world point under screen (sx, sy) in place. */
  zoomAt(factor, sx, sy) {
    this.free = true;
    const [wx, wy] = this.toWorld(sx, sy);
    this.z = this.targetZ = this.z * factor;
    this.clampZoom();
    this.x = wx - (sx - this.viewW / 2) / this.zoom;
    this.y = wy - (sy - this.viewH / 2) / this.zoom;
    this.clamp();
  }

  /** Sets ctx so that drawing in world px lands on screen (call after the DPR transform). */
  apply(ctx) {
    ctx.translate(this.viewW / 2, this.viewH / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.x, -this.y);
  }

  /** The visible world rect, with a margin in world px. */
  viewRect(margin = 0) {
    const hw = this.viewW / (2 * this.zoom) + margin, hh = this.viewH / (2 * this.zoom) + margin;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }

  toWorld(sx, sy) {
    return [(sx - this.viewW / 2) / this.zoom + this.x, (sy - this.viewH / 2) / this.zoom + this.y];
  }

  toScreen(x, y) {
    return [(x - this.x) * this.zoom + this.viewW / 2, (y - this.y) * this.zoom + this.viewH / 2];
  }
}
