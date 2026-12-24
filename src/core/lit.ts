/** The finished surfaces of a compiled map with their baked light, exactly as the game draws them. */
import type { V3 } from './vec.ts';
import { latin1, vecOf } from './map.ts';
import { patchMesh, terrainMesh } from './geom.ts';
import { readBsp } from './bsp.ts';
export interface LitMesh { tex: string; two: boolean; pos: number[]; uv: number[]; lm: number[]; col: number[]; idx: number[] }
export interface LitProp { model: string; origin: V3; angles: V3; scale: number; col: Uint8Array }
export interface Lit { meshes: LitMesh[]; props: LitProp[]; atlas: { w: number; h: number; data: Uint8Array<ArrayBuffer> }; pages: number; sky: string[] }
const PAGE = 128;
export function readLit(buf: Uint8Array): Lit {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), id = latin1(buf.subarray(0, 4)), ver = d.getInt32(4, true); if (id !== '2015' && id !== 'EALA') throw new Error('This is not a MOHAA .bsp file.'); if (ver < 17 || ver > 21) throw new Error(`.bsp version ${ver} is not supported.`);
  const old = ver <= 18 ? 1 : 0, lump = (i: number, size: number) => { const k = i > 12 ? i + old : i, o = d.getInt32(12 + k * 8, true), l = d.getInt32(16 + k * 8, true); if (o < 0 || l < 0 || o + l > buf.length) throw new Error('The file is damaged: a section points outside it.'); return { o, n: Math.floor(l / size), l }; };
  const i32 = (o: number) => d.getInt32(o, true), f32 = (o: number) => d.getFloat32(o, true), v3 = (o: number): V3 => [f32(o), f32(o + 4), f32(o + 8)], str = (o: number, n: number) => latin1(buf.subarray(o, o + n)).replace(/\0[\s\S]*$/, '');
  const Lsh = lump(0, 140), Llm = lump(2, PAGE * PAGE * 3), Lsu = lump(3, 108), Lve = lump(4, 44), Lix = lump(5, 4), Lmo = lump(13, 40), Len = lump(14, 1), Lte = lump(22, 388), Lcl = lump(24, 1), Lst = lump(25, 164);
  const cols = Math.max(1, Math.ceil(Math.sqrt(Llm.n + 1))), rows = Math.ceil((Llm.n + 1) / cols), w = cols * PAGE, h = rows * PAGE, data = new Uint8Array(w * h * 4).fill(255);
  for (let p = 0; p < Llm.n; p++) for (let y = 0; y < PAGE; y++) for (let x = 0; x < PAGE; x++) { const s = Llm.o + (p * PAGE * PAGE + y * PAGE + x) * 3, t = ((Math.floor(p / cols) * PAGE + y) * w + p % cols * PAGE + x) * 4; data[t] = buf[s]; data[t + 1] = buf[s + 1]; data[t + 2] = buf[s + 2]; }
  /* The page after the last one is plain white, for surfaces that carry their light in the vertices. */
  const spot = (p: number, s: number, t: number) => p < 0 || p >= Llm.n ? [(Llm.n % cols + 0.5) * PAGE / w, (Math.floor(Llm.n / cols) + 0.5) * PAGE / h] : [(p % cols + s) * PAGE / w, (Math.floor(p / cols) + t) * PAGE / h];
  const by = new Map<string, LitMesh>(), names = Array.from({ length: Lsh.n }, (_, i) => str(Lsh.o + i * 140, 64).toLowerCase().replace(/^textures\//, '')), to = (tex: string, two: boolean) => { const k = tex + (two ? '|2' : ''); let m = by.get(k); if (!m) by.set(k, m = { tex, two, pos: [], uv: [], lm: [], col: [], idx: [] }); return m; };
  /* Doors and other moving parts are stored around their own middle. */
  const at = new Map<number, V3>(); for (const e of latin1(buf.subarray(Len.o, Len.o + Len.l)).match(/\{[^}]*\}/g) || []) { const m = /"model"\s*"\*(\d+)"/i.exec(e), o = vecOf(/"origin"\s*"([^"]*)"/i.exec(e)?.[1]); if (m && o) at.set(Number(m[1]), o); }
  for (let mi = 0; mi < Lmo.n; mi++) {
    const mo = Lmo.o + mi * 40, O = at.get(mi) || [0, 0, 0]; for (let s = i32(mo + 24), n = s + i32(mo + 28); s < n && s < Lsu.n; s++) {
      const q = Lsu.o + s * 108, type = i32(q + 8), fv = i32(q + 12), nv = i32(q + 16), fi = i32(q + 20), ni = i32(q + 24), page = i32(q + 28), pw = i32(q + 96), ph = i32(q + 100); if (fv < 0 || fv + nv > Lve.n || fi < 0 || fi + ni > Lix.n) continue; const V = (i: number) => { const o = Lve.o + (fv + i) * 44; return { p: v3(o), uv: [f32(o + 12), f32(o + 16)] as [number, number], lm: [f32(o + 20), f32(o + 24)] as [number, number], c: page < 0 ? [buf[o + 40], buf[o + 41], buf[o + 42]] : [255, 255, 255] }; }, m = to(names[i32(q)] || '', type === 2), k = m.pos.length / 3;
      const put = (p: number[], uv: number[], lm: number[], c: number[]) => { m.pos.push(p[0] + O[0], p[1] + O[1], p[2] + O[2]); m.uv.push(uv[0], uv[1]); m.lm.push(...spot(page, lm[0], lm[1])); m.col.push(c[0], c[1], c[2]); };
      if (type === 2) { if (pw * ph !== nv || pw < 3 || ph < 3) continue; const pts = []; for (let i = 0; i < pw; i++) for (let j = 0; j < ph; j++) pts.push(V(j * pw + i)); const P = { t: 'patch', id: 0, ord: 0, ent: 0, tex: '', w: pw, h: ph, c: 0, f: 0, v: 0, ext: '' } as const, a = patchMesh({ ...P, pts }), b = patchMesh({ ...P, pts: pts.map(x => ({ p: x.p, uv: x.lm })) }), c = page < 0 ? patchMesh({ ...P, pts: pts.map(x => ({ p: x.c as V3, uv: x.uv })) }) : null; for (let i = 0; i < a.pos.length / 3; i++) put(a.pos.slice(i * 3, i * 3 + 3), a.uv.slice(i * 2, i * 2 + 2), b.uv.slice(i * 2, i * 2 + 2), c ? c.pos.slice(i * 3, i * 3 + 3) : [255, 255, 255]); for (const i of a.idx) m.idx.push(k + i); }
      else { for (let i = 0; i < nv; i++) { const v = V(i); put(v.p, v.uv, v.lm, v.c); } for (let i = 0; i + 2 < ni; i += 3) { const T = [0, 1, 2].map(j => i32(Lix.o + (fi + i + j) * 4)); if (T.every(x => x >= 0 && x < nv)) m.idx.push(k + T[0], k + T[2], k + T[1]); } }
    }
  }
  if (Lte.n) { /* the editor's own terrain reader knows about holes and texture placement; only the light is new */
    const ter = readBsp(buf, { size: () => [64, 64], guessDetail: false }).map.objs.filter(o => o.t === 'terrain'); ter.forEach((t, i) => { if (t.t !== 'terrain') return; const o = Lte.o + i * 388, sc = buf[o + 1], ls = buf[o + 2], lt = buf[o + 3], page = d.getUint16(o + 42, true); for (const x of terrainMesh(t)) { const m = to(x.tex.toLowerCase(), false), k = m.pos.length / 3; for (let v = 0; v < x.pos.length / 3; v++) { const X = x.pos[v * 3], Y = x.pos[v * 3 + 1]; m.pos.push(X, Y, x.pos[v * 3 + 2]); m.uv.push(x.uv[v * 2], x.uv[v * 2 + 1]); m.lm.push(...spot(page, (ls + 0.5 + (X - t.origin[0]) / 64 * sc) / PAGE, (lt + 0.5 + (Y - t.origin[1]) / 64 * sc) / PAGE)); m.col.push(255, 255, 255); } for (const j of x.idx) m.idx.push(k + j); } });
  }
  const props: LitProp[] = []; for (let i = 0; i < Lst.n; i++) { const o = Lst.o + i * 164, f = i32(o + 156), n = i32(o + 160); if (f < 0 || n < 0 || f + n * 3 > Lcl.l) continue; props.push({ model: str(o, 128), origin: v3(o + 128), angles: v3(o + 140), scale: f32(o + 152) || 1, col: buf.slice(Lcl.o + f, Lcl.o + f + n * 3) }); }
  return { meshes: [...by.values()], props, atlas: { w, h, data }, pages: Llm.n, sky: names.filter(n => n.startsWith('sky/')) };
}
