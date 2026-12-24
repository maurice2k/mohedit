/**
 * Curved patches: making and reshaping them. A patch is a net of w x h control points, both odd. Every 3 x 3 of them make
 * one piece, whose middle points pull the surface towards them without lying on it.
 */
import { add, cross, dot, len, mad, mul, norm, sub, type Box, type V2, type V3 } from './vec.ts';
import { solid, texAxes, texel } from './geom.ts';
import { keyOf } from './corners.ts';
import { isTool, type Brush, type Group, type Obj, type Patch, type PatchPoint } from './map.ts';
import type { Doc, Tx } from './doc.ts';

/** MOHRadiant's limits. EA's largest curve is 15 x 15. */
export const LEAST = 3, MOST = 15;
export interface Net { w: number; h: number; pts: PatchPoint[] }
/** The two directions of a net: from column to column, or from row to row. A column is what shares the first number. */
export type Way = 'w' | 'h';
export const pointAt = (n: Net, i: number, j: number) => n.pts[i * n.h + j];
export const makeNet = (w: number, h: number, fn: (i: number, j: number) => PatchPoint | V3): Net => ({ w, h, pts: Array.from({ length: w * h }, (_, k) => { const q = fn(Math.floor(k / h), k % h); return Array.isArray(q) ? { p: q, uv: [0, 0] } : q; }) });
const EPS = 0.02, same = (a: V3, b: V3) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS && Math.abs(a[2] - b[2]) < EPS;
/** Points this close count as one. The odd numbers keep the borders between two spots away from eighths and the like. */
export const spot = (p: V3) => p.map(v => Math.round(v * 19.7 + 0.317) + 0).join();
const between = (a: PatchPoint, b: PatchPoint, t: number): PatchPoint => ({ p: a.p.map((v, i) => v + (b.p[i] - v) * t) as V3, uv: a.uv.map((v, i) => v + (b.uv[i] - v) * t) as V2 });
const half = (a: V3, b: V3): V3 => mul(add(a, b), 0.5);
/** Rows become columns. This alone also changes the side it faces. */
const swap = (n: Net): Net => makeNet(n.h, n.w, (i, j) => pointAt(n, j, i));
/** Does something to the columns, or by swapping twice to the rows. */
const by = (n: Net, way: Way, fn: (n: Net) => Net): Net => way === 'w' ? fn(n) : swap(fn(swap(n)));
const columns = (n: Net) => Array.from({ length: n.w }, (_, i) => n.pts.slice(i * n.h, i * n.h + n.h)), fromColumns = (c: PatchPoint[][]): Net => ({ w: c.length, h: c[0].length, pts: c.flat() });
export const sizeOk = (n: { w: number; h: number }) => [n.w, n.h].every(v => v >= LEAST && v <= MOST && v % 2 === 1);

/* ---- measuring ---- */
/** A point on the surface. U and V count pieces: 1.5 is the middle of the second one. */
export function surfaceAt(n: Net, U: number, V: number): V3 {
  const a = Math.min((n.w - 3) / 2, Math.floor(U)), b = Math.min((n.h - 3) / 2, Math.floor(V)), B = (t: number) => [(1 - t) * (1 - t), 2 * t * (1 - t), t * t], u = B(U - a), v = B(V - b), r: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const p = pointAt(n, a * 2 + i, b * 2 + j).p, k = u[i] * v[j]; r[0] += p[0] * k; r[1] += p[1] * k; r[2] += p[2] * k; } return r;
}
/** How far each column lies along the surface, on average. Between two pieces that is exact; inside one, the value makes a picture run evenly. */
export function lengths(n: Net, way: Way): number[] {
  const m = way === 'w' ? n : swap(n), r = [0], S = 8, at: number[] = Array.from({ length: m.h }, (_, j) => j / 2);
  for (let s = 0; s < (m.w - 1) / 2; s++) { let mid = 0, all = 0; for (const v of at) { let q = surfaceAt(m, s, v); for (let k = 1; k <= S; k++) { const p = surfaceAt(m, s + k / S, v), l = len(sub(p, q)); all += l; if (k <= S / 2) mid += l; q = p; } } mid /= at.length; all /= at.length; const a = r[s * 2]; r.push(a + Math.max(0, Math.min(all, 2 * mid - all / 2)), a + all); } return r;
}
/** The direction each little square of the net faces, with its middle. Squares without area are left out. `old`: also where the surface has some, as this was once. */
export function cells(n: Net, old = false): { n: V3; c: V3; i: number; j: number }[] {
  const r: { n: V3; c: V3; i: number; j: number }[] = []; for (let i = 0; i < n.w - 1; i++) for (let j = 0; j < n.h - 1; j++) { const a = pointAt(n, i, j).p, b = pointAt(n, i + 1, j).p, c = pointAt(n, i + 1, j + 1).p, d = pointAt(n, i, j + 1).p, x = cross(sub(c, a), sub(d, b)); if (len(x) > 0.01) r.push({ n: norm(x), c: mul(add(add(a, b), add(c, d)), 0.25), i, j }); }
  /* Beside a quarter with 3 points all of them lie on two lines, yet the surface between them is there: it bulges less than they do. */ if (!old && r.length < (n.w - 1) * (n.h - 1)) for (let a = 0; a < n.w - 2; a += 2) for (let b = 0; b < n.h - 2; b += 2) { if (r.some(x => x.i >> 1 === a / 2 && x.j >> 1 === b / 2)) continue; const P = (x: number, y: number) => surfaceAt(n, (a + x) / 2, (b + y) / 2); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const [p, q, s, t] = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], x = cross(sub(s, p), sub(t, q)); if (len(x) > 0.01) r.push({ n: norm(x), c: mul(add(add(p, q), add(s, t)), 0.25), i: a + i, j: b + j }); } }
  return r;
}
/** Points it the other way. The picture stays readable. */
export function insideOut(n: Net): Net { const s = n.pts.map(q => q.uv[0]), k = Math.min(...s) + Math.max(...s); return makeNet(n.w, n.h, (i, j) => { const q = pointAt(n, n.w - 1 - i, j); return { p: q.p, uv: [k - q.uv[0], q.uv[1]] }; }); }
/** Rows become columns; it looks and faces as before. */
export const turnNet = (n: Net): Net => makeNet(n.h, n.w, (i, j) => pointAt(n, j, n.h - 1 - i));
/** Makes a net face away from a point, or towards it. */
function facing(n: Net, c: V3, away: boolean): Net { const k = cells(n).reduce((s, x) => s + dot(x.n, sub(x.c, c)), 0); return (k > 0) === away ? n : insideOut(n); }
export const towards = (n: Net, d: V3): Net => cells(n).reduce((s, x) => s + dot(x.n, d), 0) >= 0 ? n : insideOut(n);

/* ---- more and fewer points ---- */
/** Divides one piece in two at t. The surface stays exactly the same. */
function split(n: Net, s: number, t = 0.5): Net { const c = columns(n), [a, b, d] = [c[s * 2], c[s * 2 + 1], c[s * 2 + 2]], x = a.map((q, j) => between(q, b[j], t)), y = b.map((q, j) => between(q, d[j], t)), m = x.map((q, j) => between(q, y[j], t)); c.splice(s * 2 + 1, 1, x, m, y); return fromColumns(c); }
/** Adds two columns or rows next to number `k`, or in the longest piece. Null if that would be too many. */
export function addLines(n: Net, way: Way, k?: number): Net | null {
  if (n[way] + 2 > MOST) return null; const l = lengths(n, way), pieces = (n[way] - 1) / 2; let s = 0; if (k !== undefined) s = Math.max(0, Math.min(pieces - 1, Math.floor(k / 2))); else for (let i = 1; i < pieces; i++) if (l[i * 2 + 2] - l[i * 2] > l[s * 2 + 2] - l[s * 2] + 0.01) s = i; return by(n, way, m => split(m, s));
}
/** Joins two pieces into one, so two columns or rows go. What addLines() made comes back exactly; anything else changes as little as it can. */
export function removeLines(n: Net, way: Way, k?: number): Net | null {
  if (n[way] - 2 < LEAST) return null;
  return by(n, way, m => {
    const c = columns(m), join = (q: number) => { const [a, x, , y, b] = c.slice(q - 2, q + 3), sum = (u: PatchPoint[], v: PatchPoint[]) => u.reduce((s, p, j) => s + len(sub(p.p, v[j].p)), 0), l = sum(x, c[q]), r = sum(c[q], y), t = l + r > 0.01 ? Math.max(0.1, Math.min(0.9, l / (l + r))) : 0.5; return x.map((p, j) => between(between(a[j], p, 1 / t), between(b[j], y[j], 1 / (1 - t)), 0.5)); };
    let q = 2; if (k !== undefined) q = Math.max(2, Math.min(m.w - 3, k % 2 ? (k + 1 > m.w - 3 ? k - 1 : k + 1) : k)); else { let best = Infinity; for (let i = 2; i < m.w - 2; i += 2) { const mid = join(i), a = c[i - 2], b = c[i + 2], off = c[i].reduce((s, p, j) => s + len(sub(p.p, mul(add(add(a[j].p, b[j].p), mul(mid[j].p, 2)), 0.25))), 0); if (off < best - 0.01) { best = off; q = i; } } }
    c.splice(q - 1, 3, join(q)); return fromColumns(c);
  });
}

/** A net without the columns and rows that only divide it, as addLines() makes them, and a way to divide another one just so. */
export function plain(n: Net): { n: Net; redo: (m: Net) => Net } {
  const steps: { way: Way; s: number; t: number }[] = [], E = 0.03, far = (a: PatchPoint, b: PatchPoint) => len(sub(a.p, b.p));
  for (const way of ['w', 'h'] as Way[]) if (n[way] > LEAST) n = by(n, way, m => { const c = columns(m); for (let q = 2; q < c.length - 2;) { const [a, x, o, y, b] = c.slice(q - 2, q + 3), sum = (u: PatchPoint[], v: PatchPoint[]) => u.reduce((s, p, j) => s + far(p, v[j]), 0), l = sum(x, o), t = l / (l + sum(o, y)); if (!(t > 0.02 && t < 0.98)) { q += 2; continue; } const u = x.map((p, j) => between(a[j], p, 1 / t)), v = y.map((p, j) => between(b[j], p, 1 / (1 - t))); if (x.some((p, j) => far(between(p, y[j], t), o[j]) > E || far(u[j], v[j]) > E * 2)) { q += 2; continue; } steps.push({ way, s: (q - 2) / 2, t }); c.splice(q - 1, 3, t < 0.5 ? v : u); } return fromColumns(c); });
  return { n, redo: m => steps.reduceRight((x, { way, s, t }) => by(x, way, y => split(y, s, t)), m) };
}

/* ---- edges ---- */
interface Edge { /** Numbers of the points along it, and of those one step further in. */ on: number[]; next: number[]; /** The direction that leads away from it, and whether it is the far end. */ way: Way; far: boolean }
export const edges = (n: Net): Edge[] => (['w', 'h'] as Way[]).flatMap(way => [false, true].map(far => { const run = way === 'w' ? n.h : n.w, at = (k: number, m: number) => way === 'w' ? k * n.h + m : m * n.h + k, l = far ? n[way] - 1 : 0; return { way, far, on: Array.from({ length: run }, (_, m) => at(l, m)), next: Array.from({ length: run }, (_, m) => at(far ? l - 1 : 1, m)) }; }));
/** The first point further in from an edge that lies somewhere else. EA's nets may begin with the same row twice. */
export function inwards(n: Net, e: Edge, i: number): V3 { const a = e.on[i], step = e.next[i] - a; for (let k = 1; k < n[e.way]; k++) { const p = n.pts[a + step * k].p; if (!same(p, n.pts[a].p)) return p; } return n.pts[e.next[i]].p; }
export const line = (n: Net, e: Edge) => e.on.map(i => n.pts[i].p);
/** 1: the same points, -1: the same in reverse, 0: something else. */
export const meet = (a: V3[], b: V3[]): 0 | 1 | -1 => a.length !== b.length ? 0 : a.every((p, i) => same(p, b[i])) ? 1 : a.every((p, i) => same(p, b[b.length - 1 - i])) ? -1 : 0;
export const isPoint = (l: V3[]) => l.every(p => same(p, l[0])), closed = (l: V3[]) => same(l[0], l[l.length - 1]);
export function straight(l: V3[]) { const d = sub(l[l.length - 1], l[0]), k = len(d); return k > EPS && l.every(p => len(cross(sub(p, l[0]), d)) / k < 0.05); }
/** The edges where a set of curves ends: not collapsed, and not joined to another curve of the set. An edge may be joined only in part, so it is looked at piece by piece. */
export function openEdges(list: Net[]): { k: number; n: Net; e: Edge; l: V3[] }[] {
  const all = list.flatMap((n, k) => edges(n).map(e => ({ k, n, e, l: line(n, e) }))).filter(x => !isPoint(x.l)), key = (l: V3[]) => { const s = l.map(spot); return s[0] < s[2] ? s.join(' ') : s.reverse().join(' '); }, count = new Map<string, number>(), pieces = all.map(x => Array.from({ length: (x.l.length - 1) / 2 }, (_, i) => key(x.l.slice(i * 2, i * 2 + 3)))); for (const p of pieces.flat()) count.set(p, (count.get(p) || 0) + 1);
  return all.flatMap((x, i) => { const out = [], open = pieces[i].map(p => count.get(p) === 1); for (let a = 0; a < open.length; a++) { if (!open[a]) continue; let b = a; while (open[b + 1]) b++; const cut = <T>(l: T[]) => l.slice(a * 2, b * 2 + 3); if (!isPoint(cut(x.l))) out.push({ k: x.k, n: x.n, e: { ...x.e, on: cut(x.e.on), next: cut(x.e.next) }, l: cut(x.l) }); a = b; } return out; });
}

/* ---- pictures ---- */
/** The four ways to lay a picture without mirroring it: which direction is up in it. */
const LAY: [number, number, boolean][] = [[1, -1, false], [-1, 1, false], [1, 1, true], [-1, -1, true]];
/** Up in the picture is up in the world where that can be told, and north on flat ground. Round a lying pipe it runs along the pipe, as bricks in a vault do. */
function upright(n: Net): number {
  const c = cells(n), flat = c.length > 0 && c.every(x => Math.abs(x.n[2]) > 0.95), sum = (m: Net) => { let d: V3 = [0, 0, 0], l = 0; for (let j = 0; j < m.h; j++) for (let i = 1; i < m.w; i++) { const e = sub(pointAt(m, i, j).p, pointAt(m, i - 1, j).p); d = add(d, e); l += len(e); } return mul(d, 1 / (l || 1)); };
  const I = sum(n), J = sum(swap(n)), a = I[flat ? 1 : 2], b = J[flat ? 1 : 2]; if (Math.max(Math.abs(a), Math.abs(b)) < 0.3) return len(J) > len(I) + 0.01 ? 2 : 0; return Math.abs(b) >= Math.abs(a) - 0.01 ? b > 0 ? 0 : 1 : a > 0 ? 3 : 2;
}
/** Lays the picture along the true length of the surface. `one` is how many units one picture covers, across and down. */
export function natural(n: Net, one: V2, lay = upright(n)): Net { const a = lengths(n, 'w'), b = lengths(n, 'h'), [x, y, turned] = LAY[lay], run = (l: number[], k: number, s: number) => (s > 0 ? l[k] : l[l.length - 1] - l[k]); return makeNet(n.w, n.h, (i, j) => ({ p: pointAt(n, i, j).p, uv: turned ? [run(b, j, x) / one[0], run(a, i, y) / one[1]] : [run(a, i, x) / one[0], run(b, j, y) / one[1]] })); }
const texRange = (l: Net[]) => { const s = l.flatMap(n => n.pts.map(q => q.uv[0])), t = l.flatMap(n => n.pts.map(q => q.uv[1])); return [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)]; };
export const mapTex = (n: Net, fn: (uv: V2) => V2): Net => ({ ...n, pts: n.pts.map(q => ({ p: q.p, uv: fn(q.uv) })) });
/** Goes on from an edge whose picture is known: `slope` is how much the picture moves per unit away from it. */
function runOn(n: Net, e: Edge, uv: V2[], slope: V2): Net { const l = lengths(n, e.way), end = l[l.length - 1]; return makeNet(n.w, n.h, (i, j) => { const [k, m] = e.way === 'w' ? [i, j] : [j, i], d = e.far ? end - l[k] : l[k]; return { p: pointAt(n, i, j).p, uv: [uv[m][0] + slope[0] * d, uv[m][1] + slope[1] * d] }; }); }
/** Lets the picture of `b` run on from `a`, if they share a whole edge. `k` is the size of one picture of a against b's. */
export function follow(a: Net, b: Net, k: V2 = [1, 1]): Net | null {
  for (const x of edges(a)) { const l = line(a, x); if (isPoint(l)) continue; for (const y of edges(b)) { const m = meet(line(b, y), l); if (!m) continue;
    let d: V2 = [0, 0], c = 0; x.on.forEach((q, i) => { const p = a.pts[q], r = a.pts[x.next[i]], u = len(sub(p.p, r.p)); if (u > EPS) { d = [d[0] + p.uv[0] - r.uv[0], d[1] + p.uv[1] - r.uv[1]]; c += u; } }); if (!c) continue; const uv = x.on.map(q => [a.pts[q].uv[0] * k[0], a.pts[q].uv[1] * k[1]] as V2); if (m < 0) uv.reverse(); return runOn(b, y, uv, [d[0] / c * k[0], d[1] / c * k[1]]); } }
  return null;
}
/** Lets the picture run on from a flat side that one edge of the curve lies on. */
export function followFace(o: Brush, n: Net, size: V2): Net | null {
  const S = solid(o); for (const e of edges(n)) { const l = line(n, e); if (isPoint(l)) continue; for (const p of S.polys) { const f = o.faces[p.face], d0 = dot(p.n, p.v[0]); if (isTool(f.tex) || /^common\/caulk$/i.test(f.tex) || !l.every(q => Math.abs(dot(q, p.n) - d0) < 0.1 && S.planes.every((x, i) => i === p.face || dot(x.n, q) <= x.d + 0.1))) continue;
    /* It goes on away from the middle of the side, square to the edge. */ const run = sub(l[l.length - 1], l[0]); if (len(run) < 1) continue; const mid = mul(p.v.reduce<V3>((s, v) => add(s, v), [0, 0, 0]), 1 / p.v.length); let out = norm(cross(run, p.n)); if (dot(out, sub(l[0], mid)) < 0) out = mul(out, -1); const at = texel(f, p.n), [W, H] = size, go = at(add(l[0], out)), was = at(l[0]); return runOn(n, e, l.map(q => { const t = at(q); return [t[0] / W, t[1] / H]; }), [(go[0] - was[0]) / W, (go[1] - was[1]) / H]); } }
  return null;
}
/** Goes from curve to curve along shared edges. The first of each cluster keeps its picture, or gets one by `first`. Gives the clusters by number. */
function spread(list: Net[], ones: V2[], first: (n: Net, i: number) => Net): number[][] { const left = new Set(list.keys()), out: number[][] = []; for (const i of list.keys()) { if (!left.delete(i)) continue; list[i] = first(list[i], i); const c = [i]; for (const a of c) for (const b of [...left]) { const n = follow(list[a], list[b], [ones[a][0] / ones[b][0], ones[a][1] / ones[b][1]]); if (n) { list[b] = n; left.delete(b); c.push(b); } } out.push(c); } return out; }
/** Normal size and place. Curves that join run on from each other. */
export function resetTex(list: Net[], ones: V2[]): Net[] { const l = [...list]; spread(l, ones, (n, i) => natural(n, ones[i])); return l; }
/** The picture `rx` by `ry` times over each curve, or over all that join together. */
export function fitTex(list: Net[], single: boolean, rx: number, ry: number): Net[] {
  const l = [...list], ones = list.map((): V2 => [64, 64]), c = single ? l.map((_, i) => [i]) : null, sets = c || spread(l, ones, n => natural(n, [64, 64])); if (c) l.forEach((n, i) => { l[i] = natural(n, [64, 64]); });
  for (const s of sets) { const [a, b, x, y] = texRange(s.map(i => l[i])); for (const i of s) l[i] = mapTex(l[i], ([u, v]) => [(u - a) / (b - a || 1) * rx, (v - x) / (y - x || 1) * ry]); } return l;
}
/** The same size as on the first one, running on where curves join. */
export function lineUpTex(list: Net[], ones: V2[]): Net[] { const l = [...list], k = look(list[0], [ones[0][0] * 2, ones[0][1] * 2]).scale.map(v => Math.abs(v) * 2 || 1); spread(l, ones, (n, i) => i ? natural(n, [ones[i][0] * k[0], ones[i][1] * k[1]]) : n); return l; }
/** A picture seen flat from the front, at normal size, as on a brush. */
export function flatTex(n: Net, one: V2): Net { const c = cells(n), d = c.length ? norm(c.reduce<V3>((s, x) => add(s, x.n), [0, 0, 0])) : [0, 0, 1] as V3, [S, T] = texAxes(d); return { ...n, pts: n.pts.map(q => ({ p: q.p, uv: [dot(q.p, S) / one[0], dot(q.p, T) / one[1]] })) }; }
/** Where the picture of a curve is, in texels, how many units one texel covers, and how it is turned. The numbers of a brush's side, as far as a curve has them. */
export interface TexLook { shift: V2; scale: V2; rot: number }
function slopes(n: Net, size: V2): [V2, V2] { const a = lengths(n, 'w'), b = lengths(n, 'h'), W = a[a.length - 1] || 1, H = b[b.length - 1] || 1, d = (fn: (k: number) => [PatchPoint, PatchPoint], m: number, l: number): V2 => { let x = 0, y = 0; for (let k = 0; k < m; k++) { const [p, q] = fn(k); x += q.uv[0] - p.uv[0]; y += q.uv[1] - p.uv[1]; } return [x / m / l * size[0], y / m / l * size[1]]; }; return [d(j => [pointAt(n, 0, j), pointAt(n, n.w - 1, j)], n.h, W), d(i => [pointAt(n, i, 0), pointAt(n, i, n.h - 1)], n.w, H)]; }
export function look(n: Net, size: V2): TexLook { const [i, j] = slopes(n, size), a = Math.hypot(i[0], j[0]), b = Math.hypot(i[1], j[1]), r = (v: number, k = 1000) => Math.round(v * k) / k || 0, rot = r((Math.atan2(j[0], i[0]) * 180 / Math.PI + 360) % 360, 10) % 360; return { shift: [r(n.pts[0].uv[0] * size[0], 100), r(n.pts[0].uv[1] * size[1], 100)], scale: [r(a > 1e-6 ? 1 / a : 0), r(b > 1e-6 ? 1 / b : 0)], rot }; }
/** Changes some of these numbers. Size and turning go around the middle of the picture. */
export function setLook(n: Net, size: V2, to: Partial<TexLook>): Net {
  const now = look(n, size), [a, b, c, d] = texRange([n]), m: V2 = [(a + b) / 2, (c + d) / 2]; let r = n;
  if (to.scale) { const k = to.scale.map((v, i) => v && now.scale[i] ? now.scale[i] / v : 1); r = mapTex(r, ([u, v]) => [m[0] + (u - m[0]) * k[0], m[1] + (v - m[1]) * k[1]]); }
  if (to.rot !== undefined) { const w = (to.rot - now.rot) * Math.PI / 180, C = Math.cos(w), S = Math.sin(w), q = size[0] / size[1]; r = mapTex(r, ([u, v]) => { const x = (u - m[0]) * q, y = v - m[1]; return [m[0] + (x * C - y * S) / q, m[1] + y * C + x * S]; }); }
  if (to.shift) { const d = to.shift.map((v, i) => v / size[i] - r.pts[0].uv[i]); r = mapTex(r, ([u, v]) => [u + d[0], v + d[1]]); } return r;
}

/* ---- shapes ---- */
export type CurveShape = 'sheet' | 'pipe' | 'half' | 'quarter' | 'endcap' | 'arch' | 'cone' | 'sphere';
export const CURVES: [CurveShape, string][] = [['sheet', 'Flat sheet'], ['pipe', 'Pipe'], ['half', 'Half pipe'], ['quarter', 'Quarter bend'], ['endcap', 'Wall end'], ['arch', 'Round arch'], ['cone', 'Cone'], ['sphere', 'Sphere']];
export interface CurveOptions { /** Pieces for a quarter of a circle: 1 is how EA mostly builds them and bulges by 6%, 2 is round to 0.3%. */ round?: 1 | 2; /** Which way it runs. Default: what is usual for the shape. */ axis?: 0 | 1 | 2; /** Quarter turns. */ turn?: number; /** To be seen from inside. */ inside?: boolean; /** Closed ends; for an arch the flat corners beside it. */ caps?: boolean; /** Points of a flat sheet. */ cols?: number; rows?: number; /** A sheet that stands. */ stand?: boolean }
/** Control points of a part of the unit circle, from quarter `q` over `n` quarters. */
function arc(q: number, n: number, per: number): V2[] { const step = Math.PI / 2 / per, k = 1 / Math.cos(step / 2), tidy = (v: number) => Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) + 0 : v; return Array.from({ length: n * per * 2 + 1 }, (_, i) => { const a = q * Math.PI / 2 + i * step / 2, r = i % 2 ? k : 1; return [tidy(Math.cos(a) * r), tidy(Math.sin(a) * r)] as V2; }); }
/** How a shape runs if nobody says so. */
export function axisFor(kind: CurveShape, b: Box): 0 | 1 | 2 { const long = b.max[0] - b.min[0] >= b.max[1] - b.min[1]; return kind === 'half' ? long ? 0 : 1 : kind === 'arch' ? long ? 1 : 0 : 2; }
/** Curves that fill a box. Empty if the box is too flat for the shape. */
export function curveShape(kind: CurveShape, box: Box, o: CurveOptions = {}): { nets: Net[]; caps: Net[] } {
  const size = sub(box.max, box.min), c = half(box.min, box.max), per = o.round ?? 2, k = o.axis ?? axisFor(kind, box), u = (k + 1) % 3, v = (k + 2) % 3, turn = ((o.turn || 0) % 4 + 4) % 4, /* 0 is open below, for whatever lies. */ q = k === 1 ? turn + 3 : turn, none = { nets: [], caps: [] }, P = (a: number, b: number, d: number): V3 => { const p: V3 = [0, 0, 0]; p[u] = a; p[v] = b; p[k] = d; return p; };
  if (kind === 'sheet') {
    const odd = (n = 3) => Math.max(LEAST, Math.min(MOST, Math.round((n - 1) / 2) * 2 + 1)), w = odd(o.cols), h = odd(o.rows), X = size[0] >= size[1], f = (i: number, n: number, a: number) => box.min[a] + size[a] * i / (n - 1); if (o.stand ? Math.max(size[0], size[1]) < 1 || size[2] < 1 : size[0] < 1 || size[1] < 1) return none;
    const n = o.stand ? makeNet(w, h, (i, j) => X ? [f(i, w, 0), c[1], f(j, h, 2)] : [c[0], f(i, w, 1), f(j, h, 2)]) : makeNet(w, h, (i, j) => [f(i, w, 0), f(j, h, 1), box.max[2]]); return { nets: [!!o.inside !== turn > 1 ? insideOut(n) : n], caps: [] };
  }
  if (size.some(s => s < 1)) return none;
  /* What part of the circle there is, laid into the box. */
  const ring = (q: number, n: number): V2[] => { const l = arc(q, n, per), on = l.filter((_, i) => !(i % 2)), R = [0, 1].map(d => { const x = on.map(p => p[d]); return [Math.min(...x), Math.max(...x)]; }); return l.map(p => [u, v].map((a, d) => box.min[a] + (p[d] - R[d][0]) / (R[d][1] - R[d][0]) * size[a]) as V2); };
  const drawn = (l: V2[], from = box.min[k], to = box.max[k]) => makeNet(l.length, 3, (i, j) => P(l[i][0], l[i][1], from + (to - from) * j / 2)), round = (): V2[][] => { const w = arc(0, 4, per).map((p): V2 => [c[u] + p[0] * size[u] / 2, c[v] + p[1] * size[v] / 2]); return per === 1 ? [w] : [w.slice(0, 9), w.slice(8)]; };
  let nets: Net[];
  if (kind === 'pipe') nets = round().map(l => drawn(l));
  else if (kind === 'half' || kind === 'endcap') nets = [drawn(ring(q, 2))];
  else if (kind === 'quarter') nets = [drawn(ring(q, 1))];
  else if (kind === 'cone') nets = round().map(l => makeNet(l.length, 3, (i, j) => { const t = 1 - j / 2; return P(c[u] + (l[i][0] - c[u]) * t, c[v] + (l[i][1] - c[v]) * t, box.min[k] + size[k] * j / 2); }));
  else if (kind === 'sphere') { const m = arc(-1, 2, per); nets = round().map(l => makeNet(l.length, m.length, (i, j) => P(c[u] + (l[i][0] - c[u]) * m[j][0], c[v] + (l[i][1] - c[v]) * m[j][0], c[k] + m[j][1] * size[k] / 2))); }
  else {
    /* An arch stands across the way through it, which is the axis: half a circle, on straight sides where it is high enough. */
    if (k === 2) return none; const a = k === 0 ? 1 : 0, r = Math.min(size[a] / 2, size[2]), z = box.max[2] - r, l = arc(0, 2, per).map((p): V2 => [c[a] + p[0] * size[a] / 2, z + p[1] * r]), A = (p: V2, d: number): V3 => { const q: V3 = [0, 0, p[1]]; q[a] = p[0]; q[k] = d; return q; }, foot = z - box.min[2] > 1, all = foot ? [[l[0][0], box.min[2]] as V2, [l[0][0], (box.min[2] + z) / 2] as V2, ...l, [l[l.length - 1][0], (box.min[2] + z) / 2] as V2, [l[l.length - 1][0], box.min[2]] as V2] : l;
    const n = facing(makeNet(all.length, 3, (i, j) => A(all[i], box.min[k] + size[k] * j / 2)), [c[0], c[1], z], !!o.inside), m = (l.length - 1) / 2, caps: Net[] = []; if (o.caps) for (const d of [box.min[k], box.max[k]]) for (const s of [0, m]) { const p = l.slice(s, s + m + 1), top = A([s ? box.min[a] : box.max[a], box.max[2]], d), out: V3 = [0, 0, 0]; out[k] = Math.sign(d - c[k]); caps.push(towards(makeNet(p.length, 3, (i, j) => { const q = A(p[i], d); return j === 0 ? q : j === 1 ? half(q, top) : top; }), out)); } return { nets: [n], caps };
  }
  /* The middle of a half or a quarter lies on its open side. */
  const hub = kind === 'half' || kind === 'endcap' || kind === 'quarter' ? (() => { const l = nets[0], a = pointAt(l, 0, 1).p, b = pointAt(l, l.w - 1, 1).p; return kind === 'quarter' ? half(half(a, b), sub(add(a, b), pointAt(l, (l.w - 1) / 2, 1).p)) : half(a, b); })() : c;
  nets = nets.map(n => facing(n, hub, !o.inside)); return { nets, caps: o.caps && kind !== 'sphere' ? capNets(nets) : [] };
}
/** Pictures for a new shape, at normal size. On something closed the size gives way a little, so that no seam shows. */
export function dressed(kind: CurveShape, s: { nets: Net[]; caps: Net[] }, one: V2): Net[] {
  let l = resetTex(s.nets, s.nets.map(() => one)); if (l.length && (kind === 'pipe' || kind === 'cone' || kind === 'sphere')) { const r = texRange(l), a = pointAt(l[0], 0, 0).uv, b = pointAt(l[0], l[0].w - 1, 0).uv, k = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1, d = r[k * 2 + 1] - r[k * 2], f = Math.max(1, Math.round(d)) / (d || 1); l = l.map(n => mapTex(n, uv => uv.map((v, i) => i === k ? v * f : v) as V2)); } return [...l, ...s.caps.map(n => flatTex(n, one))];
}

/* ---- closing, thickening, bending ---- */
/** How an open end is closed: straight across, or to the inner or outer corner of each quarter. */
export type CapKind = 'auto' | 'straight' | 'inner' | 'outer';
const turnOf = (a: V3, b: V3, c: V3) => { const x = sub(b, a), y = sub(c, b); return len(x) < EPS || len(y) < EPS ? 0 : Math.atan2(len(cross(x, y)), dot(x, y)) * 180 / Math.PI; };
/** Where two lines come closest, or null if they run side by side. */
export function crossing(p: V3, d: V3, q: V3, e: V3): V3 | null { const n = cross(d, e), l = dot(n, n); if (l < 1e-6 * dot(d, d) * dot(e, e) || !l) return null; const w = sub(q, p), s = dot(cross(w, e), n) / l, t = dot(cross(w, d), n) / l; return half(mad(p, d, s), mad(q, e, t)); }
function capsOn(l: V3[], kind: CapKind): Net[] {
  const n = l.length; let all = 0; for (let i = 0; i + 2 < n; i += 2) { all += turnOf(l[i], l[i + 1], l[i + 2]); if (i + 3 < n) all += turnOf(l[i + 1], l[i + 2], l[i + 3]); } const how = kind === 'auto' ? all >= 135 || closed(l) ? 'straight' : 'inner' : kind;
  if (how === 'straight') { const m = (n - 1) / 2; if (m % 2 === 0) return [makeNet(m + 1, 3, (i, j) => j === 0 ? l[i] : j === 2 ? l[n - 1 - i] : half(l[i], l[n - 1 - i]))]; const c = mul(l.slice(1).reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / (n - 1)), far = (i: number) => closed(l) ? c : mad(l[0], sub(l[n - 1], l[0]), i / (n - 1)); return [makeNet(n, 3, (i, j) => j === 0 ? l[i] : j === 2 ? far(i) : half(l[i], far(i)))]; }
  const out: Net[] = []; let from = -1, sum = 0; const done = (to: number) => { if (from >= 0 && to > from) { const x = crossing(l[from], sub(l[from + 1], l[from]), l[to], sub(l[to], l[to - 1])); if (x) { const p = l.slice(from, to + 1), top = how === 'outer' ? x : sub(add(p[0], p[p.length - 1]), x); out.push(makeNet(p.length, 3, (i, j) => j === 0 ? p[i] : j === 2 ? top : half(p[i], top))); } } from = -1; sum = 0; };
  for (let i = 0; i + 2 < n; i += 2) { const t = turnOf(l[i], l[i + 1], l[i + 2]); if (t < 0.5) { done(i); continue; } if (from < 0) from = i; sum += t; if (sum > 89) done(i + 2); } done(n - 1); return out;
}
/** Flat pieces that close the rounded open ends. They face away from the body, or into it if it is seen from inside. */
export function capNets(list: Net[], kind: CapKind = 'auto'): Net[] {
  /* Neighbours may only be divided differently. */ const open = openEdges(list).filter(x => !straight(x.l)); if (!open.length || !openEdges(list.map(n => plain(n).n)).some(x => !straight(x.l))) return [];
  return open.flatMap(({ n, e, l }) => {
    const m = mul(l.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / l.length), out = e.on.reduce<V3>((s, q, i) => add(s, sub(n.pts[q].p, inwards(n, e, i))), [0, 0, 0]); let k = 0; for (const c of cells(n)) { const at = e.way === 'w' ? c.i : c.j; if (at === (e.far ? n[e.way] - 2 : 0)) k += dot(c.n, sub(c.c, m)); } return capsOn(l, kind).map(c => towards(c, k > 0 === (kind !== 'outer') ? out : mul(out, -1)));
  });
}
/** The shift that brings a point `d` in front of all these sides at once. Sides that nearly agree do not push it far away. */
function miter(ns: V3[], d: number): V3 {
  const u: V3[] = []; for (const n of ns) if (!u.some(x => dot(x, n) > 0.9999)) u.push(n); if (!u.length) return [0, 0, 0]; const M = [0, 1, 2].map(i => [0, 1, 2].map(j => u.reduce((s, n) => s + n[i] * n[j], 0))), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  /* Main directions of the sides, by Jacobi's turns. */
  for (let r = 0; r < 12; r++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) { if (Math.abs(M[p][q]) < 1e-12) continue; const t = 0.5 * Math.atan2(2 * M[p][q], M[p][p] - M[q][q]), c = Math.cos(t), s = Math.sin(t); for (let i = 0; i < 3; i++) { const a = M[i][p], b = M[i][q]; M[i][p] = c * a + s * b; M[i][q] = c * b - s * a; } for (let i = 0; i < 3; i++) { const a = M[p][i], b = M[q][i]; M[p][i] = c * a + s * b; M[q][i] = c * b - s * a; } for (let i = 0; i < 3; i++) { const a = V[i][p], b = V[i][q]; V[i][p] = c * a + s * b; V[i][q] = c * b - s * a; } }
  const b = u.reduce<V3>((s, n) => add(s, mul(n, d)), [0, 0, 0]), top = Math.max(M[0][0], M[1][1], M[2][2]); let r: V3 = [0, 0, 0]; for (let k = 0; k < 3; k++) if (M[k][k] > top * 0.01) { const v: V3 = [V[0][k], V[1][k], V[2][k]]; r = mad(r, v, dot(v, b) / M[k][k]); } const l = len(r), far = Math.abs(d) * 4; return l > far ? mul(r, far / l) : r;
}
/** The same curves `d` further out, behind them if below 0. Where they join, they still do. */
export function offsetNets(list: Net[], d: number, old = false): Net[] {
  const at = new Map<string, V3[]>(), put = (p: V3, n: V3) => { const k = spot(p), l = at.get(k); if (l) l.push(n); else at.set(k, [n]); }; for (const n of list) for (const c of cells(n, old)) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(pointAt(n, c.i + i, c.j + j).p, c.n);
  const by = new Map<string, V3>(); return list.map(n => ({ ...n, pts: n.pts.map(q => { const k = spot(q.p); let m = by.get(k); if (!m) by.set(k, m = miter(at.get(k) || [], d)); return { p: add(q.p, m), uv: q.uv }; }) }));
}
/** Gives curves a back `d` behind them and strips along their open edges. `old`: as it was made before corners beside a round edge were looked at. */
export function thickNets(list: Net[], d: number, ones?: V2[], old = false): { back: Net[]; rims: { n: Net; k: number }[] } { const back = offsetNets(list, -d, old); return { back: back.map(insideOut), rims: rimNets(list, back, ones) }; }
/** Strips from the open edges of curves to those of others with the same points. Without `ones` they get no picture, which is much faster. */
export function rimNets(list: Net[], back: Net[], ones?: V2[]): { n: Net; k: number }[] {
  return openEdges(list).map(({ k, n, e }) => { const out = e.on.reduce<V3>((s, q, i) => add(s, sub(n.pts[q].p, inwards(n, e, i))), [0, 0, 0]); let r = makeNet(e.on.length, 3, (i, j) => { const a = n.pts[e.on[i]].p, b = back[k].pts[e.on[i]].p; return j === 0 ? a : j === 2 ? b : half(a, b); }), s = 0; /* Each spot has its own way out: a ring looks to all sides. */ for (const c of cells(r)) s += dot(c.n, sub(n.pts[e.on[c.i]].p, inwards(n, e, c.i))); if (Math.abs(s) < 1e-6) s = cells(r).reduce((q, c) => q + dot(c.n, out), 0); if (s < 0) r = insideOut(r); return { n: ones ? natural(r, ones[k]) : r, k }; });
}
/** The direction a pipe runs: from one rounded end to the other, else its longest side. */
export function runOf(list: Net[]): V3 { list = list.map(n => plain(n).n); const ends = openEdges(list).filter(x => !straight(x.l)); for (const x of ends) { const o = edges(x.n).find(e => e.way === x.e.way && e.far !== x.e.far)!, from = edges(x.n).find(e => e.way === x.e.way && e.far === x.e.far)!.on.indexOf(x.e.on[0]), l = line(x.n, o).slice(from, from + x.l.length), d = l.map((p, i) => sub(p, x.l[i])), s = d.reduce<V3>((a, b) => add(a, b), [0, 0, 0]); if (len(s) > 1 && d.every(v => len(v) > EPS && dot(norm(v), norm(s)) > 0.99)) { const r = norm(s).map(v => Math.abs(v) < 1e-6 ? 0 : v) as V3, a = r.map(Math.abs); return r[a.indexOf(Math.max(...a))] < 0 ? mul(r, -1) : r; } } const p = list.flatMap(n => n.pts.map(q => q.p)), z = [0, 1, 2].map(i => Math.max(...p.map(v => v[i])) - Math.min(...p.map(v => v[i]))), k = z.indexOf(Math.max(...z)); return [0, 1, 2].map(i => i === k ? 1 : 0) as V3; }
/** What a straight pipe can bend around, with a word for the way it then goes. */
export function bendAxes(run: V3): [string, V3][] { return Math.abs(run[2]) > 0.9 ? [['North or south', norm(sub([1, 0, 0], mul(run, run[0])))], ['East or west', norm(sub([0, 1, 0], mul(run, run[1])))]] : [['Sideways', norm(sub([0, 0, 1], mul(run, run[2])))], ['Up or down', norm(cross(run, [0, 0, 1]))]]; }
/** Bends curves by an angle around an axis. The line through their middle keeps its length, and one end stays where it is. */
export function bendNets(list: Net[], run: V3, around: V3, deg: number, other = false): { nets: Net[] | null; why: string } {
  if (!deg) return { nets: list, why: '' }; const T = Math.abs(deg) * Math.PI / 180, b = mul(cross(around, run), Math.sign(deg)), a = other ? mul(run, -1) : run, all = list.flatMap(n => n.pts.map(q => q.p)), S = all.map(p => dot(p, a)), X = all.map(p => dot(p, b)), s0 = Math.min(...S), L = Math.max(...S) - s0, xc = (Math.min(...X) + Math.max(...X)) / 2; if (L < 1) return { nets: null, why: 'This has no length to bend.' };
  const R = L / T; if (R - (Math.max(...X) - xc) < 0.5) return { nets: null, why: 'That is too tight for its thickness. Bend it less, or make it longer first.' };
  const go = (p: V3): V3 => { const s = dot(p, a) - s0, x = dot(p, b) - xc, f = s / L * T, r = R - x; return add(p, add(mul(a, r * Math.sin(f) - s), mul(b, R - r * Math.cos(f) - x))); }, lead = (p: V3, d: V3): V3 => { const ds = dot(d, a), dx = dot(d, b), f = (dot(p, a) - s0) / L * T, df = ds / L * T, r = R - (dot(p, b) - xc); return add(d, add(mul(a, r * Math.cos(f) * df - dx * Math.sin(f) - ds), mul(b, dx * Math.cos(f) + r * Math.sin(f) * df - dx))); };
  const nets = list.map(n => {
    const reach = (way: Way) => { const m = way === 'w' ? n : swap(n); let r = 0; for (let j = 0; j < m.h; j++) { let lo = Infinity, hi = -Infinity; for (let i = 0; i < m.w; i++) { const s = dot(pointAt(m, i, j).p, a); lo = Math.min(lo, s); hi = Math.max(hi, s); } r = Math.max(r, hi - lo); } return r; }, w = reach('w'), h = reach('h'); if (Math.max(w, h) < EPS) return { ...n, pts: n.pts.map(q => ({ p: go(q.p), uv: q.uv })) };
    return by(n, w > h ? 'w' : 'h', m => {
      const c = columns(m), pieces = (m.w - 1) / 2, turn = Array.from({ length: pieces }, (_, s) => Math.max(...c[s * 2].map((q, j) => Math.abs(dot(sub(c[s * 2 + 2][j].p, q.p), a)))) / L * T * 180 / Math.PI); /* 45 degrees a piece is off by 0.3% of the radius, 30 by a fifth of that. */ let most = R < 160 ? 45 : 30, parts: number[]; do { parts = turn.map(t => Math.max(1, Math.ceil(t / most - 1e-6))); most += 5; } while (parts.reduce((x, y) => x + y) > (MOST - 1) / 2 && most < 400);
      let at = 0; for (const k of parts) for (let i = k; i > 0; i--) { if (i > 1) m = split(m, at, 1 / i); at++; }
      const o = columns(m), r = o.map(l => l.map(q => ({ p: go(q.p), uv: q.uv }))); for (let i = 1; i < o.length; i += 2) for (let j = 0; j < m.h; j++) { const p = o[i - 1][j].p, q = o[i][j].p, e = o[i + 1][j].p; if (Math.abs(dot(sub(e, p), a)) < EPS) continue; const x = crossing(r[i - 1][j].p, lead(p, sub(q, p)), r[i + 1][j].p, lead(e, sub(e, q))), mid = go(mul(add(add(p, e), mul(q, 2)), 0.25)); r[i][j].p = x && len(sub(x, r[i][j].p)) < len(sub(e, p)) ? x : sub(mul(mid, 2), half(r[i - 1][j].p, r[i + 1][j].p)); } return fromColumns(r);
    });
  }); return { nets, why: '' };
}

/* ---- in the map ---- */
/** What the game does with a curve: solid like a wall, or only bullets hit it. EA writes the second this way. */
const SOFT = '-surfaceparm solid +surfaceparm weaponclip';
export const isSolid = (p: Patch) => !/-surfaceparm\s+solid/i.test(p.ext);
export const withSolid = (p: Patch, on: boolean): Patch => { const e = p.ext.replace(/[-]surfaceparm\s+solid\s*/gi, '').replace(/[+]surfaceparm\s+weaponclip\s*/gi, '').trim(); return isSolid(p) === on ? p : { ...p, ext: on ? e : `${SOFT} ${e}`.trim() }; };
/** How far a straight piece in the game may be from the true curve, or null for the usual 4 units. */
export const smoothOf = (p: Patch): number | null => { const v = parseFloat(/subdivisions\s+([\d.]+)/i.exec(p.ext)?.[1] || ''); return v > 0 ? v : null; };
export const withSmooth = (p: Patch, v: number | null): Patch => ({ ...p, ext: (p.ext.replace(/\s*subdivisions\s+[\d.]+/i, '') + (v ? ` subdivisions ${v}` : '')).trim() });
const FLAGS = -2147483648;
export const curveOf = (n: Net, tex: string, ent: number, like?: Patch, g?: Group): Omit<Patch, 'id' | 'ord'> => ({ t: 'patch', ent, tex, w: n.w, h: n.h, c: like?.c ?? 0, f: like?.f ?? FLAGS, v: like?.v ?? 0, ext: like?.ext ?? '', pts: n.pts, ...(g ? { g } : {}) });
export const isCurve = (o: Obj | undefined): o is Patch => o?.t === 'patch';
type Size = (tex: string) => V2;
/** Units one picture covers at normal size. */
export const oneOf = (size: Size, tex: string): V2 => { const [w, h] = size(tex); return [w / 2, h / 2]; };
/** New curves of one kind. Several come as a group. */
export function addCurve(t: Tx, doc: Doc, kind: CurveShape, box: Box, o: CurveOptions, tex: string, size: Size, group: (name: string) => Group): number[] { const s = curveShape(kind, box, o), l = dressed(kind, s, oneOf(size, tex)), g = l.length > 1 ? group(CURVES.find(c => c[0] === kind)![1]) : undefined; return l.map(n => t.add<Patch>(curveOf(n, tex, doc.world, undefined, g)).id); }
/** Curves that belong to others go into their group, or make a new one. */
export function joined(t: Tx, l: Patch[], group: (name: string) => Group): Group { const g = l[0].g && l.every(o => o.g?.id === l[0].g!.id) ? l[0].g : group('Curve'); if (l[0].g !== g) for (const o of l) t.set({ ...(t.doc.objs.get(o.id) as Patch), g }, true); return g; }
export function thicken(t: Tx, l: Patch[], d: number, size: Size, group: (name: string) => Group): number[] { const { back, rims } = thickNets(l, d, l.map(o => oneOf(size, o.tex))), g = joined(t, l, group); return [...l.map(o => o.id), ...back.map((n, i) => t.add<Patch>(curveOf(n, l[i].tex, l[i].ent, l[i], g)).id), ...rims.map(r => t.add<Patch>(curveOf(r.n, l[r.k].tex, l[r.k].ent, l[r.k], g)).id)]; }
/** `free` says where there is still room for a piece. */
export function cap(t: Tx, l: Patch[], kind: CapKind, tex: string | null, size: Size, group: (name: string) => Group, free: (n: Net) => boolean = () => true): number[] { const c = capNets(l, kind).filter(free); if (!c.length) return []; const g = joined(t, l, group), x = tex || l[0].tex; return c.map(n => t.add<Patch>(curveOf(flatTex(n, oneOf(size, x)), x, l[0].ent, l[0], g)).id); }
export const withNet = (o: Patch, n: Net): Patch => ({ ...o, w: n.w, h: n.h, pts: n.pts });
/** Lets a single curve take over the picture of something it touches: another curve, or the side of a brush. */
export function lineUpWith(o: Patch, all: Iterable<Obj>, size: Size): Net | null { let flat: Net | null = null; const a = size(o.tex); for (const x of all) { if (x.id === o.id) continue; if (x.t === 'patch') { const b = size(x.tex), n = follow(x, o, [b[0] / a[0], b[1] / a[1]]); if (n) return n; } else if (x.t === 'brush' && !flat) flat = followFace(x, o, a); } return flat; }
export const hasArea = (n: Net) => cells(n).length > 0;
/** What a texture button does to curves. `all`: where a single one may find a neighbour to line up with. Gives the changed ones by number. */
export function texCurves(l: Patch[], how: 'reset' | 'fit' | 'join' | 'line', size: Size, repeat: V2 = [1, 1], all: Iterable<Obj> = []): Map<number, Patch> {
  if (!l.length) return new Map(); const ones = l.map(o => oneOf(size, o.tex)); let n: Net[]; if (how === 'reset') n = resetTex(l, ones); else if (how === 'line') { const x = l.length === 1 ? lineUpWith(l[0], all, size) : null; n = x ? [x] : l.length === 1 ? resetTex(l, ones) : lineUpTex(l, ones); } else n = fitTex(l, how === 'fit', ...repeat); return new Map(l.map((o, i) => [o.id, withNet(o, n[i])]));
}
/** Moves points, named by where they are. What lies in the same place in several curves stays together. Says why if that cannot be. */
export function movePoints(l: Patch[], keys: Set<string>, d: V3): { set: Patch[]; why: string } {
  const set: Patch[] = []; for (const o of l) { let any = false; const pts = o.pts.map(q => { if (!keys.has(keyOf(q.p))) return q; any = true; return { p: add(q.p, d), uv: q.uv }; }); if (!any) continue; if (!hasArea({ ...o, pts })) return { set: [], why: 'Nothing would be left of this curve' }; if (pts.some(q => q.p.some(v => Math.abs(v) > 16000))) return { set: [], why: 'That is outside of the world' }; set.push({ ...o, pts }); } return { set, why: '' };
}
