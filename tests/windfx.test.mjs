// Arrow wind and boost sparks (display only).
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { CONFIG } from '../shared/config.js';
import { BALL } from '../shared/sim/index.js';
import { ZONE_ARROW_FIRST, ZONE_SUPER_FIRST } from '../shared/map/zones.js';
import { WindFx } from '../game/windfx.js';
import { Effects } from '../game/effects.js';

const Z = CONFIG.ZONE_CELL;
// 3 x 1 cells: plain, arrow east, super arrow east
const rt = { zonesW: 3, zonesH: 1, zones: [0, ZONE_ARROW_FIRST, ZONE_SUPER_FIRST] };
const stateAt = (cell, { moving = true, disabled = 0 } = {}) => ({
  balls: [{ state: moving ? BALL.MOVING : BALL.RESTING, x: cell * Z + 16, y: 16, vx: 200, vy: 0 }],
  zoneState: { disabled: [0, disabled, disabled] },
});
const streaks = (state) => {
  const fx = new Effects({ obstacles: {} }, rt), w = new WindFx(fx, rt);
  for (let k = 0; k < 60; k++) { w.update(state, [], 1 / 60); }
  return fx.streaks;
};

test('wind blows only while a ball moves over a working arrow, in the arrow direction', () => {
  assert.equal(streaks(stateAt(0)).length, 0, 'plain cell');
  const s = streaks(stateAt(1));
  assert.ok(s.length > 0 && s.every((q) => q.vx > 0 && q.vy === 0), 'east');
  assert.equal(streaks(stateAt(1, { moving: false })).length, 0, 'resting ball');
  assert.equal(streaks(stateAt(1, { disabled: 3 })).length, 0, 'switched-off arrow');
});

test('a super arrow blows harder than an arrow; a boost throws sparks', () => {
  const a = streaks(stateAt(1)), s = streaks(stateAt(2));
  const avg = (l) => l.reduce((n, q) => n + q.vx, 0) / l.length;
  assert.ok(s.length > a.length && avg(s) > avg(a));
  const fx = new Effects({ obstacles: {} }, rt);
  fx.handle({ type: 'boostTriggered', player: 0, cell: 0 });
  assert.ok(fx.streaks.length >= 15, 'sparks');
});

run();
