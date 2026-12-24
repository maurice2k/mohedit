/** Brush, patch and terrain geometry. Everything is computed in 64-bit from the planes. */
import type { V2, V3, Box, M3 } from './vec.ts';
import { add, sub, mul, mad, dot, cross, norm, len, boxOf, apply, emptyBox, grow } from './vec.ts';
import type { Brush, Face, Patch, Terrain } from './map.ts';

export interface Plane { n: V3; d: number }
export interface Poly { v: V3[]; face: number; n: V3 }
export interface Solid { planes: Plane[]; polys: Poly[]; box: Box }
export const planeOf = (f: { p: [V3, V3, V3] }): Plane => { const n = norm(cross(sub(f.p[0], f.p[1]), sub(f.p[2], f.p[1]))); return { n, d: dot(n, f.p[1]) }; };

const AXES: [V3, V3, V3][] = [[[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [1, 0, 0], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, -1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, -1]]];
export function texAxes(n: V3): [V3, V3] { let b = 0, i = 0; AXES.forEach((a, k) => { const d = dot(n, a[0]); if (d > b + 1e-4) { b = d; i = k; } }); return [AXES[i][1], AXES[i][2]]; }
const axis = (v: V3) => v[0] ? 0 : v[1] ? 1 : 2;
/** The face's texture vectors, in texels: s = p.S + shift. */
export function texVecs(f: Face, n: V3): [V3, V3] {
  const [S, T] = texAxes(n), a = f.rot * Math.PI / 180, sn = Math.sin(a), cs = Math.cos(a), sv = axis(S), tv = axis(T);
  return [S, T].map((q, i) => { const r: V3 = [q[0], q[1], q[2]], x = q[sv], y = q[tv]; r[sv] = cs * x - sn * y; r[tv] = sn * x + cs * y; return mul(r, 1 / (f.scale[i] || 1)); }) as [V3, V3];
}
export function texel(f: Face, n: V3): (p: V3) => V2 { const [s, t] = texVecs(f, n); return p => [dot(p, s) + f.shift[0], dot(p, t) + f.shift[1]]; }
/** Finds shift, rotation and scale that give three points on the plane these texel positions. */
export function fitTexture(n: V3, p: V3[], st: V2[]): Pick<Face, 'shift' | 'rot' | 'scale'> | null {
  const [S, T] = texAxes(n), sv = axis(S), tv = axis(T), P = S[sv], Q = T[tv];
  const x1 = p[1][sv] - p[0][sv], y1 = p[1][tv] - p[0][tv], x2 = p[2][sv] - p[0][sv], y2 = p[2][tv] - p[0][tv], D = x1 * y2 - x2 * y1; if (Math.abs(D) < 1e-6) return null;
  const row = [0, 1].map(k => { const a = st[1][k] - st[0][k], b = st[2][k] - st[0][k]; return [(a * y2 - b * y1) / D, (b * x1 - a * x2) / D]; });
  const l0 = Math.hypot(...row[0] as V2), l1 = Math.hypot(...row[1] as V2); if (l0 < 1e-9 || l1 < 1e-9) return null;
  let cs = row[0][0] * P / l0, sn = row[0][1] * P / l0, s0 = 1 / l0;
  if (cs < -1e-6 || (Math.abs(cs) <= 1e-6 && sn < 0)) { cs = -cs; sn = -sn; s0 = -s0; }
  const s1 = Math.sign(row[1][0] * -sn * Q + row[1][1] * cs * Q) / l1 || 1 / l1, r = (v: number, k: number) => { const q = Math.round(v * k) / k; return Math.abs(q - v) < 1e-4 ? q : v; };
  const o = { rot: r(Math.atan2(sn, cs) * 180 / Math.PI, 4), scale: [r(s0, 1000), r(s1, 1000)] as V2, shift: [0, 0] as V2 }, at = texel(o as Face, n)(p[0]);
  return { ...o, shift: [r(st[0][0] - at[0], 4), r(st[0][1] - at[1], 4)] };
}

const BIG = 131072;
export function basePoly(pl: Plane): V3[] {
  const a = pl.n.map(Math.abs), up: V3 = a[2] >= a[0] && a[2] >= a[1] ? [1, 0, 0] : [0, 0, 1], u = norm(mad(up, pl.n, -dot(up, pl.n))), r = cross(u, pl.n), o = mul(pl.n, pl.d);
  return [mad(mad(o, r, -BIG), u, BIG), mad(mad(o, r, BIG), u, BIG), mad(mad(o, r, BIG), u, -BIG), mad(mad(o, r, -BIG), u, -BIG)].reverse();
}
/** Keeps the part of a polygon behind the plane. */
export function clipPoly(v: V3[], pl: Plane, eps = 0.01): V3[] {
  const d = v.map(p => dot(p, pl.n) - pl.d); if (d.every(x => x <= eps)) return v; if (d.every(x => x >= -eps)) return []; const out: V3[] = [];
  for (let i = 0; i < v.length; i++) { const j = (i + 1) % v.length; if (d[i] <= eps) out.push(v[i]); if ((d[i] > eps && d[j] < -eps) || (d[i] < -eps && d[j] > eps)) { const t = d[i] / (d[i] - d[j]), a = v[i], b = v[j], q: V3 = [0, 0, 0]; for (let k = 0; k < 3; k++) q[k] = pl.n[k] === 1 ? pl.d : pl.n[k] === -1 ? -pl.d : a[k] + (b[k] - a[k]) * t; out.push(q); } }
  return out;
}
const tidy = (v: V3[]) => v.filter((p, i) => len(sub(p, v[(i + 1) % v.length])) > 0.02);
export function solidOf(planes: Plane[]): Solid {
  const polys: Poly[] = [];
  planes.forEach((pl, i) => {
    if (!len(pl.n)) return; let v = basePoly(pl);
    for (let j = 0; j < planes.length && v.length; j++) { if (j === i) continue; const q = planes[j]; if (dot(q.n, pl.n) > 0.99999 && Math.abs(q.d - pl.d) < 0.01) { if (j < i) v = []; continue; } v = clipPoly(v, q); }
    v = tidy(v); if (v.length > 2) polys.push({ v, face: i, n: pl.n });
  });
  return { planes, polys, box: boxOf(polys.flatMap(p => p.v)) };
}
const cache = new WeakMap<Brush, Solid>();
export function solid(b: Brush): Solid { let s = cache.get(b); if (!s) cache.set(b, s = solidOf(b.faces.map(planeOf))); return s; }
/** Not closed on all sides, or with nothing inside. The compilers leave such a brush out of the map. */
export const isBroken = (s: Solid) => s.polys.length < 4 || s.polys.some(p => p.v.some(q => q.some(c => Math.abs(c) > 65000)));
export const isValid = (s: Solid) => s.polys.length >= 4 && s.polys.every(p => p.v.every(q => q.every(c => Math.abs(c) < BIG / 2)));

const near = (v: number) => { const r = Math.round(v * 8) / 8; return Math.abs(v - r) < 0.01 ? r : v; };
/** Three well-spread corners of a polygon, in the order a .map face needs them. */
export function facePoints(v: V3[]): [V3, V3, V3] {
  let best: [V3, V3, V3] = [v[0], v[1], v[2]], a = -1;
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) for (let k = j + 1; k < v.length; k++) { const s = len(cross(sub(v[j], v[i]), sub(v[k], v[i]))); if (s > a + 1e-6) { a = s; best = [v[i], v[j], v[k]]; } }
  return [best[2], best[1], best[0]].map(p => p.map(near)) as [V3, V3, V3];
}
export const faceFrom = (v: V3[], tex: string, o: Partial<Face> = {}): Face => ({ p: facePoints(v), tex, shift: [0, 0], rot: 0, scale: [0.5, 0.5], c: 0, f: 0, v: 0, ext: '', ...o });
export function boxFaces(a: V3, b: V3, tex: string): Face[] {
  const [x, y, z] = [0, 1, 2].map(i => Math.min(a[i], b[i])), [X, Y, Z] = [0, 1, 2].map(i => Math.max(a[i], b[i]));
  return prismFaces([[x, y], [X, y], [X, Y], [x, Y]], z, Z, tex);
}
export function prismFaces(foot: V2[], z: number, Z: number, tex: string): Face[] {
  const f = foot.map((a, i) => { const b = foot[(i + 1) % foot.length]; return faceFrom([[...a, z], [...b, z], [...b, Z], [...a, Z]], tex); });
  return [...f, faceFrom(foot.map(a => [...a, Z] as V3), tex), faceFrom(foot.map(a => [...a, z] as V3).reverse(), tex)];
}
/** Moves or turns a face; with lock, its texture stays where it was on the surface. */
export function transformFace(f: Face, m: M3, move: V3, lock = true): Face {
  const go = (p: V3) => add(apply(m, p), move), p = f.p.map(go) as [V3, V3, V3]; if (!lock) return { ...f, p };
  const n0 = planeOf(f).n, n = planeOf({ p }).n, at = texel(f, n0), src = f.p, r = fitTexture(n, p, src.map(at)); return { ...f, p, ...(r || {}) };
}
/** Cuts by a plane and gives the part behind it, closed with `tex`; null if nothing is left. */
export function cutBrush(faces: Face[], pl: Plane, tex: string): Face[] | null {
  const s = solidOf([...faces.map(planeOf), pl]), cap = s.polys.find(p => p.face === faces.length); if (!cap) { return solidOf(faces.map(planeOf)).polys.every(p => p.v.every(q => dot(q, pl.n) - pl.d < 0.02)) ? faces : null; }
  if (s.polys.length < 4) return null; const like = faces[0];
  return s.polys.map(p => p.face < faces.length ? faces[p.face] : faceFrom(p.v, tex, { c: like.c, f: 0, scale: [...like.scale], ext: like.ext }));
}
/** Pieces of a that lie outside b. */
export function subtract(a: Face[], b: Face[], tex = a[0].tex): Face[][] | null {
  const A = solidOf(a.map(planeOf)), B = solidOf(b.map(planeOf)); for (let i = 0; i < 3; i++) if (A.box.min[i] >= B.box.max[i] - 0.01 || A.box.max[i] <= B.box.min[i] + 0.01) return null;
  const out: Face[][] = []; let rest: Face[] | null = a;
  for (const p of B.planes) { const flip = { n: mul(p.n, -1), d: -p.d }, o = cutBrush(rest, flip, tex); if (o && o !== rest && isValid(solidOf(o.map(planeOf)))) out.push(o); else if (o === rest) return null; const k = cutBrush(rest, p, tex); if (!k) return null; rest = k; }
  return out;
}

export interface Mesh { pos: number[]; nrm: number[]; uv: number[]; idx: number[]; box: Box }
/** A patch as triangles: every 3x3 block of control points is one biquadratic surface. It faces the way EA's compiler says. */
export function patchMesh(p: Patch, div = 6): Mesh {
  const W = (p.w - 1) / 2 * div + 1, H = (p.h - 1) / 2 * div + 1, pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [], box = emptyBox(), P: V3[] = [];
  const B = (t: number) => [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
  for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) {
    const a = Math.min((p.w - 3) / 2, Math.floor(i / div)), b = Math.min((p.h - 3) / 2, Math.floor(j / div)), bu = B(i / div - a), bv = B(j / div - b), q: V3 = [0, 0, 0]; let s = 0, t = 0;
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) { const c = p.pts[(a * 2 + x) * p.h + b * 2 + y], k = bu[x] * bv[y]; for (let z = 0; z < 3; z++) q[z] += c.p[z] * k; s += c.uv[0] * k; t += c.uv[1] * k; }
    P.push(q); pos.push(...q); uv.push(s, t); grow(box, q);
  }
  const at = (i: number, j: number) => P[Math.max(0, Math.min(W - 1, i)) * H + Math.max(0, Math.min(H - 1, j))];
  for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) { const c = cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1))); nrm.push(...(len(c) > 1e-4 ? norm(c) : [0, 0, 0])); if (i < W - 1 && j < H - 1) { const k = i * H + j; idx.push(k, k + H, k + 1, k + 1, k + H, k + H + 1); } }
  /* Where control points coincide there is no direction: take that of the next place that has one. */
  for (let k = 0; k < nrm.length; k += 3) if (!nrm[k] && !nrm[k + 1] && !nrm[k + 2]) { const i = Math.floor(k / 3 / H), j = k / 3 % H; for (let r = 1; r < Math.max(W, H); r++) { const o = [[i, j + 1 * r], [i, j - r], [i + r, j], [i - r, j]].find(([a, b]) => { const q = (a * H + b) * 3; return a >= 0 && b >= 0 && a < W && b < H && (nrm[q] || nrm[q + 1] || nrm[q + 2]); }); if (o) { const q = (o[0] * H + o[1]) * 3; for (let z = 0; z < 3; z++) nrm[k + z] = nrm[q + z]; break; } } }
  return { pos, nrm, uv, idx, box };
}
/** Terrain as one mesh per texture; heights are one vertex every 64 units, x first. */
export function terrainMesh(t: Terrain): (Mesh & { tex: string })[] {
  const out = new Map<string, Mesh & { tex: string }>(), cw = Math.round((t.w - 1) / 8) + 1, H = (i: number, j: number) => t.heights[Math.max(0, Math.min(t.h - 1, j)) * t.w + Math.max(0, Math.min(t.w - 1, i))];
  for (let j = 0; j < t.h - 1; j++) for (let i = 0; i < t.w - 1; i++) {
    const c = t.cells[Math.floor(j / 8) * cw + Math.floor(i / 8)] || t.cells[0], mk = (t.marks[j * t.w + i] || '').split(')'); if (c.flags[0]) continue; /* a patch the map has switched off */ let m = out.get(c.tex); if (!m) out.set(c.tex, m = { tex: c.tex, pos: [], nrm: [], uv: [], idx: [], box: emptyBox() });
    const k = m.pos.length / 3, a = c.rot * Math.PI / 180;
    for (const [x, y] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]) { const p: V3 = [t.origin[0] + x * 64, t.origin[1] + y * 64, t.origin[2] + H(x, y)]; grow(m.box, p); m.pos.push(...p); m.nrm.push(...norm([H(x - 1, y) - H(x + 1, y), H(x, y - 1) - H(x, y + 1), 128])); const u = x * 64, v = -y * 64, s = c.size || 512; const C = Math.cos(a), S = Math.sin(a); /* The shift turns with the picture, but is not scaled: checked against EA's compiled terrain. */ m.uv.push((u * C - v * S) / (s * (c.scale[0] || 1)) + (c.shift[0] * C - c.shift[1] * S) / s, (u * S + v * C) / (s * (c.scale[1] || 1)) + (c.shift[0] * S + c.shift[1] * C) / s); }
    const hole = (q: string | undefined) => !!q && /nodraw|invisible/.test(q), flip = (i + j) & 1;
    if (!hole(mk[flip])) m.idx.push(...(flip ? [k, k + 1, k + 3] : [k, k + 1, k + 2])); if (!hole(mk[1 - flip])) m.idx.push(...(flip ? [k + 1, k + 2, k + 3] : [k, k + 2, k + 3]));
  }
  return [...out.values()];
}
/** Where a ray enters a convex solid, or null. */
export function rayPlanes(o: V3, d: V3, planes: Plane[], from = 0): { t: number; face: number } | null {
  let a = -Infinity, b = Infinity, f = -1;
  for (let i = 0; i < planes.length; i++) { const p = planes[i], q = dot(p.n, d), e = p.d - dot(p.n, o); if (Math.abs(q) < 1e-9) { if (e < 0) return null; } else if (q < 0) { const t = e / q; if (t > a) { a = t; f = i; } } else b = Math.min(b, e / q); if (a > b) return null; }
  return f >= 0 && a >= from ? { t: a, face: f } : null;
}
export function rayBox(o: V3, d: V3, b: Box): number | null { let a = 0, c = Infinity; for (let i = 0; i < 3; i++) { if (Math.abs(d[i]) < 1e-12) { if (o[i] < b.min[i] || o[i] > b.max[i]) return null; continue; } let p = (b.min[i] - o[i]) / d[i], q = (b.max[i] - o[i]) / d[i]; if (p > q) [p, q] = [q, p]; a = Math.max(a, p); c = Math.min(c, q); if (a > c) return null; } return a; }
export function rayMesh(o: V3, d: V3, m: Mesh, from = 0): { t: number; n: V3 } | null {
  let best = Infinity, tri = -1; const P = (i: number): V3 => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
  for (let i = 0; i < m.idx.length; i += 3) { const a = P(m.idx[i]), e = sub(P(m.idx[i + 1]), a), f = sub(P(m.idx[i + 2]), a), h = cross(d, f), k = dot(e, h); if (Math.abs(k) < 1e-9) continue; const s = sub(o, a), u = dot(s, h) / k; if (u < 0 || u > 1) continue; const q = cross(s, e), v = dot(d, q) / k; if (v < 0 || u + v > 1) continue; const t = dot(f, q) / k; if (t > from && t < best) { best = t; tri = i; } }
  if (tri < 0) return null; const a = P(m.idx[tri]); return { t: best, n: norm(cross(sub(P(m.idx[tri + 1]), a), sub(P(m.idx[tri + 2]), a))) };
}

const sizeOf = (v: V3[]) => { let a: V3 = [0, 0, 0]; for (let i = 1; i < v.length - 1; i++) a = add(a, cross(sub(v[i], v[0]), sub(v[i + 1], v[0]))); return Math.sqrt(dot(a, a)) / 2; };
/** Where two solids match: the shared part of sides that touch, and both sides where they run on flush from one to the other. */
export function matches(a: Solid, b: Solid): V3[][] {
  const E = 0.1, out: V3[][] = []; if ([0, 1, 2].some(k => a.box.min[k] > b.box.max[k] + E || a.box.max[k] < b.box.min[k] - E)) return out;
  for (const p of a.polys) { const P = a.planes[p.face]; for (const q of b.polys) { const Q = b.planes[q.face], c = dot(P.n, Q.n);
    if (c < -0.9999 && Math.abs(P.d + Q.d) < E) { let v = p.v; for (const [i, x] of b.planes.entries()) if (i !== q.face && v.length > 2) v = clipPoly(v, x); if (v.length > 2 && sizeOf(v) > 1) out.push(v); }
    /* Flush sides must meet: some point of one lies on the other's rim. */
    else if (c > 0.9999 && Math.abs(P.d - Q.d) < E) { const near = (v: V3[], s: Solid, own: number) => v.some((w, i) => { const u = v[(i + 1) % v.length]; return [w, mul(add(w, u), 0.5)].some(x => s.planes.every((r, k) => k === own || dot(r.n, x) <= r.d + E)); }); if (near(p.v, b, q.face) || near(q.v, a, p.face)) { out.push(p.v); if (sizeOf(q.v) < sizeOf(p.v) * 8) out.push(q.v); } } } }
  return out;
}
/** Where a ray enters a solid. */
export function enters(s: Solid, o: V3, d: V3): { face: number; t: number; n: V3 } | null {
  let a = -Infinity, b = Infinity, at: Poly | null = null; for (const p of s.polys) { const c = dot(p.n, d), k = dot(p.n, p.v[0]) - dot(p.n, o); if (Math.abs(c) < 1e-9) { if (k < 0) return null; continue; } const t = k / c; if (c < 0) { if (t > a) { a = t; at = p; } } else b = Math.min(b, t); }
  return at && a > 0 && a < b ? { face: at.face, t: a, n: at.n } : null;
}
/** The outline of a solid as seen: its edges between a side in view and one turned away, each with the side turned away. `see` gives the direction of view at a point. */
export function outline(s: Solid, see: (p: V3) => V3): { a: V3; b: V3; face: number; n: V3 }[] {
  const front = s.polys.map(p => dot(p.n, norm(see(p.v[0]))) < -1e-3), out: { a: V3; b: V3; face: number; n: V3 }[] = [], same = (x: V3, y: V3) => x.every((v, i) => Math.abs(v - y[i]) < 0.02);
  s.polys.forEach((p, i) => { if (front[i]) return; p.v.forEach((a, k) => { const b = p.v[(k + 1) % p.v.length]; if (s.polys.some((q, j) => front[j] && q.v.some((x, m) => same(x, b) && same(q.v[(m + 1) % q.v.length], a)))) out.push({ a, b, face: p.face, n: p.n }); }); }); return out;
}
