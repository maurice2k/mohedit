/**
 * Light that surfaces pass on to each other, by the rules of MOHlight (maps from q3map2 use bounce.ts).
 *
 * Faces are cut into patches of 48 to 96 units. Every pair of patches that see each other exchange light: the closer, the larger and the
 * more they face each other, the more. What a patch gives away is shared out among all who get something from it, so together
 * they never get more than it has. EA's tool adds up the wrong side of that sum, puts terrain at wrong heights and lets
 * large numbers wrap around; some of its faces stay dark or far too bright because of that. None of this is copied here.
 */
import type { V2, V3 } from './vec.ts';
import { add, cross, dot, len, norm, sub } from './vec.ts';
import type { Terrain } from './map.ts';
import { passes, buried, type Blockers } from './light.ts';
import { FINE, type Sheet } from './sheets.ts';
import { groundAt, patchAt } from './cast.ts';

/** What the tool's three qualities ignore: links that carry too little, and patches that hardly see each other. `squares` is the size of a patch of terrain. */
export const LINKS = [{ least: 100 / 16384, x: 2.5e-7, squares: 4 }, { least: 65 / 16384, x: 1e-7, squares: 2 }, { least: 50 / 16384, x: 7.5e-8, squares: 1 }];
export const NET = { scale: 0.45, /** What is left after 16 units. */ keep: 1 - 0.035, bounces: 8, /** Most of its light that a patch gives to a single other one. */ most: 0.4 };
/** All patches. `at` lies one unit above the surface. `first` is the direct light they begin with, halved; `give` how much of what arrives they pass on. */
export interface Net { n: number; at: Float32Array; nrm: Float32Array; area: Float32Array; ground: Uint8Array; first: Float32Array; give: Float32Array; /** Numbers of patches, for groups of places that take their light from the same ones. */ lists: Uint32Array; least: number; x: number; bounces: number; /** Patches lie in blocks of BLOCK that are close together: the box around each block and its largest area. */ blocks: Float32Array }
export const BLOCK = 32;
/** A group of patches: where it begins in `lists`, and how many. */
export type Group = V2;
/** Too much light is held back before it is passed on. */
function softened(r: number, g: number, b: number): V3 { const m = Math.max(r, g, b); if (m <= 255) return [Math.max(0, r), Math.max(0, g), Math.max(0, b)]; const k = ((m - 255) * 0.005 + 255) / m; return [Math.min(255, Math.max(0, r * k)), Math.min(255, Math.max(0, g * k)), Math.min(255, Math.max(0, b * k))]; }

type Piece = { v: V3[]; limit: number };
const boxAt = (v: V3[]) => { const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]; for (const p of v) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } return { lo, hi }; };
/** The part of an outline on either side of a plane across one axis. */
function halves(v: V3[], ax: number, at: number): [V3[], V3[]] { const a: V3[] = [], b: V3[] = []; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length], d = p[ax] - at, e = q[ax] - at; if (d >= -0.1) a.push(p); if (d <= 0.1) b.push(p); if ((d > 0.1 && e < -0.1) || (d < -0.1 && e > 0.1)) { const t = d / (d - e), m: V3 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; m[ax] = at; a.push(m); b.push(m); } } return [a, b]; }
/** Cuts an outline. Inside a face pieces may be 96 units long, at its border 64. */
export function cutUp(face: V3[], chop = 96, least = 64): V3[][] {
  const { lo: LO, hi: HI } = boxAt(face), out: V3[][] = [], todo: Piece[] = [{ v: face, limit: chop }]; let guard = 0; const rim = (lo: V3, hi: V3, k: number) => Math.abs(lo[k] - LO[k]) < 1e-3 || Math.abs(hi[k] - HI[k]) < 1e-3;
  while (todo.length && guard++ < 50000) {
    const p = todo.pop()!, { lo, hi } = boxAt(p.v), size = [0, 1, 2].map(k => hi[k] - lo[k]); if (!size.some((s, k) => s > p.limit + 1e-3 || (s > least + 1e-3 && rim(lo, hi, k)))) { out.push(p.v); continue; }
    const ax = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2, [a, b] = halves(p.v, ax, (lo[ax] + hi[ax]) / 2); if (a.length < 3 || b.length < 3) { out.push(p.v); continue; }
    for (const v of [b, a]) { const x = boxAt(v), s = [0, 1, 2].map(k => x.hi[k] - x.lo[k]); let limit = p.limit; if (s.every(q => q < limit) && s.some((q, k) => q > least + 1e-3 && rim(x.lo, x.hi, k))) limit = Math.max(limit / 2, least); todo.push({ v, limit }); }
  } return out;
}
const areaOf = (v: V3[]) => { let a: V3 = [0, 0, 0]; for (let i = 1; i < v.length - 1; i++) a = add(a, cross(sub(v[i], v[0]), sub(v[i + 1], v[0]))); return len(a) / 2; };

/** How far around a face the patches of the same wall count for its bounced light. */
const REACH = 160;
/** Do two outlines in one plane share a piece of an edge that is not hidden all along? */
function touching(a: Sheet, b: Sheet, open: (p: V3) => boolean): boolean {
  for (let i = 0; i < a.p.length; i++) { const p = a.p[i], e = sub(a.p[(i + 1) % a.p.length], p), l = len(e); if (l < 2) continue; const u: V3 = [e[0] / l, e[1] / l, e[2] / l], at = (q: V3): [number, number] => { const w = sub(q, p), t = dot(w, u); return [t, Math.sqrt(Math.max(0, dot(w, w) - t * t))]; };
    for (let j = 0; j < b.p.length; j++) { const [t0, d0] = at(b.p[j]), [t1, d1] = at(b.p[(j + 1) % b.p.length]); if (d0 > 0.3 || d1 > 0.3) continue; const from = Math.max(0, Math.min(t0, t1)), to = Math.min(l, Math.max(t0, t1)); if (to - from < 2) continue; for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) { const t = from + (to - from) * f; if (open([0, 1, 2].map(k => p[k] + u[k] * t + a.n[k]) as V3)) return true; } } }
  return false;
}
/** Everything is moved by this hair, so that rays between patches do not run exactly along the sides of brushes, where the last digit would decide. */
const ASIDE = [0.0171, 0.0137, 0.0093];
export class NetMaker {
  private at: number[] = []; private nrm: number[] = []; private area: number[] = []; private ground: number[] = []; private first: number[] = []; private give: number[] = []; private lists: number[] = []; private base: V3; private quality: 0 | 1 | 2; n = 0;
  private sheets: { s: Sheet; own: number[] }[] = [];
  /** `ambient` is in the light that is handed in, but is not passed on. */
  constructor(ambient: V3, quality: 0 | 1 | 2) { this.base = ambient; this.quality = quality; }
  private put(p: V3, n: V3, area: number, light: V3, color: V3, ground = 0): number { this.at.push(...p); this.nrm.push(...n); this.area.push(area); this.ground.push(ground); this.first.push(light[0] / 2, light[1] / 2, light[2] / 2); for (const c of color) this.give.push(NET.scale * (0.7 + 0.3 * c)); return this.n++; }
  private list(l: number[]): Group { const g: Group = [this.lists.length, l.length]; for (const i of l) this.lists.push(i); return g; }
  /** A flat face with its light. The light points also tell which parts are hidden under something: a patch covers only what can be seen. */
  sheet(s: Sheet, raw: Uint16Array | null, color: V3) {
    const own: number[] = []; this.sheets.push({ s, own }); if (!raw) return; const n = s.n, a = n.map(Math.abs), z = a[2] >= a[0] && a[2] >= a[1] ? 2 : a[0] >= a[1] ? 0 : 1, X = z === 0 ? 1 : 0, Y = z === 2 ? 1 : 2, kx = s.s[X], ky = s.t[Y], ox = s.o[X], oy = s.o[Y];
    for (const v of cutUp(s.p)) {
      const { lo, hi } = boxAt(v), x0 = (lo[X] - ox) / kx, x1 = (hi[X] - ox) / kx, y0 = (lo[Y] - oy) / ky, y1 = (hi[Y] - oy) / ky, mx = 8 / kx, my = 8 / ky; let r = 0, g = 0, b = 0, k = 0, seen = 0, all = 0, cx = 0, cy = 0;
      for (let y = Math.max(0, Math.ceil(y0 - my + 1e-3)); y <= Math.min(s.h - 1, y1 + my - 1e-3); y++) for (let x = Math.max(0, Math.ceil(x0 - mx + 1e-3)); x <= Math.min(s.w - 1, x1 + mx - 1e-3); x++) { const q = (y * s.w + x) * 4, inside = x > x0 - 0.01 && x < x1 + 0.01 && y > y0 - 0.01 && y < y1 + 0.01; if (inside) all++; if (raw[q + 3] < 254) continue; if (inside) { seen++; cx += x; cy += y; } const c = softened(raw[q] / FINE - this.base[0], raw[q + 1] / FINE - this.base[1], raw[q + 2] / FINE - this.base[2]); r += c[0]; g += c[1]; b += c[2]; k++; }
      if (!k || (all && !seen)) continue; let c: V3 = [0, 0, 0], area = areaOf(v); if (area < 0.01) continue; if (seen === all) for (const p of v) c = add(c, [p[0] / v.length, p[1] / v.length, p[2] / v.length]); else { cx /= seen; cy /= seen; c = [0, 1, 2].map(i => s.o[i] + s.s[i] * cx + s.t[i] * cy) as V3; area *= seen / all; }
      own.push(this.put(add(c, n), n, area, [r / k, g / k, b / k], color)); }
  }
  /** Faces of one plane that touch along a part of their edges, such as the blocks of a wall with different heights. `open`: is this place free? What a wall stands on is no neighbour. */
  private besides(open: (p: V3) => boolean): Map<number, Set<number>> {
    const cells = new Map<string, { i: number; s: Sheet; lo: V3; hi: V3 }[]>(), out = new Map<number, Set<number>>(), join = (a: number, b: number) => { const l = out.get(a); if (l) l.add(b); else out.set(a, new Set([b])); };
    this.sheets.forEach(({ s, own }, i) => { if (!own.length) return; const x = { i, s, ...boxAt(s.p) }, [a, b] = [x.lo, x.hi].map((p, k) => p.map(v => Math.floor((v + (k ? 0.3 : -0.3)) / 256))); for (let u = a[0]; u <= b[0]; u++) for (let v = a[1]; v <= b[1]; v++) for (let w = a[2]; w <= b[2]; w++) { const k = `${u},${v},${w}`, l = cells.get(k); if (l) l.push(x); else cells.set(k, [x]); } });
    for (const l of cells.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = l[i], b = l[j]; if (dot(a.s.n, b.s.n) < 0.999 || a.lo[0] > b.hi[0] + 0.3 || b.lo[0] > a.hi[0] + 0.3 || a.lo[1] > b.hi[1] + 0.3 || b.lo[1] > a.hi[1] + 0.3 || a.lo[2] > b.hi[2] + 0.3 || b.lo[2] > a.hi[2] + 0.3 || out.get(a.i)?.has(b.i) || Math.abs(dot(a.s.n, sub(b.s.p[0], a.s.p[0]))) > 2) continue; if (touching(a.s, b.s, open)) { join(a.i, b.i); join(b.i, a.i); } }
    this.gatherSmall(out, open);
    /* A wall can be made of narrow strips. All of it that is near counts, so that both sides of a seam look at the same patches. */
    const box = new Map([...out.keys()].map(i => [i, boxAt(this.sheets[i].s.p)] as const)), all = new Map<number, Set<number>>();
    for (const i of out.keys()) { const a = box.get(i)!, had = new Set([i]), todo = [i]; for (let i = todo.pop(); i !== undefined; i = todo.pop()) for (const j of out.get(i)!) { const b = box.get(j)!; if (had.has(j) || [0, 1, 2].some(k => b.lo[k] - a.hi[k] > REACH || a.lo[k] - b.hi[k] > REACH)) continue; had.add(j); todo.push(j); } all.set(i, had); }
    return all;
  }
  /** A wall of many small blocks would get a patch for every sliver, and one close to a roof far too much light. So small ones of a wall that lie in the same square of 64 units become one, as if the wall were a single face. */
  private gatherSmall(beside: Map<number, Set<number>>, open: (p: V3) => boolean) {
    const now = Int32Array.from({ length: this.n }, (_, i) => i), done = new Set<number>(), P = (i: number): V3 => [this.at[i * 3], this.at[i * 3 + 1], this.at[i * 3 + 2]]; let some = false;
    for (const first of beside.keys()) {
      if (done.has(first)) continue; const wall = [first], n = this.sheets[first].s.n, a = n.map(Math.abs), z = a[2] >= a[0] && a[2] >= a[1] ? 2 : a[0] >= a[1] ? 0 : 1, x = z === 0 ? 1 : 0, y = z === 2 ? 1 : 2, kx = Math.hypot(1, n[x] / n[z]) / 64, ky = Math.hypot(1, n[y] / n[z]) / 64, cells = new Map<string, number[]>(); done.add(first); for (const i of wall) for (const j of beside.get(i)!) if (!done.has(j)) { done.add(j); wall.push(j); }
      for (const i of wall.sort((a, b) => a - b)) for (const k of this.sheets[i].own) { if (this.area[k] >= 2048) continue; const p = P(k), key = Math.floor(p[x] * kx) + ',' + Math.floor(p[y] * ky), l = cells.get(key); if (l) l.push(k); else cells.set(key, [k]); }
      for (const l of cells.values()) { if (l.length < 2) continue; const A = l.reduce((m, k) => m + this.area[k], 0), big = l.reduce((m, k) => this.area[k] > this.area[m] ? k : m), to = l[0], mean = (v: number[]) => [0, 1, 2].map(q => l.reduce((m, k) => m + v[k * 3 + q] * this.area[k], 0) / A) as V3, c = mean(this.at), at = open(c) ? c : P(big), own = mean(this.first), give = mean(this.give); for (let q = 0; q < 3; q++) { this.at[to * 3 + q] = at[q]; this.first[to * 3 + q] = own[q]; this.give[to * 3 + q] = give[q]; } this.area[to] = A; for (const k of l) now[k] = to; some = true; }
    }
    if (!some) return; let n = 0; const at = new Int32Array(this.n); for (let i = 0; i < this.n; i++) if (now[i] === i) { for (const v of [this.at, this.nrm, this.first, this.give]) for (let q = 0; q < 3; q++) v[n * 3 + q] = v[i * 3 + q]; this.area[n] = this.area[i]; this.ground[n] = this.ground[i]; at[i] = n++; }
    for (const v of [this.at, this.nrm, this.first, this.give]) v.length = n * 3; this.area.length = this.ground.length = this.n = n; for (const s of this.sheets) s.own = [...new Set(s.own.map(k => at[now[k]]))];
  }
  /** For every sheet handed in, in that order, the patches its light points look at: its own and those of faces that carry on smoothly. */
  groups(open?: (p: V3) => boolean): Group[] {
    const beside = open ? this.besides(open) : null;
    const at = new Map<string, { i: number; a: V3; b: V3 }[]>(), k = (p: V3) => `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)},${Math.round(p[2] * 4)}`, edge = (s: Sheet, j: number) => { const i = (j + 1) % s.p.length, A = k(s.p[j]), B = k(s.p[i]), n = s.smooth, a = n ? n[j] : s.n, b = n ? n[i] : s.n; return A < B ? { key: A + '|' + B, a, b } : { key: B + '|' + A, a: b, b: a }; };
    this.sheets.forEach(({ s, own }, i) => { if (own.length) s.p.forEach((_, j) => { const e = edge(s, j), l = at.get(e.key), x = { i, a: e.a, b: e.b }; if (l) l.push(x); else at.set(e.key, [x]); }); });
    return this.sheets.map(({ s, own }, i) => { const l = [...own], had = new Set([i]); s.p.forEach((_, j) => { const e = edge(s, j), o = at.get(e.key)?.find(o => o.i !== i && dot(o.a, e.a) >= 0.99 && dot(o.b, e.b) >= 0.99); if (o && !had.has(o.i)) { had.add(o.i); l.push(...this.sheets[o.i].own); } }); const wall = beside?.get(i); if (wall) { for (const o of wall) had.add(o); return this.list([...new Set([...had].sort((a, b) => a - b).flatMap(o => this.sheets[o].own))]); } return this.list(l); });
  }
  /** A curve as rows of points, `h` in a row. */
  curve(pos: ArrayLike<number>, nrm: ArrayLike<number>, h: number, raw: Uint16Array, color: V3, buried: (p: V3) => boolean): Group {
    const w = pos.length / 3 / h, P = (i: number, j: number): V3 => { const k = (i * h + j) * 3; return [pos[k], pos[k + 1], pos[k + 2]]; }, own: number[] = []; for (let i = 0; i < w; i += 2) for (let j = 0; j < h; j += 2) {
      const p = P(i, j), side = [i > 0 ? P(i - 1, j) : p, i < w - 1 ? P(i + 1, j) : p, j > 0 ? P(i, j - 1) : p, j < h - 1 ? P(i, j + 1) : p], l = side.map(q => len(sub(q, p))), area = (l[0] + l[1]) * (l[2] + l[3]); if (area < 0.01) continue; const { lo, hi } = boxAt([p, ...side.map(q => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2] as V3)]), o = (i * h + j) * 3, n: V3 = [nrm[o], nrm[o + 1], nrm[o + 2]]; if (buried([p[0] + n[0], p[1] + n[1], p[2] + n[2]])) continue; let c: V3 = [0, 0, 0], k = 0;
      for (let a = Math.max(0, i - 2); a <= Math.min(w - 1, i + 2); a++) for (let b = Math.max(0, j - 2); b <= Math.min(h - 1, j + 2); b++) { const q = a * h + b, v = P(a, b); if (!raw[q * 4 + 3] || v.some((x, z) => x <= lo[z] - 8 || x >= hi[z] + 8)) continue; k++; const f = n[0] * nrm[q * 3] + n[1] * nrm[q * 3 + 1] + n[2] * nrm[q * 3 + 2]; if (f <= 0.01) continue; const s = softened(raw[q * 4] / FINE - this.base[0], raw[q * 4 + 1] / FINE - this.base[1], raw[q * 4 + 2] / FINE - this.base[2]); c = [c[0] + s[0] * f, c[1] + s[1] * f, c[2] + s[2] * f]; }
      if (k) own.push(this.put(add(p, n), n, area, [c[0] / k, c[1] / k, c[2] / k], color)); } return this.list(own);
  }
  /** Terrain. `light` gives the light every 32 units, or null where it is hidden. The answer finds the group for a place, in squares. */
  land(t: Terrain, light: (x: number, y: number) => ArrayLike<number> | null, color: (tex: string) => V3): (x: number, y: number) => Group {
    const at = groundAt(t), k = LINKS[this.quality].squares, W = Math.floor((t.w - 1) / 8), H = Math.floor((t.h - 1) / 8), own: number[][] = [], known = new Map<number, Group>();
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) { const l: number[] = []; own.push(l); const cell = patchAt(t, X * 8, Y * 8); if (!cell) continue; const tint = color(cell.tex); for (let j = 0; j < 8; j += k) for (let i = 0; i < 8; i += k) {
      const x = X * 8 + i, y = Y * 8 + j, c = [at(x, y), at(x + k, y), at(x, y + k), at(x + k, y + k)], n = norm(c.reduce<V3>((s, q) => add(s, q.n), [0, 0, 0])), p: V3 = [0, 1, 2].map(q => (c[0].p[q] + c[1].p[q] + c[2].p[q] + c[3].p[q]) / 4 + n[q]) as V3; let s: V3 = [0, 0, 0], m = 0; for (let b = 0; b <= 2 * k; b++) for (let a = 0; a <= 2 * k; a++) { const L = light(x * 2 + a, y * 2 + b); if (!L) continue; m++; const f = dot(at(x + a / 2, y + b / 2).n, n); if (f <= 0.01) continue; const q = softened(L[0] / FINE - this.base[0], L[1] / FINE - this.base[1], L[2] / FINE - this.base[2]); s = [s[0] + q[0] * f, s[1] + q[1] * f, s[2] + q[2] * f]; }
      if (m) l.push(this.put(p, n, k * k * 4096, [s[0] / m, s[1] / m, s[2] / m], tint, 1)); } }
    return (x, y) => { const X = Math.max(0, Math.min(W - 1, Math.floor(x / 8))), Y = Math.max(0, Math.min(H - 1, Math.floor(y / 8))), i = Y * W + X; let g = known.get(i); if (!g) known.set(i, g = this.list([[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => X + a < 0 || Y + b < 0 || X + a >= W || Y + b >= H ? [] : own[i + b * W + a]))); return g; };
  }
  /** Puts the patches in an order where neighbours in space are neighbours in the lists. */
  done(bounces = NET.bounces): Net {
    const n = this.n, q = LINKS[this.quality], key = new Float64Array(n), part = (v: number) => { v = Math.max(0, Math.min(1023, Math.floor(v / 64) + 512)); v = (v | v << 16) & 0x030000ff; v = (v | v << 8) & 0x0300f00f; v = (v | v << 4) & 0x030c30c3; return (v | v << 2) & 0x09249249; }; for (let i = 0; i < n; i++) key[i] = part(this.at[i * 3]) + part(this.at[i * 3 + 1]) * 2 + part(this.at[i * 3 + 2]) * 4;
    const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => key[a] - key[b] || a - b), now = new Uint32Array(n); order.forEach((o, i) => { now[o] = i; }); const three = (a: number[]) => { const r = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) r[i * 3 + k] = a[order[i] * 3 + k]; return r; }, at = three(this.at).map((v, i) => v + ASIDE[i % 3]), area = Float32Array.from(order, o => this.area[o]), blocks = new Float32Array(Math.ceil(n / BLOCK) * 7);
    for (let b = 0; b * BLOCK < n; b++) { const o = b * 7; blocks.fill(Infinity, o, o + 3); blocks.fill(-Infinity, o + 3, o + 6); for (let i = b * BLOCK; i < Math.min(n, (b + 1) * BLOCK); i++) { for (let k = 0; k < 3; k++) { blocks[o + k] = Math.min(blocks[o + k], at[i * 3 + k]); blocks[o + 3 + k] = Math.max(blocks[o + 3 + k], at[i * 3 + k]); } blocks[o + 6] = Math.max(blocks[o + 6], area[i]); } }
    return { n, at, nrm: three(this.nrm), area, ground: Uint8Array.from(order, o => this.ground[o]), first: three(this.first), give: three(this.give), lists: Uint32Array.from(this.lists, i => now[i]), least: q.least, x: q.x, bounces, blocks };
  }
}

/** Can anything in a block be linked to a patch of area `A` here? Not if it is too far away or behind it. */
function near({ blocks: B, least }: Net, b: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, A: number) {
  const o = b * 7, dx = Math.max(B[o] - x, x - B[o + 3], 0), dy = Math.max(B[o + 1] - y, y - B[o + 4], 0), dz = Math.max(B[o + 2] - z, z - B[o + 5], 0); if ((dx * dx + dy * dy + dz * dz) * least > Math.max(A, B[o + 6])) return false;
  if (!nx && !ny && !nz) return true; return (nx > 0 ? B[o + 3] - x : B[o] - x) * nx + (ny > 0 ? B[o + 4] - y : B[o + 1] - y) * ny + (nz > 0 ? B[o + 5] - z : B[o + 2] - z) * nz >= 0.01;
}
/** Who some of the patches get light from. `to` and `w` hold the links of all, `start` where those of each begin; `share` what each gives to all others. */
export interface Linked { from: number; start: Uint32Array; to: Uint32Array; w: Float32Array; share: Float32Array }
export function link(T: Blockers, N: Net, from: number, n: number): Linked {
  const { at, nrm, area, ground, least } = N, start = new Uint32Array(n + 1), share = new Float32Array(n), to: number[] = [], w: number[] = [], fade = Math.log(NET.keep) / 16, most = NET.most;
  for (let i = 0; i < n; i++) {
    const k = from + i, a = k * 3, px = at[a], py = at[a + 1], pz = at[a + 2], nx = nrm[a], ny = nrm[a + 1], nz = nrm[a + 2], A = area[k], land = ground[k];
    for (let j = 0, b = 0; j < N.n; j++, b += 3) {
      if (j % BLOCK === 0 && !near(N, j / BLOCK, px, py, pz, nx, ny, nz, A)) { j += BLOCK - 1; b += (BLOCK - 1) * 3; continue; }
      const dx = at[b] - px, dy = at[b + 1] - py, dz = at[b + 2] - pz, c = nx * dx + ny * dy + nz * dz; if (c < 0.01) continue; const e = -(nrm[b] * dx + nrm[b + 1] * dy + nrm[b + 2] * dz); if (e < 0.01) continue; const d2 = dx * dx + dy * dy + dz * dz, x = c * e / (d2 * d2); if (x < N.x || (land && ground[j])) continue;
      const B = area[j], d = Math.sqrt(d2), q = Math.exp(fade * d), get = Math.min(x, most / A) * B * q, give = Math.min(x, most / B) * A * q; if (get < least && give < least) continue; /* one ray for both, always from the same end: terrain lets light out from below */ if (!(j > k ? passes(T, px, py, pz, dx / d, dy / d, dz / d, d, d, true) : passes(T, at[b], at[b + 1], at[b + 2], -dx / d, -dy / d, -dz / d, d, d, true))) continue; if (get >= least) { to.push(j); w.push(get); } if (give >= least) share[i] += Math.min(x * B, most);
    } start[i + 1] = to.length;
  }
  return { from, start, to: Uint32Array.from(to), w: Float32Array.from(w), share };
}
/** What all bounces bring to each patch, and the light each patch shows to models in the end. */
export function settle(N: Net, L: Linked[]): { got: Float32Array; gives: Float32Array } {
  const n = N.n, got = new Float32Array(n * 3), gives = new Float32Array(n * 3), share = new Float32Array(n); for (const l of L) share.set(l.share, l.from); let give = new Float32Array(n * 3), next = new Float32Array(n * 3); const ready = (a: Float32Array) => { for (let i = 0; i < n; i++) { const s = share[i] > 0 ? 1 / share[i] : 0; a[i * 3] *= N.give[i * 3] * s; a[i * 3 + 1] *= N.give[i * 3 + 1] * s; a[i * 3 + 2] *= N.give[i * 3 + 2] * s; } }; give.set(N.first); ready(give);
  for (let r = 0; r < N.bounces; r++) { for (const l of L) for (let i = 0; i < l.share.length; i++) { let a = 0, b = 0, c = 0; for (let k = l.start[i]; k < l.start[i + 1]; k++) { const j = l.to[k] * 3, w = l.w[k]; a += give[j] * w; b += give[j + 1] * w; c += give[j + 2] * w; } const o = (l.from + i) * 3; next[o] = a; next[o + 1] = b; next[o + 2] = c; } for (let i = 0; i < n * 3; i++) got[i] += next[i]; ready(next); [give, next] = [next, give]; }
  for (let i = 0; i < n * 3; i++) gives[i] = N.ground[Math.floor(i / 3)] ? 0 : N.give[i] * (N.first[i] + got[i] / 2); return { got, gives };
}
/** Places as far away as each other count in the order of the list, also where numbers are less exact. */
export const TIE = 0.004;
/** Where a place lies in a triangle with corner A, side e to its second corner and patch t as its third: shares of the second and third corner in `inside`. */
const inside = [0, 0];
function holds(at: Float32Array, ax: number, ay: number, az: number, ex: number, ey: number, ez: number, wx: number, wy: number, wz: number, t: number): boolean {
  const fx = at[t * 3] - ax, fy = at[t * 3 + 1] - ay, fz = at[t * 3 + 2] - az, mx = ey * fz - ez * fy, my = ez * fx - ex * fz, mz = ex * fy - ey * fx, l = mx * mx + my * my + mz * mz; if (l < 0.01) return false;
  const v = ((ey * wz - ez * wy) * mx + (ez * wx - ex * wz) * my + (ex * wy - ey * wx) * mz) / l, u = ((wy * fz - wz * fy) * mx + (wz * fx - wx * fz) * my + (wx * fy - wy * fx) * mz) / l; inside[0] = u; inside[1] = v; return u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001;
}
/** Light between the patches of a group: a mix of the three nearest whose triangle holds the place, or else of the two nearest. Runs a million times without the graphics card, so far patches are passed over quickly. */
export function spread(N: Net, got: Float32Array, from: number, count: number, x: number, y: number, z: number, out: Float32Array, o: number) {
  const { at, lists } = N, end = from + count; out[o] = out[o + 1] = out[o + 2] = 0; if (!count) return; let A = -1, B = -1, C = -1, d0 = Infinity, d1 = Infinity, d2 = Infinity, far = Infinity;
  for (let k = from; k < end; k++) { const j = lists[k], i = j * 3, a = at[i] - x, b = at[i + 1] - y, c = at[i + 2] - z, q = a * a + b * b + c * c; if (q >= far) continue; const d = Math.sqrt(q), e = d + TIE; if (e < d0) { d2 = d1; C = B; d1 = d0; B = A; d0 = d; A = j; } else if (e < d1) { d2 = d1; C = B; d1 = d; B = j; } else if (e < d2) { d2 = d; C = j; } else continue; far = d2 * d2; }
  const put = (j: number, w: number) => { out[o] += got[j * 3] * w; out[o + 1] += got[j * 3 + 1] * w; out[o + 2] += got[j * 3 + 2] * w; }; if (count === 1 || d0 <= 1e-3 * d1) return put(A, 1);
  if (count > 2 && d2 <= 1.01 * d0 + TIE) { const most = 1.01 * d0 + TIE; let n = 0; for (let k = from; k < end; k++) { const j = lists[k], i = j * 3, a = at[i] - x, b = at[i + 1] - y, c = at[i + 2] - z; if (Math.sqrt(a * a + b * b + c * c) <= most) { put(j, 1); n++; } } out[o] /= n; out[o + 1] /= n; out[o + 2] /= n; return; }
  const ax = at[A * 3], ay = at[A * 3 + 1], az = at[A * 3 + 2], ex = at[B * 3] - ax, ey = at[B * 3 + 1] - ay, ez = at[B * 3 + 2] - az, wx = x - ax, wy = y - ay, wz = z - az;
  if (count > 2) { let T = -1, u = 0, v = 0; if (holds(at, ax, ay, az, ex, ey, ez, wx, wy, wz, C)) { T = C; [u, v] = inside; } else if (count > 3) { let best = 5 * (d0 + d1); for (let k = from; k < end; k++) { const j = lists[k], i = j * 3, a = at[i] - x, b = at[i + 1] - y, c = at[i + 2] - z, q = a * a + b * b + c * c; if (q >= best * best || j === A || j === B || j === C) continue; const d = Math.sqrt(q); if (d + TIE >= best || !holds(at, ax, ay, az, ex, ey, ez, wx, wy, wz, j)) continue; best = d; T = j; u = inside[0]; v = inside[1]; } } if (T >= 0) { put(A, 1 - u - v); put(B, u); put(T, v); return; } }
  const k = Math.max(0, Math.min(1, (wx * ex + wy * ey + wz * ez) / (ex * ex + ey * ey + ez * ez || 1))); put(A, 1 - k); put(B, k);
}
/** Places that want bounced light: a sheet with its group, or loose points with two numbers of `of` for each. */
export type Wish = { slot: number } & ({ s: Sheet; g: Group } | { pos: Float32Array; of: Uint32Array });
/** Every place of a wish, one unit above its surface. */
export function places(w: Wish, put: (x: number, y: number, z: number, from: number, count: number) => void) {
  if ('s' in w) { const { o, s, t, n } = w.s; for (let j = 0; j < w.s.h; j++) for (let i = 0; i < w.s.w; i++) put(o[0] + s[0] * i + t[0] * j + n[0], o[1] + s[1] * i + t[1] * j + n[1], o[2] + s[2] * i + t[2] * j + n[2], w.g[0], w.g[1]); }
  else for (let i = 0; i < w.pos.length / 3; i++) put(w.pos[i * 3], w.pos[i * 3 + 1], w.pos[i * 3 + 2], w.of[i * 2], w.of[i * 2 + 1]);
}
export const sizeOf = (w: Wish) => 's' in w ? w.s.w * w.s.h : w.pos.length / 3;
/** Bounced light on models, straight from the patches. */
export function onModel(T: Blockers, N: Net, gives: Float32Array, pos: ArrayLike<number>, nrm: ArrayLike<number>): Float32Array {
  const { at, nrm: dir, area, least } = N, out = new Float32Array(pos.length), fade = Math.log(NET.keep) / 16; for (let i = 0; i < pos.length; i += 3) { const px = pos[i], py = pos[i + 1], pz = pos[i + 2]; if (buried(T, [px, py, pz], true)) continue;
    for (let j = 0, b = 0; j < N.n; j++, b += 3) { if (j % BLOCK === 0 && !near(N, j / BLOCK, px, py, pz, 0, 0, 0, 0)) { j += BLOCK - 1; b += (BLOCK - 1) * 3; continue; } if (N.ground[j]) continue; const dx = at[b] - px, dy = at[b + 1] - py, dz = at[b + 2] - pz, e = -(dir[b] * dx + dir[b + 1] * dy + dir[b + 2] * dz); if (e < -1) continue; const d = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz)); let x = Math.abs(e * (nrm[i] * dx + nrm[i + 1] * dy + nrm[i + 2] * dz)) / (d * d * d * d); if (x < N.x) continue; x = Math.min(x, NET.most / 4096); const w = Math.min(x * area[j], 4) * Math.exp(fade * d); if (w < least || !passes(T, px, py, pz, dx / d, dy / d, dz / d, d, d, true)) continue; out[i] += gives[b] * w; out[i + 1] += gives[b + 1] * w; out[i + 2] += gives[b + 2] * w; } }
  return out;
}
