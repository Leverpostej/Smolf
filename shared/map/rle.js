// Run-length encoding for row-major grids (SPEC 1.13): runs are [value, count] pairs.

/** Encode a flat array of small integers into [[value, count], ...]. */
export function encodeRuns(values) {
  const runs = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : null;
    if (last !== null && last[0] === v) last[1]++;
    else runs.push([v, 1]);
  }
  return runs;
}

/**
 * Decode runs into a plain array of exactly `total` values.
 * Throws if the runs are malformed or do not add up to `total`.
 */
export function decodeRuns(runs, total) {
  const problem = checkRuns(runs, total);
  if (problem) throw new Error(problem);
  const out = new Array(total);
  let i = 0;
  for (let r = 0; r < runs.length; r++) {
    const v = runs[r][0];
    const end = i + runs[r][1];
    for (; i < end; i++) out[i] = v;
  }
  return out;
}

/**
 * Returns null when runs are well formed and total `total`, else a message.
 * Optional `maxValue` rejects values outside 0..maxValue.
 */
export function checkRuns(runs, total, maxValue = Infinity) {
  if (!Array.isArray(runs)) return 'runs must be an array';
  let sum = 0;
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (!Array.isArray(run) || run.length !== 2) return `run ${r} must be [value, count]`;
    const [v, c] = run;
    if (!Number.isInteger(v) || v < 0 || v > maxValue) return `run ${r} has invalid value ${v}`;
    if (!Number.isInteger(c) || c < 1) return `run ${r} has invalid count ${c}`;
    sum += c;
  }
  if (sum !== total) return `runs total ${sum}, expected ${total}`;
  return null;
}
