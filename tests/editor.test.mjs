// Editor stage E1: the document model, undo and redo, and the terrain tools (no DOM).
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { readJson, TYPES } from './helpers.mjs';
import { CONFIG } from '../shared/config.js';
import { validateMap } from '../shared/map/validate.js';
import { newDoc, docFromJson, docToJson, docRuntime, slugify, cleanSize, obstaclesFor, metaCommand } from '../editor/doc.js';
import { gridDims, ToolRunner } from '../editor/tools.js';
import { spatialWarnings } from '../shared/map/validate-spatial.js';
import { decompose, isSimple, cleanOutline, wallGroup } from '../editor/decompose.js';
import { WallTool } from '../editor/wall-tool.js';
import { ObstacleTool, runtimeObstacles } from '../editor/obstacle-tool.js';
import { loadMap } from '../shared/map/loader.js';
import { TypeModel, commonColours } from '../editor/type-model.js';
import { readFileSync } from 'node:fs';
import { readTestMap, TESTMAP_KEY } from '../game/testmap.js';
import { TESTMAP_KEY as EDITOR_TESTMAP_KEY } from '../editor/files.js';
import { convexProblem, area2 } from '../shared/map/geometry.js';
import { ZONE_BOOST, ZONE_ARROW_FIRST, ZONE_SUPER_FIRST } from '../shared/map/zones.js';
import { History, GridEdit } from '../editor/history.js';
import { brushTiles, paintLine, fillRect, floodFill, tileBounds } from '../editor/terrain-tool.js';

const WATER = CONFIG.TERRAIN.water.id, SAND = CONFIG.TERRAIN.sand.id, GRASS = CONFIG.TERRAIN.grass.id;

test('names become map ids; sizes are even and clamped', () => {
  assert.equal(slugify('Snowy Hills!'), 'snowy-hills');
  assert.equal(slugify('Café Été'), 'cafe-ete');
  assert.equal(slugify('***'), 'untitled');
  assert.deepEqual([cleanSize(15), cleanSize(17), cleanSize(999), cleanSize('x')], [16, 18, CONFIG.MAX_TILES, 16]);
});

test('a fresh map shows the missing hole, start zone and obstacles as errors', () => {
  const doc = newDoc({ name: 'Lake', author: 'me', tilesW: 32, tilesH: 20 });
  const codes = validateMap(docToJson(doc), TYPES).errors.map((e) => e.code).sort();
  assert.deepEqual(codes, ['EMPTY_START_ZONE', 'HOLE_MISSING', 'NO_OBSTACLES']);
});

test('every shipped map survives open -> save unchanged', () => {
  for (const file of ['test-01', 'test-02', 'zoo-01']) {
    const json = readJson(`../maps/${file}.json`);
    assert.deepEqual(docToJson(docFromJson(json)), json, file);
  }
});

test('a painted lake saves and reopens identically, and the runtime shares the grids', () => {
  const doc = newDoc({ tilesW: 40, tilesH: 40 });
  const edit = new GridEdit(doc.terrain, 'lake');
  paintLine(edit, 40, 40, [10, 10], [20, 14], 6, WATER);
  const json = JSON.parse(JSON.stringify(docToJson(doc)));
  const again = docFromJson(json);
  assert.deepEqual([...again.terrain], [...doc.terrain]);
  assert.deepEqual(docToJson(again), json);
  const rt = docRuntime(doc, TYPES);
  assert.equal(rt.terrain, doc.terrain, 'painting needs no rebuild');
  assert.deepEqual(rt.holes, []);
});

test('undo and redo work across strokes; one stroke is one step', () => {
  const doc = newDoc({ tilesW: 20, tilesH: 20 });
  const h = new History();
  const stroke = (from, to, v) => {
    const e = new GridEdit(doc.terrain, 'paint');
    paintLine(e, 20, 20, from, to, 3, v);
    paintLine(e, 20, 20, to, from, 3, v); // painting over the same tiles again in one stroke
    h.push(e.command());
  };
  stroke([2, 2], [8, 2], WATER);
  const afterOne = [...doc.terrain];
  stroke([2, 2], [2, 8], SAND);
  const afterTwo = [...doc.terrain];
  assert.equal(h.done.length, 2);
  h.undo();
  assert.deepEqual([...doc.terrain], afterOne);
  h.undo();
  assert.ok(doc.terrain.every((t) => t === GRASS));
  h.redo(); h.redo();
  assert.deepEqual([...doc.terrain], afterTwo);
  assert.equal(h.canRedo, false);
  assert.equal(new GridEdit(doc.terrain, 'nothing').command(), null, 'an empty stroke adds no step');
});

test('the history keeps at least 100 steps', () => {
  const doc = newDoc({ tilesW: 16, tilesH: 16 });
  const h = new History();
  for (let k = 0; k < 150; k++) {
    const e = new GridEdit(doc.terrain, 'dab');
    e.set(k % 256, k % 2 ? WATER : SAND);
    h.push(e.command());
  }
  let n = 0;
  while (h.undo()) n++;
  assert.ok(n >= 100, `${n} steps`);
});

test('brush, rectangle and flood fill touch the right tiles', () => {
  assert.equal(brushTiles(30, 30, 10, 10, 1).length, 1);
  assert.ok(brushTiles(30, 30, 10, 10, 8).length > 40 && brushTiles(30, 30, 10, 10, 8).length < 64, 'round, not square');
  assert.equal(brushTiles(30, 30, 0, 0, 4).every((i) => i >= 0), true, 'clipped at the edge');
  const doc = newDoc({ tilesW: 20, tilesH: 20 });
  const e = new GridEdit(doc.terrain, 'r');
  assert.equal(fillRect(e, 20, 20, [5, 5], [2, 3], SAND).length, 4 * 3);
  // a sand ring; flood inside stays inside
  const ring = new GridEdit(doc.terrain, 'ring');
  for (let k = 8; k <= 14; k++) for (const [x, y] of [[k, 8], [k, 14], [8, k], [14, k]]) ring.set(y * 20 + x, SAND);
  const f = new GridEdit(doc.terrain, 'f');
  assert.equal(floodFill(f, 20, 20, 11, 11, WATER).length, 5 * 5);
  assert.equal(floodFill(f, 20, 20, 11, 11, WATER).length, 0, 'same terrain: nothing to do');
  assert.deepEqual(tileBounds([20 * 3 + 2, 20 * 5 + 7], 20, 16), [32, 48, 128, 96]);
});

// ---------------------------------------------------------------- stage E2

test('every layer saves and reloads exactly', () => {
  const doc = newDoc({ name: 'All layers', tilesW: 32, tilesH: 24 });
  const [zw, zh] = gridDims(doc, 'zones');
  assert.deepEqual([zw, zh], [16, 12]);
  new GridEdit(doc.terrain, 't').set(5, CONFIG.TERRAIN.ice.id);
  const z = new GridEdit(doc.zones, 'z');
  z.set(3, ZONE_BOOST); z.set(4, ZONE_ARROW_FIRST + 5); z.set(20, ZONE_SUPER_FIRST + 7);
  const st = new GridEdit(doc.startZone, 's');
  for (const i of [100, 101, 132, 133]) st.set(i, 1);
  doc.holes = [{ x: 300, y: 77 }, { x: 40, y: 200 }];
  doc.meta = { ...doc.meta, author: 'me', shotLimit: 7, starThresholds: [30, 60, 90], mapVersion: 3, backgroundColor: '#123456' };
  doc.obstacles.push({ id: 1, type: 'gnome', x: 200, y: 200, flipX: true });
  const json = JSON.parse(JSON.stringify(docToJson(doc)));
  const again = docFromJson(json);
  assert.deepEqual(docToJson(again), json);
  assert.deepEqual([...again.zones], [...doc.zones]);
  assert.deepEqual([...again.startZone], [...doc.startZone]);
  assert.deepEqual(again.holes, [{ x: 300, y: 77 }, { x: 40, y: 200 }]);
  assert.equal(json.formatVersion, 2);
  assert.deepEqual(again.meta, doc.meta);
});

test('threshold counts follow the sim\'s own star rule', () => {
  assert.equal(obstaclesFor(80, 12), 10);
  assert.equal(obstaclesFor(100, 12), 12);
  assert.equal(obstaclesFor(40, 5), 2);
  assert.equal(obstaclesFor(34, 3), 2, '1 of 3 is 33%');
  assert.equal(obstaclesFor(50, 0), 0);
  for (let n = 1; n <= 30; n++) {
    for (const pct of [1, 33, 40, 66, 80, 99, 100]) {
      const s = obstaclesFor(pct, n);
      assert.ok(Math.floor((100 * s) / n) >= pct && (s === 0 || Math.floor((100 * (s - 1)) / n) < pct), `${pct}% of ${n}`);
    }
  }
});

test('holes: click adds, drag moves, Remove hole and Delete remove; each is one undo step', () => {
  const doc = newDoc({ tilesW: 40, tilesH: 40 });
  const h = new History();
  const msgs = [];
  const tool = { item: { id: 'hole', ready: true, point: 'hole', layer: 'hole' } };
  const runner = new ToolRunner({ doc: () => doc, tool, view: { dirty: false }, history: h, layers: { locked: {} }, status: (m) => msgs.push(m), onGrid() {}, onHole() {} });
  const click = (x, y) => { runner.handle('down', { x, y }); runner.handle('up', { x, y }); };
  click(100, 100);
  click(400, 300);
  assert.deepEqual(doc.holes, [{ x: 100, y: 100 }, { x: 400, y: 300 }]);
  runner.handle('down', { x: 104, y: 98 });          // grabs the first hole
  runner.handle('move', { x: 200, y: 150 });
  runner.handle('up', { x: 200, y: 150 });
  assert.deepEqual(doc.holes, [{ x: 200, y: 150 }, { x: 400, y: 300 }], 'dragged, not a third hole');
  tool.item = { id: 'hole:erase', ready: true, point: 'hole', erase: true, layer: 'hole' };
  click(600, 600);
  assert.match(msgs.at(-1), /Click a flag/);
  click(401, 301);
  assert.deepEqual(doc.holes, [{ x: 200, y: 150 }]);
  assert.deepEqual(h.done.map((c) => c.label), ['Place hole', 'Place hole', 'Move hole', 'Remove hole']);
  h.undo(); h.undo();
  assert.deepEqual(doc.holes, [{ x: 100, y: 100 }, { x: 400, y: 300 }]);
  tool.item = { id: 'hole', ready: true, point: 'hole', layer: 'hole' };
  for (let i = 0; i < 10; i++) click(40 + i * 60, 560);
  assert.equal(doc.holes.length, CONFIG.MAX_HOLES, 'stops at the limit');
  assert.match(msgs.at(-1), /at most/);
  const cmd = metaCommand(doc, 'starThresholds', [40, 80, 100], [10, 20, 30], () => {});
  cmd.redo();
  h.push(cmd);
  h.undo();
  assert.deepEqual(doc.meta.starThresholds, [40, 80, 100]);
});

test('layout warnings work on an unfinished map: zones on water, a cramped start zone', () => {
  const doc = newDoc({ tilesW: 20, tilesH: 20 });
  for (const i of [0, 1, 20, 21]) doc.terrain[i] = CONFIG.TERRAIN.water.id;   // zone cell (0, 0) is wet
  doc.zones[0] = ZONE_BOOST;
  doc.zones[1] = ZONE_ARROW_FIRST;
  doc.terrain[2] = CONFIG.TERRAIN.water.id;                                     // and cell (1, 0)
  doc.startZone[10 * 20 + 10] = 1;                                              // one tile: too small
  const codes = spatialWarnings(docRuntime(doc, TYPES)).map((w) => w.code).sort();
  assert.deepEqual(codes, ['ARROW_ON_WATER', 'BOOST_ON_WATER', 'START_TOO_SMALL']);
  for (const i of [10 * 20 + 11, 11 * 20 + 10, 11 * 20 + 11]) doc.startZone[i] = 1;
  assert.ok(!spatialWarnings(docRuntime(doc, TYPES)).some((w) => w.code === 'START_TOO_SMALL'), 'a 2 x 2 patch fits two balls');
});

// ---------------------------------------------------------------- stage E3

const areaOf = (pieces) => pieces.reduce((n, p) => n + Math.abs(area2(p)), 0);
const checkPieces = (outline, pieces) => {
  for (const p of pieces) {
    assert.equal(convexProblem(p), null, `convex: ${JSON.stringify(p)}`);
    assert.ok(p.every((q) => Number.isInteger(q[0]) && Number.isInteger(q[1])), 'integer points');
  }
  assert.equal(areaOf(pieces), Math.abs(area2(cleanOutline(outline))), 'the pieces cover the outline exactly');
};

test('an L shape becomes two convex pieces', () => {
  const L = [[0, 0], [16, 0], [16, 64], [64, 64], [64, 80], [0, 80]];
  const { pieces } = decompose(L);
  assert.equal(pieces.length, 2);
  checkPieces(L, pieces);
  assert.equal(decompose(L.slice().reverse()).pieces.length, 2, 'either drawing direction');
});

test('convex drawings stay one piece; bad drawings are refused', () => {
  assert.equal(decompose([[0, 0], [40, 0], [48, 24], [0, 24]]).pieces.length, 1);
  assert.equal(decompose([[0, 0], [8, 0], [16, 0], [16, 16], [0, 16]]).pieces[0].length, 4, 'collinear points dropped');
  assert.match(decompose([[0, 0], [32, 32], [32, 0], [0, 32]]).error, /crosses itself/);
  assert.match(decompose([[0, 0], [8, 8], [16, 16]]).error, /area|corners/);
  assert.equal(isSimple([[0, 0], [10, 0], [10, 10], [0, 10]]), true);
});

test('U, plus and zigzag shapes split into few convex integer pieces that cover them exactly', () => {
  const shapes = {
    U: [[0, 0], [16, 0], [16, 48], [48, 48], [48, 0], [64, 0], [64, 64], [0, 64]],
    plus: [[16, 0], [32, 0], [32, 16], [48, 16], [48, 32], [32, 32], [32, 48], [16, 48], [16, 32], [0, 32], [0, 16], [16, 16]],
    zigzag: [[0, 0], [16, 8], [32, 0], [48, 8], [64, 0], [64, 24], [0, 24]],
    star: [[24, 0], [30, 16], [48, 16], [34, 26], [40, 44], [24, 34], [8, 44], [14, 26], [0, 16], [18, 16]],
  };
  const most = { U: 3, plus: 3, zigzag: 4, star: 6 };
  for (const [name, outline] of Object.entries(shapes)) {
    const { pieces, error } = decompose(outline);
    assert.equal(error, undefined, name);
    checkPieces(outline, pieces);
    assert.ok(pieces.length <= most[name], `${name}: ${pieces.length} pieces`);
  }
});

test('the saved map holds only convex pieces and the validator accepts them', () => {
  const doc = newDoc({ tilesW: 20, tilesH: 20 });
  const { pieces } = decompose([[40, 40], [56, 40], [56, 120], [140, 120], [140, 136], [40, 136]]);
  for (const p of pieces) doc.walls.push({ points: p });
  doc.holes = [{ x: 280, y: 280 }];
  for (const i of [3 * 20 + 14, 3 * 20 + 15, 4 * 20 + 14, 4 * 20 + 15]) doc.startZone[i] = 1;
  doc.obstacles.push({ id: 1, type: 'gnome', x: 250, y: 60, flipX: false });
  const res = validateMap(docToJson(doc), TYPES);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(wallGroup(doc.walls, 0), [0, 1], 'the two pieces of one drawing belong together');
  doc.walls.push({ points: [[200, 200], [216, 200], [216, 216]] });
  assert.deepEqual(wallGroup(doc.walls, 2), [2]);
});

test('C copies the selected wall drawing as one undo step; the copy is selected', () => {
  const doc = newDoc({ tilesW: 20, tilesH: 20 });
  for (const p of decompose([[0, 0], [16, 0], [16, 64], [64, 64], [64, 80], [0, 80]]).pieces) doc.walls.push({ points: p });
  const h = new History();
  const tool = new WallTool({ doc: () => doc, view: { dirty: false, cam: { zoom: 1 } }, history: h, status() {}, onWalls() {} });
  tool.selected = [0, 1];
  assert.equal(tool.key({ id: 'wall:select' }, { key: 'c' }), true);
  assert.equal(doc.walls.length, 4);
  assert.deepEqual(tool.selected, [2, 3]);
  assert.deepEqual(doc.walls[2].points.map((q) => [q[0] - 16, q[1] - 16]), doc.walls[0].points);
  assert.equal(validateMap({ ...docToJson(doc) }, TYPES).errors.some((e) => e.code === 'CONCAVE_WALL'), false);
  h.undo();
  assert.equal(doc.walls.length, 2);
});

test('R mirrors the selected walls in place, Shift+R upside down; still convex and integer', () => {
  const doc = newDoc({ tilesW: 20, tilesH: 20 });
  for (const p of decompose([[0, 0], [16, 0], [16, 64], [64, 64], [64, 80], [0, 80]]).pieces) doc.walls.push({ points: p });
  const h = new History();
  const tool = new WallTool({ doc: () => doc, view: { dirty: false, cam: { zoom: 1 } }, history: h, status() {}, onWalls() {} });
  tool.selected = [0, 1];
  const before = JSON.stringify(doc.walls);
  assert.equal(tool.key({ id: 'wall:select' }, { key: 'r', shiftKey: false }), true);
  const pts = doc.walls.flatMap((w) => w.points);
  assert.deepEqual([Math.min(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[0]))], [0, 64], 'same box');
  assert.ok(pts.some((q) => q[0] === 64 && q[1] === 0), 'the tall arm is now on the right');
  for (const w of doc.walls) assert.equal(convexProblem(w.points), null);
  assert.equal(validateMap(docToJson(doc), TYPES).errors.some((e) => e.code === 'CONCAVE_WALL'), false);
  tool.key({ id: 'wall:select' }, { key: 'R', shiftKey: true });
  assert.ok(doc.walls.flatMap((w) => w.points).some((q) => q[0] === 64 && q[1] === 80), 'and now upside down');
  h.undo(); h.undo();
  assert.equal(JSON.stringify(doc.walls), before);
});

// ---------------------------------------------------------------- stage E4

function obstacleSetup() {
  const doc = newDoc({ tilesW: 64, tilesH: 64 });
  const h = new History();
  const tool = new ObstacleTool({
    doc: () => doc, types: TYPES, bundle: { obstacles: {}, manifest: { obstacles: {} } }, manifest: { obstacles: {} },
    view: { dirty: false }, history: h, status() {}, onObstacles() {}, labelOf: (t) => t,
  });
  tool.reset();
  const click = (item, x, y, extra = {}) => { tool.handle(item, 'down', { x, y, ...extra }); tool.handle(item, 'up', { x, y, ...extra }); };
  return { doc, h, tool, click };
}
const GNOME = { obstacleTool: true, type: 'gnome' }, SELECT = { obstacleTool: true, type: null };

test('placing 20 obstacles: ascending ids, never reused after undo, snapped to 4 px', () => {
  const { doc, h, tool, click } = obstacleSetup();
  for (let i = 0; i < 20; i++) click(GNOME, 60 + (i % 5) * 120 + 1, 80 + Math.floor(i / 5) * 140 + 2);
  assert.deepEqual(doc.obstacles.map((o) => o.id), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.ok(doc.obstacles.every((o) => o.x % 4 === 0 && o.y % 4 === 0));
  assert.equal(h.done.length, 20, 'one undo step each');
  h.undo();
  click(GNOME, 900, 900);
  assert.equal(doc.obstacles[doc.obstacles.length - 1].id, 21, 'id 20 is not handed out again');
  tool.snap = false;
  click(GNOME, 901, 700);
  assert.equal(doc.obstacles[doc.obstacles.length - 1].x, 901);
});

test('select, drag, flip, duplicate, nudge and delete are one undo step each', () => {
  const { doc, h, tool, click } = obstacleSetup();
  click(GNOME, 200, 200);
  click(GNOME, 400, 200);
  click(SELECT, 600, 600);
  assert.deepEqual(tool.selected, [], 'clicking empty ground with Select clears it');
  tool.handle(SELECT, 'down', { x: 200, y: 190 });   // on the first gnome
  tool.handle(SELECT, 'move', { x: 240, y: 230 });
  tool.handle(SELECT, 'up', { x: 240, y: 230 });
  assert.deepEqual([doc.obstacles[0].x, doc.obstacles[0].y], [240, 240]);
  assert.equal(tool.key({ key: 'f' }, false), true);
  assert.equal(doc.obstacles[0].flipX, true);
  tool.key({ key: 'c' }, false);
  assert.deepEqual(doc.obstacles.map((o) => o.id), [1, 2, 3]);
  assert.deepEqual([doc.obstacles[2].x, doc.obstacles[2].y, doc.obstacles[2].flipX], [256, 256, true]);
  assert.deepEqual(tool.selected, [3], 'the copy is selected');
  tool.key({ key: 'ArrowRight', shiftKey: false }, false);
  assert.equal(doc.obstacles[2].x, 260);
  tool.key({ key: 'Delete' }, false);
  assert.deepEqual(doc.obstacles.map((o) => o.id), [1, 2]);
  const steps = h.done.map((c) => c.label);
  assert.deepEqual(steps.slice(2), ['Move obstacle', 'Flip obstacle', 'Duplicate obstacle', 'Nudge obstacle', 'Delete obstacle']);
  for (let i = 0; i < 5; i++) h.undo();
  assert.deepEqual(doc.obstacles.map((o) => [o.id, o.x, o.y, o.flipX]), [[1, 200, 200, false], [2, 400, 200, false]]);
});

test('box-select picks what it touches; Shift-click adds and removes', () => {
  const { tool, click } = obstacleSetup();
  click(GNOME, 100, 100); click(GNOME, 300, 100); click(GNOME, 600, 400);
  tool.handle(SELECT, 'down', { x: 50, y: 20 });
  tool.handle(SELECT, 'move', { x: 320, y: 120 });
  tool.handle(SELECT, 'up', { x: 320, y: 120 });
  assert.deepEqual(tool.selected.slice().sort(), [1, 2]);
  click(SELECT, 600, 390, { shift: true });
  assert.deepEqual(tool.selected.slice().sort(), [1, 2, 3]);
  click(SELECT, 100, 90, { shift: true });
  assert.deepEqual(tool.selected.slice().sort(), [2, 3]);
});

test('a saved map with 20 placed obstacles loads in the game with footprints at the same spots', () => {
  const { doc, click } = obstacleSetup();
  const names = Object.keys(TYPES.types);
  for (let i = 0; i < 20; i++) click({ obstacleTool: true, type: names[i] }, 80 + (i % 5) * 180, 120 + Math.floor(i / 5) * 200);
  doc.holes = [{ x: 900, y: 980 }];
  for (const i of [60 * 64 + 2, 60 * 64 + 3, 61 * 64 + 2, 61 * 64 + 3]) doc.startZone[i] = 1;
  doc.meta.shotLimit = 10;
  const json = JSON.parse(JSON.stringify(docToJson(doc)));
  const game = loadMap(json, TYPES).runtime;
  assert.equal(game.obstacles.length, 20);
  assert.deepEqual(JSON.stringify(game.obstacles.map((o) => o.shapes.map((s) => s.points))),
    JSON.stringify(runtimeObstacles(doc, TYPES).map((o) => o.shapes.map((s) => s.points))));
});

// ---------------------------------------------------------------- type designer

const TYPES_TEXT = readFileSync(new URL('../data/obstacle-types.json', import.meta.url), 'utf8');
const ASSETS_TEXT = readFileSync(new URL('../data/assets.json', import.meta.url), 'utf8');

test('the designer exports both files unchanged when nothing was edited', () => {
  const m = new TypeModel(JSON.parse(TYPES_TEXT), JSON.parse(ASSETS_TEXT));
  assert.equal(m.exportTypes(), TYPES_TEXT);
  assert.equal(m.exportAssets(), ASSETS_TEXT);
  assert.deepEqual(m.changedNames(), []);
  assert.deepEqual(m.problems(), []);
});

test('edits round-trip into both files without losing fields', () => {
  const types = JSON.parse(TYPES_TEXT), assets = JSON.parse(ASSETS_TEXT);
  types.types.cow.futureField = { explodes: false };
  assets.obstacles.cow.extra = 7;
  const m = new TypeModel(types, assets);
  m.type('cow').health = 0.3;
  m.art('cow').palette.push('#123456');
  const t2 = JSON.parse(m.exportTypes()), a2 = JSON.parse(m.exportAssets());
  assert.equal(t2.types.cow.health, 0.3);
  assert.deepEqual(t2.types.cow.futureField, { explodes: false });
  assert.equal(a2.obstacles.cow.extra, 7);
  assert.ok(a2.obstacles.cow.palette.includes('#123456'));
  assert.deepEqual(a2.terrain, assets.terrain, 'other sections untouched');
  assert.deepEqual(Object.keys(t2.types), Object.keys(types.types), 'order kept');
  assert.deepEqual(m.changedNames(), ['cow']);
  assert.equal(m.footprintChanged('cow'), false);
  const again = new TypeModel(t2, a2);
  assert.equal(again.exportTypes(), m.exportTypes());
});

test('moving the anchor keeps the shapes over the sprite; footprint changes are flagged', () => {
  const m = new TypeModel(JSON.parse(TYPES_TEXT), JSON.parse(ASSETS_TEXT));
  const before = m.snapshot('gnome');
  const [ax, ay] = m.art('gnome').anchor;
  const shapes = JSON.parse(JSON.stringify(m.type('gnome').shapes));
  m.moveAnchor('gnome', [ax + 4, ay - 8]);  // scale 0.5: 2 and -4 world px
  assert.deepEqual(m.type('gnome').shapes, shapes.map((sh) => sh.map((p) => [p[0] - 2, p[1] + 4])));
  assert.equal(m.footprintChanged('gnome'), true, 'relative to the anchor the footprint moved');
  m.restore('gnome', before);
  assert.equal(m.footprintChanged('gnome'), false);
  m.type('gnome').shapes = shapes.map((sh) => sh.slice().reverse());
  assert.equal(m.footprintChanged('gnome'), false, 'same corners in another order are the same footprint');
});

test('new types: name rules, defaults, concave shapes reported, palette from the image', () => {
  const m = new TypeModel(JSON.parse(TYPES_TEXT), JSON.parse(ASSETS_TEXT));
  assert.match(m.create('Cow', { shapes: [] }), /lowercase/);
  assert.match(m.create('cow', { shapes: [] }), /already/);
  assert.equal(m.create('stool', { label: 'Stool', file: 'obstacles/stool.png', anchor: [40, 30], shapes: [[[0, 0], [10, 0], [10, -10]]] }), null);
  const t = JSON.parse(m.exportTypes()).types.stool;
  assert.deepEqual([t.label, t.health, t.restitution, t.hitSound], ['Stool', 0.1, 0.7, null]);
  assert.equal(JSON.parse(m.exportAssets()).obstacles.stool.file, 'obstacles/stool.png');
  assert.equal(m.isNew('stool'), true);
  m.type('stool').shapes.push([[0, 0], [10, 0], [5, -5], [10, -10], [0, -10]]);
  assert.match(m.problems().join(), /stool: shape 2 is concave/);
  const rgba = new Uint8Array([200, 0, 0, 255, 200, 0, 0, 255, 0, 0, 255, 255, 10, 10, 10, 255, 9, 9, 9, 0]);
  assert.deepEqual(commonColours(rgba, 3), ['#c80000', '#0000ff'], 'outline and see-through pixels skipped');
});

// ---------------------------------------------------------------- stage E5

test('Test Play: the game reads the map the editor stored, and explains when there is none', () => {
  assert.equal(EDITOR_TESTMAP_KEY, TESTMAP_KEY, 'editor and game agree on the storage key');
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  try {
    assert.throws(() => readTestMap(), /no test map/i);
    const doc = newDoc({ name: 'Try me', tilesW: 20, tilesH: 20 });
    doc.holes = [{ x: 280, y: 280 }];
    for (const i of [3 * 20 + 3, 3 * 20 + 4, 4 * 20 + 3, 4 * 20 + 4]) doc.startZone[i] = 1;
    doc.obstacles.push({ id: 1, type: 'gnome', x: 200, y: 120, flipX: false });
    localStorage.setItem(TESTMAP_KEY, JSON.stringify({ savedAt: 1, map: docToJson(doc) }));
    const game = loadMap(readTestMap(), TYPES).runtime;
    assert.equal(game.name, 'Try me');
    assert.equal(game.obstacles.length, 1);
  } finally {
    delete globalThis.localStorage;
  }
});

run();
