// FNV-1a 32-bit hashing (SPEC 1.12). Bitwise operators and Math.imul only.

const OFFSET = 0x811c9dc5;
const PRIME = 0x01000193;

/** Incremental FNV-1a over 32-bit integers (each fed as 4 little-endian bytes). */
export function fnv1a() {
  let h = OFFSET;
  return {
    int(n) {
      if (!Number.isInteger(n)) throw new Error(`fnv1a.int expects an integer, got ${n}`);
      const v = n | 0;
      for (let s = 0; s < 32; s += 8) {
        h ^= (v >>> s) & 0xff;
        h = Math.imul(h, PRIME);
      }
      return this;
    },
    string(str) {
      // UTF-16 code units, each fed as 2 bytes, so any string hashes the same everywhere.
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        h ^= c & 0xff;
        h = Math.imul(h, PRIME);
        h ^= c >>> 8;
        h = Math.imul(h, PRIME);
      }
      return this;
    },
    hex() {
      return (h >>> 0).toString(16).padStart(8, '0');
    },
  };
}

/** Hash of a parsed map: FNV-1a over JSON.stringify(map). 8 hex characters. */
export function mapHash(map) {
  return fnv1a().string(JSON.stringify(map)).hex();
}
