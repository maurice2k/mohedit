/** Shows one map from one spot, without any tools. The same drawing code as the editor: scene.ts, live.ts, lit.ts, sky.ts. */
import * as THREE from 'three';
import { Doc } from '../core/doc.ts';
import { get, type Entity } from '../core/map.ts';
import { colorOf, type Fog } from '../core/sky.ts';
import { readLit } from '../core/lit.ts';
import { Assets } from '../ui/assets.ts';
import { getJson, getLit, q } from '../ui/api.ts';
import { World, geo, modelOf, texturesOf } from '../ui/scene.ts';
import { Live } from '../ui/live.ts';
import { Sky } from '../ui/sky.ts';
import { GAMMA } from '../ui/halo.ts';
import { FOG, litGroup } from '../ui/lit.ts';
import { watch, type Watch } from '../ui/room-client.ts';
import { basePoly, clipPoly } from '../core/geom.ts';
import type { V3 } from '../core/vec.ts';
import type { Kind } from '../core/find.ts';

export interface View { view: '3d' | 'top' | 'front' | 'side'; from?: V3; to?: V3; center?: V3; size?: number; cut?: number; light: 'none' | 'live' | 'compiled'; helpers: boolean; bounces?: boolean; fog?: boolean; width: number; height: number; leak?: V3[]; hide?: string[] }
const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), FAR = 30000;
const until = async (ok: () => boolean, ms: number) => { const end = performance.now() + ms; while (!ok()) { if (performance.now() > end) return false; await wait(8); } return true; };
const CAPS = ['#20221b', '#d08a3c'].map(color => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
export class Stage {
  doc = new Doc(); as = new Assets(); world = new World(this.doc, this.as); room: Watch | null = null; /** What the picture could not show. */ note = ''; dirty = true; left = 0;
  private ren: THREE.WebGLRenderer; private out: HTMLCanvasElement; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(65, 1, 4, 60000); private flat = new THREE.OrthographicCamera(); private clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6); private leak: THREE.LineSegments; private caps = new THREE.Group(); private sky = new Sky(() => { this.dirty = true; }); private live: Live; private jobs = 0; private wants = ''; private lit: { made: number; name: string; group: THREE.Group; gamma: number } | null = null; private bright = 1; private skies = ''; private fog: Fog | null = null; private told = ''; private bad: Error | null = null;
  constructor(out: HTMLCanvasElement) {
    this.out = out; this.ren = new THREE.WebGLRenderer({ antialias: true }); this.ren.clippingPlanes = [this.clip]; this.ren.setPixelRatio(1); this.live = new Live(this.doc, this.as, () => this.ren, () => { this.dirty = true; }, n => { this.left = n; });
    this.scene.background = new THREE.Color('#b7c8ce'); const sun = new THREE.DirectionalLight('#fff0d2', 2.3); sun.position.set(-0.5, -0.8, 1); this.leak = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff1010', depthTest: false, transparent: true })); this.leak.renderOrder = 9; this.leak.frustumCulled = false; this.scene.add(new THREE.HemisphereLight('#eef4f8', '#9a957e', 2.7), sun, this.world.root, this.world.halos, this.world.wires, this.leak, this.caps); this.cam.up.set(0, 0, 1); this.as.redraw = () => { this.dirty = true; };
    this.doc.changed = ids => { this.world.change(ids); if (this.live.on) this.live.change(ids); this.dirty = true; void this.fetch(ids).catch(e => { this.bad = e as Error; }); };
  }
  /** Textures and models that something new needs. */
  private async fetch(ids: number[]) {
    const t = new Set<string>(), m = new Set<string>(); for (const id of ids) { const o = this.doc.objs.get(id); if (!o) continue; if (o.t === 'ent') { const k = modelOf(o); if (k && !this.as.models.has(k)) m.add(k); } else for (const x of texturesOf(o)) if (!this.as.info.has(x.toLowerCase())) t.add(x); } if (!t.size && !m.size) return; this.jobs++;
    try { await this.as.need(t); for (const k of t) { const o = this.as.mats.get(k.toLowerCase()); if (o && !o.map) this.as.mats.delete(k.toLowerCase()); } await this.as.needModels(m); const now = ids.filter(i => this.doc.objs.has(i)); this.world.change(now); if (this.live.on) this.live.change(now); this.dirty = true; } finally { this.jobs--; }
  }
  /** Goes to a map, if it is not there already. */
  async enter(key: string) {
    if (this.room && (this.wants === key || this.room.key === key)) return this.room.ready; this.room?.close(); this.live.stop(); this.dropLit(); this.wants = key; this.bad = null; this.told = this.skies = ''; this.as.key = key; await this.as.loadClasses();
    let began = false; const first = this.doc.changed; this.doc.changed = ids => { if (!began) { began = true; this.as.key = w.key; this.as.clear(w.pak); this.world.reset(); } first(ids); }; const w = this.room = watch(key, this.doc); try { await w.ready; } catch (e) { w.close(); this.room = null; this.wants = ''; throw e; } finally { this.doc.changed = first; }
  }
  private dropLit() { if (!this.lit) return; this.scene.remove(this.lit.group); (this.lit.group.userData.free as () => void)(); this.lit = null; }
  /** The sky most faces use, and the fog: the map's own keys first, then its script. */
  private async air(gamma: number) {
    this.bright = gamma; const r = this.room!, n = new Map<string, number>(), world = this.doc.objs.get(this.doc.world) as Entity, own = Number(get(world, 'farplane') || 0); for (const o of this.doc.objs.values()) if (o.t === 'brush') for (const f of o.faces) if (/^sky\//i.test(f.tex) || this.as.info.get(f.tex.toLowerCase())?.parms.includes('sky')) n.set(f.tex, (n.get(f.tex) || 0) + 1); const names = [...n].sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]); await this.sky.load(names, r.pak, gamma).catch(() => {});
    const [pak, path] = r.src.includes('|') ? r.src.split('|') : [r.pak, ''], key = [r.name, pak, path].join('|'); if (key !== this.told) { this.told = key; this.fog = await getJson<Fog | null>('fog?' + q({ name: r.name, pak, path })).catch(() => null); } const f: Fog | null = own > 0 ? { d: own, c: colorOf(get(world, 'farplane_color')) || [0, 0, 0], from: '' } : this.fog; FOG.value.set(...(f?.c || [0, 0, 0]) as V3, f?.d || 0);
  }
  /** Everything a view needs, up to the last lamp. `seq`: at least this change must be in it. */
  async ready(key: string, v: View, seq = 0): Promise<void> {
    this.note = ''; await this.enter(key); const r = this.room!; if (!await until(() => r.seq >= seq, 10000)) throw new Error('The picture page did not hear of the last change.'); if (this.bad) throw this.bad; if (!await until(() => !this.jobs, 30000)) throw new Error('Textures or models did not arrive.');
    Object.assign(this.world.show, { helpers: v.helpers, cut: v.cut ?? null, lit: v.light !== 'none' }); this.world.hide.off = new Set(v.hide as Kind[]); this.live.hide = o => this.world.hide.has(o); this.live.rehide(); this.world.recolor();
    if (v.light === 'live') { this.dropLit(); if (v.from) this.live.eye = [...v.from]; const { gamma } = await getJson<{ gamma: number }>('gamma'); await this.air(gamma); this.world.flush(false); await until(() => !this.as.loading, 30000); this.live.setBounces(v.bounces !== false); if (!this.live.on) { await this.live.start(gamma); this.scene.add(this.live.group); } this.live.group.visible = true; }
    if (v.light === 'compiled') { const [pak, path] = r.src.includes('|') ? r.src.split('|') : ['', ''], name = (r.name || 'untitled').replace(/[^\w-]/g, '_').slice(0, 60), f = await getLit({ name, pak, path }); if (this.lit?.made !== f.made || this.lit.name !== name) { this.dropLit(); const lit = readLit(f.bytes); if (!lit.pages) throw new Error('The last compile had no light. Compile with quality "fast" or better first.'); await this.as.need(lit.meshes.map(m => m.tex)); await this.as.needModels(lit.props.map(p => p.model)); this.lit = { made: f.made, name, group: litGroup(lit, this.as, f.gamma), gamma: f.gamma }; this.scene.add(this.lit.group); } await this.air(this.lit!.gamma); }
    if (v.fog === false) FOG.value.w = 0; this.draw(v); if (!await until(() => !this.as.loading && !this.jobs, 30000)) this.note += 'Some textures did not load in time. '; if (v.light === 'live' && !await until(() => this.live.calm, 45000)) this.note += 'The light is not finished yet. '; await wait(0); this.draw(v); /* Pictures are only asked for once something new is drawn. */ if (this.as.loading) { await until(() => !this.as.loading, 30000); if (v.light === 'live') await until(() => this.live.calm, 45000); await wait(0); this.draw(v); }
  }
  /** Fills what the cut goes through, so that walls show in a plan instead of being hollow. */
  private cap(z: number | undefined) {
    for (const c of [...this.caps.children] as THREE.Mesh[]) { c.geometry.dispose(); this.caps.remove(c); } if (z === undefined) return; const P: number[][] = [[], []];
    for (const o of this.doc.objs.values()) { if (o.t !== 'brush' && o.t !== 'smart' && o.t !== 'stones') continue; const g = geo(o); if (g.box.min[2] >= z || g.box.max[2] <= z || this.world.hide.has(o)) continue; const e = this.doc.objs.get(o.ent) as Entity, door = /door/i.test(get(e, 'classname') || ''); for (const { s, faces, gen } of g.solids) { if (gen?.hole || s.box.min[2] >= z || s.box.max[2] <= z || !faces.some(f => this.world.visible(f.tex))) continue; let v = basePoly({ n: [0, 0, 1], d: z }); for (const q of s.planes) if (v.length) v = clipPoly(v, q); for (let i = 1; i < v.length - 1; i++) for (const p of [v[0], v[i], v[i + 1]]) P[door || gen?.door ? 1 : 0].push(p[0], p[1], z + 0.4); } }
    P.forEach((p, i) => { if (!p.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const m = new THREE.Mesh(g, CAPS[i]); m.frustumCulled = false; this.caps.add(m); });
  }
  draw(v: View) {
    const { width: w, height: h } = v, lit = v.light !== 'none', three = v.view === '3d', r = this.ren; if (r.domElement.width !== w || r.domElement.height !== h) r.setSize(w, h, false); if (this.out.width !== w || this.out.height !== h) { this.out.width = w; this.out.height = h; } this.world.wires.visible = !three; this.world.wireDirty ||= !three && !this.world.wires.children.length; this.world.flush(!three); for (const c of this.world.wires.children) c.frustumCulled = false; this.clip.constant = v.cut === undefined ? 1e6 : v.cut + 0.5;
    this.world.root.visible = v.light !== 'compiled'; this.world.hush(v.light === 'live'); this.live.group.visible = v.light === 'live'; if (this.lit) this.lit.group.visible = v.light === 'compiled'; GAMMA.value = lit ? 1 / this.bright : 1;
    this.cap(v.cut); const l = (v.leak || []).flatMap((p, i, a) => i ? [...a[i - 1], ...p] : []); this.leak.geometry.dispose(); this.leak.geometry = new THREE.BufferGeometry(); this.leak.geometry.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); this.leak.visible = l.length > 0; let cam: THREE.Camera;
    if (three) { const c = this.cam, f = v.from!; c.position.set(...f); c.lookAt(...v.to!); c.aspect = w / h; c.updateProjectionMatrix(); cam = c; if (lit) { this.sky.group.position.set(...f); this.scene.add(this.sky.group); } else this.scene.remove(this.sky.group); }
    else { this.scene.remove(this.sky.group); const c = this.flat, z = v.size!, a = v.center!; c.top = z / 2; c.bottom = -z / 2; c.left = -z / 2 * w / h; c.right = z / 2 * w / h; c.near = 1; c.far = FAR * 2; if (v.view === 'top') { c.up.set(0, 1, 0); c.position.set(a[0], a[1], FAR); c.lookAt(a[0], a[1], 0); } else { c.up.set(0, 0, 1); if (v.view === 'front') { c.position.set(a[0], -FAR, a[2]); c.lookAt(a[0], 0, a[2]); } else { c.position.set(FAR, a[1], a[2]); c.lookAt(0, a[1], a[2]); } } c.updateProjectionMatrix(); cam = c; }
    r.render(this.scene, cam); const x = this.out.getContext('2d')!; x.drawImage(r.domElement, 0, 0); if (!three) this.ruler(x, v); this.dirty = false;
  }
  /** Lines and numbers, so that places can be read off a flat picture. */
  private ruler(x: CanvasRenderingContext2D, v: View) {
    const { width: w, height: h } = v, k = h / v.size!, a = v.center!, [i, j, sx] = v.view === 'top' ? [0, 1, 1] : v.view === 'front' ? [0, 2, 1] : [1, 2, 1]; let s = 16; while (s * k < 56) s *= 2; x.font = '12px system-ui, sans-serif'; x.textBaseline = 'middle'; const X = (p: number) => w / 2 + (p - a[i]) * k * sx, Y = (p: number) => h / 2 - (p - a[j]) * k, tag = (t: string, px: number, py: number) => { const n = x.measureText(t).width + 6; x.fillStyle = '#1e2018d0'; x.fillRect(px - n / 2, py - 8, n, 16); x.fillStyle = '#f4f1e4'; x.textAlign = 'center'; x.fillText(t, px, py + 0.5); }; x.strokeStyle = '#1e201840'; x.lineWidth = 1; x.beginPath();
    const U: number[] = [], V: number[] = []; for (let p = Math.ceil((a[i] - w / 2 / k) / s) * s; X(p) < w; p += s) { U.push(p); x.moveTo(X(p), 0); x.lineTo(X(p), h); } for (let p = Math.ceil((a[j] - h / 2 / k) / s) * s; Y(p) > 0; p += s) { V.push(p); x.moveTo(0, Y(p)); x.lineTo(w, Y(p)); } x.stroke(); for (const p of U) if (X(p) > 170) tag(String(p), X(p), h - 9); for (const p of V) if (Y(p) < h - 24) tag(String(p), 20, Y(p)); tag(`${'xyz'[i]} to the right, ${'xyz'[j]} up`, 78, h - 9);
  }
  get gpu() { return this.live.gpu; }
  picture(png: boolean) { return this.out.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88); }
}
