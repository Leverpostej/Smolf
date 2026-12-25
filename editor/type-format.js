// Writes data/obstacle-types.json and data/assets.json the way they are kept in the repo, so an
// export from the type designer only differs where something was actually changed. Fields the
// designer does not know about are kept as they are. No DOM; Node tests use it.

const KNOWN = ['label', 'health', 'restitution', 'shapes', 'hitSound', 'smashSound'];

function shapesText(shapes) {
  return `[ ${shapes.map((s) => `[${s.map((p) => `[${p[0]},${p[1]}]`).join(',')}]`).join(', ')} ]`;
}

/** The obstacle-types file: one compact block per type, in the given order. */
export function formatTypes(file) {
  const entries = Object.entries(file.types).map(([name, t]) => {
    const lines = [];
    if ('label' in t) lines.push(`"label": ${JSON.stringify(t.label)}`);
    lines.push(`"health": ${JSON.stringify(t.health)}, "restitution": ${JSON.stringify(t.restitution)}`);
    lines.push(`"shapes": ${shapesText(t.shapes || [])}`);
    for (const [k, v] of Object.entries(t)) if (!KNOWN.includes(k)) lines.push(`${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    lines.push(`"hitSound": ${JSON.stringify(t.hitSound ?? null)}, "smashSound": ${JSON.stringify(t.smashSound ?? null)}`);
    return `    ${JSON.stringify(name)}: {\n${lines.map((l) => `      ${l}`).join(',\n')}\n    }`;
  });
  const head = Object.entries(file).filter(([k]) => k !== 'types').map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('');
  return `{\n${head}  "types": {\n${entries.join(',\n')}\n  }\n}\n`;
}

/** The asset manifest, as the repo keeps it (two-space JSON). */
export function formatAssets(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Type names are map-file identifiers: lowercase letters, digits and dashes, starting with a letter. */
export function typeNameProblem(name, existing) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return 'Use lowercase letters, digits and dashes, starting with a letter.';
  if (existing && Object.prototype.hasOwnProperty.call(existing, name)) return `There is already a type called "${name}".`;
  return null;
}

/** True when two shape lists are the same polygons (any corner order or start point). */
export function sameShapes(a, b) {
  const key = (shapes) => JSON.stringify((shapes || []).map((s) => s.map((p) => `${p[0]},${p[1]}`).sort()).sort());
  return key(a) === key(b);
}
