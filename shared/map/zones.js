// Zone codes and directions (SPEC 1.7). Shared by sim, render and validator.

export const ZONE_NONE = 0;
export const ZONE_BOOST = 1;
export const ZONE_ARROW_FIRST = 2;    // 2..9   arrow, direction 0..7
export const ZONE_SUPER_FIRST = 10;   // 10..17 super arrow, direction 0..7
export const ZONE_MAX = 17;

const C = 0.7071067811865476;

/** Unit vectors per direction index, y down: E, SE, S, SW, W, NW, N, NE. */
export const DIRS = [
  [1, 0], [C, C], [0, 1], [-C, C], [-1, 0], [-C, -C], [0, -1], [C, -C],
];

export const DIR_NAMES = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];

/** { kind: 'none' | 'boost' | 'arrow' | 'superArrow', dir: 0..7 | -1 } */
export function decodeZone(code) {
  if (code === ZONE_BOOST) return { kind: 'boost', dir: -1 };
  if (code >= ZONE_ARROW_FIRST && code < ZONE_SUPER_FIRST) return { kind: 'arrow', dir: code - ZONE_ARROW_FIRST };
  if (code >= ZONE_SUPER_FIRST && code <= ZONE_MAX) return { kind: 'superArrow', dir: code - ZONE_SUPER_FIRST };
  return { kind: 'none', dir: -1 };
}

export function isArrowCode(code) {
  return code >= ZONE_ARROW_FIRST && code <= ZONE_MAX;
}
