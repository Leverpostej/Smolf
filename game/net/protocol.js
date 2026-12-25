// Online protocol constants and matchmaking slots. Lobby code may use Math.random; the sim
// never does.
import { CONFIG } from '../../shared/config.js';

/** Bump when messages or the sim change in a way the other client must match. */
export const PROTOCOL = 2;

// no I, L, O, 0 or 1: nothing that reads two ways
export const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_LENGTH = 5;

export const HEARTBEAT_MS = 2000;   // a ping at least this often
export const STALE_MS = 8000;       // nothing heard for this long: show "waiting" (link may be fine)
export const REJOIN_EVERY_MS = 3000; // guest's reconnect attempts after a drop

// Matchmaking without codes: a host takes the first free slot of a fixed list; a guest tries
// the slots in order and joins the first host still waiting for a partner. The protocol is in
// the slot name, so different versions never meet.
export const QUEUE_SLOTS = 10;
export const SEARCH_EVERY_MS = 3000;  // a guest that found nobody looks again after this
export const ACCEPT_TIMEOUT_MS = 8000; // a host that connects but never answers is skipped

export function queueSlots(count = QUEUE_SLOTS) {
  return Array.from({ length: count }, (_, i) => `q${PROTOCOL}-${i + 1}`);
}

/** A random id that lets a dropped guest back into its own game (and nobody else in). */
export function newPlayerId(random = Math.random) {
  let s = '';
  for (let i = 0; i < 12; i++) s += ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)];
  return s;
}

export function newRoomCode(random = Math.random) {
  let s = '';
  for (let i = 0; i < ROOM_LENGTH; i++) s += ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)];
  return s;
}

/** Upper-cases and strips spaces and dashes. Returns the code, or null if it cannot be one. */
export function normalizeRoomCode(text) {
  const s = String(text || '').toUpperCase().replace(/[\s-]/g, '');
  if (s.length < 4 || s.length > ROOM_LENGTH) return null;
  return [...s].every((c) => ROOM_ALPHABET.includes(c)) ? s : null;
}

/**
 * Why a remote shot { player, placement, vx, vy } is not acceptable for state, or null if it is.
 * Placement and speed rules match what the sim's placeBall and fireShot accept, checked up front
 * so a refused shot never half-applies.
 */
export function shotProblem(state, msg, remotePlayer, isValidPlacement, BALL) {
  if (msg.player !== remotePlayer) return 'that player is not yours';
  if (state.ended) return 'the map has ended';
  if (state.shotActive) return 'a shot is still running';
  if (state.turn !== msg.player) return 'not your turn';
  const { vx, vy } = msg;
  if (!Number.isInteger(vx) || !Number.isInteger(vy)) return 'launch velocity must be integers';
  const max = CONFIG.MAX_LAUNCH_SPEED + 1, min = (CONFIG.MAX_LAUNCH_SPEED * CONFIG.MIN_POWER_PCT) / 100 - 1;
  const sq = vx * vx + vy * vy;
  if (sq > max * max) return 'shot is faster than full power';
  if (sq < min * min) return 'shot is weaker than the minimum power';
  const ball = state.balls[msg.player];
  if (ball.state === BALL.UNPLACED) {
    const p = msg.placement;
    if (!Array.isArray(p) || p.length !== 2 || !Number.isInteger(p[0]) || !Number.isInteger(p[1])) return 'the ball must be placed first';
    if (!isValidPlacement(state, msg.player, p[0], p[1])) return 'invalid placement';
  } else if (msg.placement != null) {
    return 'the ball is already placed';
  } else if (ball.state !== BALL.RESTING) {
    return 'the ball is not ready';
  }
  return null;
}
