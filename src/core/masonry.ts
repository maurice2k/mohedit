/**
 * Garden walls. A wall is a line with settings; its stones are laid from that, always the same way for the same numbers.
 * In the .map they are ordinary detail brushes behind a comment, as with buildings.
 */
import { DETAIL, type Face } from './map.ts';
import { brushesOf, generate, type GenBrush } from './building.ts';
import type { Smart, Stones } from './map.ts';
import { planeOf, solidOf, isValid, type Plane } from './geom.ts';
import { clamp, cross, dot, norm, type V2, type V3 } from './vec.ts';

/** A texture and how large one of its pixels is. */
export interface Skin { t: string; s: number }
export type Kind = 'field' | 'rubble' | 'slab' | 'cut' | 'brick' | 'plaster';
/** fine: every stone; medium: real cap stones on a painted wall; simple: the painted wall alone. */
export type Level = 'fine' | 'medium' | 'simple';
/** An opening at `u` along the line from corner `i`. */
export interface Gate { id: number; i: number; u: number; w: number }
/** A place where the wall has fallen in, `d` of its height deep. */
export interface Gap extends Gate { d: number }
export interface Masonry { n: number; pts: V3[]; closed: boolean; kind: Kind; level: Level; h: number; t: number; /** Usual length of a stone. */ size: number; /** 0 is neat, 1 crooked. */ rough: number; seed: number; caps: boolean; posts: boolean; clip: boolean; gates: Gate[]; gaps: Gap[]; stone: Skin[]; cap: Skin[]; joint: Skin; side: Skin }
export type Slot = 'stone' | 'cap' | 'joint' | 'side';

export const KINDS: [Kind, string, string][] = [['field', 'Field stones', 'Uneven stones in rough rows'], ['rubble', 'Rubble', 'Small rounded stones'], ['slab', 'Flat slabs', 'Long thin layers, as slate breaks'], ['cut', 'Cut stone', 'Neat blocks in straight rows'], ['brick', 'Brick', 'A brick wall with bricks on edge on top'], ['plaster', 'Plaster', 'A smooth wall with slabs on top']];
export const LEVELS: [Level, string, string][] = [['fine', 'Fine', 'Every stone is a real one'], ['medium', 'Medium', 'Real stones on top, painted sides'], ['simple', 'Simple', 'Painted only, for far away']];
/** How high a row is, measured in stone lengths. */
const ROW: Record<Kind, number> = { field: 0.45, rubble: 0.6, slab: 0.23, cut: 0.45, brick: 1, plaster: 1 };
const START: Record<Kind, { size: number; rough: number; look: string }> = { field: { size: 28, rough: 0.6, look: 'grey' }, rubble: { size: 20, rough: 0.8, look: 'grey' }, slab: { size: 34, rough: 0.5, look: 'slate' }, cut: { size: 32, rough: 0.15, look: 'sand' }, brick: { size: 9, rough: 0.1, look: 'brick' }, plaster: { size: 40, rough: 0.1, look: 'plaster' } };
export interface Look { id: string; name: string; stone: string[]; cap: string[]; joint: string; side: string }
const ROCK = ['algiers/rock02s1a', 'algiers/rock04s', 'mohtest/slatewldrty1'], EARTH = 'mohtest/concrete7';
/** Only textures every copy of the game has. */
export const LOOKS: Look[] = [
  { id: 'grey', name: 'Grey rock', stone: ROCK, cap: ROCK.slice(0, 2), joint: EARTH, side: 'misc_outside/fieldstone_wall' },
  { id: 'sand', name: 'Sandstone', stone: ['algiers/afrika_boulder2', 'general_structure/plasterwall2sml'], cap: ['algiers/afrika_boulder2'], joint: EARTH, side: 'general_structure/stonewall2' },
  { id: 'mixed', name: 'Mixed', stone: ['algiers/rock02s1a', 'algiers/afrika_boulder2', 'algiers/rock04s', 'mohtest/slatewldrty1'], cap: ['algiers/rock04s', 'algiers/afrika_boulder2'], joint: EARTH, side: 'general_structure/rockwall3' },
  { id: 'slate', name: 'Slate', stone: ['misc_outside/rockwall_s1', 'mohtest/slatewldrty1'], cap: ['misc_outside/rockwall_s1'], joint: EARTH, side: 'mohtest/brickfc2smbr' },
  { id: 'brick', name: 'Red brick', stone: ['algiers/afrika_boulder'], cap: ['algiers/afrika_boulder'], joint: 'mohtest/concrete7', side: 'algiers/jh_brick3' },
  { id: 'plaster', name: 'Light plaster', stone: ROCK.slice(0, 2), cap: ['mohtest/slatewldrty1'], joint: EARTH, side: 'general_structure/plasterwall2sml' }];
/** How many units one picture covers. */
const SPAN: Record<Slot, number> = { stone: 64, cap: 64, joint: 52, side: 128 };
export const skin = (slot: Slot, t: string, size: (t: string) => V2): Skin => ({ t, s: Math.round(SPAN[slot] / Math.max(1, size(t)[0]) * 1e4) / 1e4 });
export const dress = (l: Omit<Look, 'id' | 'name'>, size: (t: string) => V2) => ({ stone: l.stone.map(t => skin('stone', t, size)), cap: l.cap.map(t => skin('cap', t, size)), joint: skin('joint', l.joint, size), side: skin('side', l.side, size) });
/** Which of the looks a wall wears, or null for one of its own. */
export const lookOf = (m: Masonry): Look | null => LOOKS.find(l => l.stone.join() === m.stone.map(x => x.t).join() && l.cap.join() === m.cap.map(x => x.t).join() && l.joint === m.joint.t && l.side === m.side.t) || null;
/** Bricks and plaster have no stones to lay in their sides. */
export const layered = (k: Kind) => k !== 'brick' && k !== 'plaster';
export const startOf = (k: Kind) => START[k];
export type Style = Omit<Masonry, 'n' | 'pts' | 'closed' | 'gates' | 'gaps'>;
export const newStyle = (kind: Kind, size: (t: string) => V2, look = START[kind].look): Style => ({ kind, level: layered(kind) ? 'fine' : 'medium', h: 48, t: 16, size: START[kind].size, rough: START[kind].rough, seed: 1, caps: true, posts: true, clip: true, ...dress(LOOKS.find(l => l.id === look)!, size) });

export const SHORTEST = 24, STEEPEST = 150;
const flat = (a: V3, b: V3) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export interface Seg { i: number; a: V3; b: V3; u: V2; /** To the right. */ w: V2; L: number }
export const segments = (m: { pts: V3[]; closed: boolean }): Seg[] => m.pts.slice(0, m.closed ? undefined : -1).map((a, i) => { const b = m.pts[(i + 1) % m.pts.length], L = flat(a, b) || 1, u: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { i, a, b, u, w: [u[1], -u[0]], L }; });
export const lengthOf = (m: { pts: V3[]; closed: boolean }) => segments(m).reduce((s, x) => s + x.L, 0);
/** Why this line does not work, or ''. */
export function lineWhy(pts: V3[], closed: boolean): string {
  if (pts.length < (closed ? 3 : 2)) return closed ? 'A closed wall needs three corners or more.' : 'A wall needs two corners.'; const l = segments({ pts, closed }); if (l.some(s => s.L < SHORTEST)) return `Two corners are closer together than ${SHORTEST} units.`;
  for (let i = closed ? 0 : 1; i < l.length; i++) { const p = l[(i + l.length - 1) % l.length], c = clamp(p.u[0] * l[i].u[0] + p.u[1] * l[i].u[1], -1, 1); if (Math.acos(c) * 180 / Math.PI > STEEPEST) return 'One corner is too sharp.'; } return '';
}
/** Where a point lies along the wall: the nearest stretch and how far along it. */
export function nearOn(m: { pts: V3[]; closed: boolean }, p: V2): { i: number; u: number; off: number } { let best = { i: 0, u: 0, off: Infinity }; for (const s of segments(m)) { const x = p[0] - s.a[0], y = p[1] - s.a[1], u = clamp(x * s.u[0] + y * s.u[1], 0, s.L), off = Math.hypot(x - s.u[0] * u, y - s.u[1] * u); if (off < best.off - 1e-6) best = { i: s.i, u, off }; } return best; }
export const placeOn = (m: { pts: V3[]; closed: boolean }, i: number, u: number): V3 => { const s = segments(m)[i], k = u / s.L; return [s.a[0] + s.u[0] * u, s.a[1] + s.u[1] * u, s.a[2] + (s.b[2] - s.a[2]) * k]; };
/** Moves an opening to where it fits, or null if its stretch is too short or taken. */
export function fitGate<T extends Gate>(m: Masonry, g: T): T | null {
  const s = segments(m)[g.i]; if (!s) return null; const post = m.posts ? m.t + 6 : 4, edge = g.w / 2 + post, w = Math.min(g.w, s.L - 2 * post); if (w < 16) return null; const u = clamp(g.u, Math.min(edge, s.L / 2), Math.max(s.L - edge, s.L / 2)); if (m.gates.some(o => o.id !== g.id && o.i === g.i && Math.abs(o.u - u) < (o.w + w) / 2 + 2 * post)) return null; return { ...g, u: Math.round(u * 8) / 8, w: Math.round(w * 8) / 8 };
}

/* ---- laying ---- */
type P2 = [number, number];
/** A stretch of wall as a frame: u along it, d to its right, v up. */
interface Frame { o: V3; u: V2; w: V2 }
const P3 = (f: Frame, u: number, d: number, v: number): V3 => [f.o[0] + f.u[0] * u + f.w[0] * d, f.o[1] + f.u[1] * u + f.w[1] * d, f.o[2] + v], N3 = (f: Frame, u: number, d: number, v: number): V3 => norm([f.u[0] * u + f.w[0] * d, f.u[1] * u + f.w[1] * d, v]);
const plane = (n: V3, p: V3): Plane => ({ n, d: dot(n, p) }), r3 = (v: number) => Math.round(v * 1000) / 1000;
const random = (seed: number) => { let s = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; }; };
const cache = new WeakMap<Masonry, GenBrush[]>();
export function stonesOf(m: Masonry): GenBrush[] { let g = cache.get(m); if (!g) cache.set(m, g = lay(m)); return g; }
/** What a building or a wall is made of, with openings and doors, and only its plain brushes. */
export const partsOf = (o: Smart | Stones): GenBrush[] => o.t === 'smart' ? generate(o.data) : stonesOf(o.data);
export const plainOf = (o: Smart | Stones): GenBrush[] => o.t === 'smart' ? brushesOf(o.data) : stonesOf(o.data);
/** Larger walls get larger stones, so that no single one can swamp a map. */
export const MOST = 4000;
export const stoneSize = (m: Masonry) => { if (m.level !== 'fine' || !layered(m.kind)) return m.size; const n = lengthOf(m) * m.h / (m.size * m.size * ROW[m.kind]); return n > MOST ? m.size * Math.sqrt(n / MOST) : m.size; };
function lay(m: Masonry): GenBrush[] {
  const out: GenBrush[] = [], size = stoneSize(m), body = !layered(m.kind) || m.level !== 'fine', q = m.rough, hd = m.t / 2 + 1.2, segs = segments(m), neat = m.kind === 'cut'; let rnd = random(m.seed); const R = (a: number, b: number) => a + (b - a) * rnd(), pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)];
  function brush(pl: Plane[], s: Skin, slot: Slot, tool = false) {
    const good = pl.filter((a, i) => !pl.some((b, j) => j < i && dot(a.n, b.n) > 0.99999 && Math.abs(a.d - b.d) < 0.01)); let sol = solidOf(good); if (!isValid(sol) || sol.polys.length < 4) return; const e = [0, 1, 2].map(k => sol.box.max[k] - sol.box.min[k]); if (Math.min(...e) < 1.2) return;
    /* Compilers round what is almost level, and shift it by that. So it is made level here. */ for (const p of sol.polys) { const k = [0, 1, 2].find(i => Math.abs(p.n[i]) > 0.9999 && Math.abs(p.n[i]) < 1); if (k === undefined) continue; const n = [0, 0, 0] as V3; n[k] = Math.sign(p.n[k]); good[p.face] = { n, d: p.v.reduce((s, v) => s + v[k], 0) / p.v.length * n[k] }; } sol = solidOf(good); if (!isValid(sol)) return;
    const used = [...new Set(sol.polys.map(p => p.face))].sort((a, b) => a - b), at: V2 = [Math.floor(R(0, 512)), Math.floor(R(0, 512))]; const c: V3 = [0, 1, 2].map(k => Math.round((sol.box.min[k] + sol.box.max[k]) / 2)) as V3;
    const faces: Face[] = used.map(i => { const { n, d } = good[i], h = Math.abs(n[2]) > 0.9 ? [1, 0, 0] as V3 : [0, 0, 1] as V3, a = norm(cross(h, n)), b = cross(n, a), k = d - dot(n, c), o = c.map((v, j) => v + n[j] * k) as V3, p = (x: number, y: number) => o.map((v, j) => r3(v + a[j] * x + b[j] * y)) as V3; return { p: [p(64, 0), p(0, 0), p(0, 64)], tex: s.t, shift: at, rot: 0, scale: [s.s, s.s], c: tool ? 0 : DETAIL, f: 0, v: 0, ext: tool ? '' : '+surfaceparm detail' }; });
    sol = solidOf(faces.map(planeOf)); if (isValid(sol)) out.push({ faces, k: [], ref: {}, lvl: 0, slot });
  }
  /** A stone: an outline in the face of the wall, bevelled towards both sides. */
  function stone(f: Frame, o: P2[], d0: number, d1: number, bevel: number, s: Skin, slot: Slot, lean: number, cuts: Plane[]) {
    const pl: Plane[] = [], cu = o.reduce((s, p) => s + p[0], 0) / o.length, cv = o.reduce((s, p) => s + p[1], 0) / o.length; pl.push(plane(N3(f, R(-lean, lean), 1, R(-lean, lean)), P3(f, cu, d1, cv)), plane(N3(f, R(-lean, lean), -1, R(-lean, lean)), P3(f, cu, d0, cv)));
    o.forEach((a, i) => { const b = o[(i + 1) % o.length], du = b[0] - a[0], dv = b[1] - a[1], l = Math.hypot(du, dv); if (l < 0.2) return; const nu = dv / l, nv = -du / l; pl.push(plane(N3(f, nu, 0, nv), P3(f, a[0], 0, a[1]))); if (l < 5 || bevel < 0.3) return; const k = R(0.7, 1.5), e = bevel * R(0.7, 1.3); pl.push(plane(N3(f, nu, k, nv), P3(f, a[0] - nu * e, d1, a[1] - nv * e)), plane(N3(f, nu, -k, nv), P3(f, a[0] - nu * e, d0, a[1] - nv * e))); }); brush([...pl, ...cuts], s, slot);
  }
  /** Knocks corners off, so that no two stones look alike. */
  function shaped(u0: number, u1: number, lo: P2, hi: P2): P2[] { const c: P2[] = [[u0, lo[0]], [u1, lo[1]], [u1, hi[1]], [u0, hi[0]]], r: P2[] = [], odds = neat ? 0 : m.kind === 'rubble' ? 0.95 : m.kind === 'slab' ? 0.5 : 0.3 + q * 0.6, most = size * (m.kind === 'rubble' ? 0.3 : m.kind === 'slab' ? 0.07 : 0.18); c.forEach((p, i) => { const go = (x: P2): P2 => { const l = Math.hypot(x[0] - p[0], x[1] - p[1]) || 1, k = Math.min(R(1.5, Math.max(2, most)), l * 0.38) / l; return [p[0] + (x[0] - p[0]) * k, p[1] + (x[1] - p[1]) * k]; }; if (rnd() < odds) r.push(go(c[(i + 3) % 4]), go(c[(i + 1) % 4])); else r.push(p); }); return r; }

  const capH = m.kind === 'brick' ? 6 : m.kind === 'plaster' ? 5 : neat || m.kind === 'slab' ? 6 : Math.min(8, m.h * 0.25), high = m.h - (m.caps && m.level !== 'simple' ? capH : 0), rows = Math.max(1, Math.round(high / (size * ROW[m.kind])));
  segs.forEach((g, gi) => {
    rnd = random(m.seed * 7919 + gi * 104729 + 13); const L = g.L, f: Frame = { o: g.a, u: g.u, w: g.w }, rise = (g.b[2] - g.a[2]) / L, w1 = R(0, 6), w2 = R(0, 6), w3 = R(0, 6), w4 = R(0, 6), wave = q * m.t / 16 * (neat ? 0.5 : 1.6);
    const calm = (t: number) => clamp(Math.min(t, L - t) / 60, 0, 1), side = (t: number) => calm(t) * wave * (2.6 * Math.sin(t / 71 + w1) + 1.4 * Math.sin(t / 29 + w2)), base = (t: number) => rise * t, gaps = m.gaps.filter(x => x.i === gi);
    const sink = (t: number) => gaps.reduce((s, x) => s + (m.h - 4) * x.d * Math.exp(-(((t - x.u) / (x.w * 0.42)) ** 2)), 0), whole = (t: number) => base(t) + high + calm(t) * wave * (1.6 * Math.sin(t / 83 + w3) + 1.1 * Math.sin(t / 23 + w4)), top = (t: number) => Math.max(base(t) + 3, whole(t) - sink(t));
    /** How this stretch meets the one before (-1) and after (+1): how far it reaches past the corner, and what cuts it off there. */
    const meet = (e: -1 | 1, through: boolean | null): { ext: number; cut: Plane | null } => {
      const other = m.closed ? segs[(gi + e + segs.length) % segs.length] : segs[gi + e]; if (!other) return { ext: 0, cut: null }; const c = e < 0 ? g.a : g.b, a: V2 = [g.u[0] * e, g.u[1] * e], b: V2 = [other.u[0] * e, other.u[1] * e] /* both walking out of this stretch */, cs = clamp(a[0] * b[0] + a[1] * b[1], -1, 1), sn = Math.max(0.25, Math.sqrt(1 - cs * cs)); if (cs > 0.99999) return { ext: 0, cut: null };
      if (through === null || cs > 0.82) { const n = norm([a[0] + b[0], a[1] + b[1], 0]); return { ext: Math.min(hd * 4, hd * Math.sqrt((1 - cs) / Math.max(0.05, 1 + cs))) + 0.5, cut: plane(n, [c[0] - n[0] * 0.15, c[1] - n[1] * 0.15, 0]) }; }
      const o = norm([a[0] - cs * b[0], a[1] - cs * b[1], 0]); if (through) return { ext: Math.min(hd * 4, hd * (1 + Math.abs(cs)) / sn), cut: plane(o, [c[0] + o[0] * hd, c[1] + o[1] * hd, 0]) }; const k = hd - 1.5; return { ext: -Math.max(0, hd * (1 - Math.abs(cs)) / sn - 1.5), cut: plane(o, [c[0] - o[0] * k, c[1] - o[1] * k, 0]) };
    };
    // the runs between the gates
    const post = m.t / 2 + 3, runs: { a: number; b: number; pa: boolean; pb: boolean; ea: boolean; eb: boolean }[] = []; const isEnd = (e: -1 | 1): boolean => !m.closed && (gi + e < 0 || gi + e >= segs.length); let from = 0, ea = true, pa = m.posts && isEnd(-1);
    for (const x of m.gates.filter(x => x.i === gi).sort((a, b) => a.u - b.u)) { const a = x.u - x.w / 2, b = x.u + x.w / 2; if (a - from > 4) runs.push({ a: from, b: a, pa, pb: m.posts, ea, eb: false }); from = Math.max(from, b); ea = false; pa = m.posts; } if (L - from > 4) runs.push({ a: from, b: L, pa, pb: m.posts && isEnd(1), ea, eb: true });
    for (const r of runs) {
      const wide = 2 * post, tiny = r.b - r.a < wide * (Number(r.pa) + Number(r.pb)) + 8, A = r.a + (r.pa ? wide : 0), B = tiny ? A : r.b - (r.pb ? wide : 0);
      const row = (k: number | null, fn: (t: number, e: number, cuts: Plane[]) => void, lens: () => number, least: number, lead = 0) => {
        const x = r.ea ? meet(-1, k === null ? null : ((k + gi) & 1) === 1) : { ext: 0, cut: null }, y = r.eb ? meet(1, k === null ? null : ((k + (gi + 1) % m.pts.length) & 1) === 0) : { ext: 0, cut: null } /* rows take turns at a corner, so that they interlock */, lo = A - x.ext, hi = B + y.ext; if (hi - lo < 3) return; let t = lo, first = lead;
        while (t < hi - 0.5) { let n = first || lens(); first = 0; if (t === lo && x.cut) n = Math.max(n, least + hd); if (hi - t - n < least + (y.cut ? hd * 0.6 : 0)) n = hi - t; if (n > least * 3.4 + 2 * hd) n = (hi - t) / 2; const e = t + n, cuts: Plane[] = []; if (x.cut && t < A + 2 * hd) cuts.push(x.cut); if (y.cut && e > B - 2 * hd) cuts.push(y.cut); fn(t, e, cuts); t = e; }
      };
      /** A plain piece of wall between two places, `half` thick to each side. */
      const slab = (t: number, e: number, half: number, less: number, s: Skin, slot: Slot, cuts: Plane[]) => { const s0 = side(t), s1 = side(e), k = (s1 - s0) / (e - t), h0 = top(t) - less, h1 = Math.max(base(e) + 1, Math.min(top(e), 2 * top((t + e) / 2) - top(t) + 1.5) - less), z = (h1 - h0) / (e - t); brush([plane(N3(f, -1, 0, 0), P3(f, t, 0, 0)), plane(N3(f, 1, 0, 0), P3(f, e, 0, 0)), plane(N3(f, -z, 0, 1), P3(f, t, 0, h0)), plane(N3(f, rise, 0, -1), P3(f, t, 0, base(t) - 4)), plane(N3(f, -k, 1, 0), P3(f, t, s0 + half, 0)), plane(N3(f, k, -1, 0), P3(f, t, s0 - half, 0)), ...cuts], s, slot); };
      if (!tiny || r.b - A > 8 && !r.pb) {
        const near = gaps.length ? 24 : 0, step = () => m.level === 'simple' ? 96 : near ? 28 : 56;
        if (body) row(null, (t, e, cuts) => slab(t, e, m.t / 2, 0, m.side, 'side', cuts), step, 16); else row(null, (t, e, cuts) => slab(t, e, Math.max(1.5, m.t / 2 - 2.6), sink((t + e) / 2) > 1 ? high / rows * 0.7 : 0.6, m.joint, 'joint', cuts), () => near ? 28 : 40, 14);
        if (!body) for (let k = 0; k < rows; k++) {
          const part = (n: number) => n / rows * (1 + (neat ? 0 : 0.1 * (1 - n / rows))), edge = (n: number, t: number) => n === 0 ? base(t) - 4 : base(t) + (whole(t) - base(t)) * part(n) + (n < rows && !neat ? q * (m.kind === 'slab' ? 0.9 : 2) * Math.sin(t / 19 + n * 2 + w2) : 0), wild = neat ? 0.08 : 0.4;
          row(k, (t, e, cuts) => { const p = neat ? 0.35 : 0.55, a = t + p, b = e - p, c = side((t + e) / 2), j = () => neat ? 0 : R(-0.8, 0.8) * q * (m.kind === 'slab' ? 0.5 : 1), out = () => m.t / 2 + (neat ? R(-0.2, 0.3) : R(-1.1, 1) * (0.4 + q)); /* Where the wall fell in, whole stones are gone. */ if (k && sink((t + e) / 2) > 1 && (edge(k, (t + e) / 2) + edge(k + 1, (t + e) / 2)) / 2 > top((t + e) / 2)) return; stone(f, shaped(a, b, [edge(k, a) + p + j(), edge(k, b) + p + j()], [edge(k + 1, a) - p + j(), edge(k + 1, b) - p + j()]), c - out(), c + out(), neat ? 0.8 : m.kind === 'rubble' ? R(1.8, 3) : m.kind === 'slab' ? R(0.5, 1) : R(1, 2.2), pick(m.stone), 'stone', neat ? 0.01 : 0.09 * q, cuts); }, () => size * R(1 - wild, 1 + wild) * (neat || k ? 1 : 1.15), size * 0.5, neat ? size * (k & 1 ? 0.5 : 1) : 0);
        }
        if (m.caps && m.level !== 'simple') row(layered(m.kind) ? rows : null, (t, e, cuts) => {
          const mid = (t + e) / 2, low = Math.max(sink(t + 2), sink(e - 2)) > 2.5; if (low) return; const c = side(mid), p = neat || body && !layered(m.kind) ? 0.25 : 0.5, a = t + p, b = e - p, over = m.kind === 'plaster' ? 3 : m.kind === 'brick' ? 1 : 2, loose = layered(m.kind) && !neat ? q : 0, tilt = R(-1.4, 1.4) * loose, h = capH + R(-1.2, 1.6) * loose, o = () => m.t / 2 + over + R(-1, 0.8) * loose;
          stone(f, loose ? shaped(a, b, [whole(a) - 0.3, whole(b) - 0.3], [whole(a) + h + tilt, whole(b) + h - tilt]) : [[a, whole(a) - 0.3], [b, whole(b) - 0.3], [b, whole(b) + h], [a, whole(a) + h]], c - o(), c + o(), loose ? R(1.2, 2.6) : m.kind === 'brick' ? 0.5 : 0.8, pick(m.cap), 'cap', 0.1 * loose, cuts);
        }, () => size * (loosely(m) ? R(0.65, 1.15) : 1), size * 0.5);
      }
      for (const [on, c0] of [[r.pa, r.a + post], [r.pb, r.b - post]] as [boolean, number][]) if (on && r.b - r.a > wide - 1 && !(tiny && c0 !== r.a + post && r.pa)) {
        const y = side(c0), z0 = base(c0), tall = m.h + 7, sq = (h: number, lo: number, half: number, s: Skin, slot: Slot) => brush([plane(N3(f, 1, 0, 0), P3(f, c0 + half, 0, 0)), plane(N3(f, -1, 0, 0), P3(f, c0 - half, 0, 0)), plane(N3(f, 0, 1, 0), P3(f, 0, y + half, 0)), plane(N3(f, 0, -1, 0), P3(f, 0, y - half, 0)), plane([0, 0, 1], P3(f, 0, 0, z0 + h)), plane([0, 0, -1], P3(f, 0, 0, z0 + lo))], s, slot);
        if (body) sq(tall, -4, post - 0.3, m.side, 'side'); else { sq(tall - 1, -4, post - 2.8, m.joint, 'joint'); const n = Math.max(2, Math.round(tall / Math.max(10, size * 0.5))); let z = -4; for (let k = 0; k < n; k++) { const e = k === n - 1 ? tall : tall * (k + 1) / n + (neat ? 0 : R(-1.5, 1.5) * q), j = () => post - 0.3 + (neat ? 0 : R(-1, 0.6) * q); stone(f, shaped(c0 - j(), c0 + j(), [z0 + z, z0 + z], [z0 + e - 0.5, z0 + e - 0.5]), y - j(), y + j(), neat ? 0.8 : R(1, 2), pick(m.stone), 'stone', neat ? 0 : 0.04 * q, []); z = e; } }
        if (m.level !== 'simple') { const o = post + 2; stone(f, [[c0 - o, z0 + tall - 0.3], [c0 + o, z0 + tall - 0.3], [c0 + o, z0 + tall + 6.5], [c0 - o, z0 + tall + 6.5]], y - o, y + o, neat || body ? 1.2 : 2, pick(m.cap), 'cap', neat || body ? 0 : 0.05 * q, []); }
      }
      if (m.clip) { /* players glide along it instead of catching on single stones */ const x = r.ea ? meet(-1, null).ext : 0, y = r.eb ? meet(1, null).ext : 0, at = [r.a - x, r.b + y], cut: number[] = [at[0]]; for (const g of gaps) if (g.u > r.a && g.u < r.b) cut.push(clamp(g.u - g.w * 0.4, at[0] + 1, at[1] - 1), clamp(g.u + g.w * 0.4, at[0] + 1, at[1] - 1)); cut.push(at[1]); cut.sort((a, b) => a - b); const half = m.t / 2 + 2 + wave * 3;
        for (let i = 0; i + 1 < cut.length; i++) { const t = cut[i], e = cut[i + 1]; if (e - t < 2) continue; const s = sink((t + e) / 2), h = Math.max(4, m.h - 2 - s); brush([plane(N3(f, -1, 0, 0), P3(f, t, 0, 0)), plane(N3(f, 1, 0, 0), P3(f, e, 0, 0)), plane(N3(f, 0, 1, 0), P3(f, 0, half, 0)), plane(N3(f, 0, -1, 0), P3(f, 0, -half, 0)), plane(N3(f, -rise, 0, 1), P3(f, 0, 0, h)), plane(N3(f, rise, 0, -1), P3(f, 0, 0, -1))], { t: 'common/clip', s: 0.5 }, 'joint', true); } }
    }
    // what fell off lies in the grass on both sides
    if (m.level !== 'simple') for (const x of gaps) { const n = Math.round(2 + x.d * 4); for (let k = 0; k < n; k++) { const t = clamp(x.u + R(-0.5, 0.5) * x.w, 4, L - 4), d = (rnd() < 0.5 ? -1 : 1) * (m.t / 2 + R(9, 34)), a = R(0, 3.1), z = R(0.55, 0.95), s = Math.min(size, 28), g2: Frame = { o: P3(f, t, d, base(t)), u: [Math.cos(a), Math.sin(a)], w: [Math.sin(a), -Math.cos(a)] }, w = s * 0.38 * z, h = s * 0.3 * z, e = s * 0.26 * z; stone(g2, shaped(-w, w, [-3, -3], [h, h - R(0, 2)]), -e, e, neat ? 0.8 : R(1.2, 2.4), pick(body && !layered(m.kind) ? m.cap : m.stone), 'stone', 0.12, []); } }
  });
  return out;
}
const loosely = (m: Masonry) => m.kind === 'field' || m.kind === 'rubble';
/** The edges of the whole wall, to show what is selected without drawing every stone. */
export function wallEdges(m: Masonry): number[] {
  const r: number[] = [], h = m.t / 2 + 2, line = (a: V3, b: V3) => { r.push(...a, ...b); }; for (const g of segments(m)) { const c = [[g.a, -1], [g.a, 1], [g.b, 1], [g.b, -1]].map(([p, s]) => [(p as V3)[0] + g.w[0] * h * (s as number), (p as V3)[1] + g.w[1] * h * (s as number), (p as V3)[2]] as V3), up = c.map(p => [p[0], p[1], p[2] + m.h] as V3); for (let i = 0; i < 4; i++) { line(c[i], c[(i + 1) % 4]); line(up[i], up[(i + 1) % 4]); line(c[i], up[i]); } } return r;
}

/* ---- changing ---- */
/** Puts a changed line in place. Openings keep their distance to the corner before them, or go where the line became too short. */
export function reline(m: Masonry, pts: V3[], closed = m.closed): Masonry { const n: Masonry = { ...m, pts, closed, gates: [], gaps: [] }, s = segments(n); for (const g of m.gates) { const x = s[g.i] && fitGate(n, g); if (x) n.gates.push(x); } n.gaps = m.gaps.filter(g => s[g.i]).map(g => ({ ...g, u: clamp(g.u, 0, s[g.i].L) })); return n; }
/** A new corner on stretch `i`. */
export function addCorner(m: Masonry, i: number, p: V3): Masonry { const a = m.pts[i], cut = flat(a, p), over = <T extends Gate>(g: T): T => g.i > i ? { ...g, i: g.i + 1 } : g.i === i && g.u > cut ? { ...g, i: i + 1, u: g.u - cut } : g; return reline({ ...m, gates: m.gates.map(over), gaps: m.gaps.map(over) }, [...m.pts.slice(0, i + 1), p, ...m.pts.slice(i + 1)]); }
export function dropCorner(m: Masonry, i: number): Masonry | null { if (m.pts.length < (m.closed ? 4 : 3)) return null; const l = segments(m), last = l.length - 1, before = i ? l[i - 1].L : 0, over = <T extends Gate>(g: T): T => i === 0 ? { ...g, i: g.i - 1 } : g.i === i && i <= last ? { ...g, i: i - 1, u: g.u + before } : g.i > i ? { ...g, i: g.i - 1 } : g, keep = (g: Gate) => g.i >= 0; return reline({ ...m, gates: m.gates.map(over).filter(keep), gaps: m.gaps.map(over).filter(keep) }, m.pts.filter((_, k) => k !== i)); }
/** Moves, turns or mirrors the line. A mirrored one runs the other way round, so that right stays right. */
export function moveMasonry(m: Masonry, go: (p: V3) => V3): Masonry { return { ...m, pts: m.pts.map(p => go(p).map(v => Math.round(v * 1000) / 1000) as V3) }; }
/** Paints one kind of stone. */
export const paintSlot = (m: Masonry, slot: Slot, s: (slot: Slot) => Skin): Masonry => slot === 'stone' || slot === 'cap' ? { ...m, [slot]: [s(slot)] } : { ...m, [slot]: s(slot) };
export const retexMasonry = (m: Masonry, from: string, to: string): Masonry => { const f = (s: Skin): Skin => s.t.toLowerCase() === from.toLowerCase() ? { ...s, t: to } : s; return { ...m, stone: m.stone.map(f), cap: m.cap.map(f), joint: f(m.joint), side: f(m.side) }; };

/** A checked copy, or null if anything is not as the editor writes it. The description stands in a comment, so anybody can have written it. */
export function cleanMasonry(v: unknown): Masonry | null {
  const m = v as Masonry, num = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi, int = (x: unknown, lo: number, hi: number): x is number => num(x, lo, hi) && Number.isInteger(x), sk = (s: Skin) => !!s && typeof s === 'object' && typeof s.t === 'string' && /^[\w\/.+\-!@#$%&~^]{1,120}$/.test(s.t) && !s.t.includes('//') && num(s.s, 0.001, 100), sks = (l: unknown) => Array.isArray(l) && l.length > 0 && l.length <= 8 && l.every(sk), cs = (s: Skin): Skin => ({ t: s.t, s: s.s }), flag = (x: unknown) => typeof x === 'boolean';
  if (!m || typeof m !== 'object' || !int(m.n, 1, 1e6) || !Array.isArray(m.pts) || m.pts.length > 200 || !m.pts.every(p => Array.isArray(p) && p.length === 3 && p.every(x => num(x, -65536, 65536))) || !flag(m.closed) || !KINDS.some(k => k[0] === m.kind) || !LEVELS.some(l => l[0] === m.level) || !num(m.h, 8, 512) || !num(m.t, 6, 128) || !num(m.size, 6, 128) || !num(m.rough, 0, 1) || !int(m.seed, 0, 1e6) || !flag(m.caps) || !flag(m.posts) || !flag(m.clip) || !sks(m.stone) || !sks(m.cap) || !sk(m.joint) || !sk(m.side) || !Array.isArray(m.gates) || !Array.isArray(m.gaps) || m.gates.length > 200 || m.gaps.length > 200) return null;
  if (lineWhy(m.pts, m.closed)) return null; const n = segments(m).length, g = (x: Gate) => !!x && int(x.id, 1, 1e6) && int(x.i, 0, n - 1) && num(x.u, 0, 131072) && num(x.w, 4, 4096); if (!m.gates.every(g) || !m.gaps.every(x => g(x) && num(x.d, 0, 1))) return null;
  return { n: m.n, pts: m.pts.map(p => [...p] as V3), closed: m.closed, kind: m.kind, level: m.level, h: m.h, t: m.t, size: m.size, rough: m.rough, seed: m.seed, caps: m.caps, posts: m.posts, clip: m.clip, gates: m.gates.map(({ id, i, u, w }) => ({ id, i, u, w })), gaps: m.gaps.map(({ id, i, u, w, d }) => ({ id, i, u, w, d })), stone: m.stone.map(cs), cap: m.cap.map(cs), joint: cs(m.joint), side: cs(m.side) };
}
