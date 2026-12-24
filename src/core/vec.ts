export type V2 = [number, number];
export type V3 = [number, number, number];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const mad = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const snap = (v: number, g: number) => Math.round(v / g) * g;
export interface Box { min: V3; max: V3 }
export const emptyBox = (): Box => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
export function grow(b: Box, p: V3) { for (let i = 0; i < 3; i++) { if (p[i] < b.min[i]) b.min[i] = p[i]; if (p[i] > b.max[i]) b.max[i] = p[i]; } return b; }
export const boxOf = (ps: Iterable<V3>) => { const b = emptyBox(); for (const p of ps) grow(b, p); return b; };
export const join = (a: Box, b: Box) => grow(grow({ min: [...a.min], max: [...a.max] }, b.min), b.max);

/** Quake angles (pitch, yaw, roll in degrees) as a 3x3 row-major matrix: Rz(yaw) Ry(pitch) Rx(roll). */
export type M3 = [V3, V3, V3];
export function anglesToMatrix(a: V3): M3 {
  const r = Math.PI / 180, [cp, sp, cy, sy, cr, sr] = [Math.cos(a[0] * r), Math.sin(a[0] * r), Math.cos(a[1] * r), Math.sin(a[1] * r), Math.cos(a[2] * r), Math.sin(a[2] * r)];
  return [[cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr], [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr], [-sp, cp * sr, cp * cr]];
}
export const apply = (m: M3, p: V3): V3 => [dot(m[0], p), dot(m[1], p), dot(m[2], p)];
