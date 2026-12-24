/** Dragging the corners and edges of a brush. A brush is what lies behind all its planes, so the new shape has to be convex. */
import { add, cross, dot, len, mul, norm, sub, type V3 } from './vec.ts';
import { faceFrom, fitTexture, isValid, planeOf, solidOf, texAxes, texel, type Plane, type Solid } from './geom.ts';
import type { Face } from './map.ts';
/** Corners of neighbouring brushes count as one if they are this close. */
export const keyOf = (p: V3) => p.map(v => Math.round(v * 8)).join();
export interface Grips { corners: V3[]; edges: [V3, V3][] }
export function gripsOf(s: Solid): Grips {
  const c = new Map<string, V3>(), e = new Map<string, [V3, V3]>(); for (const p of s.polys) p.v.forEach((a, i) => { const b = p.v[(i + 1) % p.v.length], A = keyOf(a), B = keyOf(b); if (!c.has(A)) c.set(A, a); const k = A < B ? A + '|' + B : B + '|' + A; if (A !== B && !e.has(k)) e.set(k, [a, b]); });
  return { corners: [...c.values()], edges: [...e.values()] };
}
const EPS = 0.03;
/** The faces of the smallest convex body around some points, each with its corners in order, seen from outside against the clock. */
export function hull(p: V3[]): { v: number[]; n: V3; d: number }[] {
  const out: { v: number[]; n: V3; d: number }[] = [];
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) for (let k = j + 1; k < p.length; k++) {
    const c = cross(sub(p[j], p[i]), sub(p[k], p[i])), l = len(c); if (l < 0.05) continue; let n = mul(c, 1 / l), d = dot(n, p[i]), hi = 0, lo = 0; for (const q of p) { const x = dot(n, q) - d; if (x > hi) hi = x; if (x < lo) lo = x; if (hi > EPS && lo < -EPS) break; }
    if (hi > EPS && lo < -EPS) continue; if (hi > EPS) { n = mul(n, -1); d = -d; } else if (lo >= -EPS) return []; if (out.some(f => dot(f.n, n) > 0.99999 && Math.abs(f.d - d) < EPS)) continue;
    /* Its corners, by Andrew's chain: points inside the side or in the middle of its edges are none. */
    const o = p[i], u = norm(sub(p[j], o)), w = cross(n, u), on = p.map((q, x) => ({ x, a: dot(sub(q, o), u), b: dot(sub(q, o), w) })).filter(q => Math.abs(dot(n, p[q.x]) - d) <= EPS).sort((a, b) => a.a - b.a || a.b - b.b);
    const half = (l: typeof on) => { const r: typeof on = []; for (const q of l) { while (r.length > 1) { const a = r[r.length - 2], b = r[r.length - 1], t = Math.hypot(q.a - a.a, q.b - a.b); if (t > 1e-6 && ((b.a - a.a) * (q.b - a.b) - (b.b - a.b) * (q.a - a.a)) / t > 0.01) break; r.pop(); } r.push(q); } r.pop(); return r; }; const v = [...half(on), ...half([...on].reverse())].map(q => q.x);
    if (v.length > 2) out.push({ v, n, d });
  }
  return out;
}
/** The brush with some corners somewhere else. Sides that split in two keep their texture on both parts. */
export function reshape(faces: Face[], s: Solid, move: (p: V3) => V3 | null): { faces: Face[] | null; why: string } {
  const old = gripsOf(s).corners; if (old.length > 80) return { faces: null, why: 'Too many corners' }; const no = (why: string) => ({ faces: null, why });
  const from: V3[] = [], to: V3[] = [], still: boolean[] = []; for (const p of old) { const q = move(p) || p, i = to.findIndex(x => len(sub(x, q)) < 0.1); if (i >= 0) { if (q === p) { to[i] = p; from[i] = p; still[i] = true; } continue; } from.push(p); to.push(q); still.push(q === p); }
  if (to.length < 4) return no('Too flat'); const h = hull(to); if (h.length < 4) return no('Too flat');
  for (const q of to) if (h.every(f => f.d - dot(f.n, q) > EPS)) return no('That would make a dent');
  if (to.some((q, i) => !still[i] && !h.some(f => f.v.includes(i)))) return no('That would make a dent');
  const idx = new Map(from.map((p, i) => [keyOf(p), i])), sides = s.polys.map(p => ({ p, set: new Set(p.v.map(q => idx.get(keyOf(q)) ?? to.findIndex(x => len(sub(x, move(q) || q)) < 0.1))) }));
  const out: Face[] = []; for (const f of h) {
    const same = sides.find(x => dot(x.p.n, f.n) > 0.999999 && Math.abs(dot(x.p.n, to[f.v[0]]) - dot(x.p.n, x.p.v[0])) < 0.005 && f.v.every(i => Math.abs(dot(x.p.n, to[i]) - dot(x.p.n, x.p.v[0])) < 0.005)); if (same) { out.push(faces[same.p.face]); continue; }
    let best = sides[0], most = -1; for (const x of sides) { const k = f.v.filter(i => x.set.has(i)).length + dot(x.p.n, f.n) * 0.5; if (k > most) { most = k; best = x; } }
    const F = faces[best.p.face], a = faceFrom(f.v.map(i => to[i]), F.tex, { shift: [...F.shift], rot: F.rot, scale: [...F.scale], c: F.c, f: F.f, v: F.v, ext: F.ext }), pl: Plane = planeOf(a);
    /* The picture hangs on the main direction of a side. If that changes, it is laid on anew from its old place. */
    const [S0, T0] = texAxes(best.p.n), [S1, T1] = texAxes(pl.n); if (S0.some((v, i) => v !== S1[i]) || T0.some((v, i) => v !== T1[i])) { const v = f.v.slice(0, 3).map(i => to[i]) as V3[], at = texel(F, best.p.n), r = fitTexture(pl.n, v, f.v.slice(0, 3).map(i => at(from[i]))); if (r && r.scale.every(x => Number.isFinite(x) && Math.abs(x) > 0.02 && Math.abs(x) < 50)) Object.assign(a, r); }
    out.push(a);
  }
  const t = solidOf(out.map(planeOf)); if (!isValid(t) || t.polys.length !== out.length) return no('Too flat'); const now = gripsOf(t).corners; if (!h.every(f => f.v.every(i => now.some(p => len(sub(p, to[i])) < 0.15)))) return no('Too flat'); return { faces: out, why: '' };
}
