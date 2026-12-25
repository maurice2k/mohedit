/** The map as shapes in space: what everything looks like, how large it is, and what a line hits.
 * The browser draws from this, and the server measures with it. */
import { facingOf } from './facing.ts';
import { withLooks, type ModelMesh } from './model.ts';
import { originOf, type Doc } from './doc.ts';
import { get, isTool, type Obj, type Entity, type Face } from './map.ts';
import { type GenBrush } from './building.ts';
import { partsOf, wallEdges } from './masonry.ts';
import { fieldRay } from './terrain.ts';
import { isBroken, solid, solidOf, planeOf, texel, patchMesh, terrainMesh, rayPlanes, rayBox, rayMesh, type Solid, type Mesh } from './geom.ts';
import { add, sub, dot, apply, norm, boxOf, emptyBox, join, mul, type V3, type Box, type M3 } from './vec.ts';
const see = (t: string) => t.toLowerCase();
export interface Chunk { tex: string; pos: number[]; nrm: number[]; uv: number[]; idx: number[]; two: boolean }
export interface Geo { box: Box; chunks: Chunk[]; edges: number[]; solids: { s: Solid; faces: Face[]; gen?: GenBrush }[]; mesh: (Mesh & { tex: string })[] }
export interface Hit { t: number; p: V3; n: V3; id: number; face: number; tex: string; gen?: GenBrush }
const NONE: Geo = { box: { min: [0, 0, 0], max: [0, 0, 0] }, chunks: [], edges: [], solids: [], mesh: [] };
const cache = new WeakMap<Obj, Geo>();
export const edgesOf = (s: Solid) => { const r: number[] = [], seen = new Set<string>(), k = (p: V3) => p.map(v => Math.round(v * 4)).join(); for (const p of s.polys) p.v.forEach((a, i) => { const b = p.v[(i + 1) % p.v.length], A = k(a), B = k(b), e = A < B ? A + '|' + B : B + '|' + A; if (seen.has(e)) return; seen.add(e); r.push(...a, ...b); }); return r; };
export const broken = (o: Obj) => o.t === 'brush' && isBroken(solid(o));
export function geo(o: Obj): Geo {
  const c = cache.get(o); if (c) return c; let g: Geo = NONE;
  if (o.t === 'brush' && broken(o)) g = { ...NONE, box: boxOf(o.faces.flatMap(f => f.p)) }; /* the game does not have it, so nothing is drawn, hit or lit */
  else if (o.t === 'brush' || o.t === 'smart' || o.t === 'stones') {
    const list = o.t === 'brush' ? [{ s: solid(o), faces: o.faces }] : partsOf(o).map(b => ({ s: solidOf(b.faces.map(planeOf)), faces: b.faces, gen: b })), by = new Map<string, Chunk>(); let edges: number[] = [];
    for (const { s, faces, gen } of list as Geo['solids']) { if (gen?.hole) continue; if (o.t !== 'stones') edges = edges.concat(edgesOf(s)); for (const p of s.polys) { const f = faces[p.face], t = see(f.tex), at = texel(f, p.n); let k = by.get(t); if (!k) by.set(t, k = { tex: t, pos: [], nrm: [], uv: [], idx: [], two: false }); const n = k.pos.length / 3; for (const v of p.v) { k.pos.push(...v); k.nrm.push(...p.n); k.uv.push(...at(v)); } for (let i = 1; i < p.v.length - 1; i++) k.idx.push(n, n + i, n + i + 1); } }
    g = { box: list.reduce((b, l) => join(b, l.s.box), emptyBox()), chunks: [...by.values()], edges: o.t === 'stones' ? wallEdges(o.data) : edges, solids: list, mesh: [] };
  } else if (o.t === 'patch') { const m = { ...patchMesh(o), tex: see(o.tex) }, e: number[] = []; for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) { const a = o.pts[i * o.h + j].p; if (i < o.w - 1) e.push(...a, ...o.pts[(i + 1) * o.h + j].p); if (j < o.h - 1) e.push(...a, ...o.pts[i * o.h + j + 1].p); } g = { box: m.box, chunks: [{ ...m, two: true }], edges: e, solids: [], mesh: [m] }; }
  else if (o.t === 'terrain') { const m = terrainMesh(o).map(x => ({ ...x, tex: see(x.tex) })), e: number[] = [], P = (i: number, j: number) => [o.origin[0] + i * 64, o.origin[1] + j * 64, o.origin[2] + o.heights[j * o.w + i]]; for (let j = 0; j < o.h; j++) for (let i = 0; i < o.w; i++) { if (i < o.w - 1 && j % 4 === 0) e.push(...P(i, j), ...P(i + 1, j)); if (j < o.h - 1 && i % 4 === 0) e.push(...P(i, j), ...P(i, j + 1)); } g = { box: m.reduce((b, x) => join(b, x.box), emptyBox()), chunks: m.map(x => ({ ...x, two: false })), edges: e, solids: [], mesh: m }; }
  cache.set(o, g); return g;
}
export const texturesOf = (o: Obj): string[] => o.t === 'brush' ? o.faces.map(f => f.tex) : o.t === 'smart' || o.t === 'stones' ? partsOf(o).flatMap(b => b.faces.map(f => f.tex)) : o.t === 'patch' ? [o.tex] : o.t === 'terrain' ? o.cells.map(c => c.tex) : [];
export const modelOf = (e: Entity) => { const m = get(e, 'model'); if (!m || !/\.tik$/i.test(m)) return null; const anim = get(e, 'testanim'); return withLooks(m, { anim: anim?.toLowerCase() === 'idle' ? undefined : anim, weapon: get(e, 'gun'), headmodel: get(e, 'headmodel'), headskin: get(e, 'headskin') }); };
export function pose(e: Entity): { at: V3; r: M3; k: number } { return { at: originOf(e) || [0, 0, 0], r: facingOf(e), k: Number(get(e, 'scale')) || 1 }; }
/** What has to be looked up in the game's files. */
export interface Kit { model(name: string): ModelMesh | null | undefined; /** Is it only a picture that always faces the viewer? */ flat(m: ModelMesh): boolean; cls(name: string): { min?: number[]; max?: number[]; model?: string } | undefined; size(tex: string): [number, number] }
export interface Look { holes?: boolean; only?: Set<number>; /** Only what the game shows. */ real?: boolean; /** Models too. */ things?: boolean; skip?: number | Set<number>; /** Nothing above this height. */ cut?: number | null; visible?: (tex: string) => boolean; ents?: () => Iterable<Entity>;
  /** Things nobody sees right now. */ hide?: (o: Obj) => boolean; /** Those too: for what must not depend on the view. */ all?: boolean }
export class Space {
  doc: Doc; kit: Kit;
  constructor(doc: Doc, kit: Kit) { this.doc = doc; this.kit = kit; }
  pointBox(e: Entity): Box | null {
    const p = originOf(e); if (!p) return null; const m = modelOf(e), mm = m && this.kit.model(m); if (mm && this.kit.flat(mm)) { const r = 8 * pose(e).k; return { min: add(p, [-r, -r, -r]), max: add(p, [r, r, r]) }; } if (mm) { const q = pose(e), k = q.k * mm.scale, c: V3[] = []; for (const x of [mm.min[0], mm.max[0]]) for (const y of [mm.min[1], mm.max[1]]) for (const z of [mm.min[2], mm.max[2]]) c.push(add(q.at, apply(q.r, [x * k, y * k, z * k]))); return boxOf(c); }
    const c = this.kit.cls(get(e, 'classname') || ''), ok = c?.min?.length === 3 && c.max?.length === 3 && c.min.every(Number.isFinite) && c.max.every((v, i) => Number.isFinite(v) && v > c.min![i]); return { min: add(p, ok ? c!.min as V3 : [-8, -8, -8]), max: add(p, ok ? c!.max as V3 : [8, 8, 8]) };
  }
  /** The lowest and highest point of a thing, measured on its model and not on the looser box around it. */
  reach(e: Entity): [number, number] { const b = this.pointBox(e)!, m = modelOf(e), mm = m && this.kit.model(m); if (!mm) return [b.min[2], b.max[2]]; const p = pose(e), r = p.r[2], k = p.k * mm.scale; let lo = Infinity, hi = -Infinity; for (const s of mm.surfaces) for (let i = 0; i < s.pos.length; i += 3) { const z = (r[0] * s.pos[i] + r[1] * s.pos[i + 1] + r[2] * s.pos[i + 2]) * k; if (z < lo) lo = z; if (z > hi) hi = z; } if (!(hi > lo)) return [b.min[2], b.max[2]]; if (hi - lo > 128 && lo < 0 && -lo < (hi - lo) * 0.2) lo = 0; return [p.at[2] + lo, p.at[2] + hi]; }
  box(o: Obj): Box | null { return o.t === 'ent' ? this.pointBox(o) : geo(o).box; }
  /** Entities with a place of their own. */
  *placed(): Generator<Entity> { for (const o of this.doc.objs.values()) if (o.t === 'ent' && o.id !== this.doc.world && originOf(o)) yield o; }
  pick(o: V3, d: V3, opt: Look = {}): Hit | null {
    const skip = (id: number) => typeof opt.skip === 'object' ? opt.skip.has(id) : id === opt.skip, seen = (t: string) => opt.real ? !isTool(t) : opt.visible ? opt.visible(t) : true; let best: Hit | null = null, from = 0; const cut = opt.cut ?? null; if (cut !== null) { if (o[2] > cut) { if (d[2] >= 0) return null; from = (cut - o[2]) / d[2]; } }
    const take = (t: number, n: V3, id: number, face: number, tex: string, gen?: GenBrush) => { if (t < (best ? best.t : Infinity)) best = { t, p: add(o, mul(d, t)), n, id, face, tex, gen }; };
    for (const ob of this.doc.objs.values()) { if (ob.t === 'ent' || (opt.skip !== undefined && skip(ob.id)) || (opt.only && !opt.only.has(ob.id))) continue; const g = geo(ob), b = rayBox(o, d, g.box); if (b === null || (best && b > (best as Hit).t)) continue;
      if (opt.hide?.(ob)) continue;
      for (const { s, faces, gen } of g.solids) { if (gen?.hole && !opt.holes) continue; const h = rayPlanes(o, d, s.planes, from); if (h && (gen?.hole || seen(faces[h.face].tex))) take(h.t - (gen?.hole ? 0.05 : 0), s.planes[h.face].n, ob.id, h.face, faces[h.face].tex, gen); }
      if (ob.t === 'terrain') { const h = fieldRay(ob, o, d, from, seen); if (h) take(h.t, h.n, ob.id, -1, see(h.tex)); continue; }
      for (const m of g.mesh) if (seen(m.tex)) { const h = rayMesh(o, d, m, from); if (h) take(h.t, dot(h.n, d) > 0 ? mul(h.n, -1) : h.n, ob.id, -1, m.tex); } }
    if (!opt.real || opt.things) for (const e of (opt.ents ? opt.ents() : this.placed())) { if (skip(e.id) || opt.hide?.(e)) continue; const b = this.pointBox(e)!, t = rayBox(o, d, b); if (t === null || t < from || (best && t > (best as Hit).t)) continue; const m = modelOf(e), mm = m && this.kit.model(m); if (!mm && opt.things) continue; if (!mm || !mm.surfaces.length || this.kit.flat(mm)) { take(t, [0, 0, 1], e.id, -1, ''); continue; } const p = pose(e), k = 1 / (p.k * mm.scale), inv = (v: V3): V3 => [0, 1, 2].map(i => (p.r[0][i] * v[0] + p.r[1][i] * v[1] + p.r[2][i] * v[2]) * k) as V3, lo = inv(sub(o, p.at)), ld = inv(d); for (const s of mm.surfaces) { const h = rayMesh(lo, ld, s as unknown as Mesh, from); if (h) { const n = norm(apply(p.r, h.n)); take(h.t, dot(n, d) > 0 ? mul(n, -1) : n, e.id, -1, ''); } } }
    return best;
  }
}
