// Placing a ball (UI side): only inside the start zone; taps near a valid spot snap onto it.
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { readJson, TYPES } from './helpers.mjs';
import { loadMap } from '../shared/map/loader.js';
import { isValidPlacement } from '../shared/sim/index.js';
import { Match } from '../game/match.js';

const rt = loadMap(readJson('../maps/test-01.json'), TYPES).runtime;
const newMatch = () => new Match({ rt, assets: { obstacles: {} }, firstShooter: 0, names: ['A', 'B'] });

test('a tap inside the start zone puts the ball there', () => {
  const m = newMatch();
  const [x, y] = m.startCenter.map(Math.round);
  m.tap(x, y);
  assert.deepEqual([m.pending.x, m.pending.y], [x, y]);
});

test('a tap far outside the start zone does nothing, and keeps an earlier placement', () => {
  const m = newMatch();
  m.tap(rt.tilesW * 8, rt.tilesH * 8);
  assert.equal(m.pending, null);
  const [x, y] = m.startCenter.map(Math.round);
  m.tap(x, y);
  m.tap(rt.tilesW * 8, rt.tilesH * 8);
  assert.deepEqual([m.pending.x, m.pending.y], [x, y]);
});

test('a tap just outside the zone edge snaps to the nearest valid spot', () => {
  const m = newMatch();
  const [, y0, , y1] = m.startBox;
  const x = Math.round(m.startCenter[0]);
  m.tap(x, y1 + 6); // a little below the bottom edge
  assert.ok(m.pending, 'snapped');
  assert.ok(isValidPlacement(m.state, 0, m.pending.x, m.pending.y));
  assert.ok(m.pending.y < y1 && m.pending.y > y0);
});

run();
