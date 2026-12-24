/**
 * Light that surfaces pass on to each other, as MOHlight does it (measured like the rules in light.ts).
 *
 * Every surface is divided into patches of 64 units. A patch passes on 70% of its light as white and 30% in the
 * colour of its texture. The first of the 8 bounces counts half. Ambient light is not passed on. Light loses 4% every
 * 16 units, but only after the first 80. Between patches the result is blended.
 */
import type { V3 } from './vec.ts';
import { cross, dot, norm } from './vec.ts';
import { lightAt, buried, trace, hit, LIFT, type Lights, type Blockers, type Q3 } from './light.ts';
import { into, type Sheet } from './sheets.ts';

/** The help text says 0.95, but this is what the tool's default comes to. `loss` is what is left after 16 units. */
export const RULES = { scale: 0.45, loss: 0.96, from: 80, bounces: 8, /** Of the first bounce. */ first: 0.5 };
/** q3map2 passes light on in the full colour of the texture and loses none on the way. */
export const rulesOf = (q3?: Q3): typeof RULES => q3 ? { scale: 0.56, loss: 1, from: 80, bounces: q3.bounces, first: 1 } : RULES;
const RAYS = 96, FAR = 8192;
/** All patches. `at` holds up to 4 points for each, `ok` how many are usable. `sides` leads from a solid's side to its surface. */
export interface Patches { n: number; at: Float32Array; ok: Uint8Array; nrm: Float32Array; tint: Float32Array; sides: Int32Array; surf: Int32Array; frame: Float32Array }
export interface Grid { first: number; cols: number; rows: number; /** Light points to a patch. */ cell: number }
export const gridOf = (s: Sheet) => ({ cols: Math.max(1, Math.ceil((s.w - 1) / s.cell)), rows: Math.max(1, Math.ceil((s.h - 1) / s.cell)), cell: s.cell });
const tinted = (c: V3, full: boolean): V3 => full ? c : [0.7 + 0.3 * c[0], 0.7 + 0.3 * c[1], 0.7 + 0.3 * c[2]];
export class PatchMaker {
  private at: number[] = []; private nrm: number[] = []; private tint: number[] = []; private sides: number[] = []; private surf: number[] = []; private frame: number[] = []; n = 0; private full: boolean;
  /** `full`: surfaces pass light on in the full colour of their texture. */
  constructor(full = false) { this.full = full; }
  /** Reserves room for a solid's sides and returns its tag. */
  solid(count: number): number { const t = this.sides.length; for (let i = 0; i < count; i++) this.sides.push(-1); return t; }
  sheet(s: Sheet, color: V3, tag: number, side: number): Grid {
    const { cols, rows, cell } = gridOf(s), g = { first: this.n, cols, rows, cell }, P = (x: number, y: number) => [0, 1, 2].map(k => s.o[k] + s.s[k] * x + s.t[k] * y + s.n[k] * LIFT), c = tinted(color, this.full); if (tag >= 0) this.sides[tag + side] = this.surf.length / 3; this.surf.push(g.first, cols, rows);
    /* Turns a point in space into patches along s and t, which need not be at right angles. */
    const ss = dot(s.s, s.s), st = dot(s.s, s.t), tt = dot(s.t, s.t), d = ss * tt - st * st || 1; for (const [a, b] of [[tt / d, -st / d], [-st / d, ss / d]]) { const v = [0, 1, 2].map(k => (s.s[k] * a + s.t[k] * b) / cell); this.frame.push(...v, -(v[0] * s.o[0] + v[1] * s.o[1] + v[2] * s.o[2])); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { for (const [a, b] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75]]) this.at.push(...P(...into(s, Math.min(s.w - 1, (i + a) * cell), Math.min(s.h - 1, (j + b) * cell)))); this.nrm.push(...s.n); this.tint.push(...c); this.n++; } return g;
  }
  /** A triangle of terrain or a curve is one patch. The returned number is its tag. */
  triangle(a: V3, b: V3, c: V3, n: V3, color: V3): number { for (const w of [[.6, .2, .2], [.2, .6, .2], [.2, .2, .6], [1 / 3, 1 / 3, 1 / 3]]) for (let k = 0; k < 3; k++) this.at.push(a[k] * w[0] + b[k] * w[1] + c[k] * w[2] + n[k] * LIFT); this.nrm.push(...n); this.tint.push(...tinted(color, this.full)); return -2 - this.n++; }
  done(): Patches { return { n: this.n, at: Float32Array.from(this.at), ok: new Uint8Array(this.n), nrm: Float32Array.from(this.nrm), tint: Float32Array.from(this.tint), sides: Int32Array.from(this.sides), surf: Int32Array.from(this.surf), frame: Float32Array.from(this.frame) }; }
}
const DIRS = Array.from({ length: RAYS }, (_, i) => { const r = Math.sqrt((i + 0.5) / RAYS), a = i * Math.PI * (3 - Math.sqrt(5)); return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]; });
const fade = (d: number, R: typeof RULES) => d <= R.from ? 1 : Math.pow(R.loss, (d - R.from) / 16);
/** Which patch each ray from a point ends on (-1 for none), and how much of its light arrives. */
function look(T: Blockers, P: Patches, at: (i: number) => V3, n: V3, to: Int32Array, w: Float32Array, k: number, R = RULES) {
  const u = norm(Math.abs(n[2]) > 0.9 ? cross(n, [0, 1, 0]) : cross(n, [0, 0, 1])), v = cross(n, u);
  for (let i = 0; i < RAYS; i++, k++) {
    const q = DIRS[i], p = at(i), dx = u[0] * q[0] + v[0] * q[1] + n[0] * q[2], dy = u[1] * q[0] + v[1] * q[1] + n[1] * q[2], dz = u[2] * q[0] + v[2] * q[1] + n[2] * q[2]; to[k] = -1; if (!trace(T, p[0], p[1], p[2], dx, dy, dz, FAR)) continue; const { t, tag, side } = hit;
    if (tag <= -2) to[k] = -2 - tag; else if (tag >= 0 && side >= 0) { const s = P.sides[tag + side]; if (s < 0) continue; const x = p[0] + dx * t, y = p[1] + dy * t, z = p[2] + dz * t, f = s * 8, F = P.frame, cols = P.surf[s * 3 + 1], rows = P.surf[s * 3 + 2], a = Math.floor((F[f] * x + F[f + 1] * y + F[f + 2] * z + F[f + 3])), b = Math.floor((F[f + 4] * x + F[f + 5] * y + F[f + 6] * z + F[f + 7])); to[k] = P.surf[s * 3] + Math.max(0, Math.min(rows - 1, b)) * cols + Math.max(0, Math.min(cols - 1, a)); }
    w[k] = fade(t, R) / RAYS;
  }
}
export interface Seen { from: number; n: number; own: Float32Array; ok: Uint8Array; to: Int32Array; w: Float32Array }
/** The slow part, for some of the patches: their direct light, and what they see. */
export function survey(L: Lights, T: Blockers, P: Patches, from: number, n: number, sky: boolean): Seen {
  const own = new Float32Array(n * 3), ok = new Uint8Array(n), to = new Int32Array(n * RAYS).fill(-1), w = new Float32Array(n * RAYS), D: Lights = { ...L, ambient: [0, 0, 0] };
  for (let i = 0; i < n; i++) { const k = from + i, N: V3 = [P.nrm[k * 3], P.nrm[k * 3 + 1], P.nrm[k * 3 + 2]], good: V3[] = []; for (let j = 0; j < 4; j++) { const o = k * 12 + j * 3, p: V3 = [P.at[o], P.at[o + 1], P.at[o + 2]]; if (buried(T, p)) continue; good.push(p); const c = lightAt(D, T, p, N, 0, sky); for (let q = 0; q < 3; q++) own[i * 3 + q] += c[q]; } ok[i] = good.length; if (!good.length) continue; for (let q = 0; q < 3; q++) own[i * 3 + q] /= good.length; look(T, P, j => good[j % good.length], N, to, w, i * RAYS, rulesOf(L.q3)); }
  return { from, n, own, ok, to, w };
}
/** What all bounces together bring to each patch, and what each patch passes on, for points that are lit later. */
export function solve(P: Patches, seen: Seen[], R = RULES): { got: Float32Array; gives: Float32Array } {
  const n = P.n, got = new Float32Array(n * 3), gives = new Float32Array(n * 3); let give = new Float32Array(n * 3), next = new Float32Array(n * 3); for (const s of seen) for (let i = 0; i < s.n * 3; i++) give[s.from * 3 + i] = s.own[i] * P.tint[s.from * 3 + i] * R.scale * R.first;
  for (let b = 0; b < R.bounces; b++) { for (let i = 0; i < n * 3; i++) gives[i] += give[i]; let most = 0; for (const s of seen) for (let i = 0; i < s.n; i++) { let r = 0, g = 0, l = 0; for (let k = i * RAYS, e = k + RAYS; k < e; k++) { const j = s.to[k] * 3; if (j < 0) continue; const w = s.w[k]; r += give[j] * w; g += give[j + 1] * w; l += give[j + 2] * w; } const o = (s.from + i) * 3; got[o] += r; got[o + 1] += g; got[o + 2] += l; next[o] = r * P.tint[o] * R.scale; next[o + 1] = g * P.tint[o + 1] * R.scale; next[o + 2] = l * P.tint[o + 2] * R.scale; most = Math.max(most, r, g, l); } [give, next] = [next, give]; if (most < 0.02) break; }
  return { got, gives };
}
/** Bounced light at loose points: curves, terrain and models. */
export function gather(T: Blockers, P: Patches, gives: Float32Array, pos: ArrayLike<number>, nrm: ArrayLike<number>, R = RULES): Float32Array {
  const n = pos.length / 3, out = new Float32Array(n * 3), to = new Int32Array(RAYS), w = new Float32Array(RAYS); for (let i = 0; i < n; i++) { const N: V3 = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]], p: V3 = [pos[i * 3] + N[0] * LIFT, pos[i * 3 + 1] + N[1] * LIFT, pos[i * 3 + 2] + N[2] * LIFT]; if (buried(T, p)) continue; look(T, P, () => p, N, to, w, 0, R); for (let k = 0; k < RAYS; k++) if (to[k] >= 0) for (let q = 0; q < 3; q++) out[i * 3 + q] += gives[to[k] * 3 + q] * w[k]; } return out;
}
/** Bounced light at a light point of a surface, blended between the patches around it. Those inside walls do not count. */
export function blend(g: Grid, got: Float32Array, ok: Uint8Array, x: number, y: number, out: number[]) {
  const a = Math.max(0, Math.min(g.cols - 1, x / g.cell - 0.5)), b = Math.max(0, Math.min(g.rows - 1, y / g.cell - 0.5)), i = Math.min(Math.floor(a), Math.max(0, g.cols - 2)), j = Math.min(Math.floor(b), Math.max(0, g.rows - 2)), u = a - i, v = b - j; let sum = 0; out[0] = out[1] = out[2] = 0;
  for (let q = 0; q < 4; q++) { const c = i + (q & 1), d = j + (q >> 1); if (c >= g.cols || d >= g.rows) continue; const w = ((q & 1 ? u : 1 - u) + 1e-4) * ((q >> 1 ? v : 1 - v) + 1e-4), k = g.first + d * g.cols + c; if (!ok[k]) continue; sum += w; out[0] += got[k * 3] * w; out[1] += got[k * 3 + 1] * w; out[2] += got[k * 3 + 2] * w; } if (sum) { out[0] /= sum; out[1] /= sum; out[2] /= sum; }
}
