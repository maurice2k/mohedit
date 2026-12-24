/** What of a map stops light, by the rules of MOHlight. Used by Live light. */
import type { V3 } from './vec.ts';
import type { Mesh, Solid } from './geom.ts';
import { DETAIL, type Face, type Terrain } from './map.ts';
import type { Builder } from './light.ts';
import { propsOf, SURF, CONT, type Props } from '../build/props.ts';

/** How to look things up. `veil` gives the number of a picture with holes in the builder; pictures without holes are opaque. */
export interface Stuff { parms: (tex: string) => string[] | undefined; veil: (tex: string) => number }
const HOLES = CONT.fence | CONT.trans | CONT.trigger, CLIPS = CONT.playerclip | CONT.monsterclip | CONT.weaponclip | CONT.vehicleclip | CONT.shootonly;
/** The same few textures are asked for thousands of times while something is dragged. */
const known = new WeakMap<string[], Map<string, Props>>(), NONE: string[] = [];
const props = (S: Stuff, tex: string, ext: string): Props => { const l = S.parms(tex) || NONE; let m = known.get(l); if (!m) known.set(l, m = new Map()); let p = m.get(ext); if (!p) m.set(ext, p = propsOf(l, ext)); return p; };
/** Does a surface throw a shadow, and one with holes? */
const shadow = (p: Props): 0 | 1 | 2 => p.contents & CONT.areaportal || p.flags & (SURF.hint | SURF.sky) ? 0 : p.flags & SURF.alphashadow ? 2 : p.contents & HOLES || (p.flags & SURF.nodraw && !(p.flags & SURF.castshadow)) ? 0 : 1;
/** One brush of the world. Those of doors and other moving things throw no shadow and must not be handed in. `uv` places a picture on an outline. */
export function castBrush(B: Builder, s: Solid, faces: Face[], detail: boolean, S: Stuff, uv: (f: Face, n: V3, v: V3[]) => number[][]) {
  /* Broken brushes without an end are left out, as the compiler does. */ if (s.polys.length < 4 || Math.max(...s.box.max, ...s.box.min.map(v => -v)) > 65000) return;
  const own = s.polys.map(p => props(S, faces[p.face].tex, faces[p.face].ext)); let all = detail || faces.some(f => f.c & DETAIL) ? CONT.detail : 0; for (const p of own) all |= p.contents; if ((!(all & CONT.solid) || all & CONT.trans) && !(all & CONT.structural)) all |= CONT.detail;
  s.polys.forEach((p, i) => { if (own[i].flags & SURF.sky) B.sky(p.v); }); if (!(all & CONT.detail)) { if (all & CONT.solid && !(all & CONT.trans)) B.wall(s.planes, s.box); return; }
  const open = s.planes.map(() => true); s.polys.forEach((p, i) => { const k = shadow(own[i]), f = faces[p.face]; if (k === 1) open[p.face] = false; if (k !== 2) return; const v = S.veil(f.tex), u = uv(f, p.n, p.v); for (let j = 1; j < p.v.length - 1; j++) B.grate(p.v[0], p.v[j], p.v[j + 1], [...u[0], ...u[j], ...u[j + 1]], v); });
  const airy = !!(all & (HOLES | CLIPS | CONT.areaportal)); if (!airy || open.includes(false)) B.detail(s.planes, s.box, i => open[i], airy);
}
export function castCurve(B: Builder, m: Mesh, tex: string, ext: string, S: Stuff) {
  const k = shadow(props(S, tex, ext)); if (!k) return; const v = k === 2 ? S.veil(tex) : -1, P = (i: number): V3 => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], U = (i: number) => [m.uv[i * 2], m.uv[i * 2 + 1]];
  for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]]; if (k === 2) B.grate(P(a), P(b), P(c), [...U(a), ...U(b), ...U(c)], v); else B.facet(P(a), P(b), P(c)); }
}
/** The patch of 8 x 8 squares a square belongs to; null where the map has switched it off. */
export const patchAt = (t: Terrain, i: number, j: number) => { const c = t.cells[(j >> 3) * (Math.round((t.w - 1) / 8) + 1) + (i >> 3)] || t.cells[0]; return c.flags[0] ? null : c; };
/** Terrain stops light with a smoothed shape: every point with an odd number moves towards its neighbours. */
export function castGround(B: Builder, t: Terrain, S: Stuff) {
  const cw = Math.round((t.w - 1) / 8) + 1, H = (x: number, y: number) => t.heights[Math.min(t.h - 1, y) * t.w + Math.min(t.w - 1, x)], Z = (x: number, y: number) => t.origin[2] + (x & 1 ? y & 1 ? (2 * H(x, y) + H(x + 1, y + 1) + H(x - 1, y - 1)) / 4 : (2 * H(x, y) + H(x - 1, y) + H(x + 1, y)) / 4 : y & 1 ? (2 * H(x, y) + H(x, y - 1) + H(x, y + 1)) / 4 : H(x, y)), hole = (q: string | undefined) => !!q && /nodraw|invisible/.test(q), lows = new Map<number, number>();
  for (let j = 0; j < t.h - 1; j++) for (let i = 0; i < t.w - 1; i++) { const q = (j >> 3) * cw + (i >> 3), c = patchAt(t, i, j); if (!c || shadow(props(S, c.tex, c.ext)) !== 1) continue; let low = lows.get(q); if (low === undefined) { low = Infinity; for (let y = j & ~7; y <= Math.min(t.h - 1, (j & ~7) + 8); y++) for (let x = i & ~7; x <= Math.min(t.w - 1, (i & ~7) + 8); x++) low = Math.min(low, H(x, y)); low += t.origin[2]; lows.set(q, low); }
    const odd = (i + j) & 1, mk = (t.marks[j * t.w + i] || '').split(')'), how = odd | (hole(mk[1 - odd]) ? 0 : 2) | (hole(mk[odd]) ? 0 : 4); if (how & 6) B.ground(t.origin[0] + i * 64, t.origin[1] + j * 64, [Z(i, j), Z(i + 1, j), Z(i, j + 1), Z(i + 1, j + 1)], how, low); }
}
/** Where MOHlight measures light on terrain: between the four corners of a square, not on its two triangles. `x` and `y` count squares. */
export function groundAt(t: Terrain): (x: number, y: number) => { p: V3; n: V3 } {
  const H = (x: number, y: number) => t.heights[Math.max(0, Math.min(t.h - 1, y)) * t.w + Math.max(0, Math.min(t.w - 1, x))], known = new Map<number, V3>();
  /* The direction at a corner is the mean of the triangles around it. */
  const up = (x: number, y: number): V3 => { const k = y * t.w + x; let r = known.get(k); if (r) return r; r = [0, 0, 0]; for (const [i, j] of [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]) { if (i < 0 || j < 0 || i >= t.w - 1 || j >= t.h - 1 || !patchAt(t, i, j)) continue; const a = H(i, j), b = H(i + 1, j), c = H(i, j + 1), d = H(i + 1, j + 1), odd = (i + j) & 1, u = x - i, v = y - j; for (const [sx, sy, there] of odd ? [[d - c, d - b, u + v >= 1], [b - a, c - a, u + v <= 1]] : [[d - c, c - a, v >= u], [b - a, d - b, u >= v]] as [number, number, boolean][]) { if (!there) continue; const l = Math.hypot(sx as number, sy as number, 64); r[0] -= sx as number / l; r[1] -= sy as number / l; r[2] += 64 / l; } } const l = Math.hypot(...r) || 1; r = [r[0] / l, r[1] / l, r[2] / l]; known.set(k, r); return r; };
  return (x, y) => { const X = Math.min(t.w - 2, Math.floor(x)), Y = Math.min(t.h - 2, Math.floor(y)), u = x - X, v = y - Y, w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], c = [[X, Y], [X + 1, Y], [X, Y + 1], [X + 1, Y + 1]]; let z = 0; const n: V3 = [0, 0, 0]; c.forEach(([i, j], k) => { if (!w[k]) return; z += H(i, j) * w[k]; const m = up(i, j); for (let q = 0; q < 3; q++) n[q] += m[q] * w[k]; }); const l = Math.hypot(...n) || 1; return { p: [t.origin[0] + x * 64, t.origin[1] + y * 64, t.origin[2] + z], n: [n[0] / l, n[1] / l, n[2] / l] }; };
}
