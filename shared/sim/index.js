// Public sim API (SPEC 1.4). UI code changes sim state only through placeBall and fireShot;
// the other exports are read-only helpers.
export { createState, placeBall, fireShot, isShotDone } from './state.js';
export { step } from './step.js';
export { hashState } from './hash.js';
export { resolveTurn, getResult } from './rules.js';
export { isValidPlacement } from './placement.js';
export { cellAt } from './zones.js';
export { BALL, STEPS } from './constants.js';
