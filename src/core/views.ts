/** How much the game has to draw from each place of a compiled map. It asks for whatever the visibility allows, in all directions, so these numbers are upper bounds. */
import type { V3 } from './vec.ts';
import { sub, dot, len } from './vec.ts';

export interface Spot { at: V3; /** Where most of it is, in degrees. */ yaw: number; triangles: number; surfaces: number; flat: number; curves: number; terrain: number; things: number }
export interface Views { /** The heaviest places, not close to each other. */ spots: Spot[]; median: number; /** How much of the map is visible from an average place, 0 to 1. */ open: number; areas: number; farplane: number }

/** Steps the game divides one curved piece into. `tol` is how far it may be off, the number behind "subdivisions". */
const steps = (dev: number, tol: number) => dev < 0.1 ? 1 : 2 ** (1 + Math.max(0, Math.ceil(Math.log2(Math.max(1, dev / tol)) / 2)));
/** About how many triangles a curve becomes. Points go column by column, `h` in each. */
export function curveTriangles(w: number, h: number, at: (i: number, j: number) => V3, tol: number): number {
  const bend = (a: V3, b: V3, c: V3) => Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1], a[2] - 2 * b[2] + c[2]) / 4; let x = 0, y = 0;
  for (let i = 0; i + 2 < w; i += 2) { let d = 0; for (let j = 0; j < h; j++) d = Math.max(d, bend(at(i, j), at(i + 1, j), at(i + 2, j))); x += steps(d, tol); }
  for (let j = 0; j + 2 < h; j += 2) { let d = 0; for (let i = 0; i < w; i++) d = Math.max(d, bend(at(i, j), at(i, j + 1), at(i, j + 2))); y += steps(d, tol); }
  return 2 * Math.min(64, x) * Math.min(64, y);
}
const reader = (b: Uint8Array) => {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), version = d.getInt32(4, true), old = version <= 18 ? 1 : 0;
  return { d, version, lump: (i: number, size: number) => { const k = i > 12 ? i + old : i, o = d.getInt32(12 + k * 8, true), l = d.getInt32(16 + k * 8, true); return { o, n: Math.floor(l / size) }; } };
};
const text = (b: Uint8Array, o: number, n: number) => { let s = ''; for (let i = 0; i < n && b[o + i]; i++) s += String.fromCharCode(b[o + i]); return s; };
/** The models the compiler put into the map, so that somebody can count their triangles. */
export function modelsIn(b: Uint8Array): string[] { const { version, lump } = reader(b), s = new Set<string>(); if (version > 17) { const l = lump(25, 164); for (let i = 0; i < l.n; i++) s.add(text(b, l.o + i * 164, 128)); } return [...s]; }

/** Null if the map has no visibility, as after a leak. */
export function viewsOf(b: Uint8Array, things: ReadonlyMap<string, number>, farplane = 0): Views | null {
  const { d, version, lump } = reader(b), i32 = (o: number) => d.getInt32(o, true), f32 = (o: number) => d.getFloat32(o, true), v3 = (o: number): V3 => [f32(o), f32(o + 4), f32(o + 8)]; if (version <= 17) return null;
  const Vis = lump(15, 1); if (Vis.n <= 8) return null; const clusters = i32(Vis.o), row = i32(Vis.o + 4); if (clusters < 1) return null;
  const Sh = lump(0, 140), Pl = lump(1, 16), Su = lump(3, 108), Ve = lump(4, 44), Ls = lump(7, 4), Le = lump(8, 64), No = lump(9, 36), Te = lump(22, 388), Ti = lump(23, 2), St = lump(25, 164), Si = lump(26, 2);
  /* Everything that is drawn, in one list: surfaces, then pieces of terrain, then models. */
  const n = Su.n + Te.n + St.n, tris = new Float64Array(n), kind = new Uint8Array(n), mid: V3[] = [];
  for (let i = 0; i < Su.n; i++) {
    const o = Su.o + i * 108, first = i32(o + 12), nv = i32(o + 16), flags = i32(Sh.o + i32(o) * 140 + 64), lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity], p = (k: number) => v3(Ve.o + (first + k) * 44);
    for (let k = 0; k < nv; k++) p(k).forEach((v, a) => { lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }); mid.push(nv ? lo.map((v, a) => (v + hi[a]) / 2) as V3 : [0, 0, 0]);
    if (!nv || flags & 0x84) continue; /* sky and what is never drawn */
    if (i32(o + 8) === 2) { const w = i32(o + 96), h = i32(o + 100); kind[i] = 1; tris[i] = curveTriangles(w, h, (x, y) => p(y * w + x), f32(o + 104) || 4); } else tris[i] = i32(o + 24) / 3;
  }
  for (let i = 0; i < Te.n; i++) { const o = Te.o + i * 388, k = Su.n + i; kind[k] = 2; tris[k] = 128; mid.push([d.getInt8(o + 36) * 64 + 256, d.getInt8(o + 37) * 64 + 256, d.getInt16(o + 38, true)]); }
  for (let i = 0; i < St.n; i++) { const o = St.o + i * 164, k = Su.n + Te.n + i; kind[k] = 3; tris[k] = things.get(text(b, o, 128)) || 0; mid.push(v3(o + 128)); }
  /* What stands in each area, and a place in it where a player can be: on something solid. */
  const holds: Set<number>[] = Array.from({ length: clusters }, () => new Set()), spot: ({ at: V3; floor: boolean; size: number } | null)[] = Array(clusters).fill(null);
  const leafAt = (p: V3) => { if (!No.n) return 0; let k = 0; while (k >= 0) { const o = No.o + k * 36, q = Pl.o + i32(o) * 16; k = dot(p, v3(q)) - f32(q + 12) >= 0 ? i32(o + 4) : i32(o + 8); } return -k - 1; };
  for (let i = 0; i < Le.n; i++) {
    const o = Le.o + i * 64, c = i32(o); if (c < 0 || c >= clusters) continue; const h = holds[c], a = (k: number) => i32(o + k * 4);
    for (let k = 0; k < a(9); k++) h.add(i32(Ls.o + (a(8) + k) * 4)); for (let k = 0; k < a(13); k++) h.add(Su.n + d.getUint16(Ti.o + (a(12) + k) * 2, true)); for (let k = 0; k < a(15); k++) h.add(Su.n + Te.n + d.getUint16(Si.o + (a(14) + k) * 2, true));
    const lo = [a(2), a(3), a(4)], hi = [a(5), a(6), a(7)], x = (lo[0] + hi[0]) / 2, y = (lo[1] + hi[1]) / 2, tall = hi[2] - lo[2], under = leafAt([x, y, lo[2] - 2]), floor = tall >= 90 && i32(Le.o + under * 64) < 0, size = (hi[0] - lo[0]) * (hi[1] - lo[1]) * tall, was = spot[c];
    if (!was || +floor > +was.floor || (floor === was.floor && size > was.size)) spot[c] = { at: [x, y, floor ? lo[2] + 82 : lo[2] + tall / 2], floor, size };
  }
  /* Better still are places where something stands: hills made of curves are not solid here, and what is below them looks like a floor. Player starts come first. */
  const stands: { p: V3; start: boolean }[] = [], En = lump(14, 1), ents = text(b, En.o, En.n); for (const m of ents.matchAll(/\{[^{}]*\}/g)) { const c = /"classname"\s*"([^"]*)"/i.exec(m[0])?.[1] || '', q = /"origin"\s*"([^"]*)"/i.exec(m[0])?.[1].trim().split(/\s+/).map(Number); if (q?.length === 3 && q.every(Number.isFinite) && /^(info_player_(start|deathmatch|allied|axis)|weapon_|ammo_|item_)/i.test(c)) stands.push({ p: q as V3, start: /^info/i.test(c) }); }
  for (let i = 0; i < St.n; i++) { const o = St.o + i * 164; if (!/light|lamp|sconce|ceiling|fx|natural|tree|bush|foliage/i.test(text(b, o, 128))) stands.push({ p: v3(o + 128), start: false }); }
  const stood = new Map<number, boolean>(); for (const { p, start } of stands) { const at: V3 = [p[0], p[1], p[2] + 82], c = i32(Le.o + leafAt(at) * 64); if (c < 0 || c >= clusters || (stood.has(c) && (stood.get(c) || !start))) continue; stood.set(c, start); spot[c] = { at, floor: true, size: Infinity }; }
  if (stood.size) for (let c = 0; c < clusters; c++) if (spot[c] && !stood.has(c)) spot[c]!.floor = false;
  const all: { s: Spot; floor: boolean; start: boolean }[] = [], seen = new Int32Array(n).fill(-1); let open = 0;
  for (let c = 0; c < clusters; c++) {
    const at = spot[c]; if (!at) continue; const s: Spot = { at: at.at, yaw: 0, triangles: 0, surfaces: 0, flat: 0, curves: 0, terrain: 0, things: 0 }, ways = new Float64Array(8); let sees = 0;
    for (let k = 0; k < clusters; k++) { if (!(b[Vis.o + 8 + c * row + (k >> 3)] >> (k & 7) & 1)) continue; sees++;
      for (const i of holds[k]) { if (seen[i] === c || !tris[i]) continue; seen[i] = c; const q = sub(mid[i], at.at), far = len(q); if (farplane && far > farplane * 1.25) continue; const t = tris[i]; s.triangles += t; s.surfaces++; if (kind[i] === 0) s.flat += t; else if (kind[i] === 1) s.curves += t; else if (kind[i] === 2) s.terrain += t; else s.things += t; ways[Math.round(Math.atan2(q[1], q[0]) / (Math.PI / 4) + 8) % 8] += t; } }
    open += sees / clusters; let best = 0, most = -1; for (let w = 0; w < 8; w++) { const t = ways[w] + (ways[(w + 1) % 8] + ways[(w + 7) % 8]) / 2; if (t > most) { most = t; best = w; } } s.yaw = best * 45; for (const k of ['triangles', 'flat', 'curves', 'terrain', 'things'] as const) s[k] = Math.round(s[k]); all.push({ s, floor: at.floor, start: !!stood.get(c) });
  }
  if (!all.length) return null; const floors = all.filter(x => x.floor), l = (floors.length ? floors : all).sort((x, y) => y.s.triangles - x.s.triangles || +y.start - +x.start).map(x => x.s), spots: Spot[] = []; for (const s of l) { if (spots.length === 3) break; if (spots.every(q => len(sub(q.at, s.at)) > 1024)) spots.push(s); }
  return { spots, median: l[l.length >> 1].triangles, open: open / all.length, areas: all.length, farplane };
}
