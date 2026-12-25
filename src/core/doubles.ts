/** Surfaces in the same place. They flicker, because the graphics card cannot tell which one lies in front. */
import { cells, isCurve, spot, surfaceAt, thickNets, type Net } from './curves.ts';
import { matchNet, thickBodies } from './thick.ts';
import { solid } from './geom.ts';
import { geo, broken } from './space.ts';
import { get, isTool, type Brush, type Entity, type Obj, type Patch } from './map.ts';
import { cross, dot, len, norm, sub, type Box, type V2, type V3 } from './vec.ts';

/* ---- one curve on another ---- */
/** Two surfaces this close count as one. */
const ON = 0.06, S = 4;
/** The surface at U and V, and which way it goes from there. */
function slope(n: Net, U: number, V: number): { p: V3; u: V3; v: V3 } {
  const a = Math.min((n.w - 3) / 2, Math.floor(U)), b = Math.min((n.h - 3) / 2, Math.floor(V)), x = U - a, y = V - b, B = (t: number) => [(1 - t) * (1 - t), 2 * t * (1 - t), t * t], D = (t: number) => [2 * t - 2, 2 - 4 * t, 2 * t], bu = B(x), bv = B(y), du = D(x), dv = D(y), p: V3 = [0, 0, 0], u: V3 = [0, 0, 0], v: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const q = n.pts[(a * 2 + i) * n.h + b * 2 + j].p; for (let k = 0; k < 3; k++) { p[k] += q[k] * bu[i] * bv[j]; u[k] += q[k] * du[i] * bv[j]; v[k] += q[k] * bu[i] * dv[j]; } } return { p, u, v };
}
const nets = new WeakMap<Net, V3[]>();
const grid = (n: Net) => { let r = nets.get(n); if (!r) { r = []; for (let i = 0; i <= (n.w - 1) / 2 * S; i++) for (let j = 0; j <= (n.h - 1) / 2 * S; j++) r.push(surfaceAt(n, i / S, j / S)); nets.set(n, r); } return r; };
/** Does this point lie on the surface? Gives the side the surface faces there, or null. */
function onSurface(n: Net, p: V3): V3 | null {
  const g = grid(n), H = (n.h - 1) / 2 * S + 1, W = (n.w - 1) / 2, X = (n.h - 1) / 2; let k = 0, d = Infinity; for (let i = 0; i < g.length; i++) { const q = g[i], e = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (e < d) { d = e; k = i; } }
  let U = Math.floor(k / H) / S, V = k % H / S; for (let r = 0; r < 14; r++) {
    const s = slope(n, U, V), e = sub(p, s.p); if (len(e) < ON) return cross(s.u, s.v);
    const uu = dot(s.u, s.u) + 1e-6, vv = dot(s.v, s.v) + 1e-6, uv = dot(s.u, s.v), a = dot(e, s.u), b = dot(e, s.v), D = uu * vv - uv * uv; if (D < 1e-9) return null; const step = (v: number) => Math.max(-0.5, Math.min(0.5, v)), u2 = Math.max(0, Math.min(W, U + step((vv * a - uv * b) / D))), v2 = Math.max(0, Math.min(X, V + step((uu * b - uv * a) / D))); if (Math.abs(u2 - U) + Math.abs(v2 - V) < 1e-7) return null; U = u2; V = v2;
  } return null;
}
/** Points inside the pieces of a net, with the side it faces. */
const inner = (n: Net, k: number) => { const r: { p: V3; n: V3 }[] = []; for (let i = 0; i < (n.w - 1) / 2 * k; i++) for (let j = 0; j < (n.h - 1) / 2 * k; j++) { const s = slope(n, (i + 0.5) / k, (j + 0.5) / k), c = cross(s.u, s.v); if (len(c) > 1e-3) r.push({ p: s.p, n: norm(c) }); } return r; };
/* Something that only touches at an edge stands at an angle. */
const lies = (o: Net, x: { p: V3; n: V3 }) => { const n = onSurface(o, x.p); return !!n && (len(n) < 1e-3 || dot(norm(n), x.n) > 0.5); };
/** How much of `a` lies in `b`, facing the same side: 0 to 1. */
const share = (a: Net, b: Net) => { const l = [...inner(a, 1), ...inner(a, 3)]; return l.length ? l.filter(x => lies(b, x)).length / l.length : 0; };
const boxNet = (n: Net): Box => { const l = grid(n); return { min: [0, 1, 2].map(k => Math.min(...l.map(p => p[k]))) as V3, max: [0, 1, 2].map(k => Math.max(...l.map(p => p[k]))) as V3 }; };
const holds = (a: Box, b: Box, e: number) => a.min.every((v, i) => v <= b.min[i] + e && a.max[i] >= b.max[i] - e);
/** What the difference between chords and the true curve may do to a box. */
const loose = (b: Box) => 0.1 + 0.01 * Math.max(...sub(b.max, b.min));
/** Would a new piece lie on curves that are there, if only in part? */
export function taken(n: Net, l: Patch[]): boolean { const b = boxNet(n), near = l.filter(o => { const c = geo(o).box; return c.min.every((v, i) => v <= b.max[i] + 0.5 && c.max[i] >= b.min[i] - 0.5); }); if (!near.length) return false; const s = inner(n, 6); return s.filter(x => near.some(o => lies(o, x))).length > s.length * 0.02; }

/* ---- the whole map ---- */
const seen = (t: string) => !isTool(t) && !/^common\/caulk/i.test(t);
/** Corners of a brush, sorted, and its sides that can be seen. */
interface Shape { key: string; at: Map<string, V3>; sides: V3[] }
const shapes = new WeakMap<Brush, Shape | null>();
function shapeOf(o: Brush): Shape | null {
  let r = shapes.get(o); if (r !== undefined) return r; r = null; if (!broken(o)) { const s = solid(o), at = new Map<string, V3>(), sides = s.polys.filter(p => seen(o.faces[p.face].tex)).map(p => p.n); for (const p of s.polys) for (const v of p.v) at.set(spot(v), v); if (sides.length) r = { key: [...at.keys()].sort().join(' '), at, sides }; } shapes.set(o, r); return r;
}
/** Things that move or can be switched off may well be in the same place as others: a door before and after it breaks. */
const owner = (o: Exclude<Obj, Entity>, objs: ReadonlyMap<number, Obj>, world: number) => { const e = o.ent === world ? undefined : objs.get(o.ent); return e?.t === 'ent' && !/^(func_group|detail)$/i.test(get(e, 'classname') || '') ? e.id : world; };
/** Curves and brushes that lie exactly in the same place as another one and face the same side, without the one of each that stays. The second set of surfaces that a curve got by being thickened twice counts as a whole. */
export function doubles(objs: ReadonlyMap<number, Obj>, world: number): number[] {
  const out = new Set<number>(), first = new Map<string, Obj[]>(), curves = new Map<number, Patch[]>(), all = [...objs.values()].sort((a, b) => a.ord - b.ord || a.id - b.id);
  for (const o of all) {
    if (o.t === 'patch') { if (!seen(o.tex) || !cells(o).length) continue; const e = owner(o, objs, world), l = curves.get(e); if (l) l.push(o); else curves.set(e, [o]); continue; } if (o.t !== 'brush' && o.t !== 'smart' && o.t !== 'stones') continue;
    const s = o.t === 'brush' ? shapeOf(o) : null; if (o.t === 'brush' && !s) continue; const k = `${owner(o, objs, world)} ${o.t !== 'brush' ? JSON.stringify({ ...o.data, n: 0 }) : s!.key}`, l = first.get(k); if (!l) { first.set(k, [o]); continue; }
    /* One may be seen from the left and the other from the right. */ const same = l.findIndex(x => x.t === 'smart' || x.t === 'stones' || x.t === 'brush' && shapeOf(x)!.sides.some(n => s!.sides.some(m => dot(n, m) > 0.9999))); if (same < 0) { l.push(o); continue; }
    /* A wall with openings knows its pieces, so it stays rather than a plain brush. */ if (o.t === 'brush' && o.cut && !(l[same] as Brush).cut) { out.add(l[same].id); l[same] = o; } else out.add(o.id);
  }
  /* A wall with openings goes as a whole or not at all. */ const whole = new Map<number, boolean>(); for (const o of all) if (o.t !== 'ent' && o.cut) whole.set(o.cut.w.id, (whole.get(o.cut.w.id) ?? true) && out.has(o.id)); for (const i of out) { const c = objs.get(i)!.cut; if (c && !whole.get(c.w.id)) out.delete(i); }
  for (const l of curves.values()) for (const i of doubledCurves(l)) out.add(i); return [...out];
}
/** The same for curves alone. */
export function doubledCurves(list: Patch[]): number[] {
  const out = new Set<number>(), l = list.map((o, i) => ({ o, i, b: geo(o).box })).sort((x, y) => x.b.min[0] - y.b.min[0]), pairs: { a: Patch; b: Patch; same: boolean }[] = [];
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const x = l[i], y = l[j]; if (y.b.min[0] > x.b.max[0] + 0.1) break; const e = Math.max(loose(x.b), loose(y.b)), a = holds(x.b, y.b, e), c = holds(y.b, x.b, e); if (!a && !c) continue; const [p, q] = x.i < y.i ? [x.o, y.o] : [y.o, x.o], u = share(p, q), v = share(q, p); if (u === 1 && v === 1) pairs.push({ a: p, b: q, same: true }); else if (u > 0.3 || v > 0.3) pairs.push({ a: p, b: q, same: false });
  }
  /* Something thickened a second time: what the tool would have made again must all be there. This comes first, since the second set may be a little smaller. */
  const done = new Set<Patch>(), groups = new Map<number, Patch[]>(); for (const o of list) if (o.g) { const g = groups.get(o.g.id); if (g) g.push(o); else groups.set(o.g.id, [o]); }
  const sets = [...[...groups.values()].filter(g => g.length > 3 && g.length <= 400).map(g => ({ set: g, of: g })), ...pairs.filter(p => !p.a.g && !p.b.g).map(({ a, b }) => ({ set: null, of: [a, b] }))];
  for (const { set: g, of } of sets) {
    if (!g && of.some(x => done.has(x))) continue; const near = geo(of[0]).box, set = g || list.filter(x => !x.g && touches(geo(x).box, near));
    for (const k of thickBodies(set).filter(k => k.out && k.d > 0 && of.some(x => k.all.includes(x)))) { if (k.all.some(x => done.has(x))) continue; if (k.old) { for (const x of k.old.extra) out.add(x.id); for (const x of k.all) done.add(x); continue; } if (k.wall) continue; let s = k.all; for (;;) { const left = new Set(set.filter(x => !s.includes(x) && !done.has(x))), r = thickNets(s, k.d), all = [...r.back, ...r.rims.map(x => x.n)], got: Patch[] = []; for (const n of all) for (const x of left) if (matchNet(n, x)) { left.delete(x); got.push(x); break; } if (!got.length || got.length < all.length) break; for (const x of got) { out.add(x.id); done.add(x); } s = [...s, ...got]; } if (s.length > k.all.length) for (const x of k.all) done.add(x); }
  }
  for (const { a, b, same } of pairs) if (same && !out.has(a.id)) out.add(b.id); return [...out];
}
const touches = (a: Box, b: Box) => a.min.every((v, i) => v <= b.max[i] + 1 && a.max[i] >= b.min[i] - 1);
/** The curves of the map that something chosen belongs to or touches. */
export function around(l: Patch[], objs: ReadonlyMap<number, Obj>): Patch[] { const has = new Set(l.map(o => o.id)), g = new Set(l.map(o => o.g?.id).filter(v => v !== undefined)), b = l.map(o => geo(o).box), r = [...l]; for (const o of objs.values()) if (isCurve(o) && !has.has(o.id) && l.some((x, i) => x.ent === o.ent && ((o.g && g.has(o.g.id)) || touches(b[i], geo(o).box)))) r.push(o); return r; }
