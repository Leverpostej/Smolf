// Zone effects (SPEC 1.7): boost on entry, arrow acceleration from enabled cells,
// pass counters that disable an arrow cell until the shot ends.

import { CONFIG } from '../config.js';
import { decodeZone, DIRS } from '../map/zones.js';
import { STEPS } from './constants.js';

const Z = CONFIG.ZONE_CELL;
const RULES = {
  arrow: { cfg: CONFIG.ARROW, windowSteps: STEPS.ARROW_WINDOW },
  superArrow: { cfg: CONFIG.SUPER_ARROW, windowSteps: STEPS.SUPER_ARROW_WINDOW },
};

/** Zone cell index under (x, y), or -1 outside the world. */
export function cellAt(map, x, y) {
  const cx = Math.floor(x / Z), cy = Math.floor(y / Z);
  if (cx < 0 || cy < 0 || cx >= map.zonesW || cy >= map.zonesH) return -1;
  return cy * map.zonesW + cx;
}

export function createZoneState(map) {
  const n = map.zonesW * map.zonesH;
  return {
    entries: new Array(n).fill(null), // per arrow cell: step numbers of recent entries
    disabled: new Array(n).fill(0),
    touched: [],                      // cells with entries or disabled, reset at shot end
  };
}

/** True if the ball at cell index `cell` is under an enabled arrow or super arrow. */
export function underEnabledArrow(state, cell) {
  if (cell < 0) return false;
  const kind = decodeZone(state.map.zones[cell]).kind;
  return (kind === 'arrow' || kind === 'superArrow') && state.zoneState.disabled[cell] === 0;
}

function speedOf(b) {
  return Math.sqrt(b.vx * b.vx + b.vy * b.vy);
}

function recordArrowEntry(state, cell, kind) {
  const zs = state.zoneState;
  const rule = RULES[kind];
  let list = zs.entries[cell];
  if (list === null) { list = []; zs.entries[cell] = list; zs.touched.push(cell); }
  list.push(state.step);
  while (list.length > 0 && state.step - list[0] >= rule.windowSteps) list.shift();
  if (zs.disabled[cell] === 0 && list.length >= rule.cfg.disableEntries) {
    zs.disabled[cell] = 1;
    state.events.push({ type: 'arrowDisabled', cell });
  }
}

/** Substep stage 2 for one moving ball (index p). */
export function applyZones(state, p, h) {
  const b = state.balls[p];
  const map = state.map;
  const cell = cellAt(map, b.x, b.y);
  const zone = cell < 0 ? { kind: 'none', dir: -1 } : decodeZone(map.zones[cell]);

  if (cell !== b.cell) { // entry into a new cell
    b.cell = cell;
    if (zone.kind === 'boost' && speedOf(b) >= CONFIG.BOOST_MIN_SPEED) {
      b.vx *= CONFIG.BOOST_FACTOR;
      b.vy *= CONFIG.BOOST_FACTOR;
      const s = speedOf(b);
      if (s > CONFIG.MAX_SPEED) { b.vx *= CONFIG.MAX_SPEED / s; b.vy *= CONFIG.MAX_SPEED / s; }
      state.events.push({ type: 'boostTriggered', player: p, cell });
    } else if (zone.kind === 'arrow' || zone.kind === 'superArrow') {
      state.events.push({ type: 'arrowEntered', player: p, cell, kind: zone.kind });
      recordArrowEntry(state, cell, zone.kind);
    }
  }

  if ((zone.kind === 'arrow' || zone.kind === 'superArrow') && state.zoneState.disabled[cell] === 0) {
    const a = RULES[zone.kind].cfg.accel * h;
    b.vx += a * DIRS[zone.dir][0];
    b.vy += a * DIRS[zone.dir][1];
  }
}

/** Shot end: clear pass counters and re-enable every arrow. */
export function resetZones(state) {
  const zs = state.zoneState;
  for (let i = 0; i < zs.touched.length; i++) {
    zs.entries[zs.touched[i]] = null;
    zs.disabled[zs.touched[i]] = 0;
  }
  zs.touched.length = 0;
}
