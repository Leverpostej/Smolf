// Generates maps/test-01.json (Stage 0 test map). Run: node tools/gen-test-01.mjs
import { writeFileSync } from 'node:fs';
import { encodeRuns } from '../shared/map/rle.js';
import { formatMap } from './format-map.mjs';

const W = 40, H = 40;
const GRASS = 0, ICE = 1, SAND = 2, WATER = 3;
const terrain = new Array(W * H).fill(GRASS);
const start = new Array(W * H).fill(0);
const zones = new Array((W / 2) * (H / 2)).fill(0);
const rect = (grid, w, x0, y0, x1, y1, v) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y * w + x] = v;
};

rect(terrain, W, 18, 12, 29, 19, ICE);     // ice rink in the middle
rect(terrain, W, 4, 14, 10, 19, SAND);     // bunker on the left
rect(terrain, W, 5, 13, 9, 13, SAND);      // rounded top of the bunker
rect(terrain, W, 26, 26, 33, 31, WATER);   // pond
rect(terrain, W, 14, 22, 14, 30, WATER);   // one-tile water strip
rect(start, W, 3, 33, 8, 37, 1);           // start zone, bottom left

const Z = W / 2;
rect(zones, Z, 4, 14, 5, 14, 1);           // two boost cells
rect(zones, Z, 10, 4, 12, 5, 2 + 7);       // arrow field pointing NE
rect(zones, Z, 16, 8, 16, 8, 10 + 6);      // one super arrow pointing N

const map = {
  format: 'smashgolf-map',
  formatVersion: 2,
  id: 'test-01',
  name: 'Test Lawn',
  author: 'smolf',
  mapVersion: 1,
  backgroundColor: '#5f7f10',
  world: { tilesW: W, tilesH: H },
  shotLimit: 6,
  starThresholds: [40, 80, 100],
  terrain: { runs: encodeRuns(terrain) },
  zones: { runs: encodeRuns(zones) },
  startZone: { runs: encodeRuns(start) },
  walls: [
    { points: [[96, 96], [112, 80], [208, 176], [192, 192]] },   // diagonal bar
    { points: [[480, 320], [560, 400], [480, 400]] },            // wedge
    { points: [[256, 480], [336, 448], [344, 464], [264, 496]] }, // angled slab
  ],
  obstacles: [
    { id: 1, type: 'gnome', x: 240, y: 560, flipX: false },
    { id: 2, type: 'gnome', x: 400, y: 240, flipX: true },
    { id: 3, type: 'tree', x: 128, y: 360, flipX: false },
    { id: 4, type: 'tree', x: 480, y: 160, flipX: false },
    { id: 5, type: 'car', x: 320, y: 120, flipX: false },
  ],
  holes: [{ x: 560, y: 72 }],
};

const out = new URL('../maps/test-01.json', import.meta.url);
writeFileSync(out, formatMap(map));
console.log('wrote', out.pathname);
