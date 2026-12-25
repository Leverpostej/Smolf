// Auto-trace: collision shapes from sprites (shared/map/trace.js, tools/png.mjs).
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test, run } from './harness.mjs';
import { traceShapes, polygonArea } from '../shared/map/trace.js';
import { convexProblem, pointInConvex } from '../shared/map/geometry.js';
import { readPng } from '../tools/png.mjs';
import { readJson } from './helpers.mjs';

/** A sprite from rows of text: '#' solid, 's' soft shadow (alpha 80), anything else empty. */
function sprite(rows) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  return { width: w, height: h, alpha: (x, y) => ({ '#': 255, s: 80 })[rows[y][x]] || 0 };
}

/** Every solid pixel's center lies inside (or on) some traced shape. */
function assertCovers(img, r, { anchor, scale }) {
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.alpha(x, y) < 200) continue;
    const wx = (x + 0.5 - anchor[0]) * scale, wy = (y + 0.5 - anchor[1]) * scale;
    assert.ok(r.shapes.some((s) => pointInConvex(s, wx, wy)), `pixel ${x},${y} uncovered`);
  }
}

function assertValid(r) {
  for (const s of r.shapes) {
    assert.equal(convexProblem(s), null, JSON.stringify(s));
    assert.ok(s.every((p) => Number.isInteger(p[0]) && Number.isInteger(p[1])));
  }
}

const PINE = [
  '.......##.......',
  '......####......',
  '.....######.....',
  '....########....',
  '...##########...',
  '..############..',
  '.##############.',
  '################',
  '.......##.......',
  '.......##.......',
  '.......##.......',
  '.......##.......',
  '.......##.......',
  '.......##.......',
  '....ss.##.ss....',
];

test('the gnome traces to its hand-checked full-body outline', () => {
  const art = readJson('../data/assets.json').obstacles.gnome;
  const png = readPng(fileURLToPath(new URL('../assets/' + art.file, import.meta.url)));
  const img = { width: png.width, height: png.height, alpha: (x, y) => png.rgba[(y * png.width + x) * 4 + 3] };
  const r = traceShapes(img, { anchor: art.anchor, scale: art.scale });
  assert.equal(r.shapes.length, 1);
  const top = Math.min(...r.shapes[0].map((p) => p[1]));
  assert.equal(top, -44, 'reaches the hat tip');
  assertValid(r);
  assertCovers(img, r, art);
});

test('a pine with a thin trunk splits into a canopy and a trunk; the shadow is ignored', () => {
  const img = sprite(PINE), opts = { anchor: [8, 15], scale: 2 };
  const r = traceShapes(img, opts);
  assert.ok(r.shapes.length >= 2, `${r.shapes.length} piece(s)`);
  assert.ok(r.fill >= 0.8, `fill ${r.fill.toFixed(2)}`);
  assertValid(r);
  assertCovers(img, r, opts);
  // the soft shadow beside the trunk's foot adds nothing: the shapes stay within the trunk's width there
  assert.ok(!r.shapes.some((s) => pointInConvex(s, -6, -1)), 'shadow at the foot is not solid');
  // the space beside the trunk is open: a point 3 px left of the trunk at mid-height is free
  assert.ok(!r.shapes.some((s) => pointInConvex(s, -6, -8)));
  // one outline of the same sprite would fill that space
  const one = traceShapes(img, { ...opts, maxParts: 1 });
  assert.equal(one.shapes.length, 1);
  assert.ok(pointInConvex(one.shapes[0], -6, -8));
});

test('a gap a ball fits through stays open (an arch); a notch smaller than the ball may fill', () => {
  // arch: 24 px wide, 2 px legs, a 20 x 16 px opening; at scale 2 the opening is 40 x 32 world px
  const arch = ['########################', '########################', '########################'];
  for (let i = 0; i < 16; i++) arch.push('##' + '.'.repeat(20) + '##');
  const img = sprite(arch), opts = { anchor: [12, 19], scale: 2 };
  const r = traceShapes(img, opts);
  assertValid(r);
  assertCovers(img, r, opts);
  assert.ok(!r.shapes.some((s) => pointInConvex(s, 0, -16)), 'the middle of the opening is free');
  // a car whose wheel gap is 16 x 4 world px (a 20 px ball cannot enter it) is allowed to fill it
  const car = sprite(['...##########...', '..############..', '################', '################',
    '################', '.###........###.', '.###........###.']);
  assertCovers(car, traceShapes(car, { anchor: [8, 7], scale: 2 }), { anchor: [8, 7], scale: 2 });
});

test('a compact sprite stays one piece; an empty one is an error', () => {
  const r = traceShapes(sprite(['.####.', '######', '######', '.####.']), { anchor: [3, 4], scale: 1 });
  assert.equal(r.shapes.length, 1);
  assert.throws(() => traceShapes(sprite(['ss', 'ss']), { scale: 1 }), /no solid pixels/);
});

test('rounding only grows a shape: traced area is never below the solid area', () => {
  for (const scale of [0.5, 0.625, 1, 2]) {
    const r = traceShapes(sprite(PINE), { anchor: [8, 15], scale });
    assert.ok(r.shapeArea >= r.solidArea, `scale ${scale}`);
    assert.equal(r.shapeArea, r.shapes.reduce((s, p) => s + polygonArea(p), 0));
  }
});

run();
