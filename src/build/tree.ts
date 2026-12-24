/**
 * Cuts space into convex rooms ("leafs") along the faces of structural brushes, finds the openings between them
 * ("portals"), and from those which rooms can be reached from inside the map.
 *
 * Built from the general idea of a BSP tree; nothing here is taken from id's or EA's compiler.
 */
import type { V3, Box } from '../core/vec.ts';
import { dot, emptyBox, grow, len, sub, cross, add, mul, mad } from '../core/vec.ts';
import { basePoly, type Plane } from '../core/geom.ts';

export const ON = 0.05;
/** All planes of a map. Each is followed by its reverse, so n ^ 1 is the other side of n. */
export class Planes {
  list: Plane[] = []; private at = new Map<string, number[]>();
  private key(d: number) { return Math.round(d / 4); }
  find(n0: V3, d: number): number {
    let n: V3 = [n0[0], n0[1], n0[2]]; for (let k = 0; k < 3; k++) if (Math.abs(n[k]) > 0.999999) n = [0, 1, 2].map(j => j === k ? Math.sign(n[k]) : 0) as V3; for (let k = 0; k < 3; k++) if (Math.abs(n[k]) < 1e-7) n[k] = 0;
    const r = Math.round(d); if (Math.abs(d - r) < 0.002) d = r; const q = this.key(Math.abs(d)); for (const k of [q, q - 1, q + 1]) for (const i of this.at.get(`${k}`) || []) { const p = this.list[i]; if (Math.abs(p.d - d) < 0.005 && Math.abs(p.n[0] - n[0]) < 1e-5 && Math.abs(p.n[1] - n[1]) < 1e-5 && Math.abs(p.n[2] - n[2]) < 1e-5) return i; }
    /* The pair begins with the side whose largest part is positive. */
    const a = n.map(Math.abs), m = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2, flip = n[m] < 0, i = this.list.length, neg: Plane = { n: [-n[0] || 0, -n[1] || 0, -n[2] || 0], d: -d || 0 }, pos: Plane = { n, d }; this.list.push(...(flip ? [neg, pos] : [pos, neg])); const l = this.at.get(`${q}`); if (l) l.push(i, i + 1); else this.at.set(`${q}`, [i, i + 1]); return flip ? i + 1 : i;
  }
}
/** A polygon divided by a plane. Either part may be missing; `on` is a polygon that lies in the plane. */
export function splitPoly(v: V3[], p: Plane, eps = ON): { front: V3[] | null; back: V3[] | null; on: boolean } {
  let hi = 0, lo = 0; const n = v.length, d = new Array<number>(n), { n: [a, b, c], d: e } = p; for (let i = 0; i < n; i++) { const q = v[i], x = a * q[0] + b * q[1] + c * q[2] - e; d[i] = x; if (x > hi) hi = x; if (x < lo) lo = x; }
  if (hi <= eps && lo >= -eps) return { front: null, back: null, on: true }; if (lo >= -eps) return { front: v, back: null, on: false }; if (hi <= eps) return { front: null, back: v, on: false };
  const F: V3[] = [], B: V3[] = []; for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1, x = d[i], y = d[j]; if (x >= -eps) F.push(v[i]); if (x <= eps) B.push(v[i]); if ((x > eps && y < -eps) || (x < -eps && y > eps)) { const t = x / (x - y), P = v[i], Q = v[j], q: V3 = [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t, P[2] + (Q[2] - P[2]) * t]; for (let k = 0; k < 3; k++) if (Math.abs(p.n[k]) === 1) q[k] = p.n[k] * e; F.push(q); B.push(q); } }
  return { front: F.length > 2 ? F : null, back: B.length > 2 ? B : null, on: false };
}
export const areaVec = (v: V3[]): V3 => { let a: V3 = [0, 0, 0]; for (let i = 1; i < v.length - 1; i++) a = add(a, cross(sub(v[i], v[0]), sub(v[i + 1], v[0]))); return mul(a, 0.5); };
export const areaOf = (v: V3[]) => len(areaVec(v));

export interface Leaf { leaf: true; i: number; opaque: boolean; portal: boolean; hint?: boolean; out: boolean; dist: number; cluster: number; area: number; box: Box; doors: Portal[] }
export interface Node { leaf: false; plane: number; front: Tree; back: Tree; box: Box }
export type Tree = Leaf | Node;
/** An opening between two leafs, seen from `a`'s side: the plane's front is a. */
export interface Portal { v: V3[]; a: Leaf; b: Leaf; plane: number; /** The direction from b to a. */ front: V3 }
/** Something that may cut: a face with its plane. Hints cut before anything else. */
export interface Cutter { v: V3[]; plane: number; hint: boolean }

const GRID = 1024;
export function buildTree(P: Planes, faces: Cutter[], world: Box): Tree {
  let count = 0; const leaf = (box: Box): Leaf => ({ leaf: true, i: count++, opaque: false, portal: false, out: false, dist: 0, cluster: -1, area: -1, box, doors: [] });
  const choose = (list: Cutter[], box: Box): number => {
    /* Large maps are first cut into a coarse grid. That keeps the tree balanced and the rest quick. */
    for (let k = 0; k < 2; k++) { const g = (Math.floor(box.min[k] / GRID) + 1) * GRID; if (g < box.max[k] - 1 && box.max[k] - box.min[k] > GRID) { const mid = Math.round((box.min[k] + box.max[k]) / 2 / GRID) * GRID, at = mid > box.min[k] + 1 && mid < box.max[k] - 1 ? mid : g, n: V3 = [0, 0, 0]; n[k] = 1; return P.find(n, at); } }
    const by = new Map<number, { area: number; hint: boolean; n: number }>(); for (const f of list) { const k = f.plane & ~1, a = by.get(k); if (a) { a.area += areaOf(f.v); a.n++; a.hint ||= f.hint; } else by.set(k, { area: areaOf(f.v), hint: f.hint, n: 1 }); }
    if (!by.size) return -1; let c = [...by]; if (c.some(x => x[1].hint)) c = c.filter(x => x[1].hint); c.sort((a, b) => b[1].area - a[1].area || a[0] - b[0]); const most = list.length > 1500 ? 60 : list.length > 300 ? 120 : 400; let best = -1, top = -Infinity;
    for (const [k, x] of c.slice(0, most)) { const p = P.list[k], [a, b, e] = p.n; let split = 0, f = 0, r = 0; for (const q of list) { if ((q.plane & ~1) === k) continue; let hi = -Infinity, lo = Infinity; for (const w of q.v) { const s = a * w[0] + b * w[1] + e * w[2] - p.d; if (s > hi) hi = s; if (s < lo) lo = s; } if (hi > ON && lo < -ON) split++; else if (hi > ON) f++; else if (lo < -ON) r++; } const axial = p.n.some(v => v === 1), v = x.n * 5 - split * 8 - Math.abs(f - r) * 0.4 + (axial ? 5 : 0); if (v > top) { top = v; best = k; } }
    return best;
  };
  const go = (list: Cutter[], box: Box): Tree => {
    const k = choose(list, box); if (k < 0) return leaf(box); const p = P.list[k], F: Cutter[] = [], B: Cutter[] = [];
    for (const f of list) { if ((f.plane & ~1) === k) continue; const s = splitPoly(f.v, p); if (s.on) { /* Almost the same plane: it still has to cut the side it lies on, unless that would be a sliver. */ continue; } if (s.front) F.push({ ...f, v: s.front }); if (s.back) B.push({ ...f, v: s.back }); }
    const fb: Box = { min: [...box.min], max: [...box.max] }, bb: Box = { min: [...box.min], max: [...box.max] }; for (let i = 0; i < 3; i++) if (p.n[i] === 1) { fb.min[i] = p.d; bb.max[i] = p.d; } return { leaf: false, plane: k, front: go(F, fb), back: go(B, bb), box };
  };
  return go(faces, world);
}
export const leafsOf = (t: Tree): Leaf[] => { const r: Leaf[] = [], go = (x: Tree) => { if (x.leaf) r.push(x); else { go(x.front); go(x.back); } }; go(t); return r; };
export function leafAt(P: Planes, t: Tree, p: V3): Leaf { while (!t.leaf) { const q = P.list[t.plane]; t = dot(q.n, p) - q.d >= 0 ? t.front : t.back; } return t; }

/** Pushes a polygon down the tree. One that lies in a cutting plane goes to the side its own front looks at. */
export function pushPoly(P: Planes, t: Tree, v: V3[], n: V3, put: (l: Leaf, v: V3[]) => void) { if (t.leaf) return put(t, v); const p = P.list[t.plane], s = splitPoly(v, p); if (s.on) return pushPoly(P, dot(n, p.n) > 0 ? t.front : t.back, v, n, put); if (s.front) pushPoly(P, t.front, s.front, n, put); if (s.back) pushPoly(P, t.back, s.back, n, put); }
/** Every leaf a box touches. */
export function touchBox(P: Planes, t: Tree, b: Box, put: (l: Leaf) => void, eps = 1) { if (t.leaf) return put(t); const { n, d } = P.list[t.plane]; let lo = -d, hi = -d; for (let k = 0; k < 3; k++) { const x = n[k] * b.min[k], y = n[k] * b.max[k]; lo += Math.min(x, y); hi += Math.max(x, y); } if (hi > -eps) touchBox(P, t.front, b, put, eps); if (lo < eps) touchBox(P, t.back, b, put, eps); }

/** Pushes a whole convex body, given by its sides, down the tree and reports the leafs it takes up room in. */
export function pushSolid(P: Planes, t: Tree, sides: V3[][], put: (l: Leaf) => void, eps = 0.1) {
  if (t.leaf) return put(t); const p = P.list[t.plane]; let hi = -Infinity, lo = Infinity; for (const v of sides) for (const q of v) { const x = dot(p.n, q) - p.d; if (x > hi) hi = x; if (x < lo) lo = x; }
  if (lo >= -eps && hi > -lo) return pushSolid(P, t.front, sides, put, eps); if (hi <= eps) return pushSolid(P, t.back, sides, put, eps);
  const F: V3[][] = [], B: V3[][] = [], rim: V3[] = []; for (const v of sides) { const s = splitPoly(v, p, 1e-4); if (s.on) continue; if (s.front) F.push(s.front); if (s.back) B.push(s.back); for (const w of [s.front, s.back]) if (w) for (const q of w) if (Math.abs(dot(p.n, q) - p.d) < 2e-4 && !rim.some(r => Math.abs(r[0] - q[0]) + Math.abs(r[1] - q[1]) + Math.abs(r[2] - q[2]) < 1e-3)) rim.push(q); }
  if (rim.length > 2) { const cap = around(rim, p.n); F.push(cap); B.push(cap); } if (F.length) pushSolid(P, t.front, F, put, eps); if (B.length) pushSolid(P, t.back, B, put, eps);
}
/** Points of a flat convex shape in order around their middle. */
export function around(v: V3[], n: V3): V3[] { const c = mul(v.reduce<V3>((a, b) => add(a, b), [0, 0, 0]), 1 / v.length); let u = sub(v[0], c), far = 0; for (const q of v) { const w = sub(q, c), l = len(w); if (l > far) { far = l; u = w; } } u = mul(u, 1 / (len(u) || 1)); const w = cross(n, u), a = (q: V3) => Math.atan2(dot(sub(q, c), w), dot(sub(q, c), u)); return v.map(q => ({ q, a: a(q) })).sort((x, y) => x.a - y.a).map(x => x.q); }

/** Finds all openings. A node's plane, trimmed to the room the node covers, is pushed down both of its sides: where a front piece and a back piece share an area, two leafs meet. */
export function findPortals(P: Planes, t: Tree, world: Box): { portals: Portal[]; outside: Set<Leaf> } {
  const portals: Portal[] = [], outside = new Set<Leaf>(), room: Plane[] = []; for (let k = 0; k < 3; k++) for (const s of [1, -1]) { const n: V3 = [0, 0, 0]; n[k] = s; room.push({ n, d: s > 0 ? world.max[k] : -world.min[k] }); }
  const trim = (v: V3[] | null, l: Plane[]) => { for (const p of l) { if (!v) return null; const s = splitPoly(v, p, 1e-3); v = s.on ? v : s.back; } return v; };
  /* `side` is 1 while going down the plane's front, -1 for its back. A plane that is almost the same lies either just behind or just in front of it. */
  const down = (x: Tree, v: V3[], own: Plane, side: 1 | -1, put: (l: Leaf, v: V3[]) => void) => { if (x.leaf) return put(x, v); const p = P.list[x.plane], s = splitPoly(v, p, 1e-3); if (s.on) { const c = v.reduce<V3>((a, q) => add(a, q), [0, 0, 0]), m = mad(mul(c, 1 / v.length), own.n, side * 0.02); return down(dot(p.n, m) - p.d > 0 ? x.front : x.back, v, own, side, put); } if (s.front) down(x.front, s.front, own, side, put); if (s.back) down(x.back, s.back, own, side, put); };
  const go = (x: Tree) => { if (x.leaf) return; const p = P.list[x.plane], v = trim(basePoly(p), room); if (v) down(x.front, v, p, 1, (a, q) => { if (areaOf(q) < 0.01) return; down(x.back, q, p, -1, (b, w) => { if (areaOf(w) < 0.01) return; const o: Portal = { v: w, a, b, plane: x.plane, front: p.n }; portals.push(o); a.doors.push(o); b.doors.push(o); }); }); const back = { n: mul(p.n, -1), d: -p.d }; room.push(back); go(x.front); room.pop(); room.push(p); go(x.back); room.pop(); };
  go(t); for (const p of room.slice(0, 6)) { let v: V3[] | null = basePoly(p); v = trim(v, room.filter(q => q !== p)); if (v) down(t, v, p, -1, l => outside.add(l)); }
  for (const l of leafsOf(t)) { const b = emptyBox(); for (const o of l.doors) for (const q of o.v) grow(b, q); if (outside.has(l) || !l.doors.length) { for (let k = 0; k < 3; k++) { b.min[k] = Math.min(b.min[k], l.box.min[k]); b.max[k] = Math.max(b.max[k], l.box.max[k]); } } l.box = b; }
  return { portals, outside };
}
/**
 * Walks from the entities through all openings. Things may stand outside on purpose (paths for planes, moving scenery), so
 * only a player who can get outside makes a leak; a map without players leaks if anything can. Returns the way out.
 */
export function flood(P: Planes, t: Tree, from: { p: V3; name: string }[], outside: Set<Leaf>): { inside: Set<Leaf>; leak: { path: V3[]; name: string } | null; buried: string[]; away: string[] } {
  type Via = Map<Leaf, { from: Leaf | null; o: Portal | null; e: number }>; const walk = (start: [Leaf, number][], stop?: Set<Leaf>): { via: Via; hit: Leaf | null } => { const via: Via = new Map(), q: Leaf[] = []; for (const [l, e] of start) if (!l.opaque && !via.has(l)) { via.set(l, { from: null, o: null, e }); q.push(l); } for (let i = 0; i < q.length; i++) { const l = q[i]; if (stop?.has(l)) return { via, hit: l }; for (const o of l.doors) { const m = o.a === l ? o.b : o.a; if (m.opaque || via.has(m)) continue; via.set(m, { from: l, o, e: via.get(l)!.e }); q.push(m); } } return { via, hit: null }; };
  const buried: string[] = [], away: string[] = [], at = from.map(f => leafAt(P, t, f.p)), out = walk([...outside].map(l => [l, -1])).via, player = /^info_player/i, any = from.some((f, i) => player.test(f.name) && !at[i].opaque), start: [Leaf, number][] = [], bad: [Leaf, number][] = [];
  from.forEach((f, i) => { if (at[i].opaque) buried.push(f.name); else if (!out.has(at[i])) start.push([at[i], i]); else if (!any || player.test(f.name)) bad.push([at[i], i]); else away.push(f.name); });
  if (!bad.length) return { inside: new Set(walk(start).via.keys()), leak: null, buried, away }; const { via, hit } = walk(bad, outside), path: V3[] = [], mid = (v: V3[]) => mul(v.reduce<V3>((a, b) => add(a, b), [0, 0, 0]), 1 / v.length); if (!hit) return { inside: new Set(), leak: null, buried, away }; const e = via.get(hit)!.e; path.push(mid([hit.box.min, hit.box.max])); for (let l: Leaf | null = hit; l; ) { const s: { from: Leaf | null; o: Portal | null } = via.get(l)!; if (s.o) path.push(mid(s.o.v)); l = s.from; } path.push(from[e].p); return { inside: new Set(via.keys()), leak: { path: path.reverse(), name: from[e].name }, buried, away };
}
