/** Which way things face, and which of their sides belongs on a wall or ceiling. */
import { get, withKey, type Entity } from './map.ts';
import { anglesToMatrix, apply, cross, dot, mul, norm, type M3, type V3 } from './vec.ts';
/** As EA's compiler reads it: `angles` first, then `angle` replaces the yaw; -1 is straight up, -2 straight down. An `angle` of 0 counts as none. */
export function anglesOf(e: Entity): V3 {
  const a = (get(e, 'angles') || '').trim().split(/\s+/).map(Number), r: V3 = a.length === 3 && a.every(Number.isFinite) ? [a[0], a[1], a[2]] : [0, 0, 0], k = get(e, 'angle'), y = Number(k); if (k === undefined || k.trim() === '' || !Number.isFinite(y) || y === 0) return r;
  return y === -1 ? [-90, 0, r[2]] : y === -2 ? [90, 0, r[2]] : [r[0], y, r[2]];
}
export function matrixToAngles(m: M3): V3 {
  const d = 180 / Math.PI, p = Math.asin(Math.max(-1, Math.min(1, -m[2][0]))), flat = Math.abs(Math.cos(p)) > 1e-4, y = flat ? Math.atan2(m[1][0], m[0][0]) : Math.atan2(-m[0][1], m[1][1]), r = flat ? Math.atan2(m[2][1], m[2][2]) : 0, t = (v: number) => { const x = Math.round(v * d * 100) / 100; return x === 0 ? 0 : x; };
  return [t(p), (t(y) + 360) % 360, t(r)];
}
/** Writes a direction the way EA's maps do: one `angle` where that says it all, `angles` otherwise. */
export function withFacing(e: Entity, m: M3): Entity {
  const [p, y, r] = matrixToAngles(m), one = !p && !r ? String(y) : !y && !r && Math.abs(p) === 90 ? (p > 0 ? '-2' : '-1') : null;
  return one !== null ? withKey(withKey(e, 'angles', null), 'angle', one) : withKey(withKey(e, 'angle', null), 'angles', [p, y, r].join(' '));
}
export const times = (a: M3, b: M3): M3 => a.map(r => [0, 1, 2].map(k => r[0] * b[0][k] + r[1] * b[1][k] + r[2] * b[2][k])) as M3;
/**
 * The side of a model that touches the wall, in its own axes, or null for things that stand or hang by themselves.
 * In EA's maps it is nearly always -x: 76 of 80 frosted sconces, all cage lights, switches and valves.
 */
export function backOf(model: string, min: V3, max: V3): V3 | null {
  const n = model.toLowerCase().replace(/^.*\//, ''); if (/sidemounted/.test(n)) return [0, -1, 0];
  if (/sconce|bulb_caged|cagelight|alarmbell|knob|valve|switch|e-light|clock|painting|banner|picture|poster|electricbox|gauge|rpm|powerpanel|speakerbox|gyrocompass|_eot|filter_thing/.test(n)) return [-1, 0, 0];
  // drawn from the wall outwards, and not something that stands on the ground
  return min[0] > -1 && max[0] > 0 && min[2] < -1 && max[0] - min[0] < Math.max(max[1] - min[1], max[2] - min[2]) * 2 ? [-1, 0, 0] : null;
}
/** Turns a thing so that its back lies on a surface with this normal: upright on walls. */
export function backTo(back: V3, n: V3): M3 {
  // its front points along n, its top up; on floors and ceilings the way `angle` -1 and -2 do it
  const f = mul(back, -1), top: V3 = [0, 0, 1], side = cross(top, f); let F: V3, T: V3; if (Math.abs(n[2]) > 0.7) { F = [0, 0, Math.sign(n[2])]; T = Math.abs(f[0]) > 0.5 ? [-Math.sign(n[2]), 0, 0] : [1, 0, 0]; } else { F = norm([n[0], n[1], 0]); T = [0, 0, 1]; }
  const S = cross(T, F); return [0, 1, 2].map(i => [0, 1, 2].map(k => F[i] * f[k] + T[i] * top[k] + S[i] * side[k])) as M3;
}
export const facingOf = (e: Entity) => anglesToMatrix(anglesOf(e));
/** The direction in the world that a thing's back points to. */
export const backIn = (e: Entity, back: V3) => apply(facingOf(e), back);
export const sameWay = (a: V3, b: V3) => dot(a, b) > 0.99;
