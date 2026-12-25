// Sand dust: a puff on entering sand, a trail only when fast, nothing on grass or at rest.
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { CONFIG } from '../shared/config.js';
import { BALL } from '../shared/sim/index.js';
import { SandDust, ENTER_MIN_SPEED, TRAIL_MIN_SPEED } from '../game/sanddust.js';

const T = CONFIG.TILE;
// 4 x 1 tiles: grass, grass, sand, sand
const rt = { tilesW: 4, tilesH: 1, terrain: [0, 0, CONFIG.TERRAIN.sand.id, CONFIG.TERRAIN.sand.id] };
const fx = () => ({ grains: 0, dust(x, y, n) { this.grains += n; } });
const ball = (x, speed, state = BALL.MOVING) => ({ state, x, y: 8, vx: speed, vy: 0 });

test('rolling onto sand puffs once; staying in sand slowly does not puff again', () => {
  const f = fx(), d = new SandDust(f, rt);
  d.update({ balls: [ball(T * 1.5, 120)] }, [], 1 / 60);
  assert.equal(f.grains, 0, 'grass: no dust');
  d.update({ balls: [ball(T * 2.5, 120)] }, [], 1 / 60);
  const puff = f.grains;
  assert.ok(puff >= 8, `entering sand puffs (${puff} grains)`);
  for (let k = 0; k < 30; k++) d.update({ balls: [ball(T * 3.2, TRAIL_MIN_SPEED - 1)] }, [], 1 / 60);
  assert.equal(f.grains, puff, 'slow in sand: no trail, no second puff');
});

test('fast in sand leaves a trail, more for faster balls; a creeping or resting ball makes none', () => {
  const grains = (speed, state) => {
    const f = fx(), d = new SandDust(f, rt);
    d.onSand = [true]; // already in the sand: count only the trail
    for (let k = 0; k < 60; k++) d.update({ balls: [ball(T * 3, speed, state)] }, [], 1 / 60);
    return f.grains;
  };
  assert.ok(grains(300) > 0);
  assert.ok(grains(800) > grains(300));
  assert.equal(grains(ENTER_MIN_SPEED), 0);
  assert.equal(grains(800, BALL.RESTING), 0);
});

run();
