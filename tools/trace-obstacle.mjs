// Auto-trace obstacle collision shapes from their art (shared/map/trace.js).
//
//   node tools/trace-obstacle.mjs              trace every type that has art in data/assets.json
//   node tools/trace-obstacle.mjs gnome car    trace only these types
//   options: --dry (print, write nothing)  --threshold N (alpha for solid, default 200)
//            --parts N (max convex pieces, default 4)  --fill F (split until fill >= F, default 0.8)
//
// Writes only each traced type's "shapes" into data/obstacle-types.json, keeping the rest of
// the file as it is. Changing a shape changes how existing maps play (their golden hashes too).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPng } from './png.mjs';
import { traceShapes } from '../shared/map/trace.js';
import { validateObstacleTypes } from '../shared/map/validate.js';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const TYPES_PATH = root('data/obstacle-types.json');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = Number(args[i + 1]);
  args.splice(i, 2);
  if (!Number.isFinite(v)) throw new Error(`--${name} needs a number`);
  return v;
};
const threshold = opt('threshold', 200), maxParts = opt('parts', 4), minFill = opt('fill', 0.8);
const dry = args.includes('--dry');
const names = args.filter((a) => !a.startsWith('--'));

const manifest = JSON.parse(readFileSync(root('data/assets.json'), 'utf8'));
let text = readFileSync(TYPES_PATH, 'utf8');
const types = JSON.parse(text);
const assetRoot = manifest.root || 'assets/';

const wanted = names.length ? names : Object.keys(types.types);
for (const n of wanted) if (!types.types[n]) throw new Error(`unknown obstacle type "${n}"`);

/** Replace the "shapes" array of one type in the JSON text, keeping all other formatting. */
function replaceShapes(src, typeName, shapes) {
  const at = src.indexOf(`"${typeName}"`, src.indexOf('"types"'));
  const key = src.indexOf('"shapes"', at);
  let i = src.indexOf('[', key), depth = 0, end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '[') depth++;
    else if (src[j] === ']' && --depth === 0) { end = j + 1; break; }
  }
  const body = `[ ${shapes.map((s) => `[${s.map((p) => `[${p[0]},${p[1]}]`).join(',')}]`).join(', ')} ]`;
  return src.slice(0, i) + body + src.slice(end);
}

let changed = 0;
for (const name of wanted) {
  const art = manifest.obstacles && manifest.obstacles[name];
  if (!art || !art.file) {
    console.log(`${name}: no art in data/assets.json, shape left as it is`);
    continue;
  }
  const img = readPng(root(assetRoot + art.file));
  const anchor = art.anchor || [img.width / 2, img.height];
  const scale = art.scale ?? 0.5;
  const r = traceShapes(
    { width: img.width, height: img.height, alpha: (x, y) => img.rgba[(y * img.width + x) * 4 + 3] },
    { anchor, scale, threshold, maxParts, minFill },
  );
  // same corners in any start order counts as unchanged
  const key = (shapes) => JSON.stringify(shapes.map((s) => s.map((p) => p.join(',')).sort()).sort());
  const same = key(types.types[name].shapes) === key(r.shapes);
  const pts = r.shapes.map((s) => s.length).join('+');
  console.log(`${name}: ${r.shapes.length} piece(s), ${pts} corners, fills ${(r.fill * 100).toFixed(0)}% of the shape${same ? ' (unchanged)' : ''}`);
  if (dry) console.log('  ' + JSON.stringify(r.shapes));
  if (same) continue;
  types.types[name].shapes = r.shapes;
  text = replaceShapes(text, name, r.shapes);
  changed++;
}

const problems = validateObstacleTypes(JSON.parse(text));
if (problems.length) {
  console.error('the traced shapes do not validate:\n  ' + problems.map((p) => p).join('\n  '));
  process.exit(1);
}
if (dry || !changed) {
  console.log(dry ? 'dry run: nothing written' : 'nothing to write');
} else {
  writeFileSync(TYPES_PATH, text);
  console.log(`wrote ${changed} shape(s) to data/obstacle-types.json`);
  console.log('note: changed shapes change how existing maps play; rerun the tests and, if the');
  console.log('      determinism golden file fails only for this reason, re-record it (UPDATE_GOLDEN=1).');
}
