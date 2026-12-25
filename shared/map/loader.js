// loadMap: validate a parsed map file and turn it into runtime form.

import { validateMap } from './validate.js';
import { buildRuntime } from './runtime.js';
import { mapHash } from './hash.js';

export class MapLoadError extends Error {
  constructor(message, errors) {
    super(message);
    this.name = 'MapLoadError';
    this.errors = errors;
  }
}

/** Returns { runtime, warnings, hash }. Throws MapLoadError when the map has errors. */
export function loadMap(map, types) {
  const { errors, warnings } = validateMap(map, types);
  if (errors.length > 0) {
    const tooNew = errors.find((e) => e.code === 'FORMAT_TOO_NEW');
    const message = tooNew
      ? tooNew.message
      : `Map "${map && map.id}" has ${errors.length} error(s): ${errors.map((e) => e.message).join(' ')}`;
    throw new MapLoadError(message, errors);
  }
  return { runtime: buildRuntime(map, types), warnings, hash: mapHash(map) };
}
