/** Block shapes. Each is one or more convex brushes, which is all the game knows. */
import type { V2, V3 } from './vec.ts';
import { dot } from './vec.ts';
import { faceFrom, planeOf, prismFaces, solidOf, isValid } from './geom.ts';
import { convexParts } from './building.ts';
import type { Face } from './map.ts';
export type Shape = 'box' | 'free' | 'ramp' | 'round' | 'cone' | 'pyramid' | 'arch';
export const SHAPES: [Shape, string][] = [['box', 'Box'], ['free', 'Outline'], ['ramp', 'Ramp'], ['round', 'Cylinder'], ['cone', 'Cone'], ['pyramid', 'Pyramid'], ['arch', 'Arch']];
const r8 = (v: number) => Math.round(v * 8) / 8;
/** Faces around a convex body, turned so that all look outward. */
function body(polys: V3[][], tex: string): Face[] { const all = polys.flat(), c = [0, 1, 2].map(k => all.reduce((s, p) => s + p[k], 0) / all.length) as V3; return polys.map(v => { const f = faceFrom(v, tex), p = planeOf(f); return dot(p.n, c) > p.d ? faceFrom([...v].reverse(), tex) : f; }); }
/** A flat outline drawn out along a direction. */
const drawn = (v: V3[], by: V3, tex: string) => { const w = v.map(p => p.map((x, k) => x + by[k]) as V3); return body([v, w, ...v.map((p, i) => [p, v[(i + 1) % v.length], w[(i + 1) % v.length], w[i]])], tex); };
/** A round outline whose flat sides touch the rectangle. */
function round(foot: V2[], n: number): V2[] { const x = foot.map(p => p[0]), y = foot.map(p => p[1]), x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y), k = 1 / Math.cos(Math.PI / n); return Array.from({ length: n }, (_, i) => { const a = (i + 0.5) * 2 * Math.PI / n; return [r8((x0 + x1) / 2 + Math.cos(a) * k * (x1 - x0) / 2), r8((y0 + y1) / 2 + Math.sin(a) * k * (y1 - y0) / 2)]; }); }
/** `foot` is a rectangle, or any outline for 'free'. `dir` is where a ramp rises to: 0 east, 1 north, 2 west, 3 south. */
export function shapeBrushes(kind: Shape, foot: V2[], z: number, h: number, tex: string, sides = 12, dir = 0): Face[][] {
  const Z = z + h, up = (p: V2, q: number): V3 => [p[0], p[1], q], cone = (f: V2[]) => { const c: V3 = [r8(f.reduce((s, p) => s + p[0], 0) / f.length), r8(f.reduce((s, p) => s + p[1], 0) / f.length), Z]; return [body([f.map(p => up(p, z)), ...f.map((p, i) => [up(p, z), up(f[(i + 1) % f.length], z), c])], tex)]; }; let out: Face[][];
  if (kind === 'free') out = convexParts(foot).map(p => prismFaces(p, z, Z, tex)); else if (kind === 'round') out = [prismFaces(round(foot, sides), z, Z, tex)]; else if (kind === 'cone') out = cone(round(foot, sides)); else if (kind === 'pyramid') out = cone(foot);
  else if (kind === 'ramp' || kind === 'arch') {
    const x0 = Math.min(...foot.map(p => p[0])), x1 = Math.max(...foot.map(p => p[0])), y0 = Math.min(...foot.map(p => p[1])), y1 = Math.max(...foot.map(p => p[1])), P = (alongX: boolean, u: number, q: number): V3 => alongX ? [u, y0, q] : [x0, u, q], by = (alongX: boolean): V3 => alongX ? [0, y1 - y0, 0] : [x1 - x0, 0, 0];
    if (kind === 'ramp') { const X = !(dir & 1), lo = X ? x0 : y0, hi = X ? x1 : y1, top = dir < 2 ? hi : lo; out = [drawn([P(X, lo, z), P(X, hi, z), P(X, top, Z)], by(X), tex)]; }
    else { const X = x1 - x0 >= y1 - y0, lo = X ? x0 : y0, hi = X ? x1 : y1, m = (lo + hi) / 2, r = (hi - lo) / 2, H = Math.min(r, h - 8), n = Math.max(4, sides & ~1), at = Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI * i / n; return [r8(m - Math.cos(a) * r), r8(z + Math.sin(a) * H)] as V2; }); out = at.slice(1).map((b, i) => drawn([P(X, at[i][0], at[i][1]), P(X, b[0], b[1]), P(X, b[0], Z), P(X, at[i][0], Z)], by(X), tex)); }
  } else out = [prismFaces(foot, z, Z, tex)];
  return out.filter(f => isValid(solidOf(f.map(planeOf))));
}
