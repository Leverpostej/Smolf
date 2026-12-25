// Turn and map-end rules (SPEC 1.10) and the map result. Pure; deterministic (SPEC 1.2).

import { BALL } from './constants.js';

/**
 * Runs once after every shot (step() calls it when the shot ends), in exactly the SPEC 1.10
 * order. Calling it again before the next shot does nothing.
 */
export function resolveTurn(state) {
  if (!state.turnPending) return;
  state.turnPending = false;
  const balls = state.balls;
  let sunk = 0, remaining = -1;
  for (let p = 0; p < balls.length; p++) {
    if (balls[p].state === BALL.SUNK) sunk++;
    else remaining = p;
  }
  if (sunk === 2) return endMap(state);                        // 1
  if (state.shotWasFinal) return endMap(state);                // 2
  if (sunk === 1 && state.finalShot === null) {                // 3
    state.finalShot = remaining;
    state.turn = remaining;
    state.events.push({ type: 'finalShotGranted', player: remaining });
    return;
  }
  if (state.shotsUsed >= state.shotLimit) return endMap(state); // 4
  state.turn = 1 - state.shooter;                               // 5
}

function endMap(state) {
  state.ended = true;
  state.events.push({ type: 'mapEnded', result: getResult(state) });
}

/**
 * { smashed, total, smashPct, stars, gold, bothSunk, shotsUsed, shotLimit }.
 * stars counts the starThresholds at most smashPct; gold needs a full clear and both balls sunk.
 */
export function getResult(state) {
  let smashed = 0;
  for (let i = 0; i < state.obstacles.length; i++) if (!state.obstacles[i].alive) smashed++;
  const total = state.obstacles.length;
  const smashPct = total === 0 ? 100 : Math.floor((100 * smashed) / total);
  const thresholds = state.map.starThresholds;
  let stars = 0;
  for (let i = 0; i < thresholds.length; i++) if (thresholds[i] <= smashPct) stars++;
  const bothSunk = state.balls[0].state === BALL.SUNK && state.balls[1].state === BALL.SUNK;
  return {
    smashed, total, smashPct, stars,
    gold: smashed === total && bothSunk,
    bothSunk,
    shotsUsed: state.shotsUsed,
    shotLimit: state.shotLimit,
  };
}
