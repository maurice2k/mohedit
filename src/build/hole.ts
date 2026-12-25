/**
 * Finds the hole in a map that leaks. The line of a compiler goes through it, but says nothing about where on its way.
 *
 * Space is cut into rooms along the blocks that close a map. Between the things in the map and the void, the hole is
 * where the way is narrowest: the smallest set of openings that cuts everything off (a "minimum cut"). Closing it closes
 * the map, which does not mean that it is the last thing somebody changed: a gap behind a double wall may be narrower.
 */
import type { V3, Box } from '../core/vec.ts';
import { add, sub, mul, mad, dot, len, norm, boxOf, join } from '../core/vec.ts';
import { planeOf, solidOf, isBroken, rayPlanes, type Solid } from '../core/geom.ts';
import { get, vecOf, type Entity, type Face, type MapFile } from '../core/map.ts';
import { plainOf } from '../core/masonry.ts';
import { Planes, areaOf, buildTree, findPortals, leafAt, pushSolid, type Cutter, type Leaf, type Portal, type Tree } from './tree.ts';
import { propsOf, CONT } from './props.ts';

export interface Shader { parms: string[]; two: boolean }
/** `own`: part of the world, not of a door or the like. `solid`: only being detail keeps it from closing the map. */
export interface Wall { id: number; s: Solid; own: boolean; solid: boolean }
export interface Rooms { planes: Planes; tree: Tree; portals: Portal[]; outside: Set<Leaf>; walls: Wall[]; soft: Wall[]; things: { id: number; name: string; p: V3; leaf: Leaf }[] }

/** These may stand in the void without making a leak. Measured with mohmap. */
const IGNORED = /^(static_|vis_leafgroup$|info_splinepath$|script_origin$)/i;
/** The rooms of a map, as all three compilers see them. */
export function roomsOf(map: MapFile, look: (tex: string) => Shader, /** Taken as if it were no detail. */ firm = 0): Rooms {
  const ents = map.objs.filter((o): o is Entity => o.t === 'ent'), world = ents.find(e => get(e, 'classname') === 'worldspawn') || ents[0], P = new Planes(), walls: Wall[] = [], soft: Wall[] = [], middles = new Map<number, Box>();
  const own = new Map(ents.filter(e => e === world || /^(func_group|detail)$/i.test(get(e, 'classname') || '')).map(e => [e.id, /^detail$/i.test(get(e, 'classname') || '')]));
  const put = (id: number, ent: number, faces: Face[]) => {
    const s = solidOf(faces.map(planeOf)), mine = own.has(ent); if (isBroken(s)) return; let c = own.get(ent) ? CONT.detail : 0; for (const p of s.polys) { const f = faces[p.face], l = look(f.tex); c |= propsOf(l.parms, f.ext, l.two).contents; }
    if (!mine) { const b = middles.get(ent); middles.set(ent, b ? join(b, s.box) : s.box); } if (c & (CONT.origin | CONT.trigger)) return;
    const solid = !!(c & CONT.solid) && !(c & CONT.trans); (mine && solid && (!(c & CONT.detail) || id === firm) ? walls : soft).push({ id, s, own: mine, solid });
  };
  for (const o of map.objs) if (o.t === 'brush') put(o.id, o.ent, o.faces); else if (o.t === 'smart' || o.t === 'stones') for (const b of plainOf(o)) put(o.id, o.ent, b.faces);
  if (!walls.length) throw new Error('Nothing closes this map.');
  const at: { id: number; name: string; p: V3 }[] = []; for (const e of ents) { if (own.has(e.id) || IGNORED.test(get(e, 'classname') || '')) continue; const b = middles.get(e.id), o = b ? mul(add(b.min, b.max), 0.5) : vecOf(get(e, 'origin')); if (o) at.push({ id: e.id, name: get(e, 'classname') || 'entity', p: b ? o : [o[0], o[1], o[2] + 1] }); }
  const all = walls.reduce((b, w) => join(b, w.s.box), boxOf(at.map(t => t.p))), room: Box = { min: all.min.map(v => Math.floor(v) - 16) as V3, max: all.max.map(v => Math.ceil(v) + 16) as V3 }, cuts: Cutter[] = [];
  for (const w of walls) for (const p of w.s.polys) { const q = w.s.planes[p.face]; cuts.push({ v: p.v, plane: P.find(q.n, q.d), hint: false }); }
  const tree = buildTree(P, cuts, room); for (const w of walls) pushSolid(P, tree, w.s.polys.map(p => p.v), l => { l.opaque = true; }); const { portals, outside } = findPortals(P, tree, room);
  return { planes: P, tree, portals, outside, walls, soft, things: at.map(t => ({ ...t, leaf: leafAt(P, tree, t.p) })) };
}

/** The narrowest way from some rooms to others: the openings to close, and the rooms still on the near side. `far` prefers the cut closest to the end. */
export function narrowest(portals: Portal[], from: Iterable<Leaf>, to: Iterable<Leaf>, far = true): { cut: Portal[]; near: Set<Leaf>; area: number } {
  const no = new Map<Leaf, number>(), id = (l: Leaf) => { let i = no.get(l); if (i === undefined) no.set(l, i = no.size + 2); return i; }, head: number[] = [], next: number[] = [], dest: number[] = [], cap: number[] = [], EPS = 1e-6;
  const edge = (a: number, b: number, ab: number, ba: number) => { for (const [x, y, c] of [[a, b, ab], [b, a, ba]]) { dest.push(y); cap.push(c); next.push(head[x] ?? -1); head[x] = dest.length - 1; } };
  for (const l of from) edge(0, id(l), Infinity, 0); for (const l of to) edge(id(l), 1, Infinity, 0); for (const o of portals) if (!o.a.opaque && !o.b.opaque) { const c = areaOf(o.v); edge(id(o.a), id(o.b), c, c); }
  const n = no.size + 2, h = head; for (let i = 0; i < n; i++) h[i] ??= -1; let level = new Int32Array(n), it = new Int32Array(n), area = 0;
  const layers = () => { level.fill(-1); level[0] = 0; const q = [0]; for (let i = 0; i < q.length; i++) for (let e = h[q[i]]; e >= 0; e = next[e]) if (cap[e] > EPS && level[dest[e]] < 0) { level[dest[e]] = level[q[i]] + 1; q.push(dest[e]); } return level[1] >= 0; };
  /* One way after the other, without recursion: maps have ways of thousands of rooms. */
  const push = (): number => { const way: number[] = []; let x = 0; for (;;) { if (x === 1) { let f = Infinity; for (const e of way) f = Math.min(f, cap[e]); if (f === Infinity) return f; for (const e of way) { cap[e] -= f; cap[e ^ 1] += f; } return f; } let e = it[x]; while (e >= 0 && !(cap[e] > EPS && level[dest[e]] === level[x] + 1)) e = next[e]; it[x] = e; if (e >= 0) { way.push(e); x = dest[e]; } else { if (!way.length) return 0; const b = way.pop()!; x = dest[b ^ 1]; it[x] = next[it[x]]; } } };
  while (layers()) { it = Int32Array.from(h.slice(0, n)); for (let f; (f = push()) > 0;) { area += f; if (f === Infinity) return { cut: [], near: new Set(), area: Infinity }; } }
  const side = new Uint8Array(n); if (far) { /* all that can still reach the end is beyond the cut */ side.fill(1); side[1] = 0; const q = [1]; for (let i = 0; i < q.length; i++) for (let e = h[q[i]]; e >= 0; e = next[e]) if (cap[e ^ 1] > EPS && side[dest[e]]) { side[dest[e]] = 0; q.push(dest[e]); } } else { side[0] = 1; const q = [0]; for (let i = 0; i < q.length; i++) for (let e = h[q[i]]; e >= 0; e = next[e]) if (cap[e] > EPS && !side[dest[e]]) { side[dest[e]] = 1; q.push(dest[e]); } }
  const near = new Set<Leaf>(); for (const [l, i] of no) if (side[i]) near.add(l); return { cut: portals.filter(o => !o.a.opaque && !o.b.opaque && near.has(o.a) !== near.has(o.b)), near, area };
}
/** All rooms that can be reached from some. */
export function reach(from: Iterable<Leaf>): Set<Leaf> { const s = new Set<Leaf>(), q: Leaf[] = []; for (const l of from) if (!l.opaque && !s.has(l)) { s.add(l); q.push(l); } for (let i = 0; i < q.length; i++) for (const o of q[i].doors) { const m = o.a === q[i] ? o.b : o.a; if (!m.opaque && !s.has(m)) { s.add(m); q.push(m); } } return s; }

export interface Hole {
  /** The middle of the hole, or the thing that stands outside. */ at: V3; /** Points from the hole into the map. */ into: V3; box: Box;
  /** The blocks at its edge, those that share most of it first, or the things outside. */ ids: number[];
  /** What is in the hole but does not close it. */ fill: { id: number; why: 'detail' | 'moves' | 'open' } | null; outside: boolean; /** Other places that have to be closed too. */ more: number; /** For somebody who looks for it. */ text: string;
}
const WIDE = 512;
/** The rooms next to some that are walled in on at least five of six sides, and those next to them. */
function walledIn(walls: Wall[], from: Set<Leaf>, stop: Set<Leaf>): Set<Leaf> {
  const s = new Set(from), q = [...from], seen = new Set(from); const shut = (l: Leaf) => { const p = mul(add(l.box.min, l.box.max), 0.5); let miss = 0; for (let k = 0; k < 3; k++) for (const e of [1, -1]) { const d: V3 = [0, 0, 0], u = (k + 1) % 3, v = (k + 2) % 3; d[k] = e; if (!walls.some(({ s: w }) => w.box.min[u] <= p[u] && w.box.max[u] >= p[u] && w.box.min[v] <= p[v] && w.box.max[v] >= p[v] && (e > 0 ? w.box.max[k] >= p[k] : w.box.min[k] <= p[k]) && !!rayPlanes(p, d, w.planes)) && ++miss > 1) return false; } return true; };
  for (let i = 0; i < q.length; i++) for (const o of q[i].doors) { const m = o.a === q[i] ? o.b : o.a; if (m.opaque || seen.has(m) || stop.has(m)) continue; seen.add(m); if (shut(m)) { s.add(m); q.push(m); } } return s;
}
const near = (a: Box, b: Box, e: number) => [0, 1, 2].every(k => a.min[k] <= b.max[k] + e && a.max[k] >= b.min[k] - e), mid = (v: V3[]): V3 => mul(v.reduce<V3>((a, p) => add(a, p), [0, 0, 0]), 1 / v.length), gapTo = (s: Solid, p: V3) => { let d = -Infinity; for (const q of s.planes) d = Math.max(d, dot(q.n, p) - q.d); return d; };
/** Where a line goes through a block: the middle of the part inside, or null. */
function crossing(s: Solid, a: V3, b: V3): V3 | null { const d = sub(b, a); let t = 0, u = 1; for (const q of s.planes) { const x = dot(q.n, a) - q.d, y = dot(q.n, d); if (Math.abs(y) < 1e-9) { if (x > -0.01) return null; } else if (y > 0) u = Math.min(u, -x / y); else t = Math.max(t, -x / y); if (t >= u) return null; } return mad(a, d, (t + u) / 2); }
/** `line` is what the compiler wrote: a way from the void to a thing, or back. */
export function findHole(map: MapFile, look: (tex: string) => Shader, line: V3[] = []): Hole | null {
  const R = roomsOf(map, look), open = reach(R.outside), all = R.things.filter(t => !t.leaf.opaque), lost = all.filter(t => open.has(t.leaf)); if (!lost.length) return null;
  const out = (l: Rooms['things']): Hole => ({ at: l[0].p, into: [0, 0, 1], box: boxOf(l.map(t => t.p)), ids: l.slice(0, 20).map(t => t.id), fill: null, outside: true, more: 0, text: '' });
  /* If nearly everything is closed in, there is no hole: the few others stand in the wrong place. */
  const ends = line.length ? [line[0], line.at(-1)!] : [], far = (t: { p: V3 }) => Math.min(...ends.map(e => len(sub(e, t.p)))), hit = ends.length ? [...lost].sort((a, b) => far(a) - far(b))[0] : lost[0], first = [hit, ...lost.filter(t => t !== hit)];
  if (lost.length <= 5 && lost.length < all.length - lost.length) return told(out(first)); if (R.outside.has(hit.leaf)) return told(out([hit]));
  /* A wall that is only detail: the line goes right through it, and the map is closed once it counts. That is certain, so it is tried first, the largest ones for a moment. */
  const through = R.soft.filter(w => w.own && w.solid).flatMap(w => { for (let i = 1; i < line.length; i++) { const p = crossing(w.s, line[i - 1], line[i]); if (p) return [{ w, p, a: [0, 1, 2].map(k => w.s.box.max[k] - w.s.box.min[k]).sort((a, b) => b - a)[1] }]; } return []; }).filter(x => /* furniture only stands on something */ new Set(R.walls.filter(w => near(w.s.box, x.w.s.box, 0.2)).map(w => w.id)).size > 2).sort((a, b) => b.a - a.a).slice(0, 5), end = Date.now() + 2000;
  for (const { w, p } of through) { if (Date.now() > end) break; const t = roomsOf(map, look, w.id), o = reach(t.outside); if (t.things.some(x => o.has(x.leaf) && lost.some(l => l.id === x.id && !R.outside.has(l.leaf)))) continue; const around = R.walls.filter(x => near(x.s.box, w.s.box, 0.2)).map(x => x.id); return told({ at: p, into: [0, 0, 0], box: w.s.box, ids: [w.id, ...new Set(around.slice(0, 5))], fill: { id: w.id, why: 'detail' }, outside: false, more: 0, text: '' }); }
  const boxAt = (b: Box) => { let d = Infinity; for (let i = 1; i < line.length; i++) for (let k = 0; k <= 16; k++) { const p = mad(line[i - 1], sub(line[i], line[i - 1]), k / 16); d = Math.min(d, len([0, 1, 2].map(j => Math.max(b.min[j] - p[j], p[j] - b.max[j], 0)) as V3)); } return line.length ? d : 0; };
  /* Openings that touch are one hole. The line goes through the one that counts first. */
  const seek = (from: Set<Leaf>) => { const all = narrowest(R.portals, from, R.outside), side = new Set([hit.leaf]); for (const l of side) for (const o of l.doors) { const m = o.a === l ? o.b : o.a; if (all.near.has(m) && !m.opaque) side.add(m); }
    /* Only the part of the map the line comes from: something else may stand in the void and have a "hole" of its own. */ const cut = all.cut.filter(o => side.has(o.a) || side.has(o.b)); if (!cut.length) return null; const boxes = cut.map(o => boxOf(o.v)), left = new Set(cut.keys()), groups: number[][] = []; for (const i of left) { left.delete(i); const g = [i]; for (const a of g) for (const b of left) if (near(boxes[a], boxes[b], 0.5)) { left.delete(b); g.push(b); } groups.push(g); }
    const best = groups.map(g => { const box = g.map(i => boxes[i]).reduce(join); return { g: g.map(i => cut[i]), box, d: boxAt(box), a: g.reduce((s, i) => s + areaOf(cut[i].v), 0) }; }).sort((a, b) => a.d - b.d || b.a - a.a)[0]; return { ...best, side, n: groups.length }; };
  const narrow = seek(new Set(lost.filter(t => !R.outside.has(t.leaf)).map(t => t.leaf))); if (!narrow) return null; let best = narrow;
  /* Where a whole sky or wall is missing, the narrowest way is some street in front of it. Everything that is walled in all around but for one side still belongs to the inside. */
  if ([0, 1, 2].map(k => best.box.max[k] - best.box.min[k]).sort((a, b) => b - a)[1] >= WIDE) best = seek(walledIn(R.walls, best.side, R.outside)) || best;
  const { g, box, side } = best;
  let into: V3 = [0, 0, 0], at: V3 = [0, 0, 0]; for (const o of g) { const k = areaOf(o.v); at = mad(at, mid(o.v), k / best.a); into = mad(into, o.front, side.has(o.a) ? k : -k); }
  /* Who touches the rim, and for how long. Edges between two parts of the hole touch nobody. */
  const rim: V3[] = []; for (const o of g) for (let i = 0; i < o.v.length; i++) { const a = o.v[i], b = o.v[(i + 1) % o.v.length], n = Math.min(24, Math.max(2, Math.ceil(len(sub(b, a)) / 8))); for (let k = 0; k < n; k++) rim.push(mad(a, sub(b, a), (k + 0.5) / n)); }
  const edge = R.walls.filter(w => near(w.s.box, box, 0.2)).map(w => ({ id: w.id, on: rim.filter(p => gapTo(w.s, p) < 0.15) })).filter(w => w.on.length).sort((a, b) => b.on.length - a.on.length), ids: number[] = []; if (edge.length) { /* the second one is the largest on another side */ const a = norm(sub(mid(edge[0].on), at)), b = edge.slice(1).filter(w => w.id !== edge[0].id && dot(norm(sub(mid(w.on), at)), a) < 0.3)[0]; for (const w of [edge[0], ...(b ? [b] : []), ...edge]) if (!ids.includes(w.id) && ids.length < 6) ids.push(w.id); }
  /* Something that fills most of the hole is what somebody took for a wall. */
  const spots = g.flatMap(o => { const m = mid(o.v); return [m, ...o.v.map(p => mad(m, sub(p, m), 0.6))].map(p => ({ p, n: o.front })); }), fill = R.soft.filter(w => near(w.s.box, box, 1)).map(w => ({ w, n: spots.filter(x => gapTo(w.s, mad(x.p, x.n, 0.5)) < 0.1 || gapTo(w.s, mad(x.p, x.n, -0.5)) < 0.1).length })).filter(x => x.n > spots.length * 0.6).sort((a, b) => Number(b.w.solid) - Number(a.w.solid) || b.n - a.n)[0]?.w;
  return told({ at, into: norm(into), box, ids, fill: fill ? { id: fill.id, why: !fill.own ? 'moves' : fill.solid ? 'detail' : 'open' } : null, outside: false, more: best.n - 1, text: '' });
  function told(h: Hole): Hole {
    const r = (v: number) => Math.round(v * 10) / 10, where = h.at.map(v => Math.round(v)).join(' '); if (h.outside) { const n = R.things.find(t => t.id === h.ids[0])!; h.text = `The map itself is closed, but ${n.name} ${n.id} at ${where} stands outside of it, or alone in a room that is open${h.ids.length > 1 ? `. So do ${h.ids.length - 1} more things` : ''}. Move it inside or delete it.`; return h; }
    const size = [0, 1, 2].map(k => h.box.max[k] - h.box.min[k]).sort((a, b) => b - a), o = (id: number) => `${map.objs.find(x => x.id === id)?.t === 'smart' ? 'building' : 'block'} ${id}`, O = (id: number) => { const t = o(id); return t[0].toUpperCase() + t.slice(1); };
    if (h.ids[0] === h.fill?.id) { h.text = `The hole is near ${where}: ${o(h.fill.id)} is there, but it is detail, and detail does not close a map. Once it is structural, the map is closed.`; return h; }
    const edge = h.ids.length > 1 ? `between ${o(h.ids[0])} and ${o(h.ids[1])}` : h.ids.length ? `at ${o(h.ids[0])}` : '';
    h.text = (size[1] >= WIDE ? `The hole is very large, as if a whole block of the sky, the ground or an outer wall were missing. Look around ${where}${edge ? ', ' + edge : ''}.` : `The hole is near ${where}, about ${r(size[1])} x ${r(size[0])} units${edge ? ', ' + edge : ''}.`)
      + (h.fill ? ` ${O(h.fill.id)} is in it, but ${{ detail: 'it is detail, and detail does not close a map', moves: 'it belongs to something that moves or can be used, and that does not close a map', open: 'its texture does not close a map' }[h.fill.why]}.` : '') + (h.more ? ` There ${h.more > 1 ? `are ${h.more} more holes` : 'is one more hole'}: close this one and compile again.` : ''); return h;
  }
}
