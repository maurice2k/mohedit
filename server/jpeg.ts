/** Writes baseline JPEG pictures, the kind every version of the game reads. Full colour, no subsampling. */
import type { Pic } from './png.ts';
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
/* The tables the JPEG standard suggests (annex K). */
const LUM = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const CHR = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)];
const DC = { n: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], v: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const AC = { n: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], v: [...Buffer.from('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa', 'hex')] };
type Codes = { code: number; len: number }[];
const codes = (t: { n: number[]; v: number[] }): Codes => { const r: Codes = []; let c = 0, k = 0; t.n.forEach((n, i) => { for (let j = 0; j < n; j++) r[t.v[k++]] = { code: c++, len: i + 1 }; c <<= 1; }); return r; };
const COS = Float64Array.from({ length: 64 }, (_, i) => Math.cos((2 * (i & 7) + 1) * (i >> 3) * Math.PI / 16) * ((i >> 3) ? 0.5 : Math.SQRT1_2 / 2)), size = (v: number) => 32 - Math.clz32(Math.abs(v));
export function encodeJpeg(p: Pic, quality = 93): Buffer {
  const f = quality < 50 ? 5000 / quality : 200 - quality * 2, q = [LUM, CHR].map(t => t.map(v => Math.max(1, Math.min(255, Math.floor((v * f + 50) / 100))))), dc = codes(DC), ac = codes(AC);
  let out = Buffer.alloc(p.w * p.h + 4096), at = 0, acc = 0, many = 0; const room = (n: number) => { if (at + n > out.length) out = Buffer.concat([out, Buffer.alloc(out.length)]); };
  const seg = (m: number, d: number[]) => { room(d.length + 4); for (const b of [255, m, d.length + 2 >> 8, d.length + 2 & 255, ...d]) out[at++] = b; };
  const bits = (v: number, n: number) => { acc = acc << n | v & (1 << n) - 1; many += n; while (many >= 8) { const b = acc >> many - 8 & 255; out[at++] = b; if (b === 255) out[at++] = 0; many -= 8; } acc &= (1 << many) - 1; };
  out[at++] = 255; out[at++] = 0xd8; seg(0xe0, [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]); q.forEach((t, i) => seg(0xdb, [i, ...ZZ.map(z => t[z])]));
  seg(0xc0, [8, p.h >> 8, p.h & 255, p.w >> 8, p.w & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]); seg(0xc4, [0, ...DC.n, ...DC.v]); seg(0xc4, [0x10, ...AC.n, ...AC.v]); seg(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0]);
  const last = [0, 0, 0], b = [new Float64Array(64), new Float64Array(64), new Float64Array(64)], mid = new Float64Array(64), z = new Int32Array(64);
  for (let y = 0; y < p.h; y += 8) for (let x = 0; x < p.w; x += 8) {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const s = (Math.min(p.h - 1, y + j) * p.w + Math.min(p.w - 1, x + i)) * 4, R = p.data[s], G = p.data[s + 1], B = p.data[s + 2], k = j * 8 + i; b[0][k] = 0.299 * R + 0.587 * G + 0.114 * B - 128; b[1][k] = -0.168736 * R - 0.331264 * G + 0.5 * B; b[2][k] = 0.5 * R - 0.418688 * G - 0.081312 * B; }
    room(2048);
    for (let c = 0; c < 3; c++) {
      const d = b[c], t = q[c ? 1 : 0]; for (let j = 0; j < 8; j++) for (let u = 0; u < 8; u++) { let v = 0; for (let i = 0; i < 8; i++) v += d[j * 8 + i] * COS[u * 8 + i]; mid[j * 8 + u] = v; }
      for (let n = 0; n < 64; n++) { const k = ZZ[n], u = k & 7, w = k >> 3; let v = 0; for (let j = 0; j < 8; j++) v += mid[j * 8 + u] * COS[w * 8 + j]; z[n] = Math.round(v / t[k]); }
      const put = (v: number, h: Codes, run: number) => { const n = size(v), e = h[run << 4 | n]; bits(e.code, e.len); if (n) bits(v < 0 ? v - 1 : v, n); }; put(z[0] - last[c], dc, 0); last[c] = z[0];
      let run = 0, end = 63; while (end && !z[end]) end--; for (let n = 1; n <= end; n++) { if (!z[n]) { run++; continue; } while (run > 15) { bits(ac[0xf0].code, ac[0xf0].len); run -= 16; } put(z[n], ac, run); run = 0; } if (end < 63) bits(ac[0].code, ac[0].len);
    }
  }
  if (many) bits(127, 8 - many & 7 || 8); room(2); out[at++] = 255; out[at++] = 0xd9; return out.subarray(0, at);
}
