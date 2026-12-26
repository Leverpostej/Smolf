// Stage 5 input checks: camera gestures never fire a shot; one finger pans when you cannot aim;
// the wheel and pinch zoom; Space and the middle button pan. Run: node tests/input.test.mjs
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { AimInput } from '../game/input.js';
import { Camera } from '../game/camera.js';

function setup(canAim = true) {
  const handlers = {};
  const keys = {};
  const el = { addEventListener: (t, fn) => { handlers[t] = fn; }, setPointerCapture() {} };
  const keyTarget = { addEventListener: (t, fn) => { keys[t] = fn; } };
  const log = { fired: [], taps: [], pans: [], zooms: [] };
  const input = new AimInput(el, {
    canAim: () => canAim, keyTarget,
    onFire: (a) => log.fired.push(a), onTap: (x, y) => log.taps.push([x, y]),
    onPan: (dx, dy) => log.pans.push([dx, dy]), onZoom: (f, x, y) => log.zooms.push([f, x, y]),
  });
  const ev = (type, id, x, y, extra = {}) => handlers[type]({ pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: y, preventDefault() {}, ...extra });
  return { input, handlers, keys, log, ev };
}

test('pinching never fires a shot, even if the first finger was aiming', () => {
  const { ev, log } = setup(true);
  ev('pointerdown', 1, 100, 100);
  ev('pointermove', 1, 30, 100); // aiming, well past the dead zone
  ev('pointerdown', 2, 300, 100);
  ev('pointermove', 2, 360, 100); // fingers spread: zoom in
  ev('pointermove', 1, 10, 100);
  ev('pointerup', 2, 360, 100);
  ev('pointermove', 1, 0, 120);   // one finger left: still no aiming
  ev('pointerup', 1, 0, 120);
  assert.equal(log.fired.length, 0);
  assert.equal(log.taps.length, 0);
  assert.ok(log.zooms.length >= 2 && log.zooms[0][0] > 1, 'spreading zooms in');
  ev('pointerdown', 1, 100, 100); // after all fingers lift, aiming works again
  ev('pointermove', 1, 30, 100);
  ev('pointerup', 1, 30, 100);
  assert.equal(log.fired.length, 1);
});

test('two-finger panning moves the view and never fires', () => {
  const { ev, log } = setup(true);
  ev('pointerdown', 1, 100, 100);
  ev('pointerdown', 2, 200, 100);
  ev('pointermove', 1, 100, 160);
  ev('pointermove', 2, 200, 160);
  ev('pointerup', 1, 100, 160);
  ev('pointerup', 2, 200, 160);
  const dy = log.pans.reduce((s, p) => s + p[1], 0);
  assert.equal(dy, 60);
  assert.equal(log.fired.length, 0);
});

test('one finger pans (look around) when the player may not aim', () => {
  const { ev, log } = setup(false);
  ev('pointerdown', 1, 100, 100);
  ev('pointermove', 1, 160, 100);
  ev('pointermove', 1, 200, 130);
  ev('pointerup', 1, 200, 130);
  assert.equal(log.fired.length, 0);
  assert.equal(log.taps.length, 0, 'a pan is not a tap');
  assert.deepEqual(log.pans, [[60, 0], [40, 30]]);
});

test('middle button and Space + drag pan instead of aiming; the wheel zooms at the cursor', () => {
  const { ev, log, keys, handlers } = setup(true);
  ev('pointerdown', 1, 100, 100, { pointerType: 'mouse', button: 1 });
  ev('pointermove', 1, 150, 100, { pointerType: 'mouse' });
  ev('pointerup', 1, 150, 100, { pointerType: 'mouse' });
  keys.keydown({ code: 'Space', target: null, preventDefault() {} });
  ev('pointerdown', 1, 100, 100, { pointerType: 'mouse' });
  ev('pointermove', 1, 100, 170, { pointerType: 'mouse' });
  ev('pointerup', 1, 100, 170, { pointerType: 'mouse' });
  keys.keyup({ code: 'Space' });
  assert.equal(log.fired.length, 0);
  assert.deepEqual(log.pans, [[50, 0], [0, 70]]);
  handlers.wheel({ deltaY: -100, clientX: 10, clientY: 20, preventDefault() {} });
  assert.ok(log.zooms[0][0] > 1 && log.zooms[0][1] === 10);
});

test('camera: zoom range, zoom at a point, overview fits the map, recenter resumes following', () => {
  const cam = new Camera();
  const map = { width: 2048, height: 3072 };
  cam.setMap(map);
  cam.resize(800, 600); // base = 600 / 744
  cam.jumpTo(1000, 1500, 1);
  const before = cam.toWorld(200, 150);
  cam.zoomAt(1.5, 200, 150);
  const after = cam.toWorld(200, 150);
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9, 'point under the cursor stays put');
  cam.zoomAt(100, 0, 0);
  assert.equal(cam.z, 2, 'max zoom 2');
  cam.zoomAt(0.0001, 0, 0);
  assert.ok(Math.abs(cam.z - Math.min(0.4, cam.fitZoom())) < 1e-12, 'min zoom: the smaller of fit-map and 0.4');
  cam.overview();
  for (let i = 0; i < 200; i++) cam.follow(0, 0, 1 / 60);
  const r = cam.viewRect();
  assert.ok(r.x0 <= 1e-6 && r.y0 <= 1e-6 && r.x1 >= map.width - 1e-6 && r.y1 >= map.height - 1e-6, 'whole map visible');
  assert.equal(cam.free, true);
  cam.recenter();
  assert.equal(cam.free, false);
  for (let i = 0; i < 400; i++) cam.follow(900, 1200, 1 / 60); // away from the edges, so no clamping
  assert.ok(Math.abs(cam.z - 1) < 1e-3 && Math.abs(cam.x - 900) < 1);
});

test('taps and zoom centres are measured inside the canvas, not from the window corner', () => {
  const handlers = {};
  const el = { addEventListener: (t, fn) => { handlers[t] = fn; }, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 5, top: 30 }) };
  const taps = [], zooms = [];
  new AimInput(el, { canAim: () => false, keyTarget: null, onFire() {}, onTap: (x, y) => taps.push([x, y]), onZoom: (f, x, y) => zooms.push([x, y]) });
  const ev = (type, x, y) => handlers[type]({ pointerId: 1, pointerType: 'touch', button: 0, clientX: x, clientY: y, preventDefault() {} });
  ev('pointerdown', 105, 230);
  ev('pointerup', 107, 232);
  assert.deepEqual(taps, [[102, 202]]);
  handlers.wheel({ deltaY: -100, clientX: 55, clientY: 80, preventDefault() {} });
  assert.deepEqual(zooms, [[50, 50]]);
});

run();
