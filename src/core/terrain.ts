/**
 * Terrain: making it, shaping it, holes, turning, pictures of heights.
 *
 * A `terrainDef` is a grid of heights, one every 64 units, in patches of 8 x 8 squares. As in EA's sources the grid stands on
 * multiples of 64, the lowest height is 0 and all heights are even: a .bsp keeps them in steps of 2 above the lowest point of
 * each patch, in one byte. That is why no patch may rise more than 510 units.
 */
import type { Terrain, TerrainCell } from './map.ts';
import { clamp, snap, type M3, type V2, type V3 } from './vec.ts';

export const CELL = 64, SPAN = 8, PATCH = CELL * SPAN, RISE = 510, /** Patches in one terrainDef; EA's largest has 31. */ MOST = 31, FAR = 8192, TOP = 8000;
export type Shape = Omit<Terrain, 'id' | 'ord' | 'ent' | 'raw' | 'g' | 'cut'>;
/** What a texture needs to be laid on terrain: its size, and the surface number EA's editor writes for it. */
export interface Skin { tex: string; w: number; h: number; f?: number }
const wrap = (v: number, m: number) => { const r = ((v % m) + m) % m; return Math.abs(r) < 1e-6 || m - r < 1e-6 ? 0 : Math.round(r * 1e4) / 1e4; };
/** One picture point is one unit, and the picture lies on the world, so it runs on from field to field. */
export function cellFor(s: Skin, origin: readonly number[]): TerrainCell {
  const size = s.w || 512, sy = (s.h || size) / size; return { flags: [0, 0], tex: s.tex, shift: [wrap(origin[0], size), wrap(-origin[1] / sy, size)], rot: 0, size, scale: [1, sy], c: 0, f: s.f || 0, v: 0, ext: '' };
}
/** A flat field of `wide` x `deep` patches, in as many pieces as the format needs. Compiled ground stands on even heights, so it does here. */
export function newField(from: V2, wide: number, deep: number, z: number, skin: Skin): Shape[] {
  const [x, y] = from.map(v => snap(v, CELL)), out: Shape[] = [], base = 2 * Math.round(z / 2) || 0, cut = (n: number) => { const k = Math.ceil(n / MOST), r: [number, number][] = []; for (let i = 0, a = 0; i < k; i++) { const b = Math.round(n * (i + 1) / k); r.push([a, b - a]); a = b; } return r; };
  for (const [j, dj] of cut(deep)) for (const [i, di] of cut(wide)) { const w = di * SPAN + 1, h = dj * SPAN + 1, origin: V3 = [x + i * PATCH, y + j * PATCH, base], c = cellFor(skin, origin); out.push({ t: 'terrain', w, h, flags: 0, origin, cells: Array.from({ length: (di + 1) * (dj + 1) }, () => structuredClone(c)), heights: Array(w * h).fill(0), marks: Array(w * h).fill('( ) ( )') }); } return out;
}
/** Why a field cannot be there, or ''. */
export function fieldWhy(from: V2, wide: number, deep: number): string { if (wide < 1 || deep < 1) return 'Terrain needs at least 512 units each way'; const x = snap(from[0], CELL), y = snap(from[1], CELL); return x < -FAR || y < -FAR || x + wide * PATCH > FAR || y + deep * PATCH > FAR ? `Terrain can only lie between -${FAR} and ${FAR}` : ''; }

/* ---- holes ---- */
const HOLE = /\b(nodraw|invisible)\b/;
const halves = (m: string | undefined): [string, string] => { const p = (m || '').split(')'); return [(p[0] || '').replace(/.*\(/, '').trim(), (p[1] || '').replace(/.*\(/, '').trim()]; }, joined = (a: string, b: string) => `( ${a ? a + ' ' : ''}) ( ${b ? b + ' ' : ''})`;
/** Is this half of a square cut out? The halves are numbered as in the file. */
export const gone = (m: string | undefined, half: 0 | 1) => HOLE.test(halves(m)[half]);
/** The mark of a square with a hole, or without one. All other words stay. */
export function withHole(m: string | undefined, open: boolean): string { const h = halves(m); if (h.every(s => HOLE.test(s) === open)) return m || '( ) ( )'; const [a, b] = h.map(s => open ? (HOLE.test(s) ? s : ('nodraw ' + s).trim()) : s.replace(/\b(nodraw|invisible)\b/g, '').replace(/\s+/g, ' ').trim()); return joined(a, b); }
export const patchesOf = (t: Pick<Terrain, 'w' | 'h'>): V2 => [Math.round((t.w - 1) / SPAN), Math.round((t.h - 1) / SPAN)];
const cellAt = (t: Terrain, i: number, j: number) => (j >> 3) * (patchesOf(t)[0] + 1) + (i >> 3);

/* ---- turning and mirroring ---- */
/** The texture place of a patch whose ground was moved so that old = f(new); `a`, `b` are what the picture gains in each direction. */
const placed = (c: TerrainCell, rot: number, scale: V2, a: number, b: number): Pick<TerrainCell, 'rot' | 'scale' | 'shift'> => { const r = c.rot * Math.PI / 180, C = Math.cos(r), S = Math.sin(r), s = c.size || 512, u = c.shift[0] * C - c.shift[1] * S + a, v = c.shift[0] * S + c.shift[1] * C + b, q = rot * Math.PI / 180, D = Math.cos(q), E = Math.sin(q), U = u % s, W = v % s, R = (x: number) => { const y = Math.round(x * 1e4) / 1e4; return y === 0 ? 0 : y; }; return { rot, scale, shift: [R(U * D + W * E), R(W * D - U * E)] }; };
const wrapped = (v: number, n: number) => ((v % n) + n) % n;
/** Terrain turned by 90 degrees against the clock, seen from above. The other diagonal of a turned square is exactly the one the format puts there. `origin` stays. */
export function quarter<T extends Shape>(t: T): T {
  const [pw, ph] = patchesOf(t), W = t.h, H = t.w, cells: TerrainCell[] = [], heights: number[] = [], marks: string[] = [], back = (t.h - 1) * CELL;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { heights.push(t.heights[(t.h - 1 - i) * t.w + j]); const y = wrapped(t.h - 2 - i, t.h), m = t.marks[y * t.w + j]; marks.push((y + j) & 1 && m && /[a-z]/.test(m) ? (h => joined(h[1], h[0]))(halves(m)) : m || '( ) ( )'); }
  for (let j = 0; j <= pw; j++) for (let i = 0; i <= ph; i++) { const c = t.cells[wrapped(ph - 1 - i, ph + 1) * (pw + 1) + j] || t.cells[0], r = c.rot * Math.PI / 180; cells.push({ ...structuredClone(c), ...placed(c, wrapped(c.rot + 90, 360), [...c.scale], back * Math.sin(r) / (c.scale[0] || 1), -back * Math.cos(r) / (c.scale[1] || 1)) }); }
  return { ...t, w: W, h: H, heights, marks, cells };
}
/** Terrain mirrored along x (0) or y (1). `origin` stays. */
export function mirrored<T extends Shape>(t: T, axis: 0 | 1): T {
  const [pw, ph] = patchesOf(t), X = axis === 0, cells: TerrainCell[] = [], heights: number[] = [], marks: string[] = [], L = ((X ? t.w : t.h) - 1) * CELL;
  for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) { heights.push(X ? t.heights[j * t.w + t.w - 1 - i] : t.heights[(t.h - 1 - j) * t.w + i]); const m = X ? t.marks[j * t.w + wrapped(t.w - 2 - i, t.w)] : t.marks[wrapped(t.h - 2 - j, t.h) * t.w + i]; marks.push(X && m && /[a-z]/.test(m) ? (h => joined(h[1], h[0]))(halves(m)) : m || '( ) ( )'); }
  for (let j = 0; j <= ph; j++) for (let i = 0; i <= pw; i++) { const c = (X ? t.cells[j * (pw + 1) + wrapped(pw - 1 - i, pw + 1)] : t.cells[wrapped(ph - 1 - j, ph + 1) * (pw + 1) + i]) || t.cells[0], r = c.rot * Math.PI / 180, C = Math.cos(r), S = Math.sin(r), sx = c.scale[0] || 1, sy = c.scale[1] || 1; cells.push({ ...structuredClone(c), ...placed(c, wrapped(-c.rot, 360), X ? [-sx, sy] : [sx, -sy], L * (X ? C : S) / sx, L * (X ? S : -C) / sy) }); }
  return { ...t, heights, marks, cells };
}

/** Is this a turn by whole quarters, or a mirror, with up staying up? Terrain can do nothing else. */
export const squareOn = (m: M3) => Math.abs(m[2][2] - 1) < 1e-6 && [m[0][0], m[0][1], m[1][0], m[1][1]].every(v => Math.abs(v - Math.round(v)) < 1e-6);
/** Terrain moved by `d` after `m`. It stays on its grid of 64 units, and what it cannot do it leaves. */
export function moveTerrain(t: Terrain, m: M3, d: V3): Terrain {
  if (!squareOn(m)) return t; const x = [t.origin[0], t.origin[0] + (t.w - 1) * CELL], y = [t.origin[1], t.origin[1] + (t.h - 1) * CELL], low = (k: 0 | 1) => Math.min(...x.flatMap(a => y.map(b => m[k][0] * a + m[k][1] * b))) + d[k], flip = m[0][0] * m[1][1] - m[0][1] * m[1][0] < 0, a = (flip ? -1 : 1) * m[0][0], b = (flip ? -1 : 1) * m[1][0], n = Math.round(a) === 1 ? 0 : Math.round(b) === 1 ? 1 : Math.round(a) === -1 ? 2 : 3;
  let r = flip ? mirrored(t, 0) : t; for (let i = 0; i < n; i++) r = quarter(r); return { ...r, origin: [snap(low(0), CELL) || 0, snap(low(1), CELL) || 0, Math.round(t.origin[2] + d[2]) || 0] };
}

/* ---- many fields as one ground ---- */
export type Brush = 'raise' | 'lower' | 'smooth' | 'flatten' | 'roughen';
/** How much a brush of size `r` does to a point `d` away: all of it up to the part `core`, then less and less. */
const fall = (d: number, r: number, core = 0) => { if (d >= r) return 0; const k = d / r; if (k <= core) return 1; const q = (k - core) / (1 - core), v = 1 - q * q; return v * v; };
const wild = (x: number, y: number, seed: number) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 974634541) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); h = Math.imul(h ^ h >>> 16, 0x45d9f3b); return ((h ^ h >>> 15) >>> 0) / 0xffffffff * 2 - 1; };
/** Bumps about `size` wide with smaller ones on them, between -1 and 1. The same seed gives the same ground. */
export function bumps(x: number, y: number, size: number, seed: number): number { let s = 0, k = 0.62, z = Math.max(CELL, size); const c = (t: number) => t * t * (3 - 2 * t); for (let o = 0; o < 3; o++) { const u = x / z, v = y / z, i = Math.floor(u), j = Math.floor(v), a = c(u - i), b = c(v - j), q = seed + o * 101; s += k * ((wild(i, j, q) * (1 - a) + wild(i + 1, j, q) * a) * (1 - b) + (wild(i, j + 1, q) * (1 - a) + wild(i + 1, j + 1, q) * a) * b); k *= 0.4; z = Math.max(CELL, z * 0.47); } return clamp(s * 1.6, -1, 1); }
export interface Under { t: number; p: V3; n: V3; /** Which field, and which square of it. */ k: number; i: number; j: number; hole: boolean }

/** Does the ground end at this point, at the side of the field, a hidden patch or a hole? Only there can another field go on. */
function rim(t: Terrain, off: Uint8Array, pw: number, i: number, j: number): boolean { for (const y of [j - 1, j]) for (const x of [i - 1, i]) { if (x < 0 || y < 0 || x >= t.w - 1 || y >= t.h - 1 || off[(y >> 3) * pw + (x >> 3)]) return true; const m = t.marks[y * t.w + x]; if (m && HOLE.test(m) && gone(m, 0) && gone(m, 1)) return true; } return false; }
/** All fields of a map as one ground. Points of different fields that lie in the same place at the same height are one node, so they always move together. */
export class Land {
  list: Terrain[]; n = 0; x: Float64Array; y: Float64Array; /** Heights in the world. */ z: Float64Array; /** Is it part of a patch the map shows? */ live: Uint8Array;
  /** The node of each point of each field. */ node: Int32Array[] = []; /** Fields joined along an edge have the same number. */ part: Int32Array;
  private first: Int32Array; private field: Uint16Array; private point: Int32Array; private off: Uint8Array[]; private stamp: Uint32Array; private turn = 0;
  constructor(list: Terrain[]) {
    this.list = list; const total = list.reduce((s, t) => s + t.heights.length, 0), X = new Float64Array(total), Y = new Float64Array(total), Z = new Float64Array(total), live = new Uint8Array(total), box = list.map(t => [t.origin[0], t.origin[1], t.origin[0] + (t.w - 1) * CELL, t.origin[1] + (t.h - 1) * CELL]), at = new Map<number, number[]>(), who: number[][] = [], root = list.map((_, i) => i), up = (i: number): number => root[i] === i ? i : root[i] = up(root[i]), pairs = new Map<number, number>(); let n = 0;
    this.off = list.map(t => { const [pw, ph] = patchesOf(t); return Uint8Array.from({ length: pw * ph }, (_, q) => t.cells[Math.floor(q / pw) * (pw + 1) + q % pw]?.flags[0] ? 1 : 0); });
    list.forEach((t, k) => {
      const [pw, ph] = patchesOf(t), ids = new Int32Array(t.heights.length), near = box.filter((b, i) => i !== k && b[0] <= box[k][2] && b[2] >= box[k][0] && b[1] <= box[k][3] && b[3] >= box[k][1]), off = this.off[k];
      for (let j = 0, q = 0; j < t.h; j++) for (let i = 0; i < t.w; i++, q++) {
        const x = t.origin[0] + i * CELL, y = t.origin[1] + j * CELL, z = t.origin[2] + t.heights[q]; let on = false; for (let b = Math.max(0, Math.ceil(j / SPAN) - 1); b <= Math.min(ph - 1, j >> 3) && !on; b++) for (let a = Math.max(0, Math.ceil(i / SPAN) - 1); a <= Math.min(pw - 1, i >> 3); a++) if (!off[b * pw + a]) on = true;
        let id = -1; if (on && near.length && rim(t, off, pw, i, j) && near.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) { const key = (Math.round(x) + 32768) * 65536 + Math.round(y) + 32768, l = at.get(key); for (const m of l || []) if (Math.abs(Z[m] - z) <= 1 && !who[m].includes(k)) { id = m; for (const o of who[m]) { const p = Math.min(o, k) * 65536 + Math.max(o, k); pairs.set(p, (pairs.get(p) || 0) + 1); } who[m].push(k); break; } if (id < 0) { if (l) l.push(n); else at.set(key, [n]); who[n] = [k]; } }
        if (id < 0) { id = n++; X[id] = x; Y[id] = y; Z[id] = z; live[id] = on ? 1 : 0; } ids[q] = id;
      } this.node.push(ids);
    });
    for (const [p, c] of pairs) if (c > 1) root[up(Math.floor(p / 65536))] = up(p % 65536); this.part = Int32Array.from(list, (_, i) => up(i));
    this.n = n; this.x = X.subarray(0, n); this.y = Y.subarray(0, n); this.z = Z.slice(0, n); this.live = live.subarray(0, n); this.stamp = new Uint32Array(n);
    this.first = new Int32Array(n + 1); this.field = new Uint16Array(total); this.point = new Int32Array(total); for (const ids of this.node) for (const id of ids) this.first[id + 1]++; for (let i = 0; i < n; i++) this.first[i + 1] += this.first[i]; const fill = this.first.slice(0, n); this.node.forEach((ids, k) => ids.forEach((id, q) => { const a = fill[id]++; this.field[a] = k; this.point[a] = q; }));
  }
  /** The fields and points a node stands for. */
  *spots(id: number): Generator<[number, number]> { for (let a = this.first[id]; a < this.first[id + 1]; a++) yield [this.field[a], this.point[a]]; }
  /** Does the ground end here? */
  ends(id: number): boolean { for (const [k, q] of this.spots(id)) { const t = this.list[k]; if (!rim(t, this.off[k], patchesOf(t)[0], q % t.w, Math.floor(q / t.w))) return false; } return true; }
  /** Fields that hang together with this one, itself included. */
  whole(k: number): number[] { const r: number[] = []; this.part.forEach((p, i) => { if (p === this.part[k]) r.push(i); }); return r; }
  offAt(k: number, i: number, j: number) { return !!this.off[k][(j >> 3) * patchesOf(this.list[k])[0] + (i >> 3)]; }
  holeAt(k: number, i: number, j: number) { const t = this.list[k], m = t.marks[j * t.w + i]; return !!m && HOLE.test(m); }
  /** Live points inside a box, seen from above. */
  within(x0: number, y0: number, x1: number, y1: number, on: number[]): number[] {
    const out: number[] = [], s = ++this.turn; for (const k of on) { const t = this.list[k], [ox, oy] = t.origin, a = Math.max(0, Math.ceil((x0 - ox) / CELL)), b = Math.min(t.w - 1, Math.floor((x1 - ox) / CELL)), c = Math.max(0, Math.ceil((y0 - oy) / CELL)), d = Math.min(t.h - 1, Math.floor((y1 - oy) / CELL)), ids = this.node[k]; for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) { const id = ids[j * t.w + i]; if (this.live[id] && this.stamp[id] !== s) { this.stamp[id] = s; out.push(id); } } } return out;
  }
  /** The mean height of the points next to one, over all its fields. */
  mean(id: number, z: Float64Array): number { let s = 0, n = 0; for (let a = this.first[id]; a < this.first[id + 1]; a++) { const t = this.list[this.field[a]], q = this.point[a], i = q % t.w, ids = this.node[this.field[a]], take = (m: number) => { if (this.live[m]) { s += z[m]; n++; } }; if (i) take(ids[q - 1]); if (i < t.w - 1) take(ids[q + 1]); if (q >= t.w) take(ids[q - t.w]); if (q + t.w < ids.length) take(ids[q + t.w]); } return n ? s / n : z[id]; }
  /** The nearest height a point can have: heights go in steps of 2, counted from where its field stands. `grid` 0 takes no other care. */
  fit(id: number, v: number, grid = 0): number { const b = this.list[this.field[this.first[id]]].origin[2]; if (grid > 2) v = snap(v, grid); return b + 2 * Math.round((clamp(v, -TOP, TOP) - b) / 2); }
  /** The points of the shown patches that touch these points, each as field and lower left corner. */
  private around(ids: Iterable<number>): [number, number][] { const seen = new Set<number>(), out: [number, number][] = []; for (const id of ids) for (let a = this.first[id]; a < this.first[id + 1]; a++) { const k = this.field[a], t = this.list[k], [pw, ph] = patchesOf(t), i = this.point[a] % t.w, j = Math.floor(this.point[a] / t.w); for (let y = Math.max(0, Math.ceil(j / SPAN) - 1); y <= Math.min(ph - 1, j >> 3); y++) for (let x = Math.max(0, Math.ceil(i / SPAN) - 1); x <= Math.min(pw - 1, i >> 3); x++) { const q = y * pw + x, key = k * 65536 + q; if (this.off[k][q] || seen.has(key)) continue; seen.add(key); out.push([k, y * SPAN * t.w + x * SPAN]); } } return out; }
  /** Keeps every patch within what the format can hold, by holding back points that were changed. `was` tells how high they were. Gives how many were held back. */
  hold(ids: Set<number>, was: (id: number) => number): number {
    const z = this.z, held = new Set<number>(), aim = new Map<number, number>(), low = new Set<number>(), high = new Set<number>(); for (const id of ids) { const v = z[id], w = was(id); if (v < w) low.add(id); else if (v > w) { high.add(id); aim.set(id, v); z[id] = w; } }
    const go = (set: Set<number>, s: 1 | -1) => { let todo = this.around(set); for (let round = 0; todo.length && round < 200; round++) { const hit = new Set<number>(); for (const [k, at] of todo) { const w = this.list[k].w, l = this.node[k]; let far = -Infinity; for (let y = 0; y <= SPAN; y++) for (let x = 0; x <= SPAN; x++) far = Math.max(far, -s * z[l[at + y * w + x]]); const most = RISE - far; for (let y = 0; y <= SPAN; y++) for (let x = 0; x <= SPAN; x++) { const id = l[at + y * w + x]; if (!set.has(id) || s * z[id] <= most) continue; const b = Math.max(s * was(id), most); if (s * z[id] <= b) continue; z[id] = s * b; hit.add(id); held.add(id); } } todo = this.around(hit); } };
    /* First what goes down, then what goes up. Each alone only ever comes nearer to where it was, so this ends. */ go(low, -1); for (const [id, v] of aim) z[id] = v; go(high, 1); return held.size;
  }
  /** New heights for the fields these points belong to, by field. The lowest point of a field is 0 again. `exact` also evens out seams that were a step off. */
  done(ids: Iterable<number>, exact = false): Map<number, Terrain> {
    const hit = new Set<number>(), out = new Map<number, Terrain>(); for (const id of ids) for (let a = this.first[id]; a < this.first[id + 1]; a++) hit.add(this.field[a]);
    for (const k of hit) { const t = this.list[k], l = this.node[k], n = l.length, h = new Array<number>(n), was = t.heights, o = t.origin[2]; let low = Infinity, same = true; for (let q = 0; q < n; q++) { const old = was[q], z = this.z[l[q]]; /* An edge that was a step off stays as it was until it is touched. */ const v = h[q] = !exact && Math.abs(old + o - z) <= 1 && !this.moved(l[q]) ? old : z - o; if (v !== old) same = false; if (v < low) low = v; } if (same) continue; const d = 2 * Math.floor(low / 2); if (d) for (let q = 0; q < n; q++) h[q] -= d; out.set(k, { ...t, origin: [t.origin[0], t.origin[1], o + d], heights: h }); } return out;
  }
  private was = new Map<number, number>(); private moved(id: number) { const v = this.was.get(id); return v !== undefined && v !== this.z[id]; }
  /** What a line hits, by the heights as they are now. `holes` finds holes too, and with 2 also hidden patches, `z` are other heights than those of now. */
  ray(o: V3, d: V3, holes: 0 | 1 | 2 = 0, on?: number[], z = this.z, seen?: (tex: string) => boolean): Under | null {
    let best: Under | null = null; const D = Math.abs(d[2]) < 1e-9 ? 1e-9 : d[2];
    for (let k = 0; k < this.list.length; k++) {
      if (on && !on.includes(k)) continue; const t = this.list[k], l = this.node[k], W = t.w - 1, H = t.h - 1, px = (o[0] - t.origin[0]) / CELL, py = (o[1] - t.origin[1]) / CELL, dx = d[0] / CELL, dy = d[1] / CELL; let a = 0, b = best ? (best as Under).t : Infinity;
      for (const [p, v, m] of [[px, dx, W], [py, dy, H]]) { if (Math.abs(v) < 1e-12) { if (p < 0 || p > m) b = -1; continue; } const q = -p / v, r = (m - p) / v; a = Math.max(a, Math.min(q, r)); b = Math.min(b, Math.max(q, r)); } if (a > b) continue;
      let i = clamp(Math.floor(px + dx * a + (dx < 0 ? -1e-9 : 1e-9)), 0, W - 1), j = clamp(Math.floor(py + dy * a + (dy < 0 ? -1e-9 : 1e-9)), 0, H - 1); const si = dx < 0 ? -1 : 1, sj = dy < 0 ? -1 : 1, ti = dx ? 1 / Math.abs(dx) : Infinity, tj = dy ? 1 / Math.abs(dy) : Infinity; let ni = dx ? (i + (dx > 0 ? 1 : 0) - px) / dx : Infinity, nj = dy ? (j + (dy > 0 ? 1 : 0) - py) / dy : Infinity;
      for (let from = a; ;) {
        const to = Math.min(ni, nj, b), q = j * t.w + i, z00 = z[l[q]], z10 = z[l[q + 1]], z01 = z[l[q + t.w]], z11 = z[l[q + t.w + 1]], e0 = o[2] + d[2] * from, e1 = o[2] + d[2] * (Number.isFinite(to) ? to : from + 1e6), off = this.offAt(k, i, j);
        if ((holes === 2 || !off) && (!seen || seen((t.cells[cellAt(t, i, j)] || t.cells[0]).tex)) && Math.min(e0, e1) <= Math.max(z00, z10, z01, z11) + 0.01 && Math.max(e0, e1) >= Math.min(z00, z10, z01, z11) - 0.01) {
          const odd = (i + j) & 1; let hit: Under | null = null; for (const half of [0, 1] as const) {
            const first = half === odd, [c, gx, gy] = odd ? first ? [z00, z10 - z00, z01 - z00] : [z01 + z10 - z11, z11 - z01, z11 - z10] : first ? [z00, z10 - z00, z11 - z10] : [z00, z11 - z01, z01 - z00], hole = off || gone(t.marks[q], half); if (hole && !holes) continue;
            const low = D - gx * dx - gy * dy; if (Math.abs(low) < 1e-12) continue; const s = (c + gx * (px - i) + gy * (py - j) - o[2]) / low, u = px + dx * s - i, v = py + dy * s - j, E = 1e-6; if (s < 0 || s >= (hit ? hit.t : b) + E || u < -E || v < -E || u > 1 + E || v > 1 + E || (odd ? first ? u + v > 1 + E : u + v < 1 - E : first ? v > u + E : u > v + E)) continue; const m = Math.hypot(gx, gy, CELL), up = low < 0 ? 1 : -1; hit = { t: s, p: [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s], n: [-gx / m * up, -gy / m * up, CELL / m * up], k, i, j, hole };
          } if (hit) { best = hit; break; }
        }
        if (to >= b) break; from = to; if (ni < nj) { i += si; ni += ti; } else { j += sj; nj += tj; } if (i < 0 || j < 0 || i >= W || j >= H) break;
      }
    } return best;
  }
  /** The highest ground at a place, or null. */
  top(x: number, y: number, on?: number[], holes: 0 | 1 | 2 = 0): number | null { return this.ray([x, y, 30000], [0, 0, -1], holes, on)?.p[2] ?? null; }
  begin() { this.was.clear(); }
  note(id: number) { if (!this.was.has(id)) this.was.set(id, this.z[id]); }
  /** Takes back everything since `begin`. */
  undo() { for (const [id, v] of this.was) this.z[id] = v; const l = [...this.was.keys()]; this.was.clear(); return l; }
  start(id: number) { return this.was.get(id) ?? this.z[id]; }
  changed() { const r: number[] = []; for (const [id, v] of this.was) if (this.z[id] !== v) r.push(id); return r; }
}

/* ---- shaping ---- */
/** `by`: units for raise, lower and roughen, a part of the way (0 to 1) for smooth and flatten. */
export interface Dab { r: number; by: number; /** The height flatten goes to. */ to?: number; /** The part of the brush that works fully. */ core?: number; seed?: number; /** How wide bumps are. */ size?: number }
/** One change of the ground, from pressing the button until it is let go. */
export class Stroke {
  land: Land; on: number[]; grid: number; /** How many points were held back because patches may only rise so much. */ held = 0; private f: Float64Array;
  constructor(land: Land, on: number[], grid = 0) { this.land = land; this.on = on; this.grid = grid; this.f = land.z.slice(); land.begin(); }
  private put(l: [number, number][]): number[] { const L = this.land, old = new Map<number, number>(); for (const [id, v] of l) { L.note(id); old.set(id, L.z[id]); this.f[id] = clamp(v, -TOP, TOP); L.z[id] = L.fit(id, v, this.grid); } const n = L.hold(new Set(old.keys()), id => old.get(id)!); if (n) { this.held = Math.max(this.held, n); for (const id of old.keys()) if (Math.abs(L.z[id] - this.f[id]) > Math.max(2, this.grid)) this.f[id] = L.z[id]; } return [...old].filter(([id, v]) => L.z[id] !== v).map(x => x[0]); }
  private work(kind: Brush, l: [number, number, number?][], o: Dab): number[] {
    const L = this.land, f = this.f, size = o.size || Math.max(128, o.r / 2), out = l.map(([id, w, to]): [number, number] => { const v = f[id], aim = to ?? o.to ?? v; return [id, kind === 'raise' ? v + o.by * w : kind === 'lower' ? v - o.by * w : kind === 'smooth' ? v + (L.mean(id, f) - v) * Math.min(1, o.by * w) : kind === 'flatten' ? v + (aim - v) * Math.min(1, o.by * w) : v + bumps(L.x[id], L.y[id], size, o.seed || 1) * o.by * w]; }); return this.put(out);
  }
  /** One touch of the brush. Gives the points whose height is another now. */
  dab(kind: Brush, x: number, y: number, o: Dab): number[] { const L = this.land, l: [number, number][] = []; for (const id of L.within(x - o.r, y - o.r, x + o.r, y + o.r, this.on)) { const w = fall(Math.hypot(L.x[id] - x, L.y[id] - y), o.r, o.core); if (w > 0) l.push([id, w]); } return this.work(kind, l, o); }
  /** Along a line, everywhere just once. Points of the line with a height of their own make `flatten` a ramp or road between them. */
  path(kind: Brush, pts: number[][], o: Dab): number[] {
    const L = this.land, r = o.r, l: [number, number, number?][] = [], lo = [0, 1].map(k => Math.min(...pts.map(p => p[k])) - r), hi = [0, 1].map(k => Math.max(...pts.map(p => p[k])) + r), segs = pts.length > 1 ? pts.slice(1).map((b, i) => [pts[i], b]) : [[pts[0], pts[0]]];
    for (const id of L.within(lo[0], lo[1], hi[0], hi[1], this.on)) { let d = Infinity, to: number | undefined; for (const [a, b] of segs) { const u = b[0] - a[0], v = b[1] - a[1], q = u * u + v * v, k = q ? clamp(((L.x[id] - a[0]) * u + (L.y[id] - a[1]) * v) / q, 0, 1) : 0, e = Math.hypot(L.x[id] - a[0] - u * k, L.y[id] - a[1] - v * k); if (e < d) { d = e; to = a[2] !== undefined && b[2] !== undefined ? a[2] + (b[2] - a[2]) * k : undefined; } } const w = fall(d, r, o.core); if (w > 0) l.push([id, w, to]); }
    return this.work(kind, l, o);
  }
  /** Exact heights. */
  set(l: [number, number][]): number[] { return this.put(l); }
  /** Heights for a whole area from a picture or table. `at` gets places from 0 to 1, from west to east and from south to north. */
  fill(b: { x0: number; y0: number; x1: number; y1: number }, at: (u: number, v: number) => number | null): number[] { const L = this.land, l: [number, number][] = []; for (const id of L.within(b.x0, b.y0, b.x1, b.y1, this.on)) { const h = at((L.x[id] - b.x0) / (b.x1 - b.x0 || 1), (L.y[id] - b.y0) / (b.y1 - b.y0 || 1)); if (h !== null) l.push([id, h]); } return this.put(l); }
  /** The changed fields, and all their other points as they were. */
  end() { return this.land.done(this.land.changed()); }
}
/** Reads between the entries of a table. The first row is the north, as on a map. */
export const between = (w: number, h: number, v: (x: number, y: number) => number) => (u: number, n: number): number => { const x = clamp(u, 0, 1) * (w - 1), y = (1 - clamp(n, 0, 1)) * (h - 1), i = Math.min(w - 2, Math.floor(x + 1e-9)), j = Math.min(h - 2, Math.floor(y + 1e-9)), a = w > 1 ? Math.max(0, x - i) : 0, b = h > 1 ? Math.max(0, y - j) : 0, X = Math.max(0, i), Y = Math.max(0, j); return (v(X, Y) * (1 - a) + (a ? v(X + 1, Y) * a : 0)) * (1 - b) + (b ? (v(X, Y + 1) * (1 - a) + (a ? v(X + 1, Y + 1) * a : 0)) * b : 0); };
export const areaOf = (l: Land, on: number[]) => { const t = on.map(k => l.list[k]); return { x0: Math.min(...t.map(t => t.origin[0])), y0: Math.min(...t.map(t => t.origin[1])), x1: Math.max(...t.map(t => t.origin[0] + (t.w - 1) * CELL)), y1: Math.max(...t.map(t => t.origin[1] + (t.h - 1) * CELL)) }; };
/** The ground as a table of brightness from 0 (`lo`) to 1 (`hi`), one entry for each point, north first. */
export function toGrey(l: Land, on: number[]): { w: number; h: number; lo: number; hi: number; grey: Float64Array } {
  const b = areaOf(l, on), w = Math.round((b.x1 - b.x0) / CELL) + 1, h = Math.round((b.y1 - b.y0) / CELL) + 1, grey = new Float64Array(w * h).fill(NaN); let lo = Infinity, hi = -Infinity; for (const id of l.within(b.x0, b.y0, b.x1, b.y1, on)) { const v = l.z[id], q = (h - 1 - Math.round((l.y[id] - b.y0) / CELL)) * w + Math.round((l.x[id] - b.x0) / CELL); if (!(grey[q] > v)) grey[q] = v; if (v < lo) lo = v; if (v > hi) hi = v; } const s = hi - lo || 1; for (let i = 0; i < grey.length; i++) grey[i] = Number.isNaN(grey[i]) ? 0 : (grey[i] - lo) / s; return { w, h, lo, hi, grey };
}

/* ---- holes and textures ---- */
export type Square = [number, number, number];
/** Squares cut out, or closed again. Closing also shows a hidden patch it lies in. */
export function cutSquares(l: Land, sq: Iterable<Square>, open: boolean): Map<number, Terrain> { const out = new Map<number, Terrain>(); for (const [k, i, j] of sq) { const t = out.get(k) || l.list[k], q = j * t.w + i, m = withHole(t.marks[q], open); if (m === t.marks[q]) continue; let n = out.get(k); if (!n) out.set(k, n = { ...t, marks: [...t.marks] }); n.marks[q] = m; } return out; }
/** Whole patches of 8 x 8 squares hidden or shown, by any square in them. */
export function hidePatches(l: Land, sq: Iterable<Square>, off: boolean): Map<number, Terrain> { const out = new Map<number, Terrain>(); for (const [k, i, j] of sq) { const t = out.get(k) || l.list[k], q = cellAt(t, i, j), c = t.cells[q]; if (!c || !!c.flags[0] === off) continue; let n = out.get(k); if (!n) out.set(k, n = { ...t, cells: [...t.cells] }); n.cells[q] = { ...c, flags: [off ? 1 : 0, c.flags[1]] }; } return out; }
/** Another texture on the patches these squares lie in. It is laid as it already is elsewhere on the field. */
export function dress(l: Land, sq: Iterable<Square>, skin: Skin): Map<number, Terrain> { const out = new Map<number, Terrain>(); for (const [k, i, j] of sq) { const t = out.get(k) || l.list[k], q = cellAt(t, i, j), c = t.cells[q]; if (!c || c.tex.toLowerCase() === skin.tex.toLowerCase()) continue; let n = out.get(k); if (!n) out.set(k, n = { ...t, cells: [...t.cells] }); n.cells[q] = dressed(l.list[k], c, skin); } return out; }
function dressed(t: Terrain, c: TerrainCell, skin: Skin): TerrainCell { const like = t.cells.find(x => x.tex.toLowerCase() === skin.tex.toLowerCase()) || cellFor(skin, t.origin); return { ...c, tex: like.tex, shift: [...like.shift], rot: like.rot, size: like.size, scale: [...like.scale], c: like.c, f: like.f, v: like.v }; }
export const dressAll = (t: Terrain, skin: Skin): Terrain => ({ ...t, cells: t.cells.map(c => c.flags[0] || c.tex.toLowerCase() === skin.tex.toLowerCase() ? c : dressed(t, c, skin)) });
/** The squares along a line, as wide as a brush. `r` 0 is the one square. */
export function squaresAt(l: Land, on: number[], x: number, y: number, r: number): Square[] { const out: Square[] = []; for (const k of on) { const t = l.list[k], X = (x - t.origin[0]) / CELL, Y = (y - t.origin[1]) / CELL, R = r / CELL; for (let j = Math.max(0, Math.floor(Y - R)); j <= Math.min(t.h - 2, Math.floor(Y + R)); j++) for (let i = Math.max(0, Math.floor(X - R)); i <= Math.min(t.w - 2, Math.floor(X + R)); i++) if (r ? Math.hypot(i + 0.5 - X, j + 0.5 - Y) <= Math.max(R, 0.71) : i === Math.floor(X) && j === Math.floor(Y)) out.push([k, i, j]); } return out; }
const single = new WeakMap<Terrain, Land>();
/** What a line hits on one field, from `from` on. */
export function fieldRay(t: Terrain, o: V3, d: V3, from: number, seen: (tex: string) => boolean): { t: number; n: V3; tex: string } | null { let l = single.get(t); if (!l) single.set(t, l = new Land([t])); const h = l.ray([o[0] + d[0] * from, o[1] + d[1] * from, o[2] + d[2] * from], d, 0, undefined, l.z, seen); return h && { t: h.t + from, n: h.n, tex: (t.cells[cellAt(t, h.i, h.j)] || t.cells[0]).tex }; }

/* ---- new ground ---- */
/** New fields take over the heights of ground that ends where they begin. Gives the fields as they should be added. */
export function joinOn(old: Terrain[], add: Shape[]): Shape[] {
  const list = [...old, ...add.map((t, i) => ({ ...t, id: -1 - i, ord: 0, ent: 0 }) as Terrain)], L = new Land(list), n = old.length, at = new Map<string, number>(); for (let k = 0; k < n; k++) for (const id of new Set(L.node[k])) if (L.live[id] && L.ends(id)) at.set(L.x[id] + ',' + L.y[id], L.z[id]); if (!at.size) return add;
  const on = add.map((_, i) => n + i), s = new Stroke(L, on), l: [number, number][] = []; for (const k of on) for (const id of new Set(L.node[k])) { const z = at.get(L.x[id] + ',' + L.y[id]); if (z !== undefined && Math.abs(z - L.z[id]) <= RISE && L.ends(id)) l.push([id, z]); } s.set(l); const out = L.done(on.flatMap(k => [...L.node[k]]), true); return add.map((t, i) => { const r = out.get(n + i); if (!r) return t; const { id, ord, ent, ...q } = r; void id; void ord; void ent; return q as Shape; });
}
