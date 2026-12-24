/** Doors, windows and trimming for ordinary brushes, whoever built them. */
import type { V2, V3 } from './vec.ts';
import { dot, mul, snap } from './vec.ts';
import { solid, solidOf, isValid, planeOf, cutBrush, subtract, prismFaces, type Plane, type Solid } from './geom.ts';
import { DETAIL, isTool, type Brush, type Face } from './map.ts';
import { along, frameBars, type Opening } from './building.ts';
export const boxAt = (r: Hole) => prismFaces(r.at(r.u - r.w / 2, r.u + r.w / 2, -r.out - 2, r.depth + r.out + 2), r.z, r.z + r.h, '');

/** Volumes that are no obstacle: never cut, never in the way. */
const VOLUME = /^common\/(hint|skip|origin|trigger|areaportal|portal|ladder|donotenter|fog|light|water|mist|vis|rain|monster|weapon|patharea|sunblock)/i, CLIP = /^common\/\w*clip/i, SKY = /^sky\//i;
const every = (b: Brush, r: RegExp) => b.faces.every(f => r.test(f.tex));
export const isVolume = (b: Brush) => b.faces.some(f => VOLUME.test(f.tex));
const extent = (s: Solid, d: V3): V2 => { let a = Infinity, b = -Infinity; for (const p of s.polys) for (const v of p.v) { const k = dot(v, d); if (k < a) a = k; if (k > b) b = k; } return [a, b]; };
/** Where a line enters and leaves a solid. */
function through(o: V3, d: V3, s: Solid): V2 | null { let a = -Infinity, b = Infinity; for (const p of s.planes) { const q = dot(p.n, d), e = p.d - dot(p.n, o); if (Math.abs(q) < 1e-9) { if (e < 0) return null; } else if (q < 0) a = Math.max(a, e / q); else b = Math.min(b, e / q); } return b - a > 0.05 ? [a, b] : null; }
/** The direction into the wall. */
export const inward = (r: Hole): V3 => { const n = r.at(0, 0, 0, 1); return [n[3][0] - n[0][0], n[3][1] - n[0][1], 0]; };
/** The texture new faces get: the visible one that looks most in this direction. */
export const capTex = (b: Brush, d: V3) => { let t = b.faces[0].tex, k = -1; for (const f of b.faces) { if (isTool(f.tex) || /^common\/caulk$/i.test(f.tex)) continue; const c = Math.abs(dot(planeOf(f).n, d)); if (c > k + 0.01) { k = c; t = f.tex; } } return t; };

export interface Want { kind: Opening['kind']; w: number; h: number; sill: number; frame: boolean; tex: string }
export interface Hole { why: string; note: string; foot: V2[]; z: number; w: number; h: number; depth: number; at: (u0: number, u1: number, w0: number, w1: number) => V2[]; cut: Brush[]; u: number; front: number; back: number; out: number; exit: V3 }
const THICK = 128, BAND = 12, GAP = 8, MIN = { door: 96, window: 24 };
/**
 * Plans an opening where the wall was clicked. A wall may be several brushes: plaster in front of brick, a
 * skirting board, a clip brush. Everything that lies flat in it is cut; anything thicker is in the way.
 * `floorAt` gives the height of the ground below a point.
 */
export function planHole(p: V3, hitN: V3, hit: Brush, all: Iterable<Brush>, want: Want, grid: number, floorAt: (p: V3) => number | null, base0?: number): Hole {
  const l = Math.hypot(hitN[0], hitN[1]), n: V2 = [-hitN[0] / l, -hitN[1] / l], d: V2 = [n[1], -n[0]], N: V3 = [n[0], n[1], 0], D: V3 = [d[0], d[1], 0], w0 = dot(p, N), square = Math.abs(n[0]) > 0.9999 || Math.abs(n[1]) > 0.9999, o: V2 = [n[0] * w0, n[1] * w0];
  const at = (u0: number, u1: number, a: number, b: number): V2[] => [along(o, d, u0, n, a), along(o, d, u1, n, a), along(o, d, u1, n, b), along(o, d, u0, n, b)], P = (u: number, w: number, z: number): V3 => [...along(o, d, u, n, w), z];
  const base = square ? 0 : extent(solid(hit), D)[0], u = base + snap(dot(p, D) - base - want.w / 2, grid) + want.w / 2, r: Hole = { why: '', note: '', foot: [], z: 0, w: want.w, h: want.h, depth: 0, at, cut: [], u, front: -2, back: 2, out: 0, exit: p }, no = (why: string) => { r.why = why; r.foot = at(u - r.w / 2, u + r.w / 2, -2, (r.depth || 8) + 2); return r; };
  const reach = want.w / 2 + 2, near: { b: Brush; s: Solid; e: V2; clip: boolean }[] = [];
  for (const b of all) { if (isVolume(b)) continue; const s = solid(b), x = s.box; if (p[0] < x.min[0] - reach - THICK || p[0] > x.max[0] + reach + THICK || p[1] < x.min[1] - reach - THICK || p[1] > x.max[1] + reach + THICK || !isValid(s)) continue; const e = extent(s, N); if (e[1] - w0 < -BAND - 4 || e[0] - w0 > THICK) continue; const q = extent(s, D); if (q[1] <= u - reach || q[0] >= u + reach) continue; near.push({ b, s, e: [e[0] - w0, e[1] - w0], clip: every(b, CLIP) }); }
  /** How deep the wall is along one line, following brushes that touch. */
  const deep = (u: number, z: number) => { let end = 0; const k = near.filter(x => !x.clip).map(x => through(P(u, 0, z), N, x.s)).filter((x): x is V2 => !!x && x[1] > 0).sort((a, b) => a[0] - b[0]); for (const [a, b] of k) { if (a > end + GAP) break; if (b > end) end = b; } return end; };
  const own = through(P(dot(p, D), 0, p[2]), N, solid(hit)); if (own && own[1] - Math.max(0, own[0]) > THICK) return no(`Too thick for an opening: ${Math.round(own[1])} units`);
  const first = Math.min(THICK, deep(dot(p, D), p[2])), floors = base0 !== undefined ? [] : [floorAt(P(dot(p, D), -16, p[2])), floorAt(P(dot(p, D), first + 16, p[2]))].filter((z): z is number => z !== null && p[2] - z <= 160), floor = floors.length ? Math.max(...floors) : null;
  r.z = base0 !== undefined ? base0 : want.kind === 'door' ? floor ?? solid(hit).box.min[2] : floor !== null ? floor + want.sill : snap(p[2] - want.h / 2, Math.min(grid, 8));
  const check = (): string => {
    const S: { u: number; z: number; t: number }[] = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const x = u + (r.w / 2 - 1) * (i / 2 - 1), z = r.z + 1 + (r.h - 2) * j / 4; S.push({ u: x, z, t: deep(x, z) }); }
    if (S.some(s => s.t < 0.5)) return 'The wall is too small here'; r.depth = S.map(s => s.t).sort((a, b) => a - b)[12]; if (r.depth > THICK) return 'Another wall is in the way'; r.cut = []; r.note = ''; r.out = 0; r.front = -2; r.back = r.depth + 2;
    const box = solidOf(prismFaces(at(u - r.w / 2 + 0.05, u + r.w / 2 - 0.05, -BAND, r.depth + BAND), r.z + 0.05, r.z + r.h - 0.05, '').map(planeOf));
    for (const x of near) {
      if (x.s.box.max[2] <= box.box.min[2] || x.s.box.min[2] >= box.box.max[2]) continue; const both = solidOf([...x.s.planes, ...box.planes]); if (!isValid(both)) continue; const e = extent(both, N);
      if (x.b === hit || (x.e[0] >= -BAND - 0.1 && x.e[1] <= r.depth + BAND + 0.1)) { if (x.b.faces.some(f => SKY.test(f.tex))) return 'Only sky behind this wall'; r.cut.push(x.b); r.out = Math.max(r.out, -x.e[0], x.e[1] - r.depth); if (!x.clip) { r.front = Math.min(r.front, x.e[0] - 1); r.back = Math.max(r.back, x.e[1] + 1); } }
      else if (x.clip) r.note = 'An invisible clip brush still blocks the way. Turn on Helpers to see it.'; else if (e[1] - e[0] > 0.1) return 'Something is in the way';
    }
    return '';
  };
  let why = check(); while (why && r.h - 8 >= MIN[want.kind]) { r.h -= 8; why = check(); } if (why) { r.h = want.h; return no(why); }
  r.foot = at(u - r.w / 2, u + r.w / 2, r.front, r.back); r.exit = P(u, r.depth + 24, r.z + r.h / 2); return r;
}
/** The brushes after cutting: what is left of each one, then the new ones. */
export function cutHole(r: Hole, want: Want, floorAt: (p: V3) => number | null): { left: { from: Brush; parts: Face[][] }[]; add: Face[][] } {
  const a = r.u - r.w / 2, c = r.u + r.w / 2, box = prismFaces(r.at(a, c, -r.out - 2, r.depth + r.out + 2), r.z, r.z + r.h, ''), left: { from: Brush; parts: Face[][] }[] = [], add: Face[][] = [], n = r.at(0, 0, 0, 1), into: V3 = [n[3][0] - n[0][0], n[3][1] - n[0][1], 0];
  for (const b of r.cut) { const p = subtract(b.faces, box, capTex(b, into)); if (p) left.push({ from: b, parts: p }); }
  const put = (u0: number, u1: number, h0: number, h1: number, w0: number, w1: number, tex: string, detail: boolean) => add.push(prismFaces(r.at(u0, u1, w0, w1), h0, h1, tex).map(f => detail ? { ...f, c: DETAIL, ext: '+surfaceparm detail' } : f));
  if (want.kind === 'door') { const on = (u: number, w: number) => { const [x, y] = r.at(u, u, w, w)[0], z = floorAt([x, y, r.z + 4]); return (z !== null && r.z - z < 1) || r.cut.some(b => solid(b).planes.every(q => dot(q.n, [x, y, r.z - 0.5]) < q.d)); }; if (![a + 1, r.u, c - 1].every(u => [1, r.depth / 2, r.depth - 1].every(w => on(u, w)))) put(a, c, r.z - 8, r.z, 0, r.depth, want.tex, false); }
  if (want.frame) frameBars(want.kind, a, c, r.z, r.z + r.h, r.front, r.back, r.depth, (u0, u1, h0, h1, w0, w1) => put(u0, u1, h0, h1, w0, w1, want.tex, true));
  return { left, add };
}

export interface Trim { why: string; keep: Face[][]; gone: Solid | null }
/** Cuts the overhanging end, or the piece between two walls, off a brush. `others` are the solids it may run through. */
export function planTrim(b: Brush, p: V3, others: Iterable<Solid>): Trim {
  const s = solid(b), no = (why: string): Trim => ({ why, keep: [], gone: null }); let D: V3 = [1, 0, 0], L = 0; for (const q of s.planes) if (Math.abs(q.n[2]) < 0.01) { const e = extent(s, q.n); if (e[1] - e[0] > L + 0.01) { L = e[1] - e[0]; D = q.n; } } if (!L) return no('Only upright brushes can be trimmed');
  const W: V3 = [-D[1], D[0], 0], [w0, w1] = extent(s, W), H = s.box.max[2] - s.box.min[2], x = dot(p, D), back = mul(D, -1); let lo: { at: number; pl: Plane } | null = null, hi: { at: number; pl: Plane } | null = null, any = false;
  for (const o of others) {
    if (o === s || o.box.min.some((v, i) => v >= s.box.max[i] - 0.05) || o.box.max.some((v, i) => v <= s.box.min[i] + 0.05)) continue; const c = solidOf([...s.planes, ...o.planes]); if (!isValid(c) || c.box.max[2] - c.box.min[2] < H / 2) continue; const [a, e] = extent(c, D); if (e - a < 0.1 || e - a > L * 0.9) continue; any = true;
    const [u, v] = extent(c, W), full = u - w0 < 0.1 && w1 - v < 0.1 && H - (c.box.max[2] - c.box.min[2]) < 0.1, side = (d: V3, k: number): Plane => { const q = o.planes.filter(q => Math.abs(q.n[2]) < 0.01).sort((a, b) => dot(b.n, d) - dot(a.n, d))[0]; return q && dot(q.n, d) > 0.3 ? q : { n: d, d: k }; }, flip = (q: Plane): Plane => ({ n: mul(q.n, -1), d: -q.d });
    if (e <= x + 0.5 && (!lo || e > lo.at)) lo = { at: e, pl: full ? flip(side(back, -a)) : side(D, e) }; if (a >= x - 0.5 && (!hi || a < hi.at)) hi = { at: a, pl: full ? flip(side(D, e)) : side(back, -a) };
  }
  if (!any) return no('Nothing runs through this one'); if (!lo && !hi) return no('Point at the part to remove');
  const keep: Face[][] = [], rest = [...s.planes], tex = capTex(b, D); for (const c of [lo, hi]) if (c) { const k = cutBrush(b.faces, c.pl, tex); if (k && isValid(solidOf(k.map(planeOf)))) keep.push(k); rest.push({ n: mul(c.pl.n, -1), d: -c.pl.d }); }
  if (!keep.length) return no('Nothing would be left'); return { why: '', keep, gone: solidOf(rest) };
}
