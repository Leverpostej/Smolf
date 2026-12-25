// Rolling ball look (presentation only; the sim has no spin). Each ball keeps a 3D orientation
// that turns by distance / BALL_RADIUS around the axis across its path, so a slow ball turns
// slowly and the roll always follows the direction of travel. Every frame the sprite is
// redrawn on its own pixel grid: lighting and outline come from the art unchanged, and six
// spots fixed on the ball's surface (one per face, like dice pips) turn over with it, so a few
// are always in view whichever way it rolls. Spots use a deeper shade of the ball's own color.
import { CONFIG } from '../shared/config.js';

const R = CONFIG.BALL_RADIUS;
const TELEPORT = 3 * R;      // a bigger jump in one frame (placement, a reset) does not roll
const SPOT = 0.9;            // |coordinate| above which a surface point is inside a spot
const DEEPEN = 0.5;          // how far a spot pixel moves toward the ball's darkest color
// start tilted, so the spots are not lined up with the pixel grid at rest
const START = [0.8536, -0.1464, 0.5, -0.1464, 0.8536, 0.5, -0.5, -0.5, 0.7071];

/** Largest block size (4, 2 or 1) the image is drawn in, so the marks match the art's pixels. */
function blockSize(data, w, h) {
  for (const k of [4, 2]) {
    let ok = w % k === 0 && h % k === 0;
    for (let y = 0; ok && y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = (y * w + x) * 4, b = (Math.floor(y / k) * k * w + Math.floor(x / k) * k) * 4;
        if (data[a] !== data[b] || data[a + 1] !== data[b + 1] || data[a + 2] !== data[b + 2] || data[a + 3] !== data[b + 3]) { ok = false; break; }
      }
    }
    if (ok) return k;
  }
  return 1;
}

/** Rotate the 3x3 row-major matrix m by angle around unit axis (ax, ay, 0): m = rot * m. */
export function rotate(m, ax, ay, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  const r = [
    t * ax * ax + c, t * ax * ay, s * ay,
    t * ax * ay, t * ay * ay + c, -s * ax,
    -s * ay, s * ax, c,
  ];
  const out = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    out[i * 3 + j] = r[i * 3] * m[j] + r[i * 3 + 1] * m[3 + j] + r[i * 3 + 2] * m[6 + j];
  }
  // renormalize the rows so rounding cannot slowly stretch the ball over a long match
  for (let i = 0; i < 3; i++) {
    const n = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
    out[i * 3] /= n; out[i * 3 + 1] /= n; out[i * 3 + 2] /= n;
  }
  return out;
}

export class BallRoll {
  /** img: the ball sprite (or null: then frame() returns null and the plain drawing is used). */
  constructor(img) {
    this.m = START.slice();
    this.last = null;
    this.dirty = true;
    this.canvas = null;
    if (!img || typeof document === 'undefined') return;
    const w = img.width, h = img.height;
    const src = document.createElement('canvas');
    src.width = w; src.height = h;
    const sctx = src.getContext('2d');
    sctx.drawImage(img, 0, 0);
    let data;
    try { data = sctx.getImageData(0, 0, w, h).data; } catch { return; } // tainted: plain sprite
    const k = blockSize(data, w, h);
    const gw = w / k, gh = h / k;
    // cells: the ball's colored pixels (opaque, not the black outline), with their sphere point
    let x0 = gw, y0 = gh, x1 = -1, y1 = -1;
    const base = [];
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const i = (gy * k * w + gx * k) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      base.push([r, g, b, a]);
      if (a > 200 && r + g + b > 60) {
        x0 = Math.min(x0, gx); y0 = Math.min(y0, gy); x1 = Math.max(x1, gx); y1 = Math.max(y1, gy);
      }
    }
    if (x1 < 0) return;
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
    const rx = (x1 - x0 + 1) / 2 + 0.5, ry = (y1 - y0 + 1) / 2 + 0.5; // the outline is the rim
    this.cells = [];
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const [r, g, b, a] = base[gy * gw + gx];
      if (!(a > 200 && r + g + b > 60)) continue;
      const nx = (gx + 0.5 - cx) / rx, ny = (gy + 0.5 - cy) / ry;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      this.cells.push({ i: gy * gw + gx, nx, ny, nz });
    }
    // the darkest colored pixel of the art: spots lean toward it
    let dark = null;
    for (const c of this.cells) {
      const p = base[c.i];
      if (!dark || p[0] + p[1] + p[2] < dark[0] + dark[1] + dark[2]) dark = p;
    }
    this.dark = dark;
    this.gw = gw; this.gh = gh;
    this.base = base;
    this.canvas = document.createElement('canvas');
    this.canvas.width = gw; this.canvas.height = gh;
    this.ctx = this.canvas.getContext('2d');
    this.out = this.ctx.createImageData(gw, gh);
    base.forEach(([r, g, b, a], i) => this.out.data.set([r, g, b, a], i * 4));
  }

  /** Roll to the ball's drawn position (world px). */
  moveTo(x, y) {
    if (this.last) {
      const dx = x - this.last[0], dy = y - this.last[1];
      const d = Math.hypot(dx, dy);
      if (d > 1e-3 && d < TELEPORT) {
        // rolling on the ground seen from above (z toward the viewer): axis = (-dy, dx, 0) / d
        this.m = rotate(this.m, -dy / d, dx / d, d / R);
        this.dirty = true;
      }
    }
    this.last = [x, y];
  }

  /** Forget the last position (the next move will not roll), e.g. when a match starts. */
  reset() {
    this.last = null;
  }

  /** The rolled sprite as a small canvas at the art's grid size, or null if unavailable. */
  frame() {
    if (!this.canvas) return null;
    if (this.dirty) {
      const m = this.m, d = this.out.data;
      for (const c of this.cells) {
        // the surface point under this pixel, in the ball's own frame (m transposed)
        const bx = m[0] * c.nx + m[3] * c.ny + m[6] * c.nz;
        const by = m[1] * c.nx + m[4] * c.ny + m[7] * c.nz;
        const bz = m[2] * c.nx + m[5] * c.ny + m[8] * c.nz;
        const marked = Math.abs(bx) > SPOT || Math.abs(by) > SPOT || Math.abs(bz) > SPOT;
        const [r, g, b, a] = this.base[c.i];
        const k = marked ? DEEPEN : 0, q = this.dark;
        d[c.i * 4] = r + (q[0] - r) * k; d[c.i * 4 + 1] = g + (q[1] - g) * k; d[c.i * 4 + 2] = b + (q[2] - b) * k;
        d[c.i * 4 + 3] = a;
      }
      this.ctx.putImageData(this.out, 0, 0);
      this.dirty = false;
    }
    return this.canvas;
  }
}
