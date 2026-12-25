// Stage 7 effects: the combo counts smashes per shot; every sim event is safe to hand over.
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { Effects } from '../game/effects.js';
import { EVENT_TYPES } from '../game/audio.js';

const smash = (id) => ({ type: 'obstacleSmashed', id, obstacleType: 'gnome', x: 100, y: 100, speed: 300 });

test('two or more smashes in one shot make a combo; one does not; it is reported once', () => {
  const fx = new Effects({ obstacles: {} }, { zonesW: 10 });
  fx.handle({ type: 'shotFired' }); fx.handle(smash(1)); fx.handle({ type: 'shotEnded' });
  assert.equal(fx.takeCombo(), null);
  fx.handle({ type: 'shotFired' }); fx.handle(smash(2)); fx.handle(smash(3)); fx.handle(smash(4)); fx.handle({ type: 'shotEnded' });
  assert.deepEqual(fx.takeCombo(), { count: 3 });
  assert.equal(fx.takeCombo(), null, 'taken once');
  assert.deepEqual(fx.floats.map((f) => f.text), ['x2', 'x3'], 'x2 and x3 float over the second and third smash');
});

test('every sim event type can be handed to the effects without throwing', () => {
  const fx = new Effects({ obstacles: {} }, { zonesW: 10 });
  for (const type of EVENT_TYPES) fx.handle({ type, id: 1, obstacleType: 'gnome', x: 50, y: 50, speed: 400, cell: 12, player: 0 });
  fx.update(0.016);
  assert.ok(fx.liveParticles() > 0);
});

run();
