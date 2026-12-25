/** Buildings: walls, floors, openings and stairs as the mapper thinks of them, turned into brushes. */
import type { V2, V3 } from './vec.ts';
import { cross, norm, sub as sub3, dot as dot3, clamp } from './vec.ts';
import { faceFrom, fitTexture, planeOf, subtract, solidOf, prismFaces } from './geom.ts';
import { DETAIL, type Face } from './map.ts';
import type { Slot } from './masonry.ts';

/** A door that opens. `right` puts the hinges on the other side; `double` makes two that open together. */
export interface Leaf { tex: string; double?: boolean; right?: boolean }
export interface Opening { id: number; k: string; kind: 'door' | 'window'; u: number; w: number; h: number; sill: number; leaf?: Leaf }
/** One moving door: an entity with the leaf and an invisible brush that marks the hinge. */
export interface DoorEnt { kv: [string, string][]; leaf: Face[]; hinge: Face[] }
export interface InnerWall { id: number; s: number; a: V2; b: V2 }
export interface Stairs { id: number; s: number; at: V2; dir: number; w: number }
export interface Building { n: number; z: number; pts: V2[]; st: number; h: number; t: number; roof: 'flat' | 'gable' | 'hip'; rh: number; tex: Record<string, string>; paint: Record<string, string>; inner: InnerWall[]; open: Opening[]; stairs: Stairs[] }
export interface Ref { k?: string; o?: number; stair?: number; slab?: number; roof?: 1 }
export interface GenBrush { /** Of a garden wall: what this is. */ slot?: Slot; faces: Face[]; k: [string, string][]; ref: Ref; lvl: number; hole?: true; door?: DoorEnt }
export const FLOOR = 8, CAULK = 'common/caulk', STEP = 8, TREAD = 12;
export const newBuilding = (pts: V2[], h: number, z: number): Building => { const b: Building = { n: 1, z, pts, st: 1, h, t: 16, roof: 'gable', rh: 112, tex: { out: 'general_structure/brickwall_set3', in: 'general_structure/plasterwall2sml', floor: 'central_europe/flrwood2', ceil: 'general_structure/plasterwall2inter', roof: 'misc_outside/tileroof1', frame: 'mohcommon/woodpost_1drk', step: 'central_europe/flrwood2' }, paint: {}, inner: [], open: [], stairs: [] }; if (!roofOk(b, 'gable')) b.roof = roofOk(b, 'hip') ? 'hip' : 'flat'; return b; };

const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]], dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1], cr = (a: V2, b: V2) => a[0] * b[1] - a[1] * b[0];
export const len2 = (a: V2) => Math.hypot(a[0], a[1]);
export const along = (o: V2, d: V2, u: number, n: V2 = [0, 0], w = 0): V2 => [o[0] + d[0] * u + n[0] * w, o[1] + d[1] * u + n[1] * w];
export const area = (p: V2[]) => p.reduce((s, a, i) => s + cr(a, p[(i + 1) % p.length]), 0) / 2;
export const convex = (p: V2[]) => p.every((a, i) => cr(sub(p[(i + 1) % p.length], a), sub(p[(i + 2) % p.length], p[(i + 1) % p.length])) > -0.01);
export const inside = (q: V2, p: V2[]) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > q[1]) !== (p[j][1] > q[1]) && q[0] < (p[j][0] - p[i][0]) * (q[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
export const nearest = (q: V2, a: V2, b: V2): V2 => { const d = sub(b, a), l = dot(d, d) || 1, t = clamp(dot(sub(q, a), d) / l, 0, 1); return [a[0] + d[0] * t, a[1] + d[1] * t]; };
export function offset(p: V2[], t: number): V2[] { return p.map((c, i) => { const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length], d = sub(c, a), e = sub(b, c), l = len2(d), m = len2(e), n: V2 = [-d[1] / l, d[0] / l], o: V2 = [-e[1] / m, e[0] / m], k = 1 + dot(n, o); return k < 0.05 ? c : [c[0] + (n[0] + o[0]) * t / k, c[1] + (n[1] + o[1]) * t / k]; }); }
export function simple(p: V2[]) { const n = p.length, x = (p: V2, q: V2, r: V2) => cr(sub(q, p), sub(r, p)); for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (!i && j === n - 1) continue; const a = p[i], b = p[i + 1], c = p[j], d = p[(j + 1) % n]; if (x(a, b, c) * x(a, b, d) <= 0 && x(c, d, a) * x(c, d, b) <= 0) return false; } return true; }
export function tidyOutline(p: V2[]) { p = p.filter((a, i) => len2(sub(a, p[(i + 1) % p.length])) > 1); p = p.filter((a, i) => Math.abs(cr(sub(a, p[(i + p.length - 1) % p.length]), sub(p[(i + 1) % p.length], a))) > 1); return area(p) < 0 ? p.reverse() : p; }
export function outlineOk(p: V2[], t = 16) { if (p.length < 3 || !simple(p) || p.some((a, i) => len2(sub(a, p[(i + 1) % p.length])) < 48)) return false; const q = offset(p, t); return simple(q) && area(q) > 1024 && p.every((a, i) => dot(sub(p[(i + 1) % p.length], a), sub(q[(i + 1) % p.length], q[i])) > 0); }
/** Splits an outline into convex parts: ear clipping, then merging. */
export function convexParts(p: V2[]): V2[][] {
  if (convex(p)) return [p]; const left = p.map((_, i) => i), r: V2[][] = [];
  while (left.length > 3) { let cut = -1; for (let i = 0; i < left.length; i++) { const a = p[left[(i + left.length - 1) % left.length]], b = p[left[i]], c = p[left[(i + 1) % left.length]]; if (cr(sub(b, a), sub(c, b)) <= 0) continue; if (left.some(k => { const q = p[k]; return q !== a && q !== b && q !== c && cr(sub(b, a), sub(q, a)) >= 0 && cr(sub(c, b), sub(q, b)) >= 0 && cr(sub(a, c), sub(q, c)) >= 0; })) continue; r.push([a, b, c]); cut = i; break; } if (cut < 0) break; left.splice(cut, 1); }
  if (left.length === 3) r.push(left.map(i => p[i])); const turn = (l: V2[], k: number) => [...l.slice(k), ...l.slice(0, k)];
  for (let again = true; again;) { again = false; outer: for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) for (let x = 0; x < r[i].length; x++) { const a = r[i][x], b = r[i][(x + 1) % r[i].length], y = r[j].findIndex((q, k) => q === b && r[j][(k + 1) % r[j].length] === a); if (y < 0) continue; const m = [...turn(r[i], (x + 1) % r[i].length), ...turn(r[j], (y + 1) % r[j].length).slice(1, -1)]; if (convex(m)) { r[i] = m; r.splice(j, 1); again = true; break outer; } } }
  return r;
}

export interface Frame { o: V2; d: V2; n: V2; L: number; lo: number; hi: number; t: number; s: number; q0: number; q1: number; off: number }
export const floorZ = (b: Building, s: number) => b.z + s * (b.h + FLOOR) + FLOOR;
export function frame(b: Building, k: string): Frame | null {
  if (k[0] === 'i') { const w = b.inner.find(x => 'i' + x.id === k); if (!w) return null; const v = sub(w.b, w.a), L = len2(v), d: V2 = [v[0] / L, v[1] / L], n: V2 = [-d[1], d[0]]; return { o: along(w.a, d, 0, n, -4), d, n, L, lo: 6, hi: L - 6, t: 8, s: w.s, q0: 0, q1: L, off: 0 }; }
  const [i, s] = k.slice(1).split(':').map(Number), N = b.pts.length, a = b.pts[i], c = b.pts[(i + 1) % N]; if (!a || s >= b.st) return null;
  const v = sub(c, a), L = len2(v), d: V2 = [v[0] / L, v[1] / L], n: V2 = [-d[1], d[0]], q = offset(b.pts, b.t), q0 = dot(sub(q[i], a), d), q1 = dot(sub(q[(i + 1) % N], a), d); let off = -dot(a, d); for (let j = 0; j < i; j++) off += len2(sub(b.pts[j + 1], b.pts[j]));
  return { o: a, d, n, L, lo: Math.max(0, q0) + 4, hi: Math.min(L, q1) - 4, t: b.t, s, q0, q1, off };
}
export function fitOpening(b: Building, o: Opening, f: Frame): Opening { const w = Math.min(o.w, f.hi - f.lo), h = Math.min(o.h, b.h - 4), sill = o.kind === 'door' ? 0 : clamp(o.sill, 4, b.h - h - 4); return { ...o, w, h, sill, u: clamp(o.u, f.lo + w / 2, f.hi - w / 2) }; }
export const clash = (b: Building, o: Opening, f: Frame) => b.open.some(x => { if (x.id === o.id || x.k !== o.k) return false; const y = fitOpening(b, x, f); return Math.abs(y.u - o.u) < (y.w + o.w) / 2 + 4; });
/** What an inner wall can end at: the inner faces of the outer walls and the middle of other inner walls. */
const stops = (b: Building, s: number, skip = -1): { a: V2; b: V2; outer: boolean }[] => { const q = offset(b.pts, b.t); return [...q.map((a, i) => ({ a, b: q[(i + 1) % q.length], outer: true })), ...b.inner.filter(w => w.s === s && w.id !== skip).map(w => ({ a: w.a, b: w.b, outer: false }))]; };
/** How far along a line it meets a segment; the segment may fall short by a unit. */
function meet(o: V2, d: V2, a: V2, c: V2): number | null { const e = sub(c, a), k = cr(d, e), l = len2(e); if (Math.abs(k) < 1e-6 * l || !l) return null; const v = sub(a, o), t = cr(v, e) / k, m = cr(v, d) / k * l; return m >= -1 && m <= l + 1 ? t : null; }
/** Where an inner wall from `a` toward `p` ends: on the nearest wall within reach, and never outside the building. */
export function wallEnd(b: Building, s: number, a: V2, p: V2, reach: number): V2 | null {
  let v = sub(p, a); if (Math.abs(v[0]) <= reach && Math.abs(v[1]) > reach) v = [0, v[1]]; else if (Math.abs(v[1]) <= reach && Math.abs(v[0]) > reach) v = [v[0], 0]; let L = len2(v); if (L < 1) return null;
  const d: V2 = [v[0] / L, v[1] / L], at = stops(b, s).map(w => ({ t: meet(a, d, w.a, w.b), outer: w.outer })).filter((x): x is { t: number; outer: boolean } => x.t !== null && x.t > 2), max = Math.min(...at.filter(x => x.outer).map(x => x.t)); L = Math.min(L, max); if (!inside(along(a, d, L / 2), offset(b.pts, b.t - 1))) return null;
  const n = at.filter(x => x.t <= max && Math.abs(x.t - L) <= reach).sort((x, y) => Math.abs(x.t - L) - Math.abs(y.t - L))[0]; return along(a, d, n ? n.t : L).map(Math.round) as V2;
}
/** The piece of an inner wall around `u` that lies between the walls crossing it; null if nothing crosses it. */
export function trimPiece(b: Building, id: number, u: number): [number, number] | null {
  const w = b.inner.find(x => x.id === id); if (!w) return null; const v = sub(w.b, w.a), L = len2(v), cuts = stops(b, w.s, id).map(x => meet(w.a, [v[0] / L, v[1] / L], x.a, x.b)).filter((t): t is number => t !== null && t > 2 && t < L - 2); if (!cuts.length) return null;
  return [Math.max(0, ...cuts.filter(t => t <= u)), Math.min(L, ...cuts.filter(t => t > u))];
}
/** Removes that piece. Openings stay where they are, on whichever part they end up. */
export function trimWall(b: Building, id: number, lo: number, hi: number) {
  const i = b.inner.findIndex(x => x.id === id), w = b.inner[i], v = sub(w.b, w.a), L = len2(v), d: V2 = [v[0] / L, v[1] / L], P = (t: number) => along(w.a, d, t).map(Math.round) as V2, old = b.open.filter(o => o.k === 'i' + id), parts = ([[0, lo], [hi, L]] as V2[]).filter(p => p[1] - p[0] > 4);
  b.open = b.open.filter(o => o.k !== 'i' + id); const now = parts.map((p, n) => { const nid = n ? b.n++ : id; for (const o of old) if (o.u > p[0] && o.u < p[1]) b.open.push({ ...o, k: 'i' + nid, u: o.u - p[0] }); return { id: nid, s: w.s, a: P(p[0]), b: P(p[1]) }; }); b.inner.splice(i, 1, ...now);
}
/** A wall meeting a slanted outer wall reaches into it a little, or a wedge of light would stay open. */
function reachIn(b: Building, s: number, p: V2, d: V2) { const q = offset(b.pts, b.t); for (let i = 0; i < q.length; i++) { const a = q[i], c = q[(i + 1) % q.length], n = nearest(p, a, c); if (len2(sub(n, p)) > 1.5) continue; const e = sub(c, a), l = len2(e), sn = Math.abs(cr(d, e)) / l, cs = Math.abs(dot(d, e)) / l; if (cs > 0.01 && sn > 0.2) return Math.min(b.t - 2, 4 * cs / sn + 1); } return 0; }
/** The bars of a frame: widths along the wall, heights, then depths into it. */
export function frameBars(kind: Opening['kind'], a: number, c: number, s0: number, s1: number, w0: number, w1: number, t: number, bar: (u0: number, u1: number, h0: number, h1: number, w0: number, w1: number) => void) {
  const m = t / 2, u = (a + c) / 2; bar(a, a + 3, s0, s1, w0, w1); bar(c - 3, c, s0, s1, w0, w1); bar(a + 3, c - 3, s1 - 3, s1, w0, w1);
  if (kind === 'window') { bar(a + 3, c - 3, s0, s0 + 3, w0 - 3, w1); bar(u - 1.5, u + 1.5, s0 + 3, s1 - 3, m - 1.5, m + 1.5); const zb = Math.round(s0 + (s1 - s0) * 0.6); bar(a + 3, u - 1.5, zb, zb + 3, m - 1, m + 1); bar(u + 1.5, c - 3, zb, zb + 3, m - 1, m + 1); }
}
/** The doors in an opening. EA's maps set `angle` at right angles to the door, not along it as entdefs says; with
    that, `alwaysaway` opens it away from the player. `gap` is what the frame takes away on each side. */
export function doorEnts(at: (u0: number, u1: number, w0: number, w1: number) => V2[], a: number, c: number, z0: number, z1: number, depth: number, gap: number, l: Leaf): DoorEnt[] {
  const m = depth / 2, A = a + gap, C = c - gap, Z = z1 - gap, half = (A + C) / 2, list: [number, number][] = l.double ? [[A, half], [C, half]] : l.right ? [[C, A]] : [[A, C]];
  return list.map(([h, e]) => {
    const u0 = Math.min(h, e), u1 = Math.max(h, e), foot = at(u0, u1, m - 2, m + 2), H = at(h, h, m, m)[0], E = at(e, e, m, m)[0], dir = norm([E[0] - H[0], E[1] - H[1], 0]), W = Math.abs(e - h), yaw = Math.round(Math.atan2(dir[1], dir[0]) * 18000 / Math.PI) / 100;
    const leaf = prismFaces(foot, z0, Z, l.tex).map((f, i) => { const n = planeOf(f).n; if (i > 3) return { ...f, c: DETAIL, ext: '+surfaceparm detail' }; const r = fitTexture(n, f.p, f.p.map(p => { const s = ((p[0] - H[0]) * dir[0] + (p[1] - H[1]) * dir[1]) / W, side = i === 1 || i === 3; return [side ? ((p[0] - H[0]) * -dir[1] + (p[1] - H[1]) * dir[0]) * 2 : (HANDLE_LEFT.test(l.tex) ? 1 - s : s) * LEAFW, (Z - p[2]) / (Z - z0) * LEAFH] as V2; })); return { ...f, ...(r || {}), c: DETAIL, ext: '+surfaceparm detail' }; });
    return { kv: [['classname', 'func_rotatingdoor'], ['angle', String((yaw + 450) % 360)], ['alwaysaway', '1'], ['time', '0.8'], ...(/metal|bunker|hatch|torp|iron/i.test(l.tex) ? [['doortype', 'metal'] as [string, string]] : [])], leaf, hinge: prismFaces(at(h - 4, h + 4, m - 4, m + 4), z0, Z, 'common/origin').map(f => ({ ...f, scale: [1, 1] as V2, c: 16777216, f: 2176 })) };
  });
}
/** Every door picture in the game that suits a single leaf is this large. */
const LEAFW = 128, LEAFH = 256;
/** Pictures with the handle on their left. On all others it is on the right; it always goes away from the hinge. */
export const HANDLE_LEFT = /frenchdoor|doorold|bunker|cellardoor/i;
export const DOORS = ['central_europe/frenchdoor_wood1', 'general_structure/interior_door1', 'general_structure/interior_door2', 'general_structure/door_rorng2', 'general_structure/door_offwhite2', 'general_structure/cellardoor', 'general_structure/doorold_1awoutknk', 'mohcommon/doorold_1a', 'algiers/jh_door1', 'general_industrial/metaldoor_gen1plain', 'general_industrial/metaldoor_gen1red', 'general_structure/bunker_door3', 'blasted/bunkerdoor2'];
export const wallKeys = (b: Building) => { const r: string[] = []; for (let s = 0; s < b.st; s++) b.pts.forEach((_, i) => r.push(`e${i}:${s}`)); b.inner.forEach(w => w.s < b.st && r.push('i' + w.id)); return r; };
export const roofOk = (b: { pts: V2[] }, r: string) => r === 'flat' || (r === 'hip' ? convex(b.pts) : b.pts.length === 4 && len2(sub([b.pts[0][0] + b.pts[2][0], b.pts[0][1] + b.pts[2][1]], [b.pts[1][0] + b.pts[3][0], b.pts[1][1] + b.pts[3][1]])) < 2);
export const stairRun = (b: Building) => Math.ceil((b.h + FLOOR) / STEP) * TREAD - TREAD;
export function stairFoot(b: Building, s: Stairs, from = 0, to = stairRun(b)): V2[] { const d: V2 = [[1, 0], [0, 1], [-1, 0], [0, -1]][s.dir & 3] as V2, n: V2 = [-d[1], d[0]]; return [along(s.at, d, from), along(s.at, d, to), along(s.at, d, to, n, s.w), along(s.at, d, from, n, s.w)]; }
export const stairsOk = (b: Building, s: Stairs) => { const q = offset(b.pts, b.t - 0.5); return s.s < b.st - 1 && stairFoot(b, s).every(p => inside(p, q)); };

const cache = new WeakMap<Building, GenBrush[]>();
export function generate(b: Building): GenBrush[] { let g = cache.get(b); if (!g) cache.set(b, g = make(b)); return g; }
function make(b: Building): GenBrush[] {
  const out: GenBrush[] = [], HID: [string, string] = ['', 'hidden'];
  const texOf = (k: [string, string]) => k[1] === 'hidden' ? CAULK : b.paint[k[0]] || b.tex[k[1]] || CAULK;
  const put = (polys: V3[][], ks: [string, string][], ref: Ref, lvl: number, off = 0, detail = false) => {
    const faces = polys.map((v, i) => { const f = faceFrom(v, texOf(ks[i]), detail ? { c: DETAIL, ext: '+surfaceparm detail' } : {}), n = planeOf(f).n, flat = Math.abs(n[2]) > 0.99, T: V3 = flat ? [1, 0, 0] : norm([-n[1], n[0], 0]), W: V3 = flat ? [0, 1, 0] : cross(n, T); const r = fitTexture(n, f.p, f.p.map(p => [(dot3(p, T) + (flat ? 0 : off)) * 2, -dot3(p, W) * 2])); return { ...f, ...(r || {}) }; });
    out.push({ faces, k: ks, ref, lvl });
  };
  const prism = (foot: V2[], z0: number, z1: number, fk: (i: number | 't' | 'b') => [string, string], ref: Ref, lvl: number, off = 0, detail = false) => { if (z1 - z0 < 0.1 || Math.abs(area(foot)) < 1) return; const N = foot.length; put([...foot.map((a, i) => { const c = foot[(i + 1) % N]; return [[...a, z0], [...c, z0], [...c, z1], [...a, z1]] as V3[]; }), foot.map(a => [...a, z1] as V3), foot.map(a => [...a, z0] as V3).reverse()], [...foot.map((_, i) => fk(i)), fk('t'), fk('b')], ref, lvl, off, detail); };
  const q = offset(b.pts, b.t);
  for (let s = 0; s < b.st; s++) {
    const z0 = b.z + s * (b.h + FLOOR), z1 = z0 + FLOOR, holes = b.stairs.filter(x => x.s === s - 1 && stairsOk(b, x)).map(x => prismFaces(stairFoot(b, x), z0 - 8, z1 + 8, CAULK)); let parts = convexParts(q).map(p => prismFaces(p, z0, z1, CAULK));
    for (const h of holes) parts = parts.flatMap(p => subtract(p, h) || [p]);
    for (const p of parts) { const so = solidOf(p.map(planeOf)); put(so.polys.map(x => x.v), so.polys.map(x => x.n[2] > 0.9 ? ['floor:' + s, 'floor'] : x.n[2] < -0.9 ? (s ? ['ceil:' + s, 'ceil'] : HID) : ['ceil:' + s, holes.length ? 'ceil' : 'hidden']), { slab: s }, s); }
  }
  for (const x of b.stairs) if (stairsOk(b, x)) { const n = Math.ceil((b.h + FLOOR) / STEP), z = floorZ(b, x.s); for (let i = 0; i < n - 1; i++) prism(stairFoot(b, x, i * TREAD, (i + 1) * TREAD), z, z + (i + 1) * STEP, k => k === 'b' ? HID : ['stair' + x.id, 'step'], { stair: x.id }, x.s, 0, true); }
  const top = b.z + b.st * (b.h + FLOOR);
  for (const p of convexParts(b.pts)) prism(p, top, top + FLOOR, i => i === 'b' ? ['ceil:' + b.st, 'ceil'] : i === 't' ? ['roof', 'roof'] : ['eaves', 'out'], { slab: b.st }, b.st);
  if (b.roof !== 'flat' && roofOk(b, b.roof)) {
    let p = offset(b.pts, -10); const z = top + FLOOR, Z = z + b.rh, R: [string, string] = ['roof', 'roof'], E: [string, string] = ['gable', 'out'], P = (a: V2, h = z): V3 => [...a, h], polys: V3[][] = [], ks: [string, string][] = [], face = (v: V3[], k: [string, string]) => { polys.push(v); ks.push(k); };
    if (p.length === 4 && roofOk(b, 'gable')) {
      if (len2(sub(p[0], p[1])) > len2(sub(p[1], p[2]))) p = [p[1], p[2], p[3], p[0]]; const [A, B, C, D] = p, m = (a: V2, c: V2): V2 => [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]; let r1 = m(A, B), r2 = m(C, D);
      if (b.roof === 'hip') { const d = sub(r2, r1), L = len2(d), k = Math.min(len2(sub(A, B)) / 2, L * 0.45) / L; r1 = along(r1, d, k); r2 = along(r2, d, -k); }
      const e = b.roof === 'hip' ? R : E; face([P(B), P(C), P(r2, Z), P(r1, Z)], R); face([P(D), P(A), P(r1, Z), P(r2, Z)], R); face([P(A), P(B), P(r1, Z)], e); face([P(C), P(D), P(r2, Z)], e);
    } else { const c = p.reduce<V2>((s, a) => [s[0] + a[0] / p.length, s[1] + a[1] / p.length], [0, 0]).map(Math.round) as V2; p.forEach((a, i) => face([P(a), P(p[(i + 1) % p.length]), P(c, Z)], R)); }
    face(p.map(a => P(a)).reverse(), R); put(polys, ks, { roof: 1 }, b.st);
  }
  for (const k of wallKeys(b)) {
    const f = frame(b, k)!, isIn = k[0] === 'i', zf = floorZ(b, f.s), z0 = isIn ? zf : zf - FLOOR, z1 = zf + b.h, ref: Ref = { k };
    const outer: [string, string] = [k + (isIn ? ':a' : ':out'), isIn ? 'in' : 'out'], rev: [string, string] = [k + ':rev', isIn ? 'in' : 'out'], inn: [string, string] = [k + ':in', 'in'];
    const at = (u0: number, u1: number, w0 = 0, w1 = f.t): V2[] => [along(f.o, f.d, u0, f.n, w0), along(f.o, f.d, u1, f.n, w0), along(f.o, f.d, u1, f.n, w1), along(f.o, f.d, u0, f.n, w1)];
    const iw = isIn ? b.inner.find(w => 'i' + w.id === k)! : null, e0 = iw ? reachIn(b, f.s, iw.a, f.d) : 0, e1 = iw ? reachIn(b, f.s, iw.b, f.d) : 0, span = (u0: number | null, u1: number | null): V2[] => [along(f.o, f.d, u0 ?? -e0), along(f.o, f.d, u1 ?? f.L + e1), along(f.o, f.d, u1 ?? f.q1 + e1, f.n, f.t), along(f.o, f.d, u0 ?? f.q0 - e0, f.n, f.t)];
    const wall = (foot: V2[], a: number, c: number, l: boolean, r: boolean, up: boolean, dn: boolean) => prism(foot, a, c, i => i === 0 ? outer : i === 2 ? inn : i === 1 ? (r ? rev : HID) : i === 3 ? (l ? rev : HID) : i === 't' ? (up ? rev : HID) : dn ? rev : HID, ref, f.s, f.off);
    const ops: Opening[] = []; for (const o of b.open.filter(o => o.k === k).map(o => fitOpening(b, o, f)).sort((a, c) => a.u - c.u)) { const l = ops[ops.length - 1]; if (o.w >= 16 && (!l || o.u - o.w / 2 >= l.u + l.w / 2)) ops.push(o); }
    let u: number | null = null;
    for (const o of ops) {
      const a = o.u - o.w / 2, c = o.u + o.w / 2, s0 = zf + o.sill, s1 = s0 + o.h, r2: Ref = { k, o: o.id }; wall(span(u, a), z0, z1, u !== null, true, false, false); wall(at(a, c), z0, s0, false, false, true, false); wall(at(a, c), s1, z1, false, false, false, true); u = c;
      frameBars(o.kind, a, c, s0, s1, -2, f.t + 2, f.t, (u0, u1, h0, h1, w0, w1) => prism(at(u0, u1, w0, w1), h0, h1, () => ['frame' + o.id, 'frame'], r2, f.s, 0, true));
      if (o.kind === 'door' && o.leaf) for (const e of doorEnts(at, a, c, s0, s1, f.t, 3, o.leaf)) out.push({ faces: e.leaf, k: e.leaf.map(() => ['leaf' + o.id, 'leaf']), ref: r2, lvl: f.s, door: e });
      out.push({ faces: prismFaces(at(a, c), s0, s1, CAULK), k: [], ref: r2, lvl: f.s, hole: true });
    }
    wall(span(u, null), z0, z1, u !== null, false, false, false);
  }
  return out;
}
/** Only the real brushes, as they go into the .map. */
export const brushesOf = (b: Building) => generate(b).filter(g => !g.hole && !g.door);
export const doorsOf = (b: Building) => generate(b).flatMap(g => g.door ? [g.door] : []);
