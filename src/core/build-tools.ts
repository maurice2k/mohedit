/** What the tools do to a map, for the editor and for programs that have no screen. */
import { moveTerrain } from './terrain.ts';
import { Doc, originOf, type Tx } from './doc.ts';
import { geo, modelOf, type Hit, type Look, type Space } from './space.ts';
import { get, withKey, num, touched, isTool, parseMap, DETAIL, type Brush, type Entity, type Face, type Group, type Item, type Obj, type Patch, type Smart, type Stones } from './map.ts';
import { backOf, backTo, facingOf, sameWay, times, withFacing } from './facing.ts';
import { buildWall, mergeWalls, moveWall, absorb, origBrush, type Built, type CutWall, type Gap } from './cutwall.ts';
import { planHole, planTrim, type Hole, type Trim, type Want } from './walls.ts';
import { moveMasonry, plainOf } from './masonry.ts';
import { offset, nearest, frame, inside, outlineOk, brushesOf, doorsOf, type Building, type InnerWall, type Leaf } from './building.ts';
import { solid, planeOf, boxFaces, transformFace, solidOf, texel, fitTexture, cutBrush, subtract, isValid, type Plane, type Solid } from './geom.ts';
import { stay, turnAbout } from './spin.ts';
import { renameCopies } from './find.ts';
import { add, sub, mul, mad, norm, snap, clamp, dot, apply, boxOf, join, type V2, type V3, type M3, type Box } from './vec.ts';
export const ID: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Where a thing comes to rest, and the patch where it touches. */
export interface Rest { origin: V3; rect: V3[] | null; /** The thing, turned as it has to be there. */ o: Entity; on: '' | 'floor' | 'wall' | 'ceiling' }
/** The text of an empty, closed yard with sky, sun and player starts. `w` and `d` are half its width and depth. */
export function yard(w = 1536, d = 1536, h = 1024, ground = 'misc_outside/bocagegrass_1', sky = 'sky/mohday1'): string {
  const g = boxFaces, faces = [g([-w, -d, -16], [w, d, 0], ground), g([-w, -d, h], [w, d, h + 16], sky), g([-w - 16, -d, -16], [-w, d, h + 16], sky), g([w, -d, -16], [w + 16, d, h + 16], sky), g([-w - 16, -d - 16, -16], [w + 16, -d, h + 16], sky), g([-w - 16, d, -16], [w + 16, d + 16, h + 16], sky)], m = new Doc(); m.load(parseMap('{\n"classname" "worldspawn"\n"message" "New map"\n"suncolor" "100 95 80"\n"sundirection" "-50 215 0"\n"ambientlight" "22 22 26"\n"sundiffuse" "1.3"\n}\n'));
  m.edit('', t => { faces.forEach(f => t.add<Brush>({ t: 'brush', ent: m.world, faces: f })); for (const [c, x] of [['info_player_start', 0], ['info_player_deathmatch', 64], ['info_player_allied', 128], ['info_player_axis', 192]] as [string, number][]) t.add<Entity>({ t: 'ent', kv: [['classname', c], ['origin', `${x} -400 8`], ['angle', '90']] }); }); return m.text();
}
export class Build {
  doc: Doc; space: Space; look: (o: V3, d: V3, opt?: Look) => Hit | null;
  constructor(doc: Doc, space: Space, look = (o: V3, d: V3, opt?: Look) => space.pick(o, d, opt)) { this.doc = doc; this.space = space; this.look = look; }
  /** All uncut brushes an opening may reach. Cut walls take part as they were before; `owner` tells whose brush it is. */
  around(skip: Set<number>, ent: number): { list: Brush[]; owner: Map<number, CutWall> } {
    const of = (id: number) => id === ent || id === this.doc.world || get(this.doc.objs.get(id) as Entity, 'classname') === 'func_group', list: Brush[] = [], owner = new Map<number, CutWall>(), seen = new Set(skip);
    for (const x of this.doc.objs.values()) { if (x.t !== 'brush') continue; if (!x.cut) { if (of(x.ent)) list.push(x); continue; } const w = x.cut.w; if (seen.has(w.id)) continue; seen.add(w.id); for (const o of w.orig) { const b = origBrush(w, o); list.push(b); owner.set(b.id, w); } } return { list, owner };
  }
  wallIds(id: number, part = '', ents = false): number[] { const r: number[] = []; for (const o of this.doc.objs.values()) if (o.cut?.w.id === id && (!part || o.cut.part === part) && (ents || o.t !== 'ent')) r.push(o.id); return r; }
  /** The wall with whatever was painted on its pieces since. */
  absorbed(w: CutWall): CutWall { const m = new Map<number, Brush[]>(); for (const i of this.wallIds(w.id)) { const o = this.doc.objs.get(i)!; if (o.t !== 'brush' || o.cut!.part[0] !== 'w') continue; const k = Number(o.cut!.part.slice(1)), l = m.get(k); if (l) l.push(o); else m.set(k, [o]); } return absorb(w, m); }
  /** Plans a wall anew. An opening that reaches into another cut wall joins the two. */
  compose(w: CutWall): Built & { gone: number[] } {
    const gone: number[] = [w.id], ent = w.orig[0]?.ent ?? this.doc.world; for (;;) { const { list, owner } = this.around(new Set(gone), ent), skip = new Set(gone.flatMap(i => this.wallIds(i))), b = buildWall(w, list, p => { const h = this.look(p, [0, 0, -1], { real: true, skip }); return h && h.n[2] > 0.7 ? h.p[2] : null; }), other = b.taken.map(t => owner.get(t.id)).find(Boolean); if (b.why || !other) return { ...b, gone }; w = mergeWalls(w, this.absorbed(other)); gone.push(other.id); }
  }
  /** Puts a planned wall into the map. Objects keep their numbers where they can. */
  commit(t: Tx, b: Built & { gone: number[] }) {
    const pool = new Map<string, Obj[]>(), put = (k: string, o: Obj) => { const l = pool.get(k); if (l) l.push(o); else pool.set(k, [o]); }; for (const id of b.gone) for (const i of this.wallIds(id, '', true)) { const o = this.doc.objs.get(i)!; put(o.t + o.cut!.part, o); } for (const x of b.taken) { const o = this.doc.objs.get(x.id); if (o) put('brushw' + x.i, o); }
    const make = (part: string, ent: number, faces: Face[], g: Group | undefined, cut: boolean) => { const old = pool.get('brush' + part)?.shift() as Brush | undefined, n = { t: 'brush' as const, ent, faces, ...(g ? { g } : {}), ...(cut ? { cut: { w: b.w, part } } : {}) }; if (old) t.set(old.faces === faces && old.ent === ent ? { ...n, id: old.id, ord: old.ord, raw: old.raw } : { ...n, id: old.id, ord: old.ord }, old.faces === faces && old.ent === ent && old.raw !== undefined); else t.add<Brush>(n); };
    for (const p of b.pieces) make('w' + p.i, p.o.ent, p.faces, p.o.g, true); for (const o of b.free) make('w' + o.i, o.ent, o.faces, o.g, false); for (const x of b.things) make('o' + x.i, this.doc.world, x.faces, x.g, true);
    for (const d of b.doors) { const part = 'o' + d.i, old = pool.get('ent' + part)?.shift() as Entity | undefined, extra = old ? old.kv.filter(([k]) => !d.door.kv.some(q => q[0] === k) && k !== 'doortype') : [], e = { t: 'ent' as const, kv: [...d.door.kv, ...extra], cut: { w: b.w, part } }; let id: number; if (old) { id = old.id; t.set({ ...e, id, ord: old.ord, head: old.head, tail: old.tail }); } else id = t.add<Entity>(e).id; make(part, id, d.door.leaf, d.g, true); make(part, id, d.door.hinge, d.g, true); }
    for (const l of pool.values()) for (const o of l) t.del(o.id);
  }
  wallOf(id: number): CutWall | null { for (const o of this.doc.objs.values()) if (o.cut?.w.id === id) return o.cut.w; return null; }
  /** Were pieces pushed, cut or deleted by hand? Remaking the wall undoes that. */
  reshaped(w: CutWall): boolean { const b = this.compose(w); if (b.why) return true; const key = (f: Face[]) => { const x = solidOf(f.map(planeOf)).box; return [...x.min, ...x.max].map(v => Math.round(v * 4)).join(); }, A = b.pieces.map(p => p.i + ':' + key(p.faces)).sort().join(' '), B = this.wallIds(w.id).map(i => this.doc.objs.get(i) as Brush).filter(o => o.cut!.part[0] === 'w').map(o => o.cut!.part.slice(1) + ':' + key(o.faces)).sort().join(' '); return A !== B; }
  /** Moves objects. Where all of a cut wall moves, its memory moves along. */
  moveAll(t: Tx, list: Obj[], m: M3, d: V3, turn = 0) {
    const ids = new Set(list.map(o => o.id)), walls = new Map<number, CutWall>(); for (const o of list) if (o.cut && !walls.has(o.cut.w.id) && this.wallIds(o.cut.w.id).every(i => ids.has(i))) walls.set(o.cut.w.id, moveWall(o.cut.w, m, d)); const cut = (o: Obj) => o.cut && walls.has(o.cut.w.id) ? { ...o, cut: { w: walls.get(o.cut.w.id)!, part: o.cut.part } } : o;
    for (const o of list) t.set(cut(this.moved(o, m, d, turn))); for (const id of walls.keys()) for (const i of this.wallIds(id, '', true)) if (!ids.has(i)) { t.set(cut(this.doc.objs.get(i)!), true); }
    if (turn) this.turnEnts(t, list, ids, turn * 90);
  }
  /** Doors and the like have no place of their own, but may say which way they face. That turns once all their brushes do. -1 and -2 mean up and down. */
  turnEnts(t: Tx, list: Obj[], ids: Set<number>, deg: number) {
    const e = new Set<number>(); for (const o of list) { if (o.t === 'ent') { if (!originOf(o)) e.add(o.id); } else if (o.ent !== this.doc.world && this.doc.kids(o.ent).every(k => ids.has(k.id))) e.add(o.ent); }
    for (const i of e) { const o = this.doc.objs.get(i) as Entity, a = get(o, 'angle'), v = Number(a); if (a && Number.isFinite(v) && v >= 0) t.set(withKey(o, 'angle', num((((v + deg) % 360) + 360) % 360))); }
  }
  /** Puts a thing on the surface that was hit: standing, hanging from a ceiling or, if asked, against a wall. Without that, a wall lets it drop to the floor in front. */
  rest(o: Entity, h: Hit, wall: boolean, grid: number, sat?: V3): Rest | null {
    const back = this.backFor(o); if (back) { wall = true; const n: V3 = Math.abs(h.n[2]) > 0.7 ? [0, 0, Math.sign(h.n[2])] : norm([h.n[0], h.n[1], 0]); if (!sat || !sameWay(sat, n)) o = withFacing(o, backTo(back, n)); }
    const at = originOf(o)!, b = this.space.pointBox(o)!, [zl, zh] = this.space.reach(o), lo = sub(b.min, at), hi = sub(b.max, at), g = grid, down = zl - at[2], up = zh - at[2], opt = { real: true, things: true, skip: o.id }, r8 = (v: number) => Math.round(v * 8) / 8;
    const flat = (p: V3, z: number): V3[] => [[p[0] + lo[0], p[1] + lo[1], z], [p[0] + hi[0], p[1] + lo[1], z], [p[0] + hi[0], p[1] + hi[1], z], [p[0] + lo[0], p[1] + hi[1], z]];
    if (Math.abs(h.n[2]) <= 0.7) {
      const f = norm([h.n[0], h.n[1], 0]), k = Math.min(...[lo[0], hi[0]].flatMap(x => [lo[1], hi[1]].map(y => x * f[0] + y * f[1]))), p = mad(h.p, f, -k); if (!wall) { const d = this.look([p[0], p[1], h.p[2] + 1], [0, 0, -1], opt); return d && d.n[2] > 0.7 ? this.rest(o, d, false, grid) : null; }
      const side: V3 = [-f[1], f[0], 0], q = p.map((v, i) => Math.abs(f[i]) > 0.01 ? r8(v) : snap(v, g)) as V3, e = [lo[0], hi[0]].flatMap(x => [lo[1], hi[1]].map(y => x * side[0] + y * side[1])), c = mad(q, f, k), P = (s: number, z: number): V3 => { const v = mad(c, side, s); return [v[0], v[1], q[2] + z]; }; return { origin: q, rect: [P(Math.min(...e), down), P(Math.max(...e), down), P(Math.max(...e), up), P(Math.min(...e), up)], o, on: 'wall' };
    }
    const dir = h.n[2] > 0 ? -1 : 1; let p: V3 = [snap(h.p[0], g), snap(h.p[1], g), h.p[2]]; const s = this.look([p[0], p[1], p[2] - dir * 4], [0, 0, dir], opt), level = Math.abs(h.n[2]) > 0.999; if (s && s.n[2] * dir < -0.5 && Math.abs(s.p[2] - h.p[2]) < (level ? 1 : 12)) p[2] = s.p[2]; else p = [Math.round(h.p[0]), Math.round(h.p[1]), h.p[2]];
    return { origin: [p[0], p[1], r8(p[2] - (dir < 0 ? down : up))], rect: flat(p, p[2] - dir * 0.5), o, on: dir < 0 ? 'floor' : 'ceiling' };
  }
  /** The side that belongs on a wall, if this thing has one. */
  backFor(o: Entity): V3 | null { const m = modelOf(o), x = m && this.space.kit.model(m); return x ? backOf(m.replace(/\?.*/, ''), x.min.map(v => v * x.scale) as V3, x.max.map(v => v * x.scale) as V3) : null; }
  /** The sides a texture change reaches: those of the chosen kind, not hidden ones. Caulk counts as hidden only while something covers it. */
  sides(o: Brush, alone: boolean): Set<number> { const r = new Set<number>(); for (const p of solid(o).polys) { const t = o.faces[p.face].tex; if (/^common\/(caulk|nodraw)$/i.test(t) ? this.exposed(o, p.v, p.n) : !isTool(t)) r.add(p.face); } return r.size || !alone ? r : new Set(o.faces.keys()); }
  /** Can any part of this side be seen? */
  exposed(o: Brush, v: V3[], n: V3): boolean {
    const c = mul(v.reduce<V3>((a, p) => add(a, p), [0, 0, 0]), 1 / v.length), at = [c, ...v.map(p => add(mul(p, 0.8), mul(c, 0.2)))].map(p => mad(p, n, 0.5)), b = boxOf(at), left = new Set(at);
    for (const x of this.doc.objs.values()) { if (x.id === o.id || (x.t !== 'brush' && x.t !== 'smart' && x.t !== 'stones')) continue; const g = geo(x); if ([0, 1, 2].some(k => g.box.min[k] > b.max[k] || g.box.max[k] < b.min[k])) continue; for (const { s, faces, gen } of g.solids) { if (gen?.hole || faces.every(f => isTool(f.tex) && !/^common\/caulk$/i.test(f.tex))) continue; for (const p of left) if (s.planes.every(q => dot(q.n, p) <= q.d)) left.delete(p); if (!left.size) return false; } } return true;
  }
  moved(o: Obj, m: M3, d: V3, turn = 0): Obj {
    const go = (p: V3) => add(apply(m, p), d); if (o.t === 'brush') return { ...o, faces: o.faces.map(f => transformFace(f, m, d)) }; if (o.t === 'patch') return { ...o, pts: o.pts.map(q => ({ ...q, p: go(q.p) })) }; if (o.t === 'terrain') return moveTerrain(o, m, d);
    if (o.t === 'stones') return { ...o, data: moveMasonry(o.data, go) };
    if (o.t === 'smart') { const b = structuredClone(o.data), f = (p: V2): V2 => { const q = go([...p, 0]); return [Math.round(q[0] * 8) / 8, Math.round(q[1] * 8) / 8]; }; b.pts = b.pts.map(f); b.z += d[2]; b.inner = b.inner.map(w => ({ ...w, a: f(w.a), b: f(w.b) })); b.stairs = b.stairs.map(s => ({ ...s, at: f(s.at), dir: (s.dir + turn) & 3 })); return { ...o, data: b }; }
    if (o.t === 'ent') { const p = originOf(o); if (!p) return o; let e = withKey(o, 'origin', go(p).map(num).join(' ')); if (m !== ID && modelOf(o)) return withFacing(e, times(m, facingOf(o))); if (turn) { const a = get(e, 'angles')?.split(/\s+/).map(Number); if (a?.length === 3) e = withKey(e, 'angles', [a[0], (a[1] + turn * 90) % 360, a[2]].join(' ')); else if (Number(get(e, 'angle') || 0) >= 0) e = withKey(e, 'angle', String((Number(get(e, 'angle') || 0) + turn * 90) % 360)); } return e; } return o;
  }
  members(g: number): number[] { const r: number[] = []; for (const o of this.doc.objs.values()) if (o.g?.id === g && (o.t !== 'ent' || originOf(o))) r.push(o.id); return r; }
  turnAll(t: Tx, l: Obj[], k: number, deg: number, c: V3) { const m = turnAbout(k, deg); this.moveAll(t, l, m, stay(m, c), k === 2 ? deg / 90 : 0); }
  /** Stretches the picture over each side by itself, or once over all of them together. Gives the new sides by object. */
  fit(aim: { o: Brush | Patch; on: Set<number> }[], single: boolean, rx: number, ry: number): Map<number, Map<number, Face>> {
    const to = new Map<number, Map<number, Face>>(), keep = (o: Brush, i: number, f: Face) => { let m = to.get(o.id); if (!m) to.set(o.id, m = new Map()); m.set(i, f); };
    if (single) { for (const { o, on } of aim) if (o.t === 'brush') for (const p of solid(o).polys) { if (!on.has(p.face)) continue; const f = o.faces[p.face], at = texel({ ...f, scale: [1, 1], shift: [0, 0] }, p.n), st = p.v.map(at), lo = [0, 1].map(i => Math.min(...st.map(v => v[i]))), hi = [0, 1].map(i => Math.max(...st.map(v => v[i]))), [w, h] = this.space.kit.size(f.tex), tri = [p.v[0], p.v[1], p.v.at(-1)!], r = fitTexture(p.n, tri, tri.map(v => { const q = at(v); return [(q[0] - lo[0]) / (hi[0] - lo[0]) * w * rx, (q[1] - lo[1]) / (hi[1] - lo[1]) * h * ry] as V2; })); if (r) keep(o, p.face, { ...f, ...r }); } return to; }
    const axis = (n: V3) => { const a = n.map(Math.abs); return a[2] > 0.7 ? 2 : a[0] >= a[1] ? 0 : 1; }, box: Record<number, Box> = {}, each = (fn: (o: Brush, i: number, v: V3[], n: V3) => void) => { for (const { o, on } of aim) if (o.t === 'brush') for (const p of solid(o).polys) if (on.has(p.face)) fn(o, p.face, p.v, p.n); }; each((_, __, v, n) => { const a = axis(n), b = boxOf(v); box[a] = box[a] ? join(box[a], b) : b; });
    each((o, i, v, n) => { const a = axis(n), b = box[a], x = a === 0 ? 1 : 0, y = a === 2 ? 1 : 2, flip = a === 0 ? n[0] < 0 : a === 1 ? n[1] > 0 : false, f = o.faces[i], [w, h] = this.space.kit.size(f.tex), tri = [v[0], v[1], v.at(-1)!], r = fitTexture(n, tri, tri.map(p => { const u = (p[x] - b.min[x]) / (b.max[x] - b.min[x] || 1), t = (b.max[y] - p[y]) / (b.max[y] - b.min[y] || 1); return [(flip ? 1 - u : u) * w * rx, t * h * ry] as V2; })); if (r) keep(o, i, { ...f, ...r }); }); return to;
  }
  /** Copies things, moved by `d`. Copied groups and walls become ones of their own; `inner` keeps the copies in their group. */
  copy(t: Tx, s: Obj[], d: V3, inner = false): number[] {
    const ids: number[] = [], ents = new Map<number, number>(); const chosen = new Set(s.map(o => o.id)), walls = new Map<number, CutWall | null>(), cutOf = (o: Obj) => { if (!o.cut) return undefined; const k = o.cut.w.id; if (!walls.has(k)) walls.set(k, this.wallIds(k).every(i => chosen.has(i)) ? { ...moveWall(o.cut.w, ID, d), id: this.doc.fresh() } : null); const w = walls.get(k); return w ? { w, part: o.cut.part } : undefined; }, copies = new Map<number, Group>();
    for (const o of s) { const n = { ...this.moved(o, ID, d) }; if (n.cut) { const c = cutOf(o); if (c) n.cut = c; else delete n.cut; } if (n.g && !inner) { let c = copies.get(n.g.id); if (!c) copies.set(n.g.id, c = { id: this.doc.fresh(), name: n.g.name.replace(/( copy)?$/, ' copy') }); n.g = c; } if (n.t !== 'ent' && n.ent !== this.doc.world) { let e = ents.get(n.ent); if (!e) { const src = touched(this.doc.objs.get(n.ent) as Entity), c = cutOf(src); e = t.add<Entity>({ t: 'ent', kv: src.kv.map(k => [...k] as [string, string]), ...(c ? { cut: c } : {}) }).id; ents.set(n.ent, e); } ids.push(t.add({ ...n, ent: e } as Item).id); } else ids.push(t.add({ ...n, ...(n.t === 'ent' ? { head: undefined, tail: undefined } : {}) } as Obj).id); }
    renameCopies(this.doc, t, [...ids, ...ents.values()]); return ids;
  }

  /* ---- what the editor does by mouse, by numbers ---- */
  /** The wall an opening would go into, from a surface that was hit. Null where no opening is possible. */
  gapAt(h: Hit, want: Want, grid: number): { r: Hole; o: Brush; p: V3; n: V3 } | null {
    const o = this.doc.objs.get(h.id); if (o?.t !== 'brush' || Math.abs(h.n[2]) > 0.1 || /^sky\//i.test(h.tex) || o.cut?.part[0] === 'o') return null;
    const { list } = this.around(new Set(), o.ent), own = o.cut, was = own && own.w.orig.find(q => 'w' + q.i === own.part); return { o, p: h.p, n: h.n, r: planHole(h.p, h.n, was ? origBrush(own!.w, was) : o, list, want, grid, this.floorAt) };
  }
  floorAt = (p: V3): number | null => { const h = this.look(p, [0, 0, -1], { real: true }); return h && h.n[2] > 0.7 ? h.p[2] : null; };
  /** Plans the opening found by `gapAt`: the wall made anew, the opening in it, and whether the map is open behind it. */
  gapIn(x: { r: Hole; o: Brush; p: V3; n: V3 }, want: Want, leaf?: Leaf): { b: Built & { gone: number[] }; g: Gap; open: boolean } {
    const old = x.o.cut?.w, w: CutWall = old ? { ...this.absorbed(old) } : { id: this.doc.fresh(), next: 1, orig: [], open: [] }, q = x.r.at(x.r.u, x.r.u, 0, 0)[0], g: Gap = { i: w.next++, kind: want.kind, p: [q[0], q[1], clamp(x.p[2], x.r.z + 4, x.r.z + x.r.h - 4)], n: norm([x.n[0], x.n[1], 0]), z: x.r.z, w: x.r.w, h: x.r.h, frame: want.frame, tex: want.tex, ...(leaf ? { leaf } : {}) };
    const b = this.compose({ ...w, open: [...w.open, g] }); return { b, g, open: !b.why && ([[0, 0, 1], [0, 0, -1], mul(g.n, -1)] as V3[]).some(d => !this.look(x.r.exit, d, { real: true })) };
  }
  /** Removes things, and entities that have no brushes left. */
  drop(t: Tx, list: Obj[]) { const e = new Set<number>(); for (const o of list) { if (o.id === this.doc.world) continue; if (o.t !== 'ent') e.add(o.ent); t.del(o.id); } for (const i of e) if (i !== this.doc.world && !this.doc.kids(i).length) t.del(i); }
  /** A number for a new group, and a name nobody has yet. */
  freshGroup(name = 'Group'): Group { let n = 1; const used = new Set<string>(); for (const o of this.doc.objs.values()) if (o.g) used.add(o.g.name); while (used.has(`${name} ${n}`)) n++; return { id: this.doc.fresh(), name: `${name} ${n}` }; }
  /** Cuts brushes in two along a plane. Gives the numbers of both halves of each. */
  split(t: Tx, l: Brush[], pl: Plane): number[] { const back: Plane = { n: mul(pl.n, -1), d: -pl.d }, ids: number[] = []; for (const o of l) { const x = cutBrush(o.faces, pl, 'common/caulk'), y = cutBrush(o.faces, back, 'common/caulk'); if (!x || !y || x === o.faces || y === o.faces || !isValid(solidOf(x.map(planeOf))) || !isValid(solidOf(y.map(planeOf)))) continue; t.set({ ...o, faces: x }); ids.push(o.id, t.add<Brush>({ t: 'brush', ent: o.ent, g: o.g, cut: o.cut, faces: y }).id); } return ids; }
  /** Cuts the shape of some brushes out of all others they reach into. Gives how many were cut. */
  carve(t: Tx, s: Brush[]): number { const own = new Set(s.map(o => o.id)), b = s.map(o => geo(o).box).reduce(join); let n = 0; for (const o of [...this.doc.objs.values()]) { if (o.t !== 'brush' || own.has(o.id)) continue; const g = geo(o).box; if (g.min.some((v, i) => v >= b.max[i]) || g.max.some((v, i) => v <= b.min[i])) continue; let parts = [o.faces], hit = false; for (const c of s) parts = parts.flatMap(p => { const r = subtract(p, c.faces); if (r) hit = true; return r || [p]; }); if (!hit) continue; n++; t.del(o.id); for (const f of parts) t.add<Brush>({ t: 'brush', ent: o.ent, g: o.g, cut: o.cut, faces: f }); } return n; }
  /** Buildings become ordinary brushes and doors. */
  explode(t: Tx, s: (Smart | Stones)[]): number[] { const ids: number[] = []; for (const o of s) { const g = o.g || (o.t === 'stones' ? this.freshGroup('Garden wall') : undefined); for (const b of plainOf(o)) ids.push(t.add<Brush>({ t: 'brush', ent: o.ent, ...(g ? { g } : {}), faces: b.faces }).id); if (o.t === 'stones') { t.del(o.id); continue; } for (const d of doorsOf(o.data)) { const e = t.add<Entity>({ t: 'ent', kv: d.kv }).id; for (const f of [d.leaf, d.hinge]) ids.push(t.add<Brush>({ t: 'brush', ent: e, g: o.g, faces: f }).id); } t.del(o.id); } return ids; }
  /** Brushes and curves become the body of an entity such as a door or trigger. */
  toEntity(t: Tx, l: Item[], cls: string): number { let id = 0; id = t.add<Entity>({ t: 'ent', kv: [['classname', cls]] }).id; const old = new Set(l.map(o => o.ent)); for (const o of l) t.set({ ...o, ent: id }); for (const e of old) if (e !== this.doc.world && !this.doc.kids(e).length) t.del(e); return id; }
  toWorld(t: Tx, l: Obj[]) { const old = new Set<number>(); for (const o of l) if (o.t !== 'ent' && o.ent !== this.doc.world) { old.add(o.ent); t.set({ ...o, ent: this.doc.world }); } for (const e of old) if (!this.doc.kids(e).length) t.del(e); }
  /** Plans a wall with one opening changed, or without it. `own`: pieces were reshaped by hand, which is lost. */
  gapChange(old: CutWall, g: number, fn: (g: Gap) => Gap | null) { const own = this.reshaped(old), a = this.absorbed(old), gap = a.open.find(x => x.i === g); if (!gap) return null; const n = fn(gap), b = this.compose({ ...a, open: n ? a.open.map(x => x === gap ? n : x) : a.open.filter(x => x !== gap) }); return { gap, n, b, own }; }
  /** A wall forgets its openings: what is there becomes ordinary brushes. */
  forget(t: Tx, w: number) { for (const i of this.wallIds(w, '', true)) { const c = { ...this.doc.objs.get(i)! }; delete c.cut; t.set(c, true); } }
  /** What trimming a brush at a point would remove. */
  trimAt(o: Brush, p: V3): Trim { const box = geo(o).box, near: Solid[] = []; for (const x of this.doc.objs.values()) { if (x.t === 'ent' || x.id === o.id) continue; const g = geo(x); if (g.box.min.some((v, i) => v >= box.max[i]) || g.box.max.some((v, i) => v <= box.min[i])) continue; for (const s of g.solids) if (!s.gen?.hole && !s.faces.some(f => isTool(f.tex))) near.push(s.s); } return planTrim(o, p, near); }
  trim(x: Tx, o: Brush, t: Trim): number[] { const ids = [o.id]; x.set({ ...o, faces: t.keep[0] }); if (t.keep[1]) ids.push(x.add<Brush>({ t: 'brush', ent: o.ent, g: o.g, cut: o.cut, faces: t.keep[1] }).id); return ids; }
}
/** Detail brushes do not split the map for the compiler, but do not seal it either. */
export const detailed = (f: Face, on: boolean): Face => { const ext = f.ext.replace(/\+surfaceparm detail\s*/g, '').trim(); return { ...f, c: on ? f.c | DETAIL : f.c & ~DETAIL, ext: on ? ('+surfaceparm detail ' + ext).trim() : ext }; };
/** Where an inner wall may start: on the nearest wall within reach, else on the grid. */
export function toWall(b: Building, s: number, p: V2, grid: number): V2 { let r: V2 = [snap(p[0], grid), snap(p[1], grid)], best = 18; const g = r, ws = offset(b.pts, b.t); for (const [a, c] of [...ws.map((a, i) => [a, ws[(i + 1) % ws.length]]), ...b.inner.filter(w => w.s === s).map(w => [w.a, w.b])]) { const n = nearest(p, a, c), d = Math.hypot(n[0] - p[0], n[1] - p[1]); if (d < best) { best = d; r = nearest(g, a, c); } } return r.map(Math.round) as V2; }
/** Moves a wall of a building along its normal, inwards if `d` is above 0. Walls that touch it follow. False if that does not work. */
export function pushWall(b: Building, k: string, d: number) {
  const f = frame(b, k)!, go = (p: V2): V2 => [Math.round(p[0] + f.n[0] * d), Math.round(p[1] + f.n[1] * d)], holds = (pts: V2[], ws: InnerWall[]) => { const o = offset(pts, -3); return ws.every(w => inside(w.a, o) && inside(w.b, o)); };
  if (k[0] === 'i') { const ws = b.inner.map(w => 'i' + w.id === k ? { ...w, a: go(w.a), b: go(w.b) } : w); if (!holds(b.pts, ws)) return false; b.inner = ws; return true; }
  const i = Number(k.slice(1).split(':')[0]), j = (i + 1) % b.pts.length, pts = b.pts.map((p, x) => x === i || x === j ? go(p) : p); if (!outlineOk(pts, b.t)) return false; const q0 = offset(b.pts, b.t), on = (p: V2) => { const n = nearest(p, q0[i], q0[j]); return Math.hypot(n[0] - p[0], n[1] - p[1]) < 4; }, ws = b.inner.map(w => ({ ...w, a: on(w.a) ? go(w.a) : w.a, b: on(w.b) ? go(w.b) : w.b })); if (!holds(pts, ws)) return false; b.pts = pts; b.inner = ws; return true;
}
