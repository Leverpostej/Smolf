// Stage 0 map tests: RLE, validation (one broken copy per rule), hashing, loading.
// Run: node tests/map.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, run } from './harness.mjs';
import { encodeRuns, decodeRuns } from '../shared/map/rle.js';
import { validateMap } from '../shared/map/validate.js';
import { loadMap, MapLoadError } from '../shared/map/loader.js';
import { mapHash, fnv1a } from '../shared/map/hash.js';
import { area2, convexProblem } from '../shared/map/geometry.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const BASE = read('../maps/test-01.json');
const TYPES = read('../data/obstacle-types.json');
const GOLDEN_TEST01_HASH = 'ea0a95a3'; // 2026-12-25: test-01 moved to format 2 (holes list)

const clone = () => structuredClone(BASE);
const W = BASE.world.tilesW, H = BASE.world.tilesH;
function editGrid(map, key, total, fn) {
  const grid = decodeRuns(map[key].runs, total);
  fn(grid);
  map[key].runs = encodeRuns(grid);
}
const codes = (list) => list.map((i) => i.code);
function expectError(code, mutate) {
  const m = clone();
  mutate(m);
  const { errors } = validateMap(m, TYPES);
  assert.ok(codes(errors).includes(code), `expected ${code}, got ${JSON.stringify(codes(errors))}`);
}
function expectWarning(code, mutate) {
  const m = clone();
  mutate(m);
  const { errors, warnings } = validateMap(m, TYPES);
  assert.deepEqual(codes(errors), [], 'should still have no errors');
  assert.ok(codes(warnings).includes(code), `expected warning ${code}, got ${JSON.stringify(codes(warnings))}`);
}

// ---------------------------------------------------------------- RLE
function lcg(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
test('RLE round trips random grids', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rnd = lcg(seed);
    const len = 1 + Math.floor(rnd() * 3000);
    const vals = [];
    while (vals.length < len) {
      const v = Math.floor(rnd() * 18), n = 1 + Math.floor(rnd() * 40);
      for (let i = 0; i < n && vals.length < len; i++) vals.push(v);
    }
    const runs = encodeRuns(vals);
    assert.deepEqual(decodeRuns(runs, len), vals);
    for (let i = 1; i < runs.length; i++) assert.notEqual(runs[i][0], runs[i - 1][0], 'adjacent runs merge');
  }
});
test('RLE edge cases', () => {
  assert.deepEqual(encodeRuns([]), []);
  assert.deepEqual(decodeRuns([], 0), []);
  assert.deepEqual(encodeRuns([7]), [[7, 1]]);
  assert.deepEqual(encodeRuns([1, 0, 1, 0]), [[1, 1], [0, 1], [1, 1], [0, 1]]);
  assert.throws(() => decodeRuns([[0, 5]], 6), /total 5, expected 6/);
  assert.throws(() => decodeRuns([[0, 0], [0, 6]], 6), /invalid count/);
});
test('test-01 grids round trip through RLE', () => {
  for (const [key, total] of [['terrain', W * H], ['startZone', W * H], ['zones', (W / 2) * (H / 2)]]) {
    assert.deepEqual(encodeRuns(decodeRuns(BASE[key].runs, total)), BASE[key].runs);
  }
});

// ---------------------------------------------------------------- validation
test('test-01 is valid with no warnings', () => {
  const { errors, warnings } = validateMap(BASE, TYPES);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});
const ERRORS = {
  FORMAT: (m) => { m.format = 'golf'; },
  FORMAT_VERSION: (m) => { m.formatVersion = 0; },
  FORMAT_TOO_NEW: (m) => { m.formatVersion = 3; },
  ID: (m) => { m.id = 'Bad Id'; },
  MAP_VERSION: (m) => { m.mapVersion = 1.5; },
  BAD_DIMENSIONS: (m) => { m.world.tilesW = 41; },
  TERRAIN_RUNS: (m) => { m.terrain.runs[0][1] += 1; },
  ZONE_RUNS: (m) => { m.zones.runs.push([0, 3]); },
  START_RUNS: (m) => { m.startZone.runs[0][0] = 2; },
  UNKNOWN_TYPE: (m) => { m.obstacles[0].type = 'dragon'; },
  DUPLICATE_ID: (m) => { m.obstacles[1].id = m.obstacles[0].id; },
  BAD_OBSTACLE: (m) => { m.obstacles[0].x = 10.5; },
  CONCAVE_WALL: (m) => { m.walls[0].points = [[0, 0], [100, 0], [50, 20], [100, 100], [0, 100]]; },
  OBSTACLE_OUTSIDE: (m) => { m.obstacles[0].x = 9999; },
  HOLE_MISSING: (m) => { m.holes = []; },
  HOLE_OUTSIDE: (m) => { m.holes = [{ x: -5, y: 10 }]; },
  HOLE_ON_WATER: (m) => { m.holes = [{ x: 27 * 16 + 8, y: 27 * 16 + 8 }]; },
  HOLE_IN_WALL: (m) => { m.holes = [{ x: 500, y: 390 }]; },
  BAD_HOLE: (m) => { m.holes = [m.holes[0], { x: 1.5, y: 2 }]; },
  TOO_MANY_HOLES: (m) => { m.holes = Array.from({ length: 9 }, (_, i) => ({ x: 100 + i * 40, y: 100 })); },
  EMPTY_START_ZONE: (m) => editGrid(m, 'startZone', W * H, (g) => g.fill(0)),
  THRESHOLDS: (m) => { m.starThresholds = [50, 50, 100]; },
  SHOT_LIMIT: (m) => { m.shotLimit = 0; },
  NO_OBSTACLES: (m) => { m.obstacles = []; },
};
for (const [code, mutate] of Object.entries(ERRORS)) test(`error ${code}`, () => expectError(code, mutate));

test('more broken shapes are rejected as CONCAVE_WALL', () => {
  expectError('CONCAVE_WALL', (m) => { m.walls[0].points = [[0, 0], [10, 0]]; });
  expectError('CONCAVE_WALL', (m) => { m.walls[0].points = [[0, 0], [10, 10], [10, 0], [0, 10]]; }); // bow tie
  expectError('CONCAVE_WALL', (m) => { m.walls[0].points = [[0, 0], [10, 0], [10.5, 10], [0, 10]]; });
  expectError('CONCAVE_WALL', (m) => { m.walls[0].points = [[0, 0], [10, 0], [20, 0]]; });
});
test('thresholds out of range and wrong length', () => {
  expectError('THRESHOLDS', (m) => { m.starThresholds = [50, 80, 101]; });
  expectError('THRESHOLDS', (m) => { m.starThresholds = [50, 80]; });
  expectError('THRESHOLDS', (m) => { m.starThresholds = [80, 50, 100]; });
});
test('bad dimensions: too small, too big, not a number', () => {
  expectError('BAD_DIMENSIONS', (m) => { m.world.tilesH = 14; });
  expectError('BAD_DIMENSIONS', (m) => { m.world.tilesH = 258; });
  expectError('BAD_DIMENSIONS', (m) => { m.world = {}; });
});

const WARNINGS = {
  START_TOO_SMALL: (m) => editGrid(m, 'startZone', W * H, (g) => { g.fill(0); g[35 * W + 5] = 1; }),
  START_TOUCHES_WATER: (m) => editGrid(m, 'terrain', W * H, (g) => { g[38 * W + 5] = 3; }),
  START_TOUCHES_WALL: (m) => { m.walls.push({ points: [[60, 600], [80, 600], [80, 620], [60, 620]] }); },
  ARROW_ON_WATER: (m) => editGrid(m, 'zones', (W / 2) * (H / 2), (g) => { g[14 * (W / 2) + 14] = 2; }),
  OBSTACLE_ON_WATER: (m) => { m.obstacles[0].x = 14 * 16 + 8; m.obstacles[0].y = 25 * 16; },
  OBSTACLE_ON_WALL: (m) => { m.obstacles[0].x = 500; m.obstacles[0].y = 390; },
  OBSTACLE_ON_HOLE: (m) => { m.obstacles[0].x = 560; m.obstacles[0].y = 80; },
  OBSTACLE_OVERLAP: (m) => { m.obstacles[0].x = 404; m.obstacles[0].y = 244; },
  SHOT_LIMIT_LOW: (m) => { m.shotLimit = 1; },
};
for (const [code, mutate] of Object.entries(WARNINGS)) test(`warning ${code}`, () => expectWarning(code, mutate));

// ---------------------------------------------------------------- hashing
test('mapHash of test-01 is stable', () => {
  assert.equal(mapHash(BASE), GOLDEN_TEST01_HASH, 'test-01 changed: update GOLDEN_TEST01_HASH only on purpose');
  assert.equal(mapHash(clone()), mapHash(BASE));
  const m = clone();
  m.holes[0].x += 1;
  assert.notEqual(mapHash(m), mapHash(BASE));
});
test('fnv1a basics', () => {
  assert.equal(fnv1a().hex(), '811c9dc5');
  assert.equal(fnv1a().int(1).int(-2).hex(), fnv1a().int(1).int(-2).hex());
  assert.notEqual(fnv1a().int(1).int(2).hex(), fnv1a().int(2).int(1).hex());
  assert.throws(() => fnv1a().int(0.5));
});

// ---------------------------------------------------------------- loading
test('loadMap builds runtime form', () => {
  const { runtime: rt, warnings, hash } = loadMap(BASE, TYPES);
  assert.deepEqual(warnings, []);
  assert.equal(hash, mapHash(BASE));
  assert.equal(rt.width, 640);
  assert.equal(rt.terrain.length, W * H);
  assert.equal(rt.zones.length, (W / 2) * (H / 2));
  assert.deepEqual(rt.obstacles.map((o) => o.id), [1, 2, 3, 4, 5]);
  for (const poly of [...rt.walls, ...rt.obstacles.flatMap((o) => o.shapes)]) {
    assert.ok(area2(poly.points) > 0, 'clockwise on screen');
    assert.equal(convexProblem(poly.points), null);
    for (const [nx, ny] of poly.normals) assert.ok(Math.abs(nx * nx + ny * ny - 1) < 1e-12);
  }
  const flipped = rt.obstacles.find((o) => o.id === 2);
  assert.ok(area2(flipped.shapes[0].points) > 0, 'flipX keeps clockwise winding');
});
test('loadMap sorts obstacles by id', () => {
  const m = clone();
  m.obstacles.reverse();
  assert.deepEqual(loadMap(m, TYPES).runtime.obstacles.map((o) => o.id), [1, 2, 3, 4, 5]);
});
test('loadMap refuses a newer format with a clear message', () => {
  const m = clone();
  m.formatVersion = 3;
  assert.throws(() => loadMap(m, TYPES), (e) => e instanceof MapLoadError && /format version 3/.test(e.message));
});
test('format 1 maps (one "hole") still load, as a list of one hole', () => {
  const m = clone();
  m.formatVersion = 1;
  m.hole = m.holes[0];
  delete m.holes;
  const { runtime } = loadMap(m, TYPES);
  assert.deepEqual(runtime.holes, [clone().holes[0]]);
  delete m.hole;
  assert.ok(validateMap(m, TYPES).errors.some((e) => e.code === 'HOLE_MISSING'));
});
test('loadMap throws on errors', () => {
  const m = clone();
  m.obstacles[0].type = 'dragon';
  assert.throws(() => loadMap(m, TYPES), (e) => e instanceof MapLoadError && e.errors[0].code === 'UNKNOWN_TYPE');
});

run();
