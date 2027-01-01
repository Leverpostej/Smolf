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
  assert.equal(m.tap(x, y), true, 'tap reports the ball was put down (the place sound plays)');
  assert.deepEqual([m.pending.x, m.pending.y], [x, y]);
  assert.equal(m.tap(rt.tilesW * 8, rt.tilesH * 8), false, 'a miss reports nothing');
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

test('a finger-sized snap reaches further than the default when the screen is zoomed out', () => {
  const m = newMatch();
  const [, , , y1] = m.startBox;
  const x = Math.round(m.startCenter[0]);
  m.tap(x, y1 + 40);
  assert.equal(m.pending, null, '40 px below the edge is too far for the default snap');
  m.tap(x, y1 + 40, 54);  // the game passes ~28 screen px / zoom (54 world px at a phone's zoom)
  assert.ok(m.pending && isValidPlacement(m.state, 0, m.pending.x, m.pending.y));
});

run();
