// The rolling look's spin math (game/ballroll.js). The canvas part needs a browser.
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { rotate } from '../game/ballroll.js';

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const apply = (m, v) => [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]);
const close = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);

test('rolling right turns the top of the ball (toward the viewer) to the right', () => {
  const top = apply(rotate(I, 0, 1, 0.3), [0, 0, 1]); // moving +x: axis (-dy, dx) = (0, 1)
  assert.ok(top[0] > 0 && Math.abs(top[1]) < 1e-12);
});

test('rolling down turns the top downward', () => {
  const top = apply(rotate(I, -1, 0, 0.3), [0, 0, 1]); // moving +y: axis (-1, 0)
  assert.ok(top[1] > 0 && Math.abs(top[0]) < 1e-12);
});

test('one full circumference brings the ball back to where it started', () => {
  let m = I;
  for (let i = 0; i < 100; i++) m = rotate(m, 0.6, 0.8, (2 * Math.PI) / 100);
  assert.ok(close(m, I));
});

run();
