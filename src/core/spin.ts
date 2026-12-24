/** Turning things by any angle: the matrix, and which way a dragged ring turns. */
import { add, apply, cross, mad, norm, sub, type M3, type V3 } from './vec.ts';
export const axisOf = (k: number): V3 => [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];
/** Turns by `deg` about axis k, against the clock when the axis points at you. Quarter turns are exact. */
export function turnAbout(k: number, deg: number): M3 {
  const q = ((deg % 360) + 360) % 360, r = q * Math.PI / 180, exact = q % 90 === 0, s = exact ? Math.round(Math.sin(r)) : Math.sin(r), c = exact ? Math.round(Math.cos(r)) : Math.cos(r), i = (k + 1) % 3, j = (k + 2) % 3, m: M3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  m[k][k] = 1; m[i][i] = m[j][j] = c; m[i][j] = -s || 0; m[j][i] = s; return m;
}
/** What has to be added after the matrix so that `c` stays where it is. */
export const stay = (m: M3, c: V3): V3 => sub(c, apply(m, c));
/** Points on a ring around axis k. */
export const ringPoints = (k: number, c: V3, r: number, n = 72): V3[] => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, p: V3 = [0, 0, 0]; p[(k + 1) % 3] = Math.cos(a) * r; p[(k + 2) % 3] = Math.sin(a) * r; return add(c, p); });
/** The angle in degrees at which a line of sight meets the plane of the ring, or null if it runs along it. */
export function angleAt(k: number, c: V3, o: V3, d: V3): number | null { if (Math.abs(d[k]) < 0.17 * Math.hypot(...d)) return null; const t = (c[k] - o[k]) / d[k]; if (t <= 0) return null; const p = sub(mad(o, d, t), c); return Math.atan2(p[(k + 2) % 3], p[(k + 1) % 3]) * 180 / Math.PI; }
/** The way the ring moves at p. */
export const along = (k: number, c: V3, p: V3): V3 => norm(cross(axisOf(k), sub(p, c)));
export const wrap = (a: number) => a - 360 * Math.round(a / 360);
