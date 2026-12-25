/** Mirroring, scaling, hollowing and joining objects. Whole numbers stay whole wherever the sum allows it. */
import { moveTerrain } from './terrain.ts';
import type { Tx } from './doc.ts';
import { originOf } from './doc.ts';
import type { Build } from './build-tools.ts';
import { detailed } from './build-tools.ts';
import { get, isTool, num, withKey, DETAIL, type Brush, type Entity, type Face, type Group, type Obj, type Patch, type Terrain } from './map.ts';
import * as B from './building.ts';
import { lineWhy, moveMasonry, reline } from './masonry.ts';
import type { CutWall } from './cutwall.ts';
import { fitTexture, isValid, planeOf, solid, solidOf, subtract, texAxes, texel, texVecs, type Plane, type Solid } from './geom.ts';
import { anglesOf, facingOf, times, withFacing } from './facing.ts';
import { geo, modelOf } from './space.ts';
import { add, cross, dot, emptyBox, grow, len, mul, norm, sub, type Box, type M3, type V2, type V3 } from './vec.ts';

/** Each axis by itself: x becomes f * x + b. */
export interface Stretch { f: V3; b: V3 }
/** What went on and what the user should know, or why nothing can be done. */
export interface Done { why: string; notes: string[]; ids: number[] }
const no = (why: string): Done => ({ why, notes: [], ids: [] });
/** Takes out what floating point adds: 63.9999999 is 64. */
const tidy = (v: number) => { const r = Math.round(v * 8) / 8; return Math.abs(v - r) < 1e-6 ? r === 0 ? 0 : r : v; };
export const through = (s: Stretch, p: V3): V3 => [tidy(p[0] * s.f[0] + s.b[0]), tidy(p[1] * s.f[1] + s.b[1]), tidy(p[2] * s.f[2] + s.b[2])];
const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;
const AX = ['x', 'y', 'z'];

/** The room things take up, measured on corners and not on how large a model or a bulging curve looks. Things without a body count only if there is nothing else. */
export function bodyBox(l: Obj[]): Box | null {
  const b = emptyBox(), dots = emptyBox(); for (const o of l) { /* frames and doors stick out of a wall, eaves out of a house */ if (o.cut?.part[0] === 'o' && l.some(x => x.cut?.part[0] === 'w')) continue; if (o.t === 'ent') { const p = originOf(o); if (p) grow(dots, p); } else if (o.t === 'patch') for (const q of o.pts) grow(b, q.p); else if (o.t === 'terrain') { grow(b, o.origin); const z = o.heights.reduce((a, h) => [Math.min(a[0], h), Math.max(a[1], h)], [Infinity, -Infinity]); grow(b, [o.origin[0], o.origin[1], o.origin[2] + z[0]]); grow(b, [o.origin[0] + (o.w - 1) * 64, o.origin[1] + (o.h - 1) * 64, o.origin[2] + z[1]]); } else if (o.t !== 'unknown') { const g = geo(o).box, z = [g.min[2], g.max[2]]; /* a damaged brush has no end */ if ([...g.min, ...g.max].some(v => !(Math.abs(v) < 60000))) continue; if (o.t === 'smart') for (const p of o.data.pts) for (const h of z) grow(b, [p[0], p[1], h]); else { grow(b, g.min); grow(b, g.max); } } }
  const r = Number.isFinite(b.min[0]) ? b : dots; return Number.isFinite(r.min[0]) ? { min: r.min.map(tidy) as V3, max: r.max.map(tidy) as V3 } : null;
}

/* ---- pictures on surfaces ---- */
/** The face with its corners somewhere else. The picture goes along, or keeps its size and place in the world. */
function stretchFace(f: Face, s: Stretch, along: boolean): Face {
  const flips = s.f[0] * s.f[1] * s.f[2] < 0, q = f.p.map(p => through(s, p)) as [V3, V3, V3], p: [V3, V3, V3] = flips ? [q[2], q[1], q[0]] : q; if (!along) return { ...f, p };
  const n0 = planeOf(f).n, n = planeOf({ p }).n, [S, T] = texAxes(n0), [S1, T1] = texAxes(n), a = S.findIndex(v => v), b = T.findIndex(v => v), same = S1[a] !== 0 && T1[b] !== 0, r = ((f.rot % 360) + 360) % 360, square = r % 90 === 0;
  if (same && (square || Math.abs(Math.abs(s.f[a]) - Math.abs(s.f[b])) < 1e-9)) {
    /* The picture lies square to the axes or all is stretched alike, so the numbers can be worked out without loss. */
    const [ka, kb] = square && r % 180 ? [s.f[b], s.f[a]] : [s.f[a], s.f[b]], turn = Math.sign(s.f[a]) !== Math.sign(s.f[b]), rot = turn && !square ? 360 - r : f.rot, sx = (f.scale[0] || 1) * (square ? ka : Math.abs(s.f[a]) * Math.sign(s.f[a])), sy = (f.scale[1] || 1) * (square ? kb : Math.abs(s.f[b]) * Math.sign(s.f[b])), o: Face = { ...f, p, rot, scale: [tidyScale(sx), tidyScale(sy)] }, v = texVecs(o, n);
    const shift = [0, 1].map(i => f.shift[i] - v[i][0] * s.b[0] - v[i][1] * s.b[1] - v[i][2] * s.b[2]).map(x => tidyScale(x)) as V2; return { ...o, shift };
  }
  const at = texel(f, n0), fit = fitTexture(n, q, f.p.map(at)); return { ...f, p, ...(fit && fit.scale.every(x => Number.isFinite(x) && Math.abs(x) > 1e-4) ? fit : {}) };
}
/** How much longer a stretch of a wall has become. */
const flatBy = (a: { pts: V3[] }, b: { pts: V3[] }, i: number) => { const L = (p: V3[]) => { const x = p[i], y = p[(i + 1) % p.length]; return Math.hypot(y[0] - x[0], y[1] - x[1]) || 1; }; return L(b.pts) / L(a.pts); };
const tidyScale = (v: number) => { const r = Math.round(v * 1e6) / 1e6; return r === 0 ? 0 : r; };
/* ---- buildings ---- */
const DIRS: V2[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function mirrorBuilding(b0: B.Building, k: 0 | 1, c2: number): B.Building {
  const b = structuredClone(b0), N = b.pts.length, go = (p: V2): V2 => k ? [p[0], tidy(c2 - p[1])] : [tidy(c2 - p[0]), p[1]], wall = (key: string) => key.replace(/^e(\d+)(?=:)/, (_, i) => `e${((N - 2 - Number(i)) % N + N) % N}`);
  /* Outlines go against the clock. Seen in the mirror this one goes with it, so it is read backwards. */
  b.open = b.open.map(o => { const f = B.frame(b0, o.k), n = { ...o, k: wall(o.k), u: f ? tidy(f.L - o.u) : o.u }; if (o.leaf) { const l = { ...o.leaf }; if (!l.double) { if (l.right) delete l.right; else l.right = true; } n.leaf = l; } return n; });
  b.pts = b.pts.map(go).reverse(); b.inner = b.inner.map(w => ({ ...w, a: go(w.b), b: go(w.a) }));
  b.stairs = b.stairs.map(s => { const d = DIRS[s.dir & 3], n: V2 = [-d[1], d[0]]; return { ...s, at: go([s.at[0] + n[0] * s.w, s.at[1] + n[1] * s.w]), dir: (s.dir & 1) === k ? (s.dir + 2) & 3 : s.dir }; });
  b.paint = Object.fromEntries(Object.entries(b.paint).map(([p, t]) => [wall(p), t])); return b;
}
/** A larger or smaller building with walls, doors, windows and stairs of the same size. */
function stretchBuilding(b0: B.Building, s: Stretch, notes: Set<string>): B.Building | string {
  const b = structuredClone(b0), int = b0.pts.every(p => p.every(whole)), rd = (v: number) => int ? Math.round(v) : tidy(Math.round(v * 8) / 8), go = (p: V2): V2 => [rd(p[0] * s.f[0] + s.b[0]), rd(p[1] * s.f[1] + s.b[1])];
  if (s.f[2] !== 1) { const h = Math.round((b0.h + B.FLOOR) * s.f[2] - B.FLOOR); if (h < 96 || h > 256) return `Its rooms would be ${h} high, and 96 to 256 is possible. Change the number of floors instead`; b.h = h; b.rh = Math.max(16, Math.min(512, Math.round(b0.rh * s.f[2]))); } b.z = tidy(b0.z * s.f[2] + s.b[2]);
  if (s.f[0] === 1 && s.f[1] === 1) { b.pts = b.pts.map(go); b.inner = b.inner.map(w => ({ ...w, a: go(w.a), b: go(w.b) })); b.stairs = b.stairs.map(x => ({ ...x, at: go(x.at) })); }
  else {
    b.pts = B.tidyOutline(b0.pts.map(go)); if (b.pts.length !== b0.pts.length || !B.outlineOk(b.pts, b.t)) return 'Its walls would be too close together or too short';
    /* Inner walls end on the inside of the outer ones, which are as thick as before. So their places go by the inner outline. */
    const q0 = B.offset(b0.pts, b.t), q1 = B.offset(b.pts, b.t), knots = [0, 1].map(i => { const m = new Map<number, number>(); q0.forEach((p, j) => m.set(Math.round(p[i] * 8) / 8, q1[j][i])); return [...m].sort((x, y) => x[0] - y[0]); }), move = (v: number, i: number) => { const l = knots[i]; let j = 0; while (j < l.length - 2 && v > l[j + 1][0]) j++; const [a, c] = [l[j], l[j + 1]]; return a[1] + (v - a[0]) * (c[1] - a[1]) / (c[0] - a[0]); };
    const inner = (p: V2): V2 => { const r: V2 = [move(p[0], 0), move(p[1], 1)], j = q0.findIndex((a, i) => B.len2([a[0], a[1]].map((_, x) => B.nearest(p, a, q0[(i + 1) % q0.length])[x] - p[x]) as V2) < 1.5); return (j < 0 ? r : B.nearest(r, q1[j], q1[(j + 1) % q1.length])).map(v => int ? Math.round(v) : Math.round(v * 8) / 8) as V2; };
    b.inner = b.inner.map(w => ({ ...w, a: inner(w.a), b: inner(w.b) })); if (b.inner.some(w => B.len2([w.a[0] - w.b[0], w.a[1] - w.b[1]]) < 16)) return 'An inner wall would get too short'; b.stairs = b.stairs.map(x => ({ ...x, at: inner(x.at) }));
  }
  if (!B.roofOk(b, b.roof)) b.roof = 'flat'; const now = b.open; b.open = [];
  for (const o of now) { const f0 = B.frame(b0, o.k), f = B.frame(b, o.k); if (!f0 || !f) { b.open.push(o); continue; } const was = B.fitOpening(b0, o, f0), t = (was.u - f0.q0) / (f0.q1 - f0.q0), n = B.fitOpening(b, { ...o, u: Math.round((f.q0 + t * (f.q1 - f.q0)) * 8) / 8 }, f); if (n.w < Math.min(24, was.w) || B.clash(b, n, f)) return 'There would be no room for its doors and windows'; b.open.push({ ...o, u: n.u }); }
  if (b.stairs.some(x => !B.stairsOk(b, x)) && b0.stairs.every(x => B.stairsOk(b0, x))) notes.add('The stairs do not fit any more, so they are not built. Move them or make the building larger.'); notes.add('Walls, doors, windows and stairs of a building keep their size.'); return b;
}

/* ---- mirroring and scaling ---- */
/** People, weapons and things to pick up only move: the game knows them in one size. */
const ONE_SIZE = /^(ai_|info_|weapon|ammo|item|dm_|vehicle)/i;
/** An entity in its new place, facing the way its picture in the mirror does. */
function stretchThing(e: Entity, s: Stretch, notes: Set<string>): Entity {
  const at = originOf(e); if (!at) return e; const cls = get(e, 'classname') || ''; let r = withKey(e, 'origin', through(s, at).map(num).join(' ')); const m = s.f.map(Math.sign) as V3, k = m.findIndex(v => v < 0);
  if (k >= 0) {
    /* A model cannot be mirrored. Most look the same on their left and right, so that is what trades places. */
    const M: M3 = [[m[0], 0, 0], [0, m[1], 0], [0, 0, m[2]]], face = facingOf(e), t = times(M, face).map(q => [q[0], -q[1], q[2]]) as M3, had = get(e, 'angle') !== undefined || get(e, 'angles') !== undefined, body = !!modelOf(e), level = !anglesOf(e)[0] && !anglesOf(e)[2], turned = t.some((q, i) => q.some((v, j) => Math.abs(v - face[i][j]) > 1e-4));
    /* Someone upright without a model stays upright when up and down change places. */
    if (turned && !(k === 2 && level && !body) && (had || body || !/^(light|script_origin|sound_|info_n(ot)?null)/i.test(cls))) { r = withFacing(r, t); if (body) notes.add('Models are turned to fit, because the game cannot mirror them.'); }
  }
  const f = s.f.map(Math.abs); if (f.some(v => v !== 1) && modelOf(e)) { if (ONE_SIZE.test(cls)) notes.add('People, weapons and items keep their size.'); else if (Math.max(...f) - Math.min(...f) < 1e-6) r = withKey(r, 'scale', num(Math.round((Number(get(e, 'scale')) || 1) * f[0] * 1e4) / 1e4)); else notes.add('Models only grow evenly, so they kept their size and were moved.'); } return r;
}
/** The way an entity made of brushes faces or moves. For a turning door it stands square to the leaf, and the hinge is on the other side now. */
function mirrorAngle(e: Entity, k: number): Entity {
  const a = get(e, 'angle') ?? (get(e, 'angles') === undefined && /door|push/i.test(get(e, 'classname') || '') ? '0' : undefined), v = Number(a); if (a === undefined || a.trim() === '' || !Number.isFinite(v)) return get(e, 'angles') === undefined ? e : withFacing(e, times([[k === 0 ? -1 : 1, 0, 0], [0, k === 1 ? -1 : 1, 0], [0, 0, k === 2 ? -1 : 1]], facingOf(e)).map(q => [q[0], -q[1], q[2]]) as M3); if (v === -1 || v === -2) return k === 2 ? withKey(e, 'angle', v === -1 ? '-2' : '-1') : e; if (k === 2) return e;
  const n = /rotatingdoor/i.test(get(e, 'classname') || '') === (k === 0) ? -v : 180 - v, w = ((n % 360) + 360) % 360; return w === v ? e : withKey(e, 'angle', num(w));
}
function stretchPatch(o: Patch, s: Stretch, along: boolean): Patch {
  const pts = o.pts.map(q => ({ p: through(s, q.p), uv: [...q.uv] as V2 })); if (!along && s.f.some(v => Math.abs(v) !== 1)) {
    /* How much longer each way across it became tells how much more of the picture fits on. */
    const span = (l: { p: V3 }[], across: boolean) => { let d = 0; for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) { if (across ? i < o.w - 1 : j < o.h - 1) d += len(sub(l[i * o.h + j].p, l[across ? (i + 1) * o.h + j : i * o.h + j + 1].p)); } return d; }, kw = span(pts, true) / (span(o.pts, true) || 1), kh = span(pts, false) / (span(o.pts, false) || 1), z = o.pts[0].uv;
    o.pts.forEach((q, n) => { const edge = o.pts[n % o.h].uv; pts[n].uv = [0, 1].map(i => z[i] + (edge[i] - z[i]) * kh + (q.uv[i] - edge[i]) * kw) as V2; }); }
  /* Its front is where its rows and columns say, so one of them is read backwards in the mirror. */
  return { ...o, pts: s.f[0] * s.f[1] * s.f[2] < 0 ? pts.map((_, n) => pts[(o.w - 1 - Math.floor(n / o.h)) * o.h + n % o.h]) : pts };
}
function stretchWall(w: CutWall, s: Stretch, along: boolean): CutWall {
  const m = s.f.map(Math.sign) as V3, flat = m[0] * m[1] < 0; return { ...w, orig: w.orig.map(o => ({ ...o, faces: o.faces.map(f => stretchFace(f, s, along)) })), open: w.open.map(g => {
    const n = norm([g.n[0] / s.f[0], g.n[1] / s.f[1], 0]), d: V3 = [-g.n[1] * s.f[0], g.n[0] * s.f[1], 0], h = tidy(g.h * Math.abs(s.f[2])), lo = through(s, [0, 0, g.z])[2], r = { ...g, p: through(s, g.p), n, w: tidy(g.w * Math.hypot(d[0], d[1])), h, z: m[2] < 0 ? tidy(lo - h) : lo };
    if (flat && r.leaf && !r.leaf.double) { r.leaf = { ...r.leaf }; if (r.leaf.right) delete r.leaf.right; else r.leaf.right = true; } return r; }) };
}
/** Why some of these cannot be mirrored or scaled this way, or ''. */
function barred(l: Obj[], s: Stretch): string {
  const flip = s.f.findIndex(v => v < 0); if (flip >= 0) return flip !== 2 ? l.some(o => o.t === 'terrain' && ((o.w - 1) % 8 || (o.h - 1) % 8)) ? 'This terrain has an unusual size and cannot be mirrored.' : '' : l.some(o => o.t === 'smart' || o.t === 'stones') ? 'A building or garden wall cannot stand on its head. "Turn into brushes" lifts that.' : l.some(o => o.t === 'terrain') ? 'Terrain cannot be turned upside down.' : '';
  if (l.some(o => o.t === 'terrain') && (s.f[0] !== 1 || s.f[1] !== 1)) return 'Terrain only scales in height: the game keeps its points 64 units apart.'; return l.some(o => o.t === 'unknown') ? 'One of these is of a kind this editor does not know.' : '';
}
/** Puts objects through a mirror or stretches them. All or nothing: with `why` set, take the edit back. */
export function stretch(b: Build, t: Tx, list: Obj[], s: Stretch, along = true): Done {
  const doc = b.doc; list = list.filter(o => o.id !== doc.world); if (!list.length) return no('Nothing is selected.'); if (s.f.some(v => !Number.isFinite(v) || !v) || s.b.some(v => !Number.isFinite(v))) return no('That is not a size.'); const why = barred(list, s); if (why) return no(why);
  const far = bodyBox(list); if (far && Math.max(...[...through(s, far.min), ...through(s, far.max)].map(Math.abs)) > Math.max(16000, ...[...far.min, ...far.max].map(v => Math.abs(v) + 64))) return no('That would reach beyond the end of the world.');
  const notes = new Set<string>(), ids = new Set(list.map(o => o.id)), grew = s.f.some(v => Math.abs(v) !== 1), flip = s.f.findIndex(v => v < 0), walls = new Map<number, CutWall>(); for (const o of list) if (o.cut && !walls.has(o.cut.w.id) && b.wallIds(o.cut.w.id).every(i => ids.has(i))) walls.set(o.cut.w.id, o.cut.w);
  if (list.some(o => o.cut && !walls.has(o.cut.w.id))) return no('This is only a part of a wall with openings. Choose the whole wall, or make it ordinary brushes first.');
  const plan = new Map([...walls].map(([id, w]) => [id, grew ? stretchWall(b.absorbed(w), s, along) : stretchWall(w, s, along)])), rest: Obj[] = [];
  for (const o of list) {
    if (o.cut && grew) continue; /* made anew below */ const cut = o.cut ? { cut: { w: plan.get(o.cut.w.id)!, part: o.cut.part } } : {}; let n: Obj = o;
    if (o.t === 'brush') { n = { ...o, faces: o.faces.map(f => stretchFace(f, s, along)), ...cut }; if (grew) { const q = solid(n as Brush), size = q.box.max.map((v, i) => v - q.box.min[i]); if (!isValid(q) || Math.abs(volume(q) / (volume(solid(o)) * s.f[0] * s.f[1] * s.f[2]) - 1) > 0.02 || size.some(v => v < 0.99)) return no('A brush would get too thin. Nothing can be thinner than 1 unit.'); if (q.polys.length < solid(o).polys.length) n = { ...n as Brush, faces: q.polys.map(p => (n as Brush).faces[p.face]) }; } }
    else if (o.t === 'patch') n = stretchPatch(o, s, along);
    else if (o.t === 'terrain') n = flip >= 0 ? moveTerrain(o, [[flip ? 1 : -1, 0, 0], [0, flip ? -1 : 1, 0], [0, 0, 1]], [flip ? 0 : s.b[0], flip ? s.b[1] : 0, 0]) : { ...o, origin: through(s, o.origin), heights: o.heights.map(h => tidy(h * s.f[2])) };
    else if (o.t === 'stones') { const m = moveMasonry(o.data, p => through(s, p)), why = lineWhy(m.pts, m.closed); if (why) return no(`The garden wall does not work in that size: ${why[0].toLowerCase()}${why.slice(1)}`); if (Math.abs(s.f[2]) !== 1) m.h = Math.max(16, Math.min(256, Math.round(m.h * s.f[2]))); n = { ...o, data: reline({ ...m, gates: m.gates.map(g => ({ ...g, u: g.u * flatBy(o.data, m, g.i) })), gaps: m.gaps.map(g => ({ ...g, u: g.u * flatBy(o.data, m, g.i) })) }, m.pts) }; }
    else if (o.t === 'smart') { if (flip >= 0) n = { ...o, data: mirrorBuilding(o.data, flip as 0 | 1, s.b[flip]) }; else { const d = stretchBuilding(o.data, s, notes); if (typeof d === 'string') return no(`The building does not work in that size: ${d[0].toLowerCase()}${d.slice(1)}.`); n = { ...o, data: d }; } }
    else if (o.t === 'ent') n = originOf(o) ? stretchThing(o, s, notes) : { ...o, ...cut };
    rest.push(n);
  }
  for (const n of rest) t.set(n);
  if (grew) for (const [id, w] of plan) for (const i of b.wallIds(id, '', true)) { const o = doc.objs.get(i)!; t.set({ ...o, cut: { w, part: o.cut!.part } }); }
  if (grew) for (const w of plan.values()) { const r = b.compose(w); if (r.why) return no(`The wall with openings does not work in that size: ${r.why[0].toLowerCase()}${r.why.slice(1)}. "Make ordinary brushes" lifts that.`); b.commit(t, r); for (const i of b.wallIds(r.w.id)) ids.add(i); ids.forEach(i => { if (!doc.objs.has(i)) ids.delete(i); }); }
  else for (const [id, w] of plan) for (const i of b.wallIds(id, '', true)) if (!ids.has(i)) { const o = doc.objs.get(i)!; t.set({ ...o, cut: { w, part: o.cut!.part } }, true); }
  if (flip >= 0) { const e = new Set<number>(); for (const o of list) if (o.t === 'ent') { if (!originOf(o)) e.add(o.id); } else if (o.ent !== doc.world && doc.kids(o.ent).every(k => ids.has(k.id))) e.add(o.ent); for (const i of e) { const o = doc.objs.get(i) as Entity, n = mirrorAngle(o, flip); if (n !== o) t.set(n); } }
  return { why: '', notes: [...notes], ids: [...ids] };
}
/** Swaps left and right (or front and back, or up and down) in place. Everything lands on whole units, and on the grid it was on. With terrain it may land up to 32 units beside its place. */
export function mirrorBy(l: Obj[], k: number, around?: number): Stretch | null { const b = bodyBox(l); if (!b) return null; const f: V3 = [1, 1, 1], o: V3 = [0, 0, 0]; f[k] = -1; o[k] = around !== undefined ? around * 2 : Math.round(b.min[k] + b.max[k]); /* the game keeps terrain on steps of 64 */ if (l.some(x => x.t === 'terrain')) o[k] = Math.round(o[k] / 64) * 64; return { f, b: o }; }
export type Hold = -1 | 0 | 1;
/** To a size in units, or by a factor. `hold` says per axis what stays: the low side, the middle or the high side. */
export function scaleBy(l: Obj[], want: { size?: (number | null)[]; by?: V3 }, hold: [Hold, Hold, Hold]): Stretch | string {
  const x = bodyBox(l); if (!x) return 'Nothing here has a size.'; const f: V3 = [1, 1, 1], b: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) { const old = x.max[i] - x.min[i], to = want.size?.[i]; let k = want.by?.[i] ?? 1; if (typeof to === 'number') { if (!(to > 0)) return 'A size must be above 0.'; if (old < 0.01) { if (to > 0.01) return `This has no size along ${AX[i]}, so it cannot be given one.`; } else k = to / old; } if (!(k > 0) || !Number.isFinite(k)) return 'A factor must be above 0. To swap sides, use Mirror.'; if (Math.abs(k - 1) < 1e-9) continue; const now = old * k; let lo = hold[i] < 0 ? x.min[i] : hold[i] > 0 ? x.max[i] - now : (x.min[i] + x.max[i] - now) / 2; if (!hold[i] && whole(x.min[i]) && whole(x.max[i])) lo = Math.round(lo); f[i] = k; b[i] = lo - x.min[i] * k; } return { f, b };
}

/* ---- hollow and merge ---- */
const areaOf = (v: V3[]) => { let a: V3 = [0, 0, 0]; for (let i = 1; i < v.length - 1; i++) a = add(a, cross(sub(v[i], v[0]), sub(v[i + 1], v[0]))); return len(a) / 2; };
export const volume = (s: Solid) => { if (!s.polys.length) return 0; const o = s.polys[0].v[0]; return s.polys.reduce((a, p) => a + dot(p.n, sub(p.v[0], o)) * areaOf(p.v), 0) / 3; };
const DET = (f: Face) => !!(f.c & DETAIL) || /\+surfaceparm detail/.test(f.ext);
const planesOf = (f: Face[]) => solidOf(f.map(planeOf));
/** Keeps what lies behind a side `cut`, which closes the new shape. */
function keep(faces: Face[], cut: Face): Face[] | null {
  const all = [...faces, cut], s = solidOf(all.map(planeOf)); if (!s.polys.some(p => p.face === faces.length)) { const pl = planeOf(cut); return planesOf(faces).polys.every(p => p.v.every(q => dot(q, pl.n) - pl.d < 0.02)) ? faces : null; } if (!isValid(s)) return null;
  /* A side too narrow to have an outline stays, if leaving it out would let the shape grow. */
  const has = new Set(s.polys.map(p => p.face)), r = all.filter((_, i) => has.has(i)), q = planesOf(r).polys.flatMap(p => p.v); return all.filter((f, i) => { if (has.has(i)) return true; const pl = planeOf(f); return q.some(v => dot(pl.n, v) - pl.d > 0.02) || !q.length; });
}
/** The walls of a room in the shape of a block. Floor and ceiling run through, walls stand between them; nothing overlaps. */
export function hollow(faces: Face[], thick: number, out = false): { parts: Face[][]; why: string } {
  const bad = (why: string) => ({ parts: [], why }), s0 = planesOf(faces); if (!(thick >= 1)) return bad('Walls must be at least 1 thick.'); if (!isValid(s0)) return bad('This brush is damaged.'); const own = s0.polys.map(p => faces[p.face]);
  const push = (f: Face, d: number): Face => { const v = mul(planeOf(f).n, d), p = f.p.map(q => add(q, v).map(tidy)) as Face['p']; return { ...f, p }; }, shell = out ? own.map(f => push(f, thick)) : own, S = planesOf(shell), inside = out ? own : own.map(f => push(f, -thick)), hole = inside.map(planeOf), I = solidOf(hole);
  if (!isValid(I) || volume(I) < 1 || I.box.max.some((v, i) => v - I.box.min[i] < 1)) return bad('The walls would leave no room inside. Make them thinner.'); if (S.box.max.some(v => v > 16000) || S.box.min.some(v => v < -16000)) return bad('That would reach beyond the end of the world.');
  const helper = own.some(f => isTool(f.tex) || /^sky\//i.test(f.tex)), det = own.some(DET); /* helpers and sky stay what they are on all sides; what another wall covers is caulk */
  let rest: Face[] = S.polys.map(p => shell[p.face]); const parts: Face[][] = [], order = I.polys.map(p => p.face).sort((a, b) => Number(Math.abs(hole[b].n[2]) > 0.7) - Number(Math.abs(hole[a].n[2]) > 0.7));
  /* Both sides of a joint use the same three points, so nothing can open between them. */
  for (const i of order) { const f = inside[i], wall = keep(rest, { ...f, p: [f.p[2], f.p[1], f.p[0]] }), left = keep(rest, helper ? f : { p: f.p, tex: 'common/caulk', shift: [0, 0], rot: 0, scale: [1, 1], c: det ? DETAIL : 0, f: 0, v: 0, ext: det ? '+surfaceparm detail' : '' }); if (!left) return bad('This shape cannot be hollowed.'); if (wall && wall !== rest && volume(planesOf(wall)) > 1e-3) parts.push(wall); rest = left; }
  /* The planes alone make this exact. Measuring is not, where sides meet at a very flat angle, so this only catches real mistakes. */
  const sum = parts.reduce((a, p) => a + volume(planesOf(p)), 0), want = volume(S) - volume(I); return Math.abs(sum - want) > Math.max(1, want * 0.05, S.polys.reduce((a, p) => a + areaOf(p.v), 0) * 0.02) ? bad('This shape cannot be hollowed cleanly.') : { parts, why: '' };
}
export function hollowAll(b: Build, t: Tx, list: Obj[], thick: number, out: boolean): Done {
  const l = list.filter((o): o is Brush => o.t === 'brush'); if (!l.length) return no(list.some(o => o.t === 'smart') ? 'A building has rooms already.' : 'Only brushes can be hollowed.'); if (l.some(o => o.cut)) return no('This wall has doors or windows in it. Make it ordinary brushes first.'); const ids: number[] = [];
  /* Such as the walls of a room made a moment ago. */ if (out && l.some((a, i) => l.some((b, j) => j > i && isValid(solidOf([...solid(a).planes, ...solid(b).planes].map(p => ({ n: p.n, d: p.d + 0.1 }))))))) return no('These blocks touch, so walls around each of them would lie in the others. Choose one block, or make the walls inside.');
  for (const o of l) { const r = hollow(o.faces, thick, out); if (r.why) return no(r.why); const g = o.g || b.freshGroup('Room'); r.parts.forEach((faces, i) => { if (!i) { t.set({ ...o, faces, g }); ids.push(o.id); } else ids.push(t.add<Brush>({ t: 'brush', ent: o.ent, faces, g }).id); }); } return { why: '', notes: [], ids };
}
/** One block from several, if they fill a shape without dents. The larger part of a side decides its texture. */
export function merge(list: Face[][]): { faces: Face[]; why: string; note: string; gap?: Box } {
  const bad = (why: string, gap?: Box) => ({ faces: [], why, note: '', gap }), S = list.map(planesOf); if (list.length < 2) return bad('Select two or more brushes that touch.'); if (list.length > 256) return bad('That is too much at once. Join up to 256 brushes.'); if (S.some(s => !isValid(s))) return bad('One of these brushes is damaged.');
  const pts = S.flatMap(s => s.polys.flatMap(p => p.v)), sides: { pl: Plane; faces: { f: Face; a: number }[] }[] = [];
  S.forEach((s, i) => { for (const p of s.polys) { const pl = s.planes[p.face], hit = sides.find(x => dot(x.pl.n, pl.n) > 0.99999 && Math.abs(x.pl.d - pl.d) < 0.05), one = { f: list[i][p.face], a: areaOf(p.v) }; if (hit) hit.faces.push(one); else if (pts.every(q => dot(q, pl.n) - pl.d < 0.05)) sides.push({ pl, faces: [one] }); } });
  const dent = 'Together they have a dent or a step, and the game only knows shapes without. Join fewer of them, or group them instead', W = sides.length < 4 ? null : solidOf(sides.map(x => x.pl)); if (!W || !isValid(W)) return bad(dent + '.');
  const best = sides.map(x => { const l = [...x.faces].sort((a, c) => c.a - a.a), sum = new Map<string, number>(); for (const q of l) if (!/^common\/(caulk|nodraw)$/i.test(q.f.tex)) sum.set(q.f.tex, (sum.get(q.f.tex) || 0) + q.a); const top = [...sum].sort((a, c) => c[1] - a[1])[0]?.[0]; return { f: (l.find(q => q.f.tex === top) || l[0]).f, many: sum.size > 1 }; }), used = W.polys.map(p => p.face), faces = used.map(i => best[i].f);
  /* What the blocks leave open of the whole shape. Slips of rounding are thinner than a tenth of a unit. */
  let left: Face[][] = [faces]; for (const f of list) { left = left.flatMap(p => subtract(p, f) || [p]); if (left.length > 4000) return bad(dent + '.'); } let gap: Box | undefined, most = 0; for (const f of left) { const s = planesOf(f), v = volume(s), a = Math.max(0, ...s.polys.map(p => areaOf(p.v))); if (v / (a || 1) > 0.1 && v > most) { most = v; gap = s.box; } }
  if (gap) { const near = (a: Box, c: Box) => [0, 1, 2].every(i => a.min[i] <= c.max[i] + 0.1 && a.max[i] >= c.min[i] - 0.1), seen = new Set([0]), todo = [0]; while (todo.length) { const i = todo.pop()!; S.forEach((s, j) => { if (!seen.has(j) && near(S[i].box, s.box)) { seen.add(j); todo.push(j); } }); } const m = gap.min.map((v, i) => Math.round((v + gap!.max[i]) / 2)).join(' '); return bad(seen.size < S.length ? 'They do not touch, so they cannot become one block.' : `${dent}. Something is missing near ${m}.`, gap); }
  return { faces, why: '', note: used.some(i => best[i].many) ? 'Where a side had several textures, the one that covered most of it stays.' : '' };
}
export function mergeAll(b: Build, t: Tx, list: Obj[]): Done & { gap?: Box } {
  const l = list.filter((o): o is Brush => o.t === 'brush'); if (l.length < 2 || l.length !== list.length) return no(l.length === list.length || !l.length ? 'Select two or more brushes that touch.' : 'Only brushes can become one block. Something else is selected too.'); if (l.some(o => o.cut)) return no('A wall with doors or windows cannot be joined. Make it ordinary brushes first.'); if (new Set(l.map(o => o.ent)).size > 1) return no('These belong to different entities. Put them back to plain brushes first.');
  const kind = (o: Brush) => o.faces.every(f => isTool(f.tex)) ? o.faces[0].tex.toLowerCase() : /^sky\//i.test(o.faces[0].tex) ? 'sky' : ''; if (new Set(l.map(kind)).size > 1) return no('Some of these are helpers such as clip or trigger, others are not. They cannot become one block.');
  const r = merge(l.map(o => o.faces)); if (r.why) return { ...no(r.why), gap: r.gap }; const notes = r.note ? [r.note] : [], det = l.map(o => o.faces.some(DET)), some = det.some(Boolean); let faces = r.faces; if (some && !det.every(Boolean)) { faces = faces.map(f => detailed(f, false)); notes.push('Some were detail and some not. The new block is not, so it closes the map.'); }
  const g: Group | undefined = l[0].g && l.every(o => o.g?.id === l[0].g!.id) ? l[0].g : undefined, first = { ...l[0], faces }; if (g) first.g = g; else delete first.g; t.set(first); for (const o of l.slice(1)) t.del(o.id); return { why: '', notes, ids: [l[0].id] };
}
