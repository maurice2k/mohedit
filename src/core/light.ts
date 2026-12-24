/**
 * The light EA's MOHlight bakes into a map, calculated here so it can be seen while building.
 *
 * Many of the numbers were measured: rooms with one lamp, one sun or a pinhole in the roof were compiled, and the numbers read back from the light map.
 * EA's tool also asks its visibility data and the tree of rooms. A map that is being edited has neither. Solid brushes
 * stand in for the tree; that something is left out because no room sees it cannot be followed.
 *
 * Maps made with q3map2 (`Lights.q3`) keep rules of their own; what is meant for them says so.
 */
import type { V3, Box } from './vec.ts';
import { sub, mul, dot, len } from './vec.ts';
import { get, vecOf, type Entity } from './map.ts';
import type { Veil } from './image.ts';
import { TABLE } from './dome.ts';

export interface Lamp { p: V3; c: V3; k: number; linear: number; range: number; spot: { d: V3; by: number; /** Never brighter than at this distance. */ near?: number } | null; reach: number }
export interface Lights { lamps: Lamp[]; ambient: V3; sun: { d: V3; c: V3 } | null; sky: V3 | null; /** Set for maps made with q3map2, which has rules of its own. */ q3?: Q3 }
/** `gamma` and `scale` turn calculated light into stored light; `bounces` as asked for on its command line. */
export interface Q3 { gamma: number; scale: number; bounces: number; /** Where the sky's light comes from. */ sky: V3[] }
/** What a sky's shader says: see Shader.sun and Shader.glow. `color` is the average of its picture. */
export interface SkyInfo { sun?: number[]; glow?: number[]; color?: V3 }
/** Light is read this far above a surface. */
export const LIFT = 1;
/** How much stronger the sun is where the sky gives no light of its own. */
export const SUN = 1.3;
const POINT = 7500, LINEAR = 1 / 8000, BRIGHT = 1 / Math.sqrt(255), PIVOT = 1 / Math.sqrt(40), RAD = Math.PI / 180;
const triple = (s: string | undefined): V3 | null => vecOf(s);
export function readLights(ents: Iterable<Entity>, skies: SkyInfo[] = []): Lights {
  /* A single character is no value to EA's tool, not even a 0. */
  const all = [...ents], world = all.find(e => get(e, 'classname') === 'worldspawn'), q3 = q3Of(world), key = (k: string) => { const v = world && get(world, k); return v && (q3 || v.length > 1) ? v : undefined; }, w = (k: string) => triple(key(k)), at = new Map<string, V3>(), lamps: Lamp[] = [];
  for (const e of all) { const t = get(e, 'targetname'), o = triple(get(e, 'origin')); if (t && o) at.set(t, o); }
  for (const e of all) {
    if (!(q3 ? /^light$/i : /^light/i).test(get(e, 'classname') || '')) continue; const p = triple(get(e, 'origin')), n = (k: string) => { const v = parseFloat(get(e, k) || ''); return Number.isFinite(v) ? v : null; }, flags = n('spawnflags') || 0; if (!p || flags & 8) continue;
    let c = triple(get(e, '_color')) || triple(get(e, 'color')) || [1, 1, 1] as V3; const top = Math.max(...c); c = top > 0 ? mul(c, 1 / top) : [1, 1, 1]; const strength = n('light') ?? n('_light') ?? 300, k = q3 ? strength * POINT : Math.trunc(strength * POINT); if (!(k > 0)) continue;
    let range = n('overbright_range') ?? 1; if (!q3) range = range > 0 ? Math.min(2.5, range) : 1; const goal = at.get(get(e, 'target') || ''), turn = triple(get(e, 'angles')), radius = n('radius'), cone = n('spot_angle'), wide = cone === null ? 0 : Math.tan((q3 ? cone : cone > 0 ? Math.min(89, cone) : 1) * RAD), near = q3 ? undefined : 16; let spot: Lamp['spot'] = null;
    if (goal) { const v = sub(goal, p), l = len(v) || 1; spot = { d: mul(v, 1 / l), by: cone !== null ? wide : ((radius ?? 64) + 16) / l, near }; }
    else if (turn) { const a = turn[0] * RAD, y = turn[1] * RAD; spot = { d: [Math.cos(a) * Math.cos(y), Math.cos(a) * Math.sin(y), -Math.sin(a)], by: cone !== null ? wide : ((radius ?? 64) + 16) / 64, near }; }
    const linear = flags & 1 ? 1 / (n('falloff') || 1) : 0; lamps.push({ p, c, k, linear, range, spot, reach: linear ? k * LINEAR / linear : farthest(k, range) });
  }
  if (q3) return q3Lights(world!, lamps, q3, skies);
  const color = w('sunlight') || w('suncolor'), dir = w('sundirection'), soft = parseFloat(world && get(world, 'sundiffuse') || ''), much = Number.isFinite(soft) ? soft : 1, sky = much > 0 ? w('sundiffusecolor') || color : null, base = parseFloat(key('ambient') || ''), tint = w('_color'), up = dir ? [Math.cos(-dir[0] * RAD) * Math.cos(dir[1] * RAD), Math.cos(-dir[0] * RAD) * Math.sin(dir[1] * RAD), Math.sin(-dir[0] * RAD)] as V3 : mul([0.45, 0.3, 0.9], 1 / Math.hypot(0.45, 0.3, 0.9));
  /* `ambient` counts only together with `_color`, and then `ambientlight` does not. The sun is stronger where the sky gives no light of its own. */ return { lamps, ambient: tint && Number.isFinite(base) ? mul(tint, base) : w('ambientlight') || [0, 0, 0], sun: color && Math.max(...color) > 0 ? { d: up, c: sky ? color : mul(color, SUN) } : null, sky: sky && mul(sky, much) };
}
/**
 * Maps from q3map2 carry its command line. It takes sun and sky from the sky's shader, not from worldspawn, and
 * does not know EA's keys. Rules from its public source; checked against the light baked into such a map: full shade is `_ambient` exactly, once
 * the gamma is applied, and the shadows fall as `q3map_sun` says.
 */
export function q3Of(world: Entity | undefined): Q3 | null {
  const line = world && get(world, '_q3map2_cmdline'); if (!world || (!line && !get(world, '_q3map2_version'))) return null; const light = (line || '').split(';').find(s => /(^|\s)-light(\s|$)/.test(s)) || '', n = (k: string, or: number) => { const v = parseFloat(new RegExp(`\\s-${k}\\s+([\\d.]+)`).exec(light)?.[1] || ''); return Number.isFinite(v) ? v : or; };
  return { gamma: Math.max(0.1, n('gamma', 1)), scale: 1 / Math.max(0.01, n('compensate', 1)), bounces: Math.min(8, Math.round(n('bounce', 0))), sky: [] };
}
function q3Lights(world: Entity, lamps: Lamp[], q3: Q3, skies: SkyInfo[]): Lights {
  const top = (c: V3): V3 => { const m = Math.max(...c); return m > 0 ? mul(c, 1 / m) : [1, 1, 1]; }, base = parseFloat(get(world, '_ambient') || get(world, 'ambient') || '') || 0, tint = triple(get(world, '_color')), s = skies.find(k => k.sun), g = skies.find(k => k.glow);
  let sun: Lights['sun'] = null; if (s) { const [r, gr, b, k, deg, el] = s.sun!; sun = { d: [Math.cos(el * RAD) * Math.cos(deg * RAD), Math.cos(el * RAD) * Math.sin(deg * RAD), Math.sin(el * RAD)], c: mul(top([r, gr, b]), k) }; }
  return { lamps, ambient: mul(tint ? top(tint) : [1, 1, 1], base), sun, sky: g ? mul(top(g.color || [1, 1, 1]), g.glow![0]) : null, q3: { ...q3, sky: g ? rings(g.glow![1]) : [] } };
}
/** Calculated light as it is stored. Only maps from q3map2 have a curve; for the others nothing changes. */
export const stored = (L: Lights, v: number) => L.q3 ? 255 * Math.pow(Math.max(0, v) / 255, 1 / L.q3.gamma) * L.q3.scale : v;
/** Brightness of a lamp straight on. `overbright_range` moves and stretches the distance between two fixed levels, 255 and 40. */
export function strength(k: number, range: number, d: number) { const u = d / Math.sqrt(k); if (range === 1) return 1 / (u * u); const w = BRIGHT + (u - range * BRIGHT) * (PIVOT - BRIGHT) / (PIVOT - range * BRIGHT || 1e-9); return 1 / (w * w || 1e-9); }
/** Beyond this a lamp adds less than a quarter of one step. */
function farthest(k: number, range: number) { let d = Math.sqrt(k / 0.25); for (let i = 0; i < 24 && strength(k, range, d) > 0.25; i++) d *= 1.3; while (d > 8 && strength(k, range, d * 0.9) < 0.25) d *= 0.9; return d; }
/** What a lamp adds at a point, before asking whether anything is in between. */
export function lampAt(l: Lamp, p: V3, n: V3): number {
  const x = l.p[0] - p[0], y = l.p[1] - p[1], z = l.p[2] - p[2], d2 = x * x + y * y + z * z; if (d2 > l.reach * l.reach) return 0; const d = Math.sqrt(d2) || 0.01, near = l.spot?.near || 0, a = (x * n[0] + y * n[1] + z * n[2]) / d; if (a <= 0) return 0;
  let v = l.linear ? l.k * LINEAR * a - d * l.linear : strength(l.k, l.range, d < near ? near : d) * a; if (v <= 0) return 0;
  if (l.spot) { const s = l.spot, h = -(x * s.d[0] + y * s.d[1] + z * s.d[2]); if (h <= 0) return 0; const r = Math.sqrt(Math.max(0, d2 - h * h)), edge = s.by * h; if (r >= edge) return 0; if (r > edge - 32) v *= (edge - r) / 32; }
  return v;
}

/** The directions the sky shines from. `q` is the coarsest quality that uses it: a quarter, half, or all of EA's table. */
export const DOME: { d: V3; q: 0 | 1 | 2 }[] = TABLE.flatMap((d, i) => d[2] >= -0.3 ? [{ d, q: i % 4 ? i % 2 ? 2 : 1 : 0 } as const] : []);
export const SKYPART = [4, 2, 1].map(f => f * 2.3 / 92);
/** The directions q3map2's sky shines from, all equally strong: rings, finer with more iterations, and one straight up. */
export function rings(iterations: number): V3[] { const n = Math.max(2, Math.min(8, Math.round(iterations) || 2)), round = (n - 1) * 4, high = n - 1, out: V3[] = []; for (let i = 0; i < high; i++) for (let k = 0; k < round; k++) { const e = 90 / n * (i + 0.5) * RAD, y = 2 * Math.PI / round * (k + i / high); out.push([Math.cos(e) * Math.cos(y), Math.cos(e) * Math.sin(y), Math.sin(e)]); } out.push([0, 0, 1]); return out; }
/** Colours are kept when light is too strong: all three are scaled until the largest is 127. */
export function toByte(c: V3): V3 { const t = Math.max(c[0], c[1], c[2]), k = t > 127 ? 127 / t : 1; return [Math.floor(c[0] * k), Math.floor(c[1] * k), Math.floor(c[2] * k)]; }

/* ---- what stands in the way ---- */
/**
 * What an item is. The first three follow the rules of q3map2, the others those of MOHlight:
 * a whole solid; a solid that stops light only through its drawn sides, because it is no part of the room tree;
 * a triangle; one with holes; a square of terrain.
 */
export const KIND = { solid: 0, triangle: 1, veil: 2, wall: 3, detail: 4, facet: 5, grate: 6, ground: 7 } as const;
/** Set in a detail solid's number of sides if light points may lie inside it: fences, clips and the like. */
const AIRY = 1 << 16;
/** Solids and triangles in a tree. Numbers sit in flat arrays, so a worker can take the tree as it is. */
export interface Blockers { box: Float32Array; node: Int32Array; kind: Int32Array; data: Float64Array; tag: Int32Array; veils: Veil[]; /** Where the tree of the sky's faces begins; -1 if the map has no sky. */ sky: number }
export class Builder {
  private items: { b: Box; k: number; a: number; n: number; tag: number }[] = []; private above: typeof this.items = []; private data: number[] = []; veils: Veil[] = [];
  /** `open` names the sides nobody sees: light that enters and leaves through such sides passes. */
  solid(planes: { n: V3; d: number }[], box: Box, open?: (side: number) => boolean, tag = -1) { this.items.push({ b: box, k: 0, a: this.data.length, n: planes.length, tag }); planes.forEach((p, i) => this.data.push(p.n[0], p.n[1], p.n[2], p.d, open?.(i) ? 1 : 0)); }
  /** A triangle that lets light through where its picture is transparent. */
  veil(a: V3, b: V3, c: V3, st: number[], veil: number) { this.triangle(a, b, c); const it = this.items[this.items.length - 1]; it.k = 2; it.n = veil; this.data.push(...st); }
  triangle(a: V3, b: V3, c: V3, tag = -1) { const e = sub(b, a), f = sub(c, a); this.items.push({ b: { min: [0, 1, 2].map(i => Math.min(a[i], b[i], c[i])) as V3, max: [0, 1, 2].map(i => Math.max(a[i], b[i], c[i])) as V3 }, k: 1, a: this.data.length, n: 0, tag }); this.data.push(...a, ...e, ...f); }
  /** A brush of the room tree. */
  wall(planes: { n: V3; d: number }[], box: Box) { this.solid(planes, box); this.items[this.items.length - 1].k = KIND.wall; }
  /** A brush that is only looked at. `airy`: light points may lie inside. */
  detail(planes: { n: V3; d: number }[], box: Box, open: (side: number) => boolean, airy: boolean) { this.solid(planes, pad(box), open); const it = this.items[this.items.length - 1]; it.k = KIND.detail; if (airy) it.n |= AIRY; }
  facet(a: V3, b: V3, c: V3) { this.triangle(a, b, c); const it = this.items[this.items.length - 1]; it.k = KIND.facet; it.b = pad(it.b); }
  grate(a: V3, b: V3, c: V3, st: number[], veil: number) { this.veil(a, b, c, st, veil); const it = this.items[this.items.length - 1]; it.k = KIND.grate; it.b = pad(it.b); }
  /** A face of the sky, as an outline. */
  sky(v: V3[]) { for (let i = 1; i < v.length - 1; i++) { this.facet(v[0], v[i], v[i + 1]); this.above.push(this.items.pop()!); } }
  /** One square of terrain with its lower left corner at x, y. `z` holds the corners 00, 10, 01, 11. `how`: 1 if it is split the other way, 2 and 4 if its first and second triangle are there. `low` is the lowest point around. */
  ground(x: number, y: number, z: number[], how: number, low: number) { this.items.push({ b: { min: [x - 0.1, y - 0.1, Math.min(low, ...z) - 0.1], max: [x + 64.1, y + 64.1, Math.max(...z) + 0.2] }, k: KIND.ground, a: this.data.length, n: how, tag: -1 }); this.data.push(x, y, ...z); }
  done(): Blockers {
    const below = this.items.length, it = this.items.concat(this.above), order = it.map((_, i) => i), box: number[] = [], node: number[] = []; const mid = it.map(x => [0, 1, 2].map(k => (x.b.min[k] + x.b.max[k]) / 2));
    const make = (lo: number, hi: number): number => { const me = node.length / 2, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = lo; i < hi; i++) { const x = it[order[i]].b, m = mid[order[i]]; for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], x.min[k]); b[k + 3] = Math.max(b[k + 3], x.max[k]); c[k] = Math.min(c[k], m[k]); c[k + 3] = Math.max(c[k + 3], m[k]); } } box.push(b[0] - 0.01, b[1] - 0.01, b[2] - 0.01, b[3] + 0.01, b[4] + 0.01, b[5] + 0.01); node.push(0, 0); if (hi - lo <= 3) { node[me * 2] = -1 - lo; node[me * 2 + 1] = hi - lo; return me; } const s = [0, 1, 2].map(k => c[k + 3] - c[k]), ax = s[0] >= s[1] && s[0] >= s[2] ? 0 : s[1] >= s[2] ? 1 : 2, part = order.slice(lo, hi).sort((p, q) => mid[p][ax] - mid[q][ax]); for (let i = lo; i < hi; i++) order[i] = part[i - lo]; const h = (lo + hi) >> 1; make(lo, h); node[me * 2] = make(h, hi); return me; };
    if (below) make(0, below); else if (it.length) { box.push(1, 1, 1, -1, -1, -1); node.push(-1, 0); } const sky = this.above.length ? make(below, it.length) : -1, kind = new Int32Array(it.length * 3); order.forEach((o, i) => { kind[i * 3] = it[o].k; kind[i * 3 + 1] = it[o].a; kind[i * 3 + 2] = it[o].n; }); return { box: Float32Array.from(box), node: Int32Array.from(node), kind, data: Float64Array.from(this.data), tag: Int32Array.from(order, o => it[o].tag), veils: this.veils, sky };
  }
}
const pad = (b: Box): Box => ({ min: b.min.map(v => v - 0.1) as V3, max: b.max.map(v => v + 0.1) as V3 });
const stack = new Int32Array(128);
/** What a picture lets through at a place on its triangle. */
function clear(t: Blockers, i: number, u: number, w: number) { const { kind, data } = t, o = kind[i * 3 + 1], m = t.veils[kind[i * 3 + 2]], S = data[o + 9] + (data[o + 11] - data[o + 9]) * u + (data[o + 13] - data[o + 9]) * w, T = data[o + 10] + (data[o + 12] - data[o + 10]) * u + (data[o + 14] - data[o + 10]) * w; return 1 - m.a[Math.floor((T - Math.floor(T)) * m.h) * m.w + Math.floor((S - Math.floor(S)) * m.w)] / 255; }
/** A face whose plane is closer than 1 unit to either end of a ray does not stop it. Exactly 1 is common and has to count, whatever the last digits say. */
const BESIDE = 0.999;
const none = 1e9;
/** Where a segment meets terrain with this plane, as a part of its length. Terrain counts from above only, and whoever is a little below it sees nothing. */
const dip = (a: number, b: number) => a <= 0 ? b > 0 ? none : a >= -32 || b >= -32 ? 0 : none : b >= 0.125 || b >= a ? none : Math.max(0, (a - 0.125) / (a - b));
/** Where a ray meets an item of MOHlight's kinds; `none` if it does not. The segment has the length `seg`. `at` receives the place on a triangle. */
const at = [0, 0];
function meets(t: Blockers, i: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number, seg: number): number {
  const { kind, data } = t, k0 = kind[i * 3], o = kind[i * 3 + 1];
  if (k0 === KIND.wall) { let t0 = 0, t1 = seg; for (let k = o, end = o + kind[i * 3 + 2] * 5; k < end; k += 5) { const q = data[k] * dx + data[k + 1] * dy + data[k + 2] * dz, r = data[k + 3] - (data[k] * px + data[k + 1] * py + data[k + 2] * pz); if (q > -1e-7 && q < 1e-7) { if (r < 0) return none; } else if (q < 0) { const u = r / q; if (u > t0) t0 = u; } else { const u = r / q; if (u < t1) t1 = u; } if (t0 > t1) return none; } return t1 - t0 > 0.02 ? t0 : none; }
  if (k0 === KIND.detail) {
    /* Light is stopped where it enters or leaves through a drawn side. As with every face, one whose plane is within 1 unit of either end does not count. */
    let t0 = -none, t1 = none, in0 = none, out1 = none; for (let k = o, end = o + (kind[i * 3 + 2] & 0xffff) * 5; k < end; k += 5) { const q = data[k] * dx + data[k + 1] * dy + data[k + 2] * dz, d = data[k] * px + data[k + 1] * py + data[k + 2] * pz - data[k + 3]; if (q > -1e-7 && q < 1e-7) { if (d > 0.1) return none; continue; } const u = (0.1 - d) / q, e = d + q * seg, w = data[k + 4] || Math.abs(d) < BESIDE || Math.abs(e) < BESIDE ? none : u; if (q < 0) { if (u > t0) { t0 = u; in0 = w; } } else if (u < t1) { t1 = u; out1 = w; } if (t0 > t1) return none; }
    return in0 > 0 && in0 < none ? in0 : out1 > 0 ? out1 : none;
  }
  if (k0 === KIND.ground) {
    const x = data[o], y = data[o + 1], a = data[o + 2], b = data[o + 3], c = data[o + 4], d = data[o + 5], how = kind[i * 3 + 2], odd = how & 1, X = px - x, Y = py - y, ex = X + dx * seg, ey = Y + dy * seg, ez = pz + dz * seg;
    const f = (sx: number, sy: number, z0: number) => { const l = Math.sqrt(sx * sx + sy * sy + 1); return dip((pz - z0 - sx * X - sy * Y) / l, (ez - z0 - sx * ex - sy * ey) / l); };
    /* The first triangle lies on the side of high y, the second on that of low y. */ const sx1 = (d - c) / 64, sy1 = odd ? (d - b) / 64 : (c - a) / 64, z1 = odd ? d - (sx1 + sy1) * 64 : a, sx2 = (b - a) / 64, sy2 = odd ? (c - a) / 64 : (d - b) / 64, one = how & 2 ? f(sx1, sy1, z1) : none, two = how & 4 ? f(sx2, sy2, a) : none;
    const far = odd ? a : b, below = far < z1 + (odd ? 0 : sx1 * 64), r = (how & 6) === 6 ? below ? Math.max(one, two) : Math.min(one, two) : Math.min(one, two); if (r === none) return none; const u = X + (ex - X) * r, v = Y + (ey - Y) * r; if (!(u >= 0 && v >= 0 && u <= 64 && v <= 64)) return none; if ((how & 6) !== 6) { const s = odd ? u + v - 64 : v - u; if (how & 2 ? s < 0 : s > 0) return none; } return r * seg;
  }
  const ex = data[o + 3], ey = data[o + 4], ez = data[o + 5], fx = data[o + 6], fy = data[o + 7], fz = data[o + 8], hx = dy * fz - dz * fy, hy = dz * fx - dx * fz, hz = dx * fy - dy * fx, k = ex * hx + ey * hy + ez * hz; if (k > -1e-7 && k < 1e-7) return none; const sx = px - data[o], sy = py - data[o + 1], sz = pz - data[o + 2], u = (sx * hx + sy * hy + sz * hz) / k; if (u < -1e-5 || u > 1.00001) return none; const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, w = (dx * qx + dy * qy + dz * qz) / k; if (w < -1e-5 || u + w > 1.00001) return none;
  const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx, l = Math.sqrt(nx * nx + ny * ny + nz * nz), d = (nx * sx + ny * sy + nz * sz) / l, q = (nx * dx + ny * dy + nz * dz) / l, e = d + q * seg; if (Math.abs(d) < BESIDE || Math.abs(e) < BESIDE) return none; const r = (0.1 - d) / q; if (r <= 0 || r >= seg) return none; at[0] = u; at[1] = w; return r;
}
/** How far the sky is in this direction; 0 if none is met. */
function skyward(t: Blockers, px: number, py: number, pz: number, dx: number, dy: number, dz: number): number {
  const { box, node } = t, ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30); let best = SKYFAR, sp = 0; stack[sp++] = t.sky;
  while (sp) { const n = stack[--sp], b = n * 6; let a = (box[b] - px) * ix, c = (box[b + 3] - px) * ix, lo = 0, hi = best; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; a = (box[b + 1] - py) * iy; c = (box[b + 4] - py) * iy; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; a = (box[b + 2] - pz) * iz; c = (box[b + 5] - pz) * iz; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; if (lo > hi) continue; const v = node[n * 2]; if (v > 0) { stack[sp++] = v; stack[sp++] = n + 1; continue; } for (let i = -1 - v, e = i + node[n * 2 + 1]; i < e; i++) best = Math.min(best, meets(t, i, px, py, pz, dx, dy, dz, SKYFAR)); }
  return best < SKYFAR ? best : 0;
}
const SKYFAR = 16384;
/** Light from the sky or the sun: the first thing on the way has to be a face of the sky. A map that has no sky yet is taken to be open. */
export function fromSky(t: Blockers, p: V3, d: V3, bare: boolean): number { let far = SKYFAR; if (t.sky >= 0) { far = skyward(t, p[0], p[1], p[2], d[0], d[1], d[2]); if (!far) return 0; } return passes(t, p[0], p[1], p[2], d[0], d[1], d[2], far, SKYFAR, bare); }
/** How much light gets from p to p + d * far, from 0 to 1. The way as a whole is `seg` long. `bare`: transparent pictures do not dim it. */
export function passes(t: Blockers, px: number, py: number, pz: number, dx: number, dy: number, dz: number, far: number, seg = far, bare = false): number {
  const { box, node, kind, data } = t; let left = 1; if (!node.length) return 1; const ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30); let sp = 0; stack[sp++] = 0;
  while (sp) {
    const n = stack[--sp], b = n * 6; let a = (box[b] - px) * ix, c = (box[b + 3] - px) * ix, lo = 0, hi = far; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; a = (box[b + 1] - py) * iy; c = (box[b + 4] - py) * iy; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; a = (box[b + 2] - pz) * iz; c = (box[b + 5] - pz) * iz; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; if (lo > hi) continue;
    const v = node[n * 2]; if (v > 0) { stack[sp++] = v; stack[sp++] = n + 1; continue; }
    for (let i = -1 - v, e = i + node[n * 2 + 1]; i < e; i++) {
      const o = kind[i * 3 + 1]; if (kind[i * 3] > 2) { if (kind[i * 3] === KIND.grate && bare) continue; if (meets(t, i, px, py, pz, dx, dy, dz, seg) >= far) continue; if (kind[i * 3] !== KIND.grate) return 0; left *= clear(t, i, at[0], at[1]); if (!left) return 0; continue; }
      if (kind[i * 3] === 0) { let t0 = 0, t1 = far, k = o, in0 = 0, out1 = 0; const end = o + kind[i * 3 + 2] * 5; for (; k < end; k += 5) { const q = data[k] * dx + data[k + 1] * dy + data[k + 2] * dz, r = data[k + 3] - (data[k] * px + data[k + 1] * py + data[k + 2] * pz); if (q > -1e-9 && q < 1e-9) { if (r < 0) break; } else if (q < 0) { const u = r / q; if (u > t0) { t0 = u; in0 = data[k + 4]; } } else { const u = r / q; if (u < t1) { t1 = u; out1 = data[k + 4]; } } if (t0 > t1) break; } if (k >= end && t1 - t0 > 0.02 && !(in0 && out1)) return 0; }
      else { const ex = data[o + 3], ey = data[o + 4], ez = data[o + 5], fx = data[o + 6], fy = data[o + 7], fz = data[o + 8], hx = dy * fz - dz * fy, hy = dz * fx - dx * fz, hz = dx * fy - dy * fx, k = ex * hx + ey * hy + ez * hz; if (k > -1e-9 && k < 1e-9) continue; const sx = px - data[o], sy = py - data[o + 1], sz = pz - data[o + 2], u = (sx * hx + sy * hy + sz * hz) / k; if (u < 0 || u > 1) continue; const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, w = (dx * qx + dy * qy + dz * qz) / k; if (w < 0 || u + w > 1) continue; const r = (fx * qx + fy * qy + fz * qz) / k; if (r <= 0.05 || r >= far) continue; if (kind[i * 3] === 1) return 0; left *= clear(t, i, u, w); if (left < 0.01) return 0; }
    }
  }
  return left;
}
/** What `trace` found: how far away, the item's tag and, for a solid, which of its sides. */
export const hit = { t: 0, tag: -1, side: -1 };
/** The first surface a ray meets. False if there is none; transparent pictures are ignored. */
export function trace(t: Blockers, px: number, py: number, pz: number, dx: number, dy: number, dz: number, far: number): boolean {
  const { box, node, kind, data, tag } = t; let found = false; if (!node.length) return false; const ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30); let sp = 0; stack[sp++] = 0;
  while (sp) {
    const n = stack[--sp], b = n * 6; let a = (box[b] - px) * ix, c = (box[b + 3] - px) * ix, lo = 0, hi = far; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; a = (box[b + 1] - py) * iy; c = (box[b + 4] - py) * iy; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; a = (box[b + 2] - pz) * iz; c = (box[b + 5] - pz) * iz; if (a > c) { const s = a; a = c; c = s; } if (a > lo) lo = a; if (c < hi) hi = c; if (lo > hi) continue;
    const v = node[n * 2]; if (v > 0) { if (dx + dy + dz > 0) { stack[sp++] = v; stack[sp++] = n + 1; } else { stack[sp++] = n + 1; stack[sp++] = v; } continue; }
    for (let i = -1 - v, e = i + node[n * 2 + 1]; i < e; i++) {
      const o = kind[i * 3 + 1]; if (kind[i * 3] === 0) { let t0 = 0, t1 = far, k = o, in0 = 0, out1 = 0, side = -1; const end = o + kind[i * 3 + 2] * 5; for (; k < end; k += 5) { const q = data[k] * dx + data[k + 1] * dy + data[k + 2] * dz, r = data[k + 3] - (data[k] * px + data[k + 1] * py + data[k + 2] * pz); if (q > -1e-9 && q < 1e-9) { if (r < 0) break; } else if (q < 0) { const u = r / q; if (u > t0) { t0 = u; in0 = data[k + 4]; side = (k - o) / 5; } } else { const u = r / q; if (u < t1) { t1 = u; out1 = data[k + 4]; } } if (t0 > t1) break; } if (k >= end && t1 - t0 > 0.02 && !(in0 && out1)) { far = t0; hit.t = t0; hit.tag = tag[i]; hit.side = side; found = true; } }
      else if (kind[i * 3] === 1) { const ex = data[o + 3], ey = data[o + 4], ez = data[o + 5], fx = data[o + 6], fy = data[o + 7], fz = data[o + 8], hx = dy * fz - dz * fy, hy = dz * fx - dx * fz, hz = dx * fy - dy * fx, k = ex * hx + ey * hy + ez * hz; if (k > -1e-9 && k < 1e-9) continue; const sx = px - data[o], sy = py - data[o + 1], sz = pz - data[o + 2], u = (sx * hx + sy * hy + sz * hz) / k; if (u < 0 || u > 1) continue; const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, w = (dx * qx + dy * qy + dz * qz) / k; if (w < 0 || u + w > 1) continue; const r = (fx * qx + fy * qy + fz * qz) / k; if (r <= 0.05 || r >= far) continue; far = r; hit.t = r; hit.tag = tag[i]; hit.side = -1; found = true; }
    }
  }
  return found;
}
/** Is the point inside a solid? For MOHlight, touching the brushes of the room tree is enough; into others it has to be 0.1 deep. */
export const buried = (t: Blockers, p: V3, /** Asks only for the room tree. */ walls = false) => { const { box, node, kind, data } = t; if (!node.length) return false; let sp = 0; stack[sp++] = 0; while (sp) { const n = stack[--sp], b = n * 6; if (p[0] < box[b] || p[1] < box[b + 1] || p[2] < box[b + 2] || p[0] > box[b + 3] || p[1] > box[b + 4] || p[2] > box[b + 5]) continue; const v = node[n * 2]; if (v > 0) { stack[sp++] = v; stack[sp++] = n + 1; continue; } for (let i = -1 - v, e = i + node[n * 2 + 1]; i < e; i++) { const c = kind[i * 3]; if (c !== KIND.solid && c !== KIND.wall && (c !== KIND.detail || walls || kind[i * 3 + 2] & AIRY)) continue; let k = kind[i * 3 + 1]; const end = k + kind[i * 3 + 2] * 5, deep = c === KIND.solid ? 0.01 : c === KIND.wall ? -1e-3 : 0.1; for (; k < end; k += 5) if (data[k] * p[0] + data[k + 1] * p[1] + data[k + 2] * p[2] > data[k + 3] - deep) break; if (k >= end) return true; } } return false; };
const FAR = 60000;
/** Direct light at a point just above a surface. `lamps` may be a shorter list of those within reach. */
export function lightAt(L: Lights, t: Blockers, p: V3, n: V3, quality: 0 | 1 | 2, sky: boolean, lamps = L.lamps): V3 {
  let r = L.ambient[0], g = L.ambient[1], b = L.ambient[2];
  for (const l of lamps) { const v = lampAt(l, p, n); if (v <= 1) continue; const x = l.p[0] - p[0], y = l.p[1] - p[1], z = l.p[2] - p[2], d = Math.sqrt(x * x + y * y + z * z); const o = passes(t, p[0], p[1], p[2], x / d, y / d, z / d, d) * v; r += o * l.c[0]; g += o * l.c[1]; b += o * l.c[2]; }
  if (L.sun) { const s = L.sun, a = dot(s.d, n); if (a > (L.q3 ? 0 : 1e-4)) { const k = a * (L.q3 ? passes(t, p[0], p[1], p[2], s.d[0], s.d[1], s.d[2], FAR) : fromSky(t, p, s.d, false)); r += s.c[0] * k; g += s.c[1] * k; b += s.c[2] * k; } }
  if (sky && L.sky && L.q3) { let k = 0; for (const o of L.q3.sky) { const a = dot(o, n); if (a > 0) k += a * passes(t, p[0], p[1], p[2], o[0], o[1], o[2], FAR); } k /= L.q3.sky.length; r += L.sky[0] * k; g += L.sky[1] * k; b += L.sky[2] * k; }
  else if (sky && L.sky) { /* The sky is looked at from one step further out. */ let k = 0; const q: V3 = [p[0] + n[0], p[1] + n[1], p[2] + n[2]]; for (const o of DOME) { if (o.q > quality) continue; const a = dot(o.d, n); if (a > 0) k += (0.5 + 0.5 * a) * fromSky(t, q, o.d, true); } k *= SKYPART[quality]; r += L.sky[0] * k; g += L.sky[1] * k; b += L.sky[2] * k; }
  return [r, g, b];
}
