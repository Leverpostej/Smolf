// Shared by the editor (Save) and the map tools.
// Pretty-print a map: objects indented, number arrays inline, short nested arrays inline.
// Output is plain JSON (JSON.parse(formatMap(m)) deep-equals m).
const inline = (v) => JSON.stringify(v).replace(/,/g, ', ');
const isFlat = (v) => Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null);
const isFlatNested = (v) => Array.isArray(v) && v.every(isFlat);

function fmt(v, pad) {
  const next = pad + '  ';
  if (isFlat(v)) return inline(v);
  if (isFlatNested(v)) {
    const one = inline(v);
    if (one.length + pad.length <= 100) return one;
    return '[\n' + v.map((x) => next + inline(x)).join(',\n') + '\n' + pad + ']';
  }
  if (Array.isArray(v)) return '[\n' + v.map((x) => next + fmt(x, next)).join(',\n') + '\n' + pad + ']';
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    const small = keys.every((k) => typeof v[k] !== 'object' || v[k] === null);
    if (small && inline(v).length + pad.length <= 100) return JSON.stringify(v).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }');
    return '{\n' + keys.map((k) => next + JSON.stringify(k) + ': ' + fmt(v[k], next)).join(',\n') + '\n' + pad + '}';
  }
  return JSON.stringify(v);
}

export function formatMap(map) {
  return fmt(map, '') + '\n';
}
