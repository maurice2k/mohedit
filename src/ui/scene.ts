/** Turns the map into meshes and finds what lies under the cursor. */
import { Space, geo, modelOf, pose, texturesOf, edgesOf, type Chunk, type Geo, type Hit, type Look } from '../core/space.ts';
import * as THREE from 'three';
import { halo, turnsOf } from './halo.ts';
import type { Doc, Sel } from '../core/doc.ts';
import { originOf } from '../core/doc.ts';
import { Assets, see } from './assets.ts';
import { get, type Obj, type Entity, type Brush } from '../core/map.ts';
import type { Ref } from '../core/building.ts';
import { solid } from '../core/geom.ts';
import { Hidden } from '../core/find.ts';
import { add, apply, join, mul, type V3, type Box } from '../core/vec.ts';
export { geo, modelOf, pose, texturesOf, type Geo, type Hit };

export class World {
  root = new THREE.Group(); wires = new THREE.Group(); private batches = new Map<string, { ids: Set<number>; mesh: THREE.Mesh | null }>(); private dirty = new Set<string>(); private keys = new Map<number, string[]>(); private modelMeshes = new Map<string, THREE.InstancedMesh[]>(); private points: THREE.Object3D | null = null; private wire: THREE.LineSegments | null = null;
  private pointsDirty = true; private modelsDirty = true; /** Lamp halos and the like. They look the same in every view, so the light views leave them to us. */ halos = new THREE.Group(); wireDirty = true; doc: Doc; as: Assets; show = { helpers: false, brushes: false, models: true, cut: null as number | null, lit: false }; private col = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  space: Space;
  /** What the user has hidden. */ hide = new Hidden(null as unknown as Doc, () => undefined);
  constructor(doc: Doc, as: Assets) { this.doc = doc; this.as = as; this.space = new Space(doc, { model: m => as.models.get(m), flat: m => m.surfaces.length > 0 && turnsOf(m, as).length === m.surfaces.length, cls: c => as.classes.get(c), size: t => as.size(t) });
    this.hide = new Hidden(doc, t => as.info.get(see(t))?.parms); }
  /** Where the corners of each object lie in the drawn meshes, so that ground can be bent in place. `made` counts how often meshes were made anew. */
  made = 0; private runs = new Map<string, { id: number; tex: string; from: number; n: number }[]>();
  surfaces(id: number): { g: THREE.BufferGeometry; tex: string; from: number; n: number }[] { return (this.keys.get(id) || []).flatMap(k => { const m = this.batches.get(k)?.mesh; return m ? (this.runs.get(k) || []).filter(r => r.id === id).map(r => ({ ...r, g: m.geometry })) : []; }); }
  reset() { for (const k of this.batches.keys()) this.dirty.add(k); this.batches.forEach(b => b.ids.clear()); this.keys.clear(); this.change([...this.doc.objs.keys()]); this.pointsDirty = this.modelsDirty = true; }
  change(ids: number[]) {
    this.hide.forget();
    for (const id of ids) { const o = this.doc.objs.get(id), old = this.keys.get(id) || []; if (!o && !old.length) { this.pointsDirty = this.modelsDirty = true; continue; }
      for (const k of old) { this.batches.get(k)?.ids.delete(id); this.dirty.add(k); } const now: string[] = []; if (o && o.t !== 'ent') for (const c of geo(o).chunks) { const k = c.tex + (c.two ? '|2' : ''); let b = this.batches.get(k); if (!b) this.batches.set(k, b = { ids: new Set(), mesh: null }); b.ids.add(id); this.dirty.add(k); now.push(k); } else this.pointsDirty = this.modelsDirty = true;
      if (o) this.keys.set(id, now); else this.keys.delete(id); }
    this.wireDirty = true;
  }
  /** While another view draws the map, only the markers of lamps, players and the like stay. */
  hush(on: boolean) { for (const b of this.batches.values()) if (b.mesh) b.mesh.visible = !on; for (const l of this.modelMeshes.values()) for (const m of l) m.visible = !on; if (this.points) this.points.visible = !on || this.show.helpers; }
  recolor() { this.hide.forget(); for (const k of this.batches.keys()) this.dirty.add(k); this.pointsDirty = this.modelsDirty = this.wireDirty = true; }
  visible(tex: string) { return (this.show.helpers || !this.as.helper(tex)) && !this.hide.tex(tex); }
  flush(wire: boolean) {
    for (const key of this.dirty) { const b = this.batches.get(key)!, two = key.endsWith('|2'), tex = two ? key.slice(0, -2) : key; if (b.mesh) { this.root.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh = null; } if (!b.ids.size) { this.batches.delete(key); continue; } if (!this.visible(tex)) continue;
      let nv = 0, ni = 0; const cs: [Chunk, number][] = []; for (const id of b.ids) if (!this.hide.has(this.doc.objs.get(id)!)) for (const c of geo(this.doc.objs.get(id)!).chunks) if (c.tex === tex && c.two === two) { cs.push([c, id]); nv += c.pos.length / 3; ni += c.idx.length; }
      if (!cs.length) continue;
      const o = this.doc.objs.get(b.ids.values().next().value!)!, [w, h] = this.as.size(tex), P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = new Uint32Array(ni), C = this.show.brushes ? new Float32Array(nv * 3) : null; void o; let v = 0, k = 0; const q = new THREE.Color();
      for (const [c, id] of cs) { const raw = two || this.doc.objs.get(id)!.t === 'terrain', sx = raw ? 1 : 1 / w, sy = raw ? 1 : 1 / h, n = c.pos.length / 3; P.set(c.pos, v * 3); N.set(c.nrm, v * 3); for (let i = 0; i < n; i++) { U[(v + i) * 2] = c.uv[i * 2] * sx; U[(v + i) * 2 + 1] = c.uv[i * 2 + 1] * sy; } for (let i = 0; i < c.idx.length; i++) I[k++] = c.idx[i] + v; if (C) { q.setHSL(id * 0.618 % 1, 0.5, 0.6); for (let i = 0; i < n; i++) C.set([q.r, q.g, q.b], (v + i) * 3); } v += n; }
      let from = 0; this.made++; this.runs.set(key, cs.map(([c, id]) => { const n = c.pos.length / 3; from += n; return { id, tex, from: from - n, n }; }));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); if (C) g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); b.mesh = new THREE.Mesh(g, C && !this.as.helper(tex) ? this.col : this.as.mat(tex, two)); this.root.add(b.mesh); }
    this.dirty.clear(); if (this.pointsDirty) this.buildPoints(); if (this.modelsDirty) this.buildModels(); if (wire && this.wireDirty) this.buildWire();
  }
  private buildWire() { this.wireDirty = false; if (this.wire) { this.wires.remove(this.wire); this.wire.geometry.dispose(); } let n = 0; const l: number[][] = []; for (const o of this.doc.objs.values()) if (o.t !== 'ent' && !this.hide.has(o) && texturesOf(o).some(t => this.visible(t))) { const e = geo(o).edges; l.push(e); n += e.length; } const a = new Float32Array(n); let k = 0; for (const e of l) { a.set(e, k); k += e.length; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); this.wire = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#2c3024' })); this.wires.add(this.wire); }
  pointBox(e: Entity) { return this.space.pointBox(e); }
  reach(e: Entity) { return this.space.reach(e); }
  *pointEnts(all = false) { for (const o of this.doc.objs.values()) if (o.t === 'ent' && o.id !== this.doc.world && (all || !this.hide.has(o))) { const c = get(o, 'classname') || ''; if (!originOf(o) || (!this.show.models && modelOf(o)) || (this.show.lit && !this.show.helpers && !modelOf(o))) continue; if (!this.show.helpers && /^info_(pathnode|splinepath|grenadehint)|^static_corona/.test(c)) continue; yield o; } }
  private buildPoints() {
    this.pointsDirty = false; if (this.points) { this.root.remove(this.points); this.points.traverse(o => (o as THREE.Mesh).geometry?.dispose()); } const P: number[] = [], N: number[] = [], C: number[] = [], L: number[] = [], q = new THREE.Color();
    const Q = [[0, 3, 2, 1, 0, 0, -1], [4, 5, 6, 7, 0, 0, 1], [0, 1, 5, 4, 0, -1, 0], [1, 2, 6, 5, 1, 0, 0], [2, 3, 7, 6, 0, 1, 0], [3, 0, 4, 7, -1, 0, 0]];
    for (const e of this.pointEnts()) { const m = modelOf(e); if (m && this.as.models.get(m)) continue; const b = this.pointBox(e)!, c = this.as.classes.get(get(e, 'classname') || '')?.color || [0.8, 0.3, 0.8], own = (get(e, '_color') || get(e, 'color') || '').split(' ').map(Number); q.setRGB(...((/^light/.test(get(e, 'classname') || '') && own.length === 3 ? own : c) as V3), THREE.SRGBColorSpace); const v: V3[] = [0, 1].flatMap(z => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => [x ? b.max[0] : b.min[0], y ? b.max[1] : b.min[1], z ? b.max[2] : b.min[2]] as V3));
      for (const f of Q) for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...v[f[i]]); N.push(f[4], f[5], f[6]); C.push(q.r, q.g, q.b); } if (/^info_player|^ai_|^info_vehicle|^script_origin/.test(get(e, 'classname') || '')) { const s = pose(e), z = (b.min[2] + b.max[2]) / 2 - s.at[2], a = add(s.at, [0, 0, z]), t = add(a, apply(s.r, [40, 0, 0])); L.push(...a, ...t, ...t, ...add(a, apply(s.r, [30, 7, 0])), ...t, ...add(a, apply(s.r, [30, -7, 0]))); } }
    const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', P], ['normal', N], ['color', C]] as [string, number[]][]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); this.points = new THREE.Group(); this.points.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }))); const l = new THREE.BufferGeometry(); l.setAttribute('position', new THREE.Float32BufferAttribute(L, 3)); this.points.add(new THREE.LineSegments(l, new THREE.LineBasicMaterial({ color: '#ff5a1f' }))); this.root.add(this.points);
  }
  /** What always faces the viewer. Shown without Helpers too, as in the game, but then it can not be clicked. */
  private buildHalos() {
    for (const m of this.halos.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } this.halos.clear(); if (!this.show.models) return;
    const by = new Map<string, number[]>(); for (const o of this.doc.objs.values()) { const name = o.t === 'ent' && modelOf(o), mm = name && this.as.models.get(name); if (!mm || o.t !== 'ent' || !originOf(o) || this.hide.has(o)) continue; for (const t of turnsOf(mm, this.as)) { const p = pose(o), k = p.k * mm.scale, at = add(p.at, apply(p.r, mul(t.mid, k))); let l = by.get(t.key); if (!l) by.set(t.key, l = []); l.push(...at, t.half * k); } }
    for (const [key, l] of by) this.halos.add(halo(key, l, this.as));
  }
  private buildModels() {
    this.buildHalos();
    this.modelsDirty = false; for (const l of this.modelMeshes.values()) for (const m of l) { this.root.remove(m); m.geometry.dispose(); m.dispose(); } this.modelMeshes.clear(); const by = new Map<string, Entity[]>(); for (const e of this.pointEnts()) { const m = modelOf(e); if (m && this.as.models.get(m)) { const l = by.get(m); if (l) l.push(e); else by.set(m, [e]); } }
    for (const [name, es] of by) { const mm = this.as.models.get(name)!, l: THREE.InstancedMesh[] = []; for (const s of mm.surfaces) { if (this.as.info.get('*' + see(s.shader))?.turn) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2)); g.setIndex(s.idx); const im = new THREE.InstancedMesh(g, this.as.mat('*' + see(s.shader), true), es.length); es.forEach((e, i) => { const p = pose(e), k = p.k * mm.scale, r = p.r; im.setMatrixAt(i, new THREE.Matrix4().set(r[0][0] * k, r[0][1] * k, r[0][2] * k, p.at[0], r[1][0] * k, r[1][1] * k, r[1][2] * k, p.at[1], r[2][0] * k, r[2][1] * k, r[2][2] * k, p.at[2], 0, 0, 0, 1)); }); im.frustumCulled = false; this.root.add(im); l.push(im); } this.modelMeshes.set(name, l); }
  }
  box(o: Obj): Box | null { return o.t === 'ent' ? this.pointBox(o) : geo(o).box; }
  selBox(sel: Sel): Box | null { let b: Box | null = null; for (const id of sel.ids) { const o = this.doc.objs.get(id), x = o && this.box(o); if (x && Number.isFinite(x.min[0])) b = b ? join(b, x) : x; } return b; }
  pick(o: V3, d: V3, opt: Look = {}): Hit | null { return this.space.pick(o, d, { ...opt, cut: this.show.cut, visible: t => this.visible(t), ents: () => this.pointEnts(opt.all), hide: opt.all ? undefined : o => this.hide.has(o) }); }
  /** In a flat view the smallest thing around the cursor wins. */
  pickFlat(p: V3, ax: number): number | null { let id: number | null = null, a = Infinity; const [i, j] = [0, 1, 2].filter(k => k !== ax), test = (b: Box, n: number) => { const m = 3; if (p[i] < b.min[i] - m || p[i] > b.max[i] + m || p[j] < b.min[j] - m || p[j] > b.max[j] + m) return; const s = (b.max[i] - b.min[i] + 4) * (b.max[j] - b.min[j] + 4); if (s < a) { a = s; id = n; } }; for (const o of this.doc.objs.values()) if (o.t !== 'ent' && !this.hide.has(o) && texturesOf(o).some(t => this.visible(t))) test(geo(o).box, o.id); for (const e of this.pointEnts()) test(this.pointBox(e)!, e.id); return id; }
  outline(sel: Sel): number[] {
    const r: number[] = [], part = sel.part; for (const id of sel.ids) { const o = this.doc.objs.get(id); if (!o || this.hide.has(o)) continue; if (o.t === 'ent') { const b = this.pointBox(o); if (b) boxEdges(b, r); continue; } if (part && part.id === id) { for (const s of geo(o).solids) if (s.gen && sameRef(s.gen.ref, part.ref) && !(part.ref.o && !s.gen.hole)) for (const v of edgesOf(s.s)) r.push(v); continue; } for (const v of geo(o).edges) r.push(v); }
    return r;
  }
  faceLoop(id: number, face: number) { const o = this.doc.objs.get(id) as Brush | undefined, p = o?.t === 'brush' && solid(o).polys.find(p => p.face === face); if (!p) return []; const r: number[] = []; for (let i = 0; i < p.v.length; i++) r.push(...p.v[i], ...p.v[(i + 1) % p.v.length]); return r; }
}
export const sameRef = (a: Ref, b: Ref) => b.o !== undefined ? a.o === b.o : b.k !== undefined ? a.k === b.k && a.o === undefined : b.stair !== undefined ? a.stair === b.stair : false;
export function boxEdges(b: Box, r: number[] = []) { const c = (i: number): V3 => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]; for (const [x, y] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) r.push(...c(x), ...c(y)); return r; }
