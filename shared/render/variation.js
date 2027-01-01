// Ground variety (drawn into the terrain chunks, so game and editor look the same): soft light
// and shade patches, dithered on the art's pixel grid, and sparse small details per terrain
// (grass tufts and flowers, sand pebbles and ripples, ice sparkles and cracks, water glints).
// Everything is placed by a hash of the tile position: a map always looks the same. Render only;
// it never touches the sim.

import { CONFIG } from '../config.js';

const T = CONFIG.TILE;
const P = 2;                 // world px per art pixel (art is drawn at 2x)
const PATCH = 4;             // world px per light-patch cell (2 art px)
const PATCH_SCALE = 112;     // world px between the noise lattice points: the patch size
const LEVELS = [             // dithered light levels, darkest to lightest (the middle draws nothing)
  'rgba(10,30,20,0.085)', 'rgba(10,30,20,0.045)', null, 'rgba(255,255,220,0.05)', 'rgba(255,255,220,0.095)',
];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/** 32-bit hash of integers (deterministic, no Math.random). */
function hash(x, y, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const unit = (x, y, seed) => hash(x, y, seed) / 4294967296;

/** Smooth value noise in [0, 1) at world point (x, y). */
function noise(x, y) {
  const gx = x / PATCH_SCALE, gy = y / PATCH_SCALE;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = unit(ix, iy, 7), b = unit(ix + 1, iy, 7), c = unit(ix, iy + 1, 7), d = unit(ix + 1, iy + 1, 7);
  const top = a + (b - a) * sx, bottom = c + (d - c) * sx;
  return top + (bottom - top) * sy;
}

/** Light and shade patches over the world rect, dithered in 4 px cells. */
function drawPatches(ctx, x0, y0, x1, y1) {
  const paths = LEVELS.map(() => []);
  const cx0 = Math.floor(x0 / PATCH), cx1 = Math.ceil(x1 / PATCH);
  const cy0 = Math.floor(y0 / PATCH), cy1 = Math.ceil(y1 / PATCH);
  for (let cy = cy0; cy < cy1; cy++) {
    for (let cx = cx0; cx < cx1; cx++) {
      const v = noise(cx * PATCH + 2, cy * PATCH + 2) * 1.35 - 0.175; // spread, so the ends are reached
      const d = BAYER[((cy & 3) << 2) | (cx & 3)];
      const level = Math.max(0, Math.min(LEVELS.length - 1, Math.floor(v * (LEVELS.length - 1) + d)));
      if (LEVELS[level]) paths[level].push(cx, cy);
    }
  }
  paths.forEach((cells, level) => {
    if (cells.length === 0) return;
    ctx.fillStyle = LEVELS[level];
    ctx.beginPath();
    for (let i = 0; i < cells.length; i += 2) ctx.rect(cells[i] * PATCH, cells[i + 1] * PATCH, PATCH, PATCH);
    ctx.fill();
  });
}

// Small details as art-pixel maps: each character is a palette key; '.' is empty.
const DETAILS = {
  grass: {
    chance: 0.16,
    palette: { d: '#4ea748', k: '#3e9142', l: '#8ccd55', w: '#f6f3e4', y: '#ffd84a', p: '#ff9ec4' },
    shapes: [
      [12, ['d.d', 'kdk']],                 // tuft
      [10, ['.l.', 'dld', 'k.k']],           // taller tuft
      [8, ['d..d', '.dd.']],                 // low blades
      [6, ['l.l', '.k.']],                   // light sprig
      [2, ['.w.', 'wyw', '.w.']],            // daisy
      [1, ['.p.', 'pyp', '.p.']],            // pink flower
    ],
  },
  sand: {
    chance: 0.12,
    palette: { d: '#8e8e50', l: '#c2c28a', m: '#b7b77a', s: '#9a9a58' },
    shapes: [
      [8, ['ll', 'dd']],                     // pebble
      [5, ['.l.', 'ldd', '.d.']],            // round pebble
      [8, ['mmm.', '...m']],                 // ripple
      [6, ['.mm', 'm..']],                   // short ripple
      [5, ['s.s']],                          // grains
    ],
  },
  ice: {
    chance: 0.09,
    palette: { w: '#f4fdff', c: '#cceefa', k: '#7ebade' },
    shapes: [
      [6, ['.w.', 'www', '.w.']],            // sparkle
      [5, ['c.', '.w']],                     // glint
      [4, ['k...', '.k..', '.k..', '..kk']], // hairline crack
      [3, ['..k', 'kk.', '..k']],            // crack fork
    ],
  },
  water: {
    chance: 0.06,
    palette: { l: '#82c4f0', w: '#bee8fa' },
    shapes: [
      [6, ['lww']],                          // glint
      [4, ['.l.', 'l.l']],                   // ripple
    ],
  },
};

const NAMES = Object.keys(CONFIG.TERRAIN).reduce((m, name) => { m[CONFIG.TERRAIN[name].id] = name; return m; }, []);

function pick(shapes, r) {
  const total = shapes.reduce((n, s) => n + s[0], 0);
  let x = r * total;
  for (const s of shapes) { x -= s[0]; if (x < 0) return s[1]; }
  return shapes[shapes.length - 1][1];
}

/** Sparse details inside tiles whose four neighbours are the same terrain (so none sit on an edge). */
function drawDetails(ctx, map, x0, y0, x1, y1) {
  const W = map.tilesW, H = map.tilesH, terr = map.terrain;
  const tx0 = Math.max(1, Math.floor(x0 / T)), tx1 = Math.min(W - 2, Math.floor(x1 / T));
  const ty0 = Math.max(1, Math.floor(y0 / T)), ty1 = Math.min(H - 2, Math.floor(y1 / T));
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const t = terr[ty * W + tx];
      const spec = DETAILS[NAMES[t]];
      if (!spec || unit(tx, ty, 11) >= spec.chance) continue;
      if (terr[ty * W + tx - 1] !== t || terr[ty * W + tx + 1] !== t || terr[(ty - 1) * W + tx] !== t || terr[(ty + 1) * W + tx] !== t) continue;
      const rows = pick(spec.shapes, unit(tx, ty, 13));
      const flip = unit(tx, ty, 17) < 0.5;
      const wPx = rows[0].length * P, hPx = rows.length * P;
      const ox = tx * T + P + Math.floor(unit(tx, ty, 19) * ((T - 2 * P - wPx) / P + 1)) * P;
      const oy = ty * T + P + Math.floor(unit(tx, ty, 23) * ((T - 2 * P - hPx) / P + 1)) * P;
      rows.forEach((row, ry) => {
        for (let rx = 0; rx < row.length; rx++) {
          const ch = row[flip ? row.length - 1 - rx : rx];
          if (ch === '.') continue;
          ctx.fillStyle = spec.palette[ch];
          ctx.fillRect(ox + rx * P, oy + ry * P, P, P);
        }
      });
    }
  }
}

/** Draws the ground variety over terrain already drawn in the world rect. */
export function drawVariation(ctx, map, x0, y0, x1, y1) {
  drawPatches(ctx, x0, y0, x1, y1);
  drawDetails(ctx, map, x0, y0, x1, y1);
}
