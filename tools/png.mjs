// Minimal PNG reader for Node tools (no packages): 8-bit grey, grey+alpha, RGB, RGBA and
// palette images (with tRNS transparency), non-interlaced. Returns { width, height, rgba }.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const SIGNATURE = '89504e470d0a1a0a';
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function readPng(path) {
  const buf = readFileSync(path);
  if (buf.subarray(0, 8).toString('hex') !== SIGNATURE) throw new Error(`${path}: not a PNG file`);
  let off = 8, ihdr = null, palette = null, trns = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const { width, height, depth, color, interlace } = ihdr;
  if (depth !== 8) throw new Error(`${path}: only 8-bit PNGs are supported (this one is ${depth}-bit)`);
  if (interlace) throw new Error(`${path}: interlaced PNGs are not supported`);
  const ch = CHANNELS[color];
  if (!ch) throw new Error(`${path}: unknown PNG color type ${color}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * ch;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? px[y * stride + i - ch] : 0;
      const b = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = i >= ch && y > 0 ? px[(y - 1) * stride + i - ch] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + i] = v & 255;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * ch;
    let r, g, b, a = 255;
    if (color === 6) [r, g, b, a] = [px[s], px[s + 1], px[s + 2], px[s + 3]];
    else if (color === 2) [r, g, b] = [px[s], px[s + 1], px[s + 2]];
    else if (color === 0) r = g = b = px[s];
    else if (color === 4) { r = g = b = px[s]; a = px[s + 1]; }
    else { const k = px[s]; [r, g, b] = [palette[k * 3], palette[k * 3 + 1], palette[k * 3 + 2]]; a = trns && k < trns.length ? trns[k] : 255; }
    rgba.set([r, g, b, a], i * 4);
  }
  return { width, height, rgba };
}
