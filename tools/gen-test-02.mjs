// Generates maps/test-02.json: a big map (128 x 192 tiles, 60 obstacles) for the Stage 5
// navigation and performance checks. Seeded, so it is the same every run.
// Run: node tools/gen-test-02.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { encodeRuns } from '../shared/map/rle.js';
import { loadMap } from '../shared/map/loader.js';
import { clearance, pointInConvex } from '../shared/map/geometry.js';
import { formatMap } from './format-map.mjs';

const W = 128, H = 192, T = 16, Z = W / 2;
const GRASS = 0, ICE = 1, SAND = 2, WATER = 3;
const terrain = new Array(W * H).fill(GRASS);
const start = new Array(W * H).fill(0);
const zones = new Array(Z * (H / 2)).fill(0);
let seed = 20261221;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

const set = (grid, w, x, y, v) => { if (x >= 0 && y >= 0 && x < w && y < grid.length / w) grid[y * w + x] = v; };
const rect = (grid, w, x0, y0, x1, y1, v) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(grid, w, x, y, v); };
const blob = (cx, cy, rx, ry, v) => {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1 + (rnd() - 0.5) * 0.25) set(terrain, W, x, y, v);
    }
  }
};

// terrain: ponds, ice rinks, bunkers and a river with two grass crossings
blob(24, 150, 10, 7, WATER);
blob(100, 132, 12, 8, WATER);
blob(64, 40, 9, 6, WATER);
blob(30, 70, 12, 9, ICE);
blob(96, 60, 14, 10, ICE);
blob(64, 112, 16, 6, ICE);
blob(48, 168, 6, 4, SAND);
blob(84, 170, 7, 4, SAND);
blob(20, 30, 8, 6, SAND);
blob(108, 24, 7, 5, SAND);
blob(64, 20, 6, 3, SAND);
for (let x = 0; x < W; x++) {
  const y = 92 + Math.round(3 * Math.sin(x / 9));
  if ((x > 18 && x < 26) || (x > 98 && x < 106)) continue; // crossings
  rect(terrain, W, x, y, x, y + 2, WATER);
}
rect(start, W, 56, 180, 71, 187, 1);
rect(terrain, W, 54, 178, 73, 189, GRASS);

// zones (32 px cells): boost lanes up the sides, arrow fields, super arrows
for (let cy = 80; cy <= 86; cy++) zones[cy * Z + 6] = 1;
for (let cy = 80; cy <= 86; cy++) zones[cy * Z + 57] = 1;
rect(zones, Z, 28, 70, 35, 71, 2 + 6);      // arrows N in the middle
rect(zones, Z, 10, 30, 13, 33, 2 + 7);      // arrows NE
rect(zones, Z, 50, 30, 53, 33, 2 + 5);      // arrows NW
zones[52 * Z + 31] = 10 + 6;                // super arrows N past the river
zones[52 * Z + 32] = 10 + 6;
rect(zones, Z, 30, 16, 33, 16, 2 + 6);

// walls: funnels and banks
const walls = [
  [[880, 2720], [900, 2700], [980, 2800], [960, 2820]],
  [[1168, 2720], [1188, 2740], [1108, 2820], [1088, 2800]],
  [[300, 2300], [700, 2260], [704, 2284], [304, 2324]],
  [[1340, 2260], [1748, 2300], [1744, 2324], [1336, 2284]],
  [[960, 1960], [1088, 1960], [1088, 1984], [960, 1984]],
  [[200, 1300], [240, 1260], [420, 1440], [380, 1480]],
  [[1840, 1300], [1880, 1340], [1700, 1520], [1660, 1480]],
  [[900, 700], [1148, 700], [1148, 724], [900, 724]],
  [[860, 380], [900, 360], [960, 460], [920, 480]],
  [[1188, 360], [1128, 460], [1088, 440], [1148, 340]],
  [[1500, 900], [1600, 860], [1610, 884], [1510, 924]],
  [[460, 880], [560, 920], [550, 944], [450, 904]],
];

const hole = { x: 1024, y: 240 };
const base = {
  format: 'smashgolf-map', formatVersion: 1, id: 'test-02', name: 'Long Garden', author: 'smolf', mapVersion: 1,
  backgroundColor: '#2f4a12', world: { tilesW: W, tilesH: H }, shotLimit: 16, starThresholds: [30, 60, 100],
  terrain: { runs: encodeRuns(terrain) }, zones: { runs: encodeRuns(zones) }, startZone: { runs: encodeRuns(start) },
  walls: walls.map((points) => ({ points })), obstacles: [], hole,
};

// 60 obstacles: dry ground, clear of walls, the hole, the start zone and each other
const types = JSON.parse(readFileSync(new URL('../data/obstacle-types.json', import.meta.url)));
const want = [...Array(30).fill('gnome'), ...Array(20).fill('tree'), ...Array(10).fill('car')];
const placed = [];
const wallPolys = walls;
const ok = (type, x, y) => {
  const r = type === 'car' ? 48 : 24;
  if (x < r || y < r || x > W * T - r || y > H * T - r) return false;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -3; dx <= 3; dx++) {
    const tx = Math.floor(x / T) + dx, ty = Math.floor(y / T) + dy;
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
    if (terrain[ty * W + tx] === WATER || start[ty * W + tx]) return false;
  }
  if (Math.hypot(x - hole.x, y - hole.y) < 96) return false;
  for (const w of wallPolys) if (pointInConvex(w, x, y) || clearance(w, x, y) < r + 12) return false;
  for (const p of placed) if (Math.hypot(p.x - x, p.y - y) < r + (p.type === 'car' ? 48 : 24) + 8) return false;
  return true;
};
for (const type of want) {
  for (let tries = 0; tries < 5000; tries++) {
    const x = Math.round(40 + rnd() * (W * T - 80)), y = Math.round(160 + rnd() * (H * T - 520));
    if (!ok(type, x, y)) continue;
    placed.push({ type, x, y, flipX: rnd() < 0.5 });
    break;
  }
}
placed.sort((a, b) => a.y - b.y || a.x - b.x);
base.obstacles = placed.map((o, i) => ({ id: i + 1, ...o }));

const { warnings } = loadMap(base, types); // throws on any validation error
const out = new URL('../maps/test-02.json', import.meta.url);
writeFileSync(out, formatMap(base));
console.log(`wrote ${out.pathname}: ${base.obstacles.length} obstacles, ${warnings.length} warnings`);
for (const w of warnings) console.log('  warning', w.code, w.message);
