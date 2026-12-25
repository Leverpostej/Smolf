// hashState (SPEC 1.12): FNV-1a 32-bit over integers only. Returns 8 hex characters.

import { fnv1a } from '../map/hash.js';

export function hashState(state) {
  const h = fnv1a()
    .int(state.shotsUsed)
    .int(state.turn)
    .int(state.finalShot === null ? -1 : state.finalShot)
    .int(state.ended ? 1 : 0);
  for (const b of state.balls) {
    h.int(b.state).int(Math.round(b.x * 256)).int(Math.round(b.y * 256)).int(b.hasLanded ? 1 : 0);
  }
  for (const o of state.obstacles) { // kept in ascending id order
    h.int(o.alive ? 1 : 0).int(Math.round(o.health * 256));
  }
  return h.hex();
}
