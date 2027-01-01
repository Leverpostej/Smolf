// Stage 5 render checks that run in Node: smoothed terrain edges stay within half a tile of the
// physics boundary. Run: node tests/render.test.mjs
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { CONFIG } from '../shared/config.js';
import { framePieces, linedSides, FRAME } from '../shared/render/frame.js';
import { smoothPolygons, pointInPolygon, layerMask, LAYER_ORDER, CASES } from '../shared/render/smooth.js';

const T = CONFIG.TILE;
const NAMES = Object.keys(CONFIG.TERRAIN);
const idOf = (name) => CONFIG.TERRAIN[name].id;

/** Seeded blobby terrain: a few random rectangles of each kind over grass. */
function randomMap(seed, W = 14, H = 12) {
  let s = seed >>> 0;
  const rnd = (n) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s % n; };
  const terrain = new Array(W * H).fill(idOf('grass'));
  for (let k = 0; k < 14; k++) {
    const id = 1 + rnd(3), x = rnd(W), y = rnd(H), w = 1 + rnd(5), h = 1 + rnd(5);
    for (let ty = y; ty < Math.min(H, y + h); ty++) for (let tx = x; tx < Math.min(W, x + w); tx++) terrain[ty * W + tx] = id;
  }
  for (let k = 0; k < 10; k++) terrain[rnd(W * H)] = rnd(4); // single-tile specks and saddles
  return { tilesW: W, tilesH: H, width: W * T, height: H * T, terrain };
}

/** Terrain the renderer shows at (x, y): the last layer whose smoothed mask contains it. */
function visibleAt(map, layers, x, y) {
  let shown = idOf('grass');
  layers.forEach((polys, k) => { if (polys.some((p) => pointInPolygon(p, x, y))) shown = idOf(LAYER_ORDER[k]); });
  return shown;
}

/** Distance from (x, y) to the nearest tile of terrain id (Infinity if none). */
function distToTerrain(map, id, x, y) {
  let best = Infinity;
  for (let ty = 0; ty < map.tilesH; ty++) {
    for (let tx = 0; tx < map.tilesW; tx++) {
      if (map.terrain[ty * map.tilesW + tx] !== id) continue;
      const dx = Math.max(tx * T - x, 0, x - (tx + 1) * T), dy = Math.max(ty * T - y, 0, y - (ty + 1) * T);
      best = Math.min(best, Math.hypot(dx, dy));
    }
  }
  return best;
}

test('every marching-squares case stays inside its cell and is a simple polygon', () => {
  CASES.forEach((polys) => polys.forEach((p) => {
    assert.ok(p.length >= 3);
    for (const [u, v] of p) assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1);
  }));
  assert.equal(CASES[15].length, 1);
  assert.equal(CASES[0].length, 0);
});

test('smoothed terrain stays within half a tile of the physics boundary (12 random maps)', () => {
  let checked = 0, worst = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const map = randomMap(seed * 7919);
    const layers = LAYER_ORDER.map((_, k) => smoothPolygons(map, layerMask(map, k), 0, 0, map.width, map.height));
    for (let y = 1; y < map.height; y += 3) {
      for (let x = 1; x < map.width; x += 3) {
        const shown = visibleAt(map, layers, x, y);
        // what is drawn here exists in physics within half a tile
        const d = distToTerrain(map, shown, x, y);
        worst = Math.max(worst, d);
        assert.ok(d <= T / 2 + 1e-9, `seed ${seed}: ${NAMES[shown]} drawn at (${x}, ${y}), ${d.toFixed(2)} px from any such tile`);
        // a point deeper than half a tile inside a physics region is drawn as that terrain
        const phys = map.terrain[Math.floor(y / T) * map.tilesW + Math.floor(x / T)];
        let deep = true;
        for (const other of [0, 1, 2, 3]) if (other !== phys && distToTerrain(map, other, x, y) <= T / 2) deep = false;
        if (deep) assert.equal(shown, phys, `seed ${seed}: deep inside ${NAMES[phys]} at (${x}, ${y})`);
        checked++;
      }
    }
  }
  console.log(`       ${checked} points checked, farthest drawn edge ${(worst / T).toFixed(3)} tile from physics`);
});

test('the border frame covers every open edge outside the map, and skips sides the author walled', () => {
  const wall = (x0, y0, x1, y1) => ({ bounds: [x0, y0, x1, y1] });
  const open = { width: 320, height: 480, walls: [] };
  const F = FRAME;
  assert.deepEqual(framePieces(open), [[-F, -F, 320 + F, 0], [-F, 480, 320 + F, 480 + F], [-F, 0, 0, 480], [320, 0, 320 + F, 480]]);
  // the author lined the top with two walls and the left with most of one: those sides get no frame
  const walled = { width: 320, height: 480, walls: [wall(0, 0, 200, 12), wall(190, 2, 320, 14), wall(0, 20, 10, 470)] };
  assert.deepEqual(linedSides(walled), { top: true, bottom: false, left: true, right: false });
  assert.deepEqual(framePieces(walled), [[-F, 480, 320 + F, 480 + F], [320, -F, 320 + F, 480]],
    'the right piece reaches up into the corner the missing top piece leaves');
  // a short wall near the bottom edge does not count as lining it
  assert.equal(linedSides({ width: 320, height: 480, walls: [wall(100, 470, 160, 480)] }).bottom, false);
});

run();
