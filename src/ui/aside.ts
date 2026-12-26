/** The map that waits while the blocks of an object are edited, drawn dimmed behind them, and the object that hangs on the cursor. */
import * as THREE from 'three';
import { Doc } from '../core/doc.ts';
import { frameOf } from '../core/placed.ts';
import { pose, World } from './scene.ts';
import { see, type Assets } from './assets.ts';
import type { ModelMesh } from '../core/model.ts';
import type { Entity } from '../core/map.ts';
import type { Own } from '../core/objects.ts';
import type { ViewKind } from './state.svelte.ts';
import type { Box, V3 } from '../core/vec.ts';
export interface Left { own: Own; /** The one of its places that is shown around the blocks. */ place: Entity | null; eye: { pos: V3; yaw: number; pitch: number; at: V3; zoom: number }; back: 'map' | 'objects'; hidden: Set<number>; cut: number | null; /** Begins with changes already. */ dirty: boolean }
/** Everything of a map that its editor holds, except who listens. */
const STATE = ['objs', 'tail', 'eol', 'nextId', 'nextOrd', 'sel', 'world', 'undo', 'redo', 'hook', 'nextStep', 'base', 'at'] as const;
const hand = (from: Doc, to: Doc) => { for (const k of STATE) (to as unknown as Record<string, unknown>)[k] = from[k]; };
const veil = (color: string, opacity: number) => { const s = new THREE.Scene(), m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false })); m.frustumCulled = false; s.add(m); return s; };
export class Aside {
  doc = new Doc(); world: World; frame: ReturnType<typeof frameOf>; o: Left; private deep = new THREE.Scene(); private flat = new THREE.Scene(); private dark = veil('#14150f', 0.72); private pale = veil('#dcd8c8', 0.7); private eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** Takes the map out of `doc`, which is free for the blocks then. */
  constructor(doc: Doc, was: World, as: Assets, o: Left) {
    this.o = o; hand(doc, this.doc); this.world = new World(this.doc, as); Object.assign(this.world.show, was.show, { lit: false }); for (const i of o.hidden) this.world.hide.ids.add(i); for (const k of was.hide.off) this.world.hide.off.add(k); if (o.place) this.world.hide.ids.add(o.place.id);
    /* The blocks stand in the object's own measure, so the map turns around them instead. */ this.frame = frameOf(o.place); const { m, at } = this.frame, M = new THREE.Matrix4().set(m[0][0], m[0][1], m[0][2], at[0], m[1][0], m[1][1], m[1][2], at[1], m[2][0], m[2][1], m[2][2], at[2], 0, 0, 0, 1).invert(), sun = new THREE.DirectionalLight('#fff0d2', 2.3); sun.position.set(-0.5, -0.8, 1);
    const put = (s: THREE.Scene, bg: string, ...l: THREE.Object3D[]) => { const g = new THREE.Group(); g.matrixAutoUpdate = false; g.matrix.copy(M); g.add(...l); s.background = new THREE.Color(bg); s.add(g); }; put(this.deep, '#b7c8ce', this.world.root, this.world.halos); put(this.flat, '#dcd8c8', this.world.wires); this.deep.add(new THREE.HemisphereLight('#eef4f8', '#9a957e', 2.7), sun); this.world.reset();
  }
  get dirty() { return this.o.dirty; }
  back(doc: Doc) { doc.open = null; hand(this.doc, doc); }
  /** Behind the blocks: the map, a veil over it, and room in front. */
  draw(r: THREE.WebGLRenderer, v: ViewKind, cam: THREE.Camera) { this.world.wires.children.forEach(c => { c.frustumCulled = false; }); r.render(v === '3d' ? this.deep : this.flat, cam); r.render(v === '3d' ? this.dark : this.pale, this.eye); r.clearDepth(); }
  free() { for (const g of [this.world.root, this.world.wires, this.world.halos]) g.traverse(o => (o as THREE.Mesh).geometry?.dispose()); for (const s of [this.dark, this.pale]) s.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose(); }); }
}
/** What is in hand: the real model, a little see-through, or a coloured box for things without one. */
export class Ghost {
  root = new THREE.Group(); private of: unknown = null; private mats: [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial][] = []; private body = new THREE.Group();
  constructor() { this.root.add(this.body); this.body.matrixAutoUpdate = false; }
  clear() { this.hide(); this.of = null; for (const m of this.body.children as THREE.Mesh[]) m.geometry.dispose(); for (const [, m] of this.mats) m.dispose(); this.mats = []; this.body.clear(); }
  hide() { this.root.visible = false; }
  put(as: Assets, mm: ModelMesh | null, e: Entity, b: Box, color: [number, number, number] = [0.8, 0.3, 0.8]) {
    const of = mm || color.join() + b.max.map((v, i) => v - b.min[i]).join(); if (of !== this.of) {
      this.clear(); this.of = of; const add = (g: THREE.BufferGeometry, m: THREE.MeshLambertMaterial) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = 5; this.body.add(x); };
      if (mm) for (const s of mm.surfaces) { if (as.apart(s.shader)) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2)); g.setIndex(s.idx); const from = as.mat('*' + see(s.shader), true), m = from.clone(); m.transparent = true; m.opacity = from.transparent ? from.opacity * 0.8 : 0.8; m.depthWrite = !from.transparent; this.mats.push([from, m]); add(g, m); }
      else add(new THREE.BoxGeometry(...b.max.map((v, i) => v - b.min[i]) as V3), new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(...color, THREE.SRGBColorSpace), transparent: true, opacity: 0.55, depthWrite: false }));
    }
    /* Pictures arrive later than shapes. */ for (const [a, m] of this.mats) if (a.map !== m.map) { m.map = a.map; m.color.copy(a.color); m.needsUpdate = true; }
    if (mm) { const p = pose(e), k = p.k * mm.scale, r = p.r; this.body.matrix.set(r[0][0] * k, r[0][1] * k, r[0][2] * k, p.at[0], r[1][0] * k, r[1][1] * k, r[1][2] * k, p.at[1], r[2][0] * k, r[2][1] * k, r[2][2] * k, p.at[2], 0, 0, 0, 1); } else this.body.matrix.makeTranslation(...b.min.map((v, i) => (v + b.max[i]) / 2) as V3); this.body.matrixWorldNeedsUpdate = true; this.root.visible = true;
  }
}
