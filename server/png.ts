/** Reads and writes PNG pictures, writes TGA ones, and brings pictures to another size. */
import { crc32, deflateSync, inflateSync } from 'node:zlib';
export interface Pic { w: number; h: number; /** Red, green, blue and opacity from the top left. */ data: Uint8Array }
const SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), MOST = 8192;
export const isPng = (b: Uint8Array) => SIGN.equals(b.subarray(0, 8));
export const clear = (p: Pic) => { for (let i = 3; i < p.data.length; i += 4) if (p.data[i] < 255) return true; return false; };
export function encodePng(p: Pic): Buffer {
  const n = clear(p) ? 4 : 3, row = p.w * n, raw = Buffer.alloc((row + 1) * p.h);
  for (let y = 0; y < p.h; y++) { const o = y * (row + 1); raw[o] = 1; for (let x = 0; x < p.w; x++) for (let c = 0; c < n; c++) { const s = (y * p.w + x) * 4 + c; raw[o + 1 + x * n + c] = p.data[s] - (x ? p.data[s - 4] : 0); } }
  const part = (t: string, d: Buffer) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, h = Buffer.alloc(13); h.writeUInt32BE(p.w); h.writeUInt32BE(p.h, 4); h[8] = 8; h[9] = n === 4 ? 6 : 2;
  return Buffer.concat([SIGN, part('IHDR', h), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}
export function decodePng(b: Buffer): Pic {
  const bad = (s = 'it is damaged') => new Error(s); if (!isPng(b)) throw bad('it is not a PNG'); let o = 8, w = 0, h = 0, bits = 0, kind = 0, pal: Buffer | null = null, see: Buffer | null = null; const parts: Buffer[] = [];
  while (o + 12 <= b.length) { const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n); if (o + 12 + n > b.length) throw bad(); if (t === 'IHDR') { if (n < 13) throw bad(); w = d.readUInt32BE(0); h = d.readUInt32BE(4); bits = d[8]; kind = d[9]; if (d[12]) throw bad('it is an interlaced PNG'); } else if (t === 'PLTE') pal = d; else if (t === 'tRNS') see = d; else if (t === 'IDAT') parts.push(d); else if (t === 'IEND') break; o += 12 + n; }
  const many = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[kind]; if (!many || !w || !h || ![1, 2, 4, 8, 16].includes(bits) || (bits < 8 && many > 1)) throw bad(); if (w > MOST || h > MOST) throw bad(`it is larger than ${MOST} pixels`); if (kind === 3 && !pal) throw bad();
  const row = Math.ceil(w * many * bits / 8), step = Math.max(1, many * bits >> 3), size = (row + 1) * h; let raw: Buffer; try { raw = inflateSync(Buffer.concat(parts), { maxOutputLength: size + 1024 }); } catch { throw bad(); } if (raw.length < size) throw bad();
  const out = new Uint8Array(w * h * 4); let was = new Uint8Array(row), now = new Uint8Array(row); const wide = bits === 16 ? 2 : 1;
  for (let y = 0; y < h; y++) {
    const q = y * (row + 1), f = raw[q]; if (f > 4) throw bad();
    for (let i = 0; i < row; i++) { const a = i >= step ? now[i - step] : 0, u = was[i], c = i >= step ? was[i - step] : 0; let v = 0; if (f === 1) v = a; else if (f === 2) v = u; else if (f === 3) v = a + u >> 1; else if (f === 4) { const p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c); v = pa <= pu && pa <= pc ? a : pu <= pc ? u : c; } now[i] = raw[q + 1 + i] + v; }
    for (let x = 0; x < w; x++) {
      const d = (y * w + x) * 4; out[d + 3] = 255;
      if (kind === 3 || (kind === 0 && bits < 8)) { const v = bits === 8 ? now[x] : now[x * bits >> 3] >> 8 - bits - x * bits % 8 & (1 << bits) - 1; if (kind === 3) { if (v * 3 + 2 >= pal!.length) throw bad(); out[d] = pal![v * 3]; out[d + 1] = pal![v * 3 + 1]; out[d + 2] = pal![v * 3 + 2]; if (see && v < see.length) out[d + 3] = see[v]; } else out[d] = out[d + 1] = out[d + 2] = v * 255 / ((1 << bits) - 1); continue; }
      const s = x * many * wide; if (many < 3) { out[d] = out[d + 1] = out[d + 2] = now[s]; if (many === 2) out[d + 3] = now[s + wide]; } else { out[d] = now[s]; out[d + 1] = now[s + wide]; out[d + 2] = now[s + 2 * wide]; if (many === 4) out[d + 3] = now[s + 3 * wide]; }
    }
    [was, now] = [now, was];
  }
  return { w, h, data: out };
}
export function encodeTga(p: Pic): Buffer {
  const n = clear(p) ? 4 : 3, b = Buffer.alloc(18 + p.w * p.h * n); b[2] = 2; b.writeUInt16LE(p.w, 12); b.writeUInt16LE(p.h, 14); b[16] = n * 8; b[17] = n === 4 ? 8 : 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const s = ((p.h - 1 - y) * p.w + x) * 4, d = 18 + (y * p.w + x) * n; b[d] = p.data[s + 2]; b[d + 1] = p.data[s + 1]; b[d + 2] = p.data[s]; if (n === 4) b[d + 3] = p.data[s + 3]; } return b;
}
/** Averages when it gets smaller and blends when it gets larger. */
export function resize(p: Pic, w: number, h: number): Pic {
  if (w === p.w && h === p.h) return p;
  const line = (from: number, to: number) => Array.from({ length: to }, (_, i) => { const k = from / to, l: [number, number][] = []; if (k > 1) { const a = i * k, z = a + k; for (let j = Math.floor(a); j < Math.min(from, Math.ceil(z - 1e-9)); j++) l.push([j, (Math.min(z, j + 1) - Math.max(a, j)) / k]); } else { const c = Math.max(0, Math.min(from - 1, (i + 0.5) * k - 0.5)), j = Math.floor(c); l.push([j, 1 - c + j]); if (c > j) l.push([j + 1, c - j]); } return l; });
  const X = line(p.w, w), Y = line(p.h, h), mid = new Float32Array(w * p.h * 4), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < w; x++) for (const [j, f] of X[x]) for (let c = 0; c < 4; c++) mid[(y * w + x) * 4 + c] += p.data[(y * p.w + j) * 4 + c] * f;
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 4; x++) { let v = 0; for (const [j, f] of Y[y]) v += mid[j * w * 4 + x] * f; out[y * w * 4 + x] = Math.round(v); }
  return { w, h, data: out };
}
