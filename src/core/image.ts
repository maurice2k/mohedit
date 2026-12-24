/** TGA pictures: plain, grey, palette and run-length coded. */
export function decodeTga(b: Uint8Array): { w: number; h: number; data: Uint8Array<ArrayBuffer> } {
  const type = b[2], w = b[12] | b[13] << 8, h = b[14] | b[15] << 8, bpp = b[16], top = b[17] & 0x20, n = bpp >> 3; if (![2, 3, 10, 11].includes(type) && type !== 1) throw new Error('TGA type ' + type); if (w * h > 1 << 26) throw new Error('TGA too large');
  const out = new Uint8Array(w * h * 4), mapN = b[5] | b[6] << 8, mapB = b[7] >> 3, pal = 18 + b[0]; let o = pal + (b[1] ? mapN * mapB : 0), i = 0; const total = w * h;
  const px = (s: number) => { const y = Math.floor(i / w), d = ((top ? y : h - 1 - y) * w + i % w) * 4; i++; if (type === 1) s = pal + b[s] * mapB; const m = type === 1 ? mapB : n; if (m >= 3) { out[d] = b[s + 2]; out[d + 1] = b[s + 1]; out[d + 2] = b[s]; out[d + 3] = m === 4 ? b[s + 3] : 255; } else if (m === 2) { const v = b[s] | b[s + 1] << 8; out[d] = (v >> 10 & 31) * 8; out[d + 1] = (v >> 5 & 31) * 8; out[d + 2] = (v & 31) * 8; out[d + 3] = 255; } else { out[d] = out[d + 1] = out[d + 2] = b[s]; out[d + 3] = 255; } };
  if (type < 8) while (i < total && o < b.length) { px(o); o += n; } else while (i < total && o < b.length) { const c = b[o++], k = (c & 127) + 1; if (c & 128) { for (let j = 0; j < k && i < total; j++) px(o); o += n; } else for (let j = 0; j < k && i < total; j++) { px(o); o += n; } }
  return { w, h, data: out };
}
/** The transparency of a picture, small enough to look up while tracing light. */
export interface Veil { w: number; h: number; a: Uint8Array }
export function veilOf(p: { w: number; h: number; data: Uint8Array }, most = 256): Veil { const k = Math.max(1, Math.ceil(Math.max(p.w, p.h) / most)), w = Math.max(1, Math.floor(p.w / k)), h = Math.max(1, Math.floor(p.h / k)), a = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += p.data[((y * k + j) * p.w + x * k + i) * 4 + 3]; a[y * w + x] = s / (k * k); } return { w, h, a }; }
