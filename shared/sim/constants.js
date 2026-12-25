// Derived sim constants: every *_S config value converted to integer steps once (SPEC 1.2).

import { CONFIG } from '../config.js';

const toSteps = (seconds) => Math.round(seconds / CONFIG.DT);

export const STEPS = {
  SETTLE: toSteps(CONFIG.SETTLE_TIME_S),
  PIN: toSteps(CONFIG.PIN_TIME_S),
  MAX_SHOT: toSteps(CONFIG.MAX_SHOT_TIME_S),
  ARROW_WINDOW: toSteps(CONFIG.ARROW.disableWindowS),
  SUPER_ARROW_WINDOW: toSteps(CONFIG.SUPER_ARROW.disableWindowS),
};

// a fast ball must land at least one substep inside a one-tile water strip's splash band
if (2 * CONFIG.WATER_INSET + CONFIG.MAX_SUBSTEP_DIST >= CONFIG.TILE) {
  throw new Error('CONFIG: 2 * WATER_INSET + MAX_SUBSTEP_DIST must be less than TILE');
}

/** Ball states. Numbers so they hash directly. */
export const BALL = { UNPLACED: 0, RESTING: 1, MOVING: 2, SUNK: 3 };

/** Round to 1/256 px (shot start and shot end). */
export function round256(v) {
  return Math.round(v * 256) / 256;
}
