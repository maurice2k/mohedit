/** Splits surfaces into the little grids of light points ("luxels") that the compiler uses, and calculates them. */
import type { V2, V3 } from './vec.ts';
import { add, cross, dot, norm, sub, len } from './vec.ts';
import { lightAt, passes, buried, toByte, LIFT, type Lights, type Blockers, type Lamp } from './light.ts';

/** Units between light points where a face does not ask for more. The tool's own default is 32. */
export const LUXEL = 16;
/** A flat surface. Light point (i, j) lies at o + i * s + j * t; `v` is its outline in light points. */
export interface Sheet { o: V3; s: V3; t: V3; n: V3; w: number; h: number; /** Light points to a patch of 64 units, for bounced light. */ cell: number; v: V2[]; p: V3[]; smooth: V3[] | null; mid: V3; r: number }
export function sheetOf(v: V3[], n: V3, density: number | null = null, /** Lets the density be coarser than usual. */ coarse = false): Sheet {
  const a = n.map(Math.abs), z = a[2] >= a[0] && a[2] >= a[1] ? 2 : a[0] >= a[1] ? 0 : 1, x = z === 0 ? 1 : 0, y = z === 2 ? 1 : 2, d = dot(v[0], n); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of v) { x0 = Math.min(x0, p[x]); x1 = Math.max(x1, p[x]); y0 = Math.min(y0, p[y]); y1 = Math.max(y1, p[y]); }
  let k = Math.max(1, Math.min(coarse ? 1e9 : LUXEL, density || LUXEL)); while ((x1 - x0) / k > 1000 || (y1 - y0) / k > 1000) k *= 2; const X = Math.floor(x0 / k + 1e-4), Y = Math.floor(y0 / k + 1e-4), w = Math.max(2, Math.ceil(x1 / k - 1e-4) - X + 1), h = Math.max(2, Math.ceil(y1 / k - 1e-4) - Y + 1), at = (i: number, j: number): V3 => { const p: V3 = [0, 0, 0]; p[x] = i; p[y] = j; p[z] = (d - n[x] * i - n[y] * j) / n[z]; return p; };
  const o = at(X * k, Y * k), s = sub(at((X + 1) * k, Y * k), o), t = sub(at(X * k, (Y + 1) * k), o), mid = v.reduce<V3>((m, p) => [m[0] + p[0] / v.length, m[1] + p[1] / v.length, m[2] + p[2] / v.length], [0, 0, 0]); return { o, s, t, n, w, h, cell: Math.max(1, 64 / k), v: v.map(p => [p[x] / k - X, p[y] / k - Y]), p: v, smooth: null, mid, r: Math.max(...v.map(p => len(sub(p, mid)))) };
}
const ROUND = Math.cos(60.01 * Math.PI / 180);
/** Neighbouring faces that meet at less than 60 degrees are shaded as one: at a shared corner their directions are averaged. */
export function smoothen(sheets: Sheet[], hidden: (s: Sheet) => boolean) {
  const at = new Map<string, V3[]>(), key = (p: V3) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)},${Math.round(p[2] * 2)}`; for (const s of sheets) { if (hidden(s)) continue; for (const p of s.p) { const k = key(p), l = at.get(k); if (!l) at.set(k, [s.n]); else if (!l.some(n => dot(n, s.n) > 0.999)) l.push(s.n); } }
  for (const s of sheets) { let any = false; const c = s.p.map(p => { let m: V3 = [0, 0, 0], k = 0; for (const n of at.get(key(p)) || [s.n]) if (dot(n, s.n) >= ROUND) { m = add(m, n); k++; } if (k > 1) any = true; return k ? norm(m) : s.n; }); s.smooth = any ? c : null; }
}
/** The same as MOHlight has it: every visible face with a corner there counts, also two that face the same way. */
export function smoothFaces(sheets: Sheet[], hidden: (s: Sheet) => boolean) {
  const at = new Map<string, Sheet[]>(), key = (p: V3) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)},${Math.round(p[2] * 2)}`; for (const s of sheets) { if (hidden(s)) continue; for (const p of s.p) { const k = key(p), l = at.get(k); if (!l) at.set(k, [s]); else l.push(s); } }
  for (const s of sheets) { let any = false; const c = s.p.map(p => { let m = s.n; for (const o of at.get(key(p)) || []) if (o !== s && dot(o.n, s.n) >= ROUND) m = add(m, o.n); if (m === s.n) return m; m = norm(m); if (dot(m, s.n) < 0.99999) any = true; return m; }); s.smooth = any ? c : null; }
}
/** The outline's direction at a light point, for maps from q3map2. */
function bend(s: Sheet, x: number, y: number): V3 {
  const v = s.v, c = s.smooth!; let best = -Infinity, r = s.n; for (let i = 1; i < v.length - 1; i++) { const a = v[0], b = v[i], d = v[i + 1], k = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]); if (Math.abs(k) < 1e-9) continue; const u = ((x - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (y - a[1])) / k, w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / k, m = Math.min(u, w, 1 - u - w); if (m > best) { best = m; const n: V3 = [0, 1, 2].map(j => c[0][j] * (1 - u - w) + c[i][j] * u + c[i + 1][j] * w) as V3; r = dot(n, s.n) > 0.1 ? norm(n) : s.n; } } return r;
}
/** The nearest point inside the outline, for light points that lie beyond it or inside another brush. */
export function into(s: Sheet, x: number, y: number): V2 { const v = s.v, n = v.length; let inside = true, best = Infinity, q: V2 = [x, y], sign = 0; for (let i = 0; i < n; i++) { const a = v[i], b = v[(i + 1) % n], e = [b[0] - a[0], b[1] - a[1]], k = e[0] * (y - a[1]) - e[1] * (x - a[0]); if (Math.abs(k) > 1e-9) { if (sign && Math.sign(k) !== sign) inside = false; sign ||= Math.sign(k); } const l = e[0] * e[0] + e[1] * e[1] || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * e[0] + (y - a[1]) * e[1]) / l)), px = a[0] + e[0] * t, py = a[1] + e[1] * t, d = (px - x) ** 2 + (py - y) ** 2; if (d < best) { best = d; q = [px, py]; } } if (inside) return [x, y]; const cx = v.reduce((m, p) => m + p[0] / n, 0), cy = v.reduce((m, p) => m + p[1] / n, 0), l = Math.hypot(cx - q[0], cy - q[1]) || 1, k = Math.min(1, 0.12 / l); return [q[0] + (cx - q[0]) * k, q[1] + (cy - q[1]) * k]; }
/** Corners without doubles and without those on a straight line, and which way round they go. */
const frames = new WeakMap<V3[], { v: V3[]; turn: number }>();
function frameOf(s: Sheet) { let f = frames.get(s.p); if (f) return f; let v = s.p.filter((p, i) => len(sub(p, s.p[(i + 1) % s.p.length])) > 1e-3); v = v.filter((p, i) => dot(norm(sub(p, v[(i + v.length - 1) % v.length])), norm(sub(v[(i + 1) % v.length], p))) < 0.999); let A: V3 = [0, 0, 0]; for (let i = 1; i < v.length - 1; i++) A = add(A, cross(sub(v[i], v[0]), sub(v[i + 1], v[0]))); frames.set(s.p, f = { v, turn: dot(A, s.n) < 0 ? -1 : 1 }); return f; }
/** The place on the inner side of the edge for a light point beyond it, a little above the face. Null if the point is not beyond an edge. */
function inward(s: Sheet, p: V3): V3 | null {
  const { v, turn } = frameOf(s), n = s.n; let x = p[0] - n[0], y = p[1] - n[1], z = p[2] - n[2], moved = false;
  for (let round = 0; round < v.length; round++) {
    let out = false; for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length], b = v[i], ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], wx = x - a[0], wy = y - a[1], wz = z - a[2]; if (((ey * wz - ez * wy) * n[0] + (ez * wx - ex * wz) * n[1] + (ex * wy - ey * wx) * n[2]) * turn >= -1e-3) continue;
      const k = (wx * ex + wy * ey + wz * ez) / (ex * ex + ey * ey + ez * ez), fx = a[0] + ex * k, fy = a[1] + ey * k, fz = a[2] + ez * k, mx = fx - x, my = fy - y, mz = fz - z, l = Math.sqrt(mx * mx + my * my + mz * mz) || 1; x = fx + 0.5 * mx / l; y = fy + 0.5 * my / l; z = fz + 0.5 * mz / l; out = moved = true; break;
    } if (!out) break;
  }
  return moved ? [x + n[0], y + n[1], z + n[2]] : null;
}
/** What is asked at every light point of a sheet, prepared so that the answer is a short sum: is the place beyond an edge, and which way is it turned? `x` and `y` count light points. */
interface Plan { edge: Float64Array; fan: Float64Array | null }
const plans = new WeakMap<Sheet, Plan & { smooth: Sheet['smooth'] }>();
function planOf(s: Sheet): Plan {
  const old = plans.get(s); if (old && old.smooth === s.smooth) return old; const { v, turn } = frameOf(s), n = s.n, edge = new Float64Array(v.length * 3); v.forEach((b, i) => { const a = v[(i + v.length - 1) % v.length], e = cross(n, sub(b, a)); edge[i * 3] = dot(e, sub(s.o, a)) * turn; edge[i * 3 + 1] = dot(e, s.s) * turn; edge[i * 3 + 2] = dot(e, s.t) * turn; });
  let fan: Float64Array | null = null; if (s.smooth) { const p = s.p, m = s.mid, w = sub(s.o, m); fan = new Float64Array(p.length * 6); for (let i = 0; i < p.length; i++) { const a = sub(p[i], m), b = sub(p[(i + 1) % p.length], m), k = dot(cross(a, b), n), B = cross(b, n), A = cross(n, a); if (Math.abs(k) < 1e-9) { fan[i * 6] = fan[i * 6 + 3] = -1; continue; } /* (w x b).n = w.(b x n) and (a x w).n = w.(n x a) */ [w, s.s, s.t].forEach((q, j) => { fan![i * 6 + j] = dot(q, B) / k; fan![i * 6 + 3 + j] = dot(q, A) / k; }); } }
  const r = { edge, fan, smooth: s.smooth }; plans.set(s, r); return r;
}
const beyond = ({ edge }: Plan, x: number, y: number) => { for (let i = 0; i < edge.length; i += 3) if (edge[i] + edge[i + 1] * x + edge[i + 2] * y < -1e-3) return true; return false; };
/** The rounded direction, between the middle of the face and two of its corners. */
function turned(s: Sheet, { fan }: Plan, x: number, y: number, out: ArrayLike<number> & { [k: number]: number }, o: number) {
  const n = s.n, c = s.smooth; if (fan && c) for (let i = 0; i < c.length; i++) { const f = i * 6, u = fan[f] + fan[f + 1] * x + fan[f + 2] * y, q = fan[f + 3] + fan[f + 4] * x + fan[f + 5] * y; if (u < -1e-6 || q < -1e-6) continue; const a = c[i], b = c[(i + 1) % c.length], r = 1 - u - q, X = n[0] * r + a[0] * u + b[0] * q, Y = n[1] * r + a[1] * u + b[1] * q, Z = n[2] * r + a[2] * u + b[2] * q, l = Math.sqrt(X * X + Y * Y + Z * Z) || 1; out[o] = X / l; out[o + 1] = Y / l; out[o + 2] = Z / l; return; }
  out[o] = n[0]; out[o + 1] = n[1]; out[o + 2] = n[2];
}
/** The same for a place that is not given in light points. */
function round(s: Sheet, p: V3): V3 { if (!s.smooth) return s.n; const w = sub(p, s.o), a = dot(s.s, s.s), b = dot(s.s, s.t), c = dot(s.t, s.t), k = a * c - b * b || 1, x = dot(w, s.s), y = dot(w, s.t), r: V3 = [0, 0, 0]; turned(s, planOf(s), (x * c - y * b) / k, (y * a - x * b) / k, r, 0); return r; }
/** Light is handed on in sixteenths of a step, four numbers for each point; the fourth is 0 for points inside walls. */
export const FINE = 16;
/** A place to measure light. What `a` and `b` mean depends on `how`. */
export interface Spot { p: V3; n: V3; a: V3; b: V3; how: number; c?: V3; m?: V3; /** The face's own direction. */ up?: V3 }
/** The point belongs to a model; `a` is a second place to try and `b` the direction there; walls are to be avoided, by steps of 1/32 along `a` and `b`; the point is given up if it lies in a wall; the point lies beyond the edge of its face: it moves to `c`, with the direction `m`, if something stands between its place on the face and there. */
export const HOW = { model: 1, second: 2, around: 4, strict: 8, beyond: 16 } as const;
const NIL: V3 = [0, 0, 0];
/** Numbers that a spot takes in a list for the graphics card: `p` and `how`, `n`, `a`, `b`, `c`, `m`, with `up` in the gaps after `a`, `b` and `c`. */
export const SPOT = 24;
/** Writes a light point of a sheet. This runs a million times for a large map, so it makes no small objects unless the point lies beyond an edge. */
function layOne(s: Sheet, P: Plan, x: number, y: number, how: number, f: Float32Array | Float64Array, o: number) {
  const { o: O, s: S, t: T, n } = s, X = O[0] + S[0] * x + T[0] * y, Y = O[1] + S[1] * x + T[1] * y, Z = O[2] + S[2] * x + T[2] * y; f[o] = X + n[0]; f[o + 1] = Y + n[1]; f[o + 2] = Z + n[2]; f[o + 3] = how; turned(s, P, x, y, f, o + 4); if (how & HOW.around) { f[o + 8] = S[0]; f[o + 9] = S[1]; f[o + 10] = S[2]; f[o + 12] = T[0]; f[o + 13] = T[1]; f[o + 14] = T[2]; }
  if (!beyond(P, x, y)) return; const q = inward(s, [X, Y, Z]); if (!q) return; const c = add(q, n), m = round(s, c); if (how & HOW.strict) { f.set(c, o); f.set(m, o + 4); return; } f[o + 3] = how | HOW.beyond; f.set(c, o + 16); f.set(m, o + 20); f[o + 11] = n[0]; f[o + 15] = n[1]; f[o + 19] = n[2];
}
const three = (f: ArrayLike<number>, o: number): V3 => [f[o], f[o + 1], f[o + 2]];
const spotAt = (f: ArrayLike<number>, o: number): Spot => ({ p: three(f, o), how: f[o + 3], n: three(f, o + 4), a: three(f, o + 8), b: three(f, o + 12), c: three(f, o + 16), m: three(f, o + 20), up: [f[o + 11], f[o + 15], f[o + 19]] });
export function writeSpot(x: Spot, f: Float32Array, o: number) { f.set(x.p, o); f[o + 3] = x.how; f.set(x.n, o + 4); f.set(x.a, o + 8); f.set(x.b, o + 12); }
/** Every light point of a sheet, into a list. Returns the place after the last. */
export function layAll(s: Sheet, q3: boolean, f: Float32Array, o: number): number { if (q3) { layPoints(s, q3, x => { writeSpot(x, f, o); o += SPOT; }); return o; } const P = planOf(s); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++, o += SPOT) layOne(s, P, i, j, HOW.around, f, o); return o; }
/** The four places around some of the light points, likewise. */
export function layAround(s: Sheet, at: number[], q3: boolean, f: Float32Array, o: number): number { if (q3) { for (const k of at) subPoints(s, k, q3, x => { writeSpot(x, f, o); o += SPOT; }); return o; } const P = planOf(s); for (const k of at) { const i = k % s.w, j = (k - i) / s.w; for (const [a, b] of SUB) { layOne(s, P, i + a, j + b, HOW.strict, f, o); o += SPOT; } } return o; }
/** Every light point of a sheet, one by one. */
export function layPoints(s: Sheet, q3: boolean, put: (x: Spot) => void) {
  if (!q3) { const P = planOf(s), f = new Float64Array(SPOT); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { layOne(s, P, i, j, HOW.around, f, 0); put(spotAt(f, 0)); } return; }
  const P = (x: number, y: number): V3 => [s.o[0] + s.s[0] * x + s.t[0] * y + s.n[0] * LIFT, s.o[1] + s.s[1] * x + s.t[1] * y + s.n[1] * LIFT, s.o[2] + s.s[2] * x + s.t[2] * y + s.n[2] * LIFT];
  for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const p = P(i, j), n = s.smooth ? bend(s, i, j) : s.n, [x, y] = into(s, i, j), same = x === i && y === j; put({ p, n, a: same ? p : P(x, y), b: same || !s.smooth ? n : bend(s, x, y), how: HOW.second }); }
}
const SUB = [[1, -1], [1, 1], [-1, -1], [-1, 1]].map(q => q.map(v => v / 3));
/** The four places around light point `at`. */
export function subPoints(s: Sheet, at: number, q3: boolean, put: (x: Spot) => void) { const i = at % s.w, j = (at - i) / s.w, P = planOf(s), f = new Float64Array(SPOT); for (const [a, b] of SUB) { const x = i + a, y = j + b; if (!q3) { layOne(s, P, x, y, HOW.strict, f, 0); put(spotAt(f, 0)); } else put({ p: [0, 1, 2].map(k => s.o[k] + s.s[k] * x + s.t[k] * y + s.n[k]) as V3, n: s.smooth ? bend(s, x, y) : s.n, a: NIL, b: NIL, how: HOW.strict }); } }
/** Points of curves, terrain and models. Vertices of models are measured where they are. */
export function loosePoints(pos: Float32Array, nrm: Float32Array, model: boolean, q3: boolean, put: (x: Spot) => void) {
  for (let i = 0; i < pos.length; i += 3) { const n: V3 = [nrm[i], nrm[i + 1], nrm[i + 2]], k = model && !q3 ? 0 : LIFT, p: V3 = [pos[i] + n[0] * k, pos[i + 1] + n[1] * k, pos[i + 2] + n[2] * k]; if (model || q3) { put({ p, n, a: NIL, b: NIL, how: model ? HOW.model : 0 }); continue; }
    const [a, b] = across(n); put({ p, n, a, b, how: HOW.around }); }
}
/** Steps of 16 units along a surface, straight as seen from its main side. */
function across(n: V3): [V3, V3] { const m = n.map(Math.abs), z = m[2] >= m[0] && m[2] >= m[1] ? 2 : m[0] >= m[1] ? 0 : 1, x = z === 0 ? 1 : 0, y = z === 2 ? 1 : 2, a: V3 = [0, 0, 0], b: V3 = [0, 0, 0]; a[x] = 16; a[z] = -16 * n[x] / n[z] || 0; b[y] = 16; b[z] = -16 * n[y] / n[z] || 0; return [a, b]; }
/** Where MOHlight looks for a place outside of walls, in this order, in 1/32 of the steps. */
export const AROUND = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [-1, 1], [1, -1], [1, 1], [0, -2], [0, 2], [-2, 0], [2, 0], [-2, -2], [-2, 2], [2, -2], [2, 2]];
/** Light at one spot, in sixteenths; null inside a wall. Light too strong for a map is cut only at the end, except with q3map2. */
export function lightSpot(L: Lights, t: Blockers, x: Spot, quality: 0 | 1 | 2, sky: boolean, near = L.lamps): V3 | null {
  let { p, n } = x; const model = x.how & HOW.model;
  if (x.how & HOW.beyond) { const u = x.up!, d = sub(x.c!, p), l = len(d) || 1; if (!passes(t, p[0] - u[0], p[1] - u[1], p[2] - u[2], d[0] / l, d[1] / l, d[2] / l, l, l, true)) { p = x.c!; n = x.m!; } }
  if (x.how & HOW.around) { let ok = false; for (const [i, j] of AROUND) { const q: V3 = [p[0] + (x.a[0] * i + x.b[0] * j) / 32, p[1] + (x.a[1] * i + x.b[1] * j) / 32, p[2] + (x.a[2] * i + x.b[2] * j) / 32]; if (!buried(t, q)) { p = q; ok = true; break; } } if (!ok) return null; }
  else if (x.how & (HOW.second | HOW.strict) && buried(t, p)) { if (!(x.how & HOW.second)) return null; p = x.a; n = x.b; if (buried(t, p)) return null; }
  /* A model stays where it is, but what sticks in a wall gets no light. See fillModel(). */ if (model && !L.q3 && buried(t, p, true)) return null; let c = lightAt(model ? { ...L, ambient: NIL } : L, t, p, n, quality, sky, near); if (model) c = [L.ambient[0] + c[0] * 2, L.ambient[1] + c[1] * 2, L.ambient[2] + c[2] * 2];
  if (L.q3) { if (!model) c = toByte(c); else { const m = Math.max(...c), k = m > 255 ? 255 / m : 1; c = [Math.floor(c[0] * k), Math.floor(c[1] * k), Math.floor(c[2] * k)]; } return [c[0] * FINE, c[1] * FINE, c[2] * FINE]; }
  const m = Math.max(c[0], c[1], c[2]), k = m > 4095 ? 4095 * FINE / m : FINE; return [c[0] * k, c[1] * k, c[2] * k];
}
/** Lights one sheet. Null if all of it is buried. */
export function lightSheet(L: Lights, t: Blockers, s: Sheet, quality: 0 | 1 | 2, sky: boolean, step: 1 | 2): Uint16Array | null {
  const out = new Uint16Array(s.w * s.h * 4), near: Lamp[] = [], q3 = !!L.q3; for (const l of L.lamps) { const x = s.mid[0] - l.p[0], y = s.mid[1] - l.p[1], z = s.mid[2] - l.p[2], d = l.reach + s.r + 24; if (x * x + y * y + z * z < d * d && (s.smooth || -(x * s.n[0] + y * s.n[1] + z * s.n[2]) > -2)) near.push(l); }
  let some = false, i = -1; layPoints(s, q3, x => { i++; const u = i % s.w, v = (i - u) / s.w; if (step === 2 && (u | v) & 1) return; const c = lightSpot(L, t, x, quality, sky, near); if (!c) return; out.set(c, i * 4); out[i * 4 + 3] = 255; some = true; });
  if (!some) return null; if (step === 2) for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) if ((i | j) & 1) { const k = (j * s.w + i) * 4; let n = 0, r = 0, g = 0, b = 0; for (const [a, c] of [[i & ~1, j & ~1], [(i + 1) & ~1, j & ~1], [i & ~1, (j + 1) & ~1], [(i + 1) & ~1, (j + 1) & ~1]]) { if (a >= s.w || c >= s.h) continue; const q = (c * s.w + a) * 4; if (!out[q + 3]) continue; n++; r += out[q]; g += out[q + 1]; b += out[q + 2]; } if (n) { out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n; out[k + 3] = 254; } }
  if (step === 1 && quality === 2) { const at = edgesOf(s, out), px = new Uint16Array(at.length * 16); let q = 0; for (const k of at) subPoints(s, k, q3, x => { const c = lightSpot(L, t, x, quality, sky, near); if (c) { px.set(c, q); px[q + 3] = 255; } q += 4; }); soften(out, at, px, 0, q3); }
  fillGaps(s, out, q3); return out;
}
/** Points inside a wall take the light of their neighbours, so no dark seam shows. False if there is no light at all. */
export function fillGaps(s: { w: number; h: number }, out: Uint16Array | Uint8Array, q3 = false): boolean {
  let some = false, gaps = false; for (let i = 3; i < out.length; i += 4) if (out[i]) some = true; else gaps = true; if (!some || !gaps) return some;
  for (let pass = 0; pass < 4; pass++) { let left = false; const was = out.slice(); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const k = (j * s.w + i) * 4; if (was[k + 3]) continue; let n = 0, r = 0, g = 0, b = 0; for (let y = Math.max(0, j - 1); y <= Math.min(s.h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(s.w - 1, i + 1); x++) { const q = (y * s.w + x) * 4; if (was[q + 3]) { const f = q3 || x === i || y === j ? 1 : 0.75; n += f; r += was[q] * f; g += was[q + 1] * f; b += was[q + 2] * f; } } if (n) { out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n; out[k + 3] = 253; if (q3 && out instanceof Uint16Array) for (let c = 0; c < 3; c++) out[k + c] -= out[k + c] % FINE; } else left = true; } if (!left) break; }
  return true;
}
/** Light points at the edge of a shadow. As EA's final quality does, they are measured again at four places around them. */
export function edgesOf(s: Sheet, out: Uint16Array): number[] { const r: number[] = [], { w, h } = s, top = 127 * FINE, sum = new Int32Array(w * h).fill(-1); for (let k = 0; k < w * h; k++) if (out[k * 4 + 3] === 255) { const a = out[k * 4], b = out[k * 4 + 1], c = out[k * 4 + 2], m = Math.max(a, b, c), f = m > top ? top / m : 1; sum[k] = (a + b + c) * f; } for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (sum[j * w + i] < 0) continue; let lo = 1e9, hi = -1; for (let y = Math.max(0, j - 1); y <= Math.min(h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(w - 1, i + 1); x++) { const v = sum[y * w + x]; if (v < 0) continue; if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo > 9 * FINE) r.push(j * w + i); } return r; }
/** Puts the mean of the four in. `px` holds four numbers for each; those inside walls do not count. */
export function soften(out: Uint16Array, at: number[], px: Uint16Array, from = 0, q3 = false) { at.forEach((k, i) => { let n = 0, r = 0, g = 0, b = 0; for (let q = from + i * 16; q < from + i * 16 + 16; q += 4) if (px[q + 3]) { n++; r += px[q]; g += px[q + 1]; b += px[q + 2]; } if (!n) return; const f = (v: number) => q3 ? Math.floor(v / n / FINE + 0.5) * FINE : v / n; out[k * 4] = f(r); out[k * 4 + 1] = f(g); out[k * 4 + 2] = f(b); }); }
/** Corners of a model that stick in a wall take the light of the free corners of their triangles. `free` has one entry for each corner, `c` three; `ambient` is what those in the wall got themselves. */
export function fillModel(idx: ArrayLike<number>, free: Uint8Array, c: Float32Array, ambient: V3) {
  if (!free.includes(0)) return; const own = c.slice(); for (let i = 0; i < free.length; i++) if (!free[i]) for (let q = 0; q < 3; q++) c[i * 3 + q] = own[i * 3 + q] = ambient[q];
  /* EA goes through the triangles in an order of its own, which nearly always begins with corners that are really free. */
  const was = free.slice(); for (const first of [true, false]) for (let t = 0; t + 2 < idx.length; t += 3) { const v = [idx[t], idx[t + 1], idx[t + 2]], ok = v.filter(i => first ? was[i] : free[i]); if (!ok.length || v.every(i => free[i])) continue; for (const i of v) if (!free[i]) { for (let q = 0; q < 3; q++) c[i * 3 + q] = ok.reduce((s, k) => s + (first ? own : c)[k * 3 + q], 0) / ok.length; free[i] = 1; } }
}
/** Corners of curves and terrain inside a wall take the mean of their visible neighbours; without any they stay black. */
export function fillLoose(idx: ArrayLike<number>, pos: ArrayLike<number>, free: Uint8Array, c: Float32Array) {
  if (!free.includes(0)) return; const id = new Map<string, number>(), at = Array.from(free, (_, i) => { const k = `${Math.round(pos[i * 3] * 8)},${Math.round(pos[i * 3 + 1] * 8)},${Math.round(pos[i * 3 + 2] * 8)}`; let v = id.get(k); if (v === undefined) id.set(k, v = i); return v; }), near = new Map<number, Set<number>>();
  for (let t = 0; t + 2 < idx.length; t += 3) for (let q = 0; q < 3; q++) { const v = at[idx[t + q]]; if (free[v]) continue; let s = near.get(v); if (!s) near.set(v, s = new Set()); s.add(at[idx[t + (q + 1) % 3]]); s.add(at[idx[t + (q + 2) % 3]]); }
  for (const [v, s] of near) { const l = [...s].filter(k => free[k]); for (let q = 0; q < 3; q++) c[v * 3 + q] = l.length ? l.reduce((a, k) => a + c[k * 3 + q], 0) / l.length : 0; } for (let i = 0; i < free.length; i++) if (!free[i] && at[i] !== i) for (let q = 0; q < 3; q++) c[i * 3 + q] = c[at[i] * 3 + q];
}
/** Lights loose points, for curves, terrain and models. Models take lamps, sun and sky twice and may reach 255. */
export function lightPoints(L: Lights, t: Blockers, pos: Float32Array, nrm: Float32Array, model: boolean, quality: 0 | 1 | 2, sky: boolean): Uint16Array { const out = new Uint16Array(pos.length / 3 * 4); let k = 0; loosePoints(pos, nrm, model, !!L.q3, x => { const c = lightSpot(L, t, x, quality, sky); if (c) { out.set(c, k); out[k + 3] = 255; } k += 4; }); return out; }
