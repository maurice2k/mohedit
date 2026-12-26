/** Small pictures of the objects, drawn once and kept. */
import * as THREE from 'three';
import { see, Assets } from './assets.ts';
import type { Glb } from '../core/glb.ts';
import type { V3 } from '../core/vec.ts';
const SIZE = 224, MOST = 400;
interface Spot { model: string; to: HTMLCanvasElement; seen: boolean; off: boolean }
export class Thumbs {
  /** The 3D view keeps every model it loads. A list of a thousand objects must not fill that, so the pictures load their own and let go again. */
  private as: Assets; private own = new Assets(); private ren: THREE.WebGLRenderer | null = null; private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(); private done = new Map<string, HTMLCanvasElement | null>(); private spots = new Set<Spot>(); private wait: Spot[] = []; private busy = false; private turn = 0;
  constructor(as: Assets) { this.as = as; this.cam.up.set(0, 0, 1); const sun = new THREE.DirectionalLight('#fff', 2.2); sun.position.set(1, -2, 3); this.scene.add(new THREE.HemisphereLight('#ffffff', '#8d8a80', 2), sun); }
  private id = (s: Spot) => `${this.as.key}|${s.model}|${Math.max(SIZE, s.to.width)}`;
  private put(s: Spot, c: HTMLCanvasElement | null | undefined) { if (s.off) return; const x = s.to.getContext('2d')!; x.clearRect(0, 0, s.to.width, s.to.height); if (c) { x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, s.to.width, s.to.height); } }
  /** Draws into a canvas as soon as it is in sight. The returned function cancels it. */
  show(model: string, to: HTMLCanvasElement): () => void {
    const s: Spot = { model, to, seen: false, off: false }; this.spots.add(s); const k = this.id(s); if (this.done.has(k)) this.put(s, this.done.get(k));
    const w = new IntersectionObserver(l => { if (l.some(e => e.isIntersecting)) { w.disconnect(); s.seen = true; this.start(s); } }, { rootMargin: '200px' }); w.observe(to); return () => { s.off = true; w.disconnect(); this.spots.delete(s); };
  }
  /** Drops the kept pictures of one object, or of all, and draws those on the screen again. */
  forget(model?: string) { this.turn++; for (const k of [...this.done.keys()]) if (!model || k.split('|')[1] === model) this.done.delete(k); this.own.info.clear(); for (const s of this.spots) if (s.seen && (!model || s.model === model)) this.start(s); }
  private start(s: Spot) { this.wait.push(s); void this.work(); }
  private async work() {
    if (this.busy) return; this.busy = true;
    for (let s; (s = this.wait.shift());) { if (s.off) continue; const k = this.id(s), t = this.turn; if (!this.done.has(k)) { const c = await this.draw(s.model, Math.max(SIZE, s.to.width)).catch(() => null); if (t !== this.turn) { if (!s.off) this.wait.push(s); continue; } this.done.set(k, c); if (this.done.size > MOST) this.done.delete(this.done.keys().next().value!); } else { const c = this.done.get(k)!; this.done.delete(k); this.done.set(k, c); } this.put(s, this.done.get(k)); }
    this.busy = false;
  }
  private async draw(model: string, size: number): Promise<HTMLCanvasElement | null> {
    const as = this.own; as.key = this.as.key; as.clear(this.as.pak); try { return await this.paint(as, model, size); } finally { for (const m of as.mats.values()) { m.map?.dispose(); m.dispose(); } as.mats.clear(); as.models.clear(); }
  }
  private async paint(as: Assets, model: string, size: number): Promise<HTMLCanvasElement | null> {
    await as.needModels([model]); const m = as.models.get(model); if (!m) return null; const g = new THREE.Group(), lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity), mats = [];
    for (const s of m.surfaces) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2)); b.setIndex(s.idx); b.computeBoundingBox(); lo.min(b.boundingBox!.min); hi.max(b.boundingBox!.max); const mat = as.mat('*' + see(s.shader), true); mats.push([mat, as.info.get('*' + see(s.shader))] as const); g.add(new THREE.Mesh(b, mat)); }
    if (!g.children.length) return null; for (let i = 0; i < 200 && mats.some(([x, t]) => t?.path && !x.map); i++) await new Promise(r => setTimeout(r, 10));
    return this.photo(g, lo, hi, size);
  }
  private photo(g: THREE.Group, lo: THREE.Vector3, hi: THREE.Vector3, size: number): HTMLCanvasElement {
    this.ren ||= (() => { const r = new THREE.WebGLRenderer({ alpha: true, antialias: true }); return r; })(); this.ren.setSize(size, size, false); const c = lo.clone().add(hi).multiplyScalar(0.5), r = Math.max(1, hi.distanceTo(lo) / 2), cam = this.cam; cam.position.copy(c).add(new THREE.Vector3(1.1, -1.5, 0.8).normalize().multiplyScalar(r * 3)); cam.lookAt(c); cam.updateMatrixWorld(); const inv = cam.matrixWorldInverse; let x = 0, y = 0;
    for (const a of [lo.x, hi.x]) for (const b of [lo.y, hi.y]) for (const d of [lo.z, hi.z]) { const v = new THREE.Vector3(a, b, d).applyMatrix4(inv); x = Math.max(x, Math.abs(v.x)); y = Math.max(y, Math.abs(v.y)); } const k = Math.max(x, y) * 1.04; cam.left = cam.bottom = -k; cam.right = cam.top = k; cam.near = 0.1; cam.far = r * 6; cam.updateProjectionMatrix();
    this.scene.add(g); this.ren.render(this.scene, cam); this.scene.remove(g); const out = document.createElement('canvas'); out.width = out.height = size; out.getContext('2d')!.drawImage(this.ren.domElement, 0, 0); g.traverse(o => (o as THREE.Mesh).geometry?.dispose()); return out;
  }
  /** A .glb as it will stand in the map, with an arrow where its front is. */
  async glb(f: Glb, front: string, to: HTMLCanvasElement) {
    const turn = (x: number, y: number, z: number): V3 => front === '+z' ? [z, x, y] : front === '-z' ? [-z, -x, y] : front === '+x' ? [x, -z, y] : [-x, z, y], all = (l: number[]) => { const r = new Float32Array(l.length); for (let i = 0; i < l.length; i += 3) r.set(turn(l[i], l[i + 1], l[i + 2]), i); return r; };
    const g = new THREE.Group(), box = new THREE.Box3(), tex = await Promise.all(f.images.map(async i => { try { const t = new THREE.Texture(await createImageBitmap(new Blob([i.data as BlobPart], { type: i.mime }))); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; } catch { return null; } }));
    for (const p of f.parts) { const m = f.mats[p.mat], b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(all(p.pos), 3)); if (p.uv.length) b.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2)); b.setIndex(p.idx); if (p.nrm) b.setAttribute('normal', new THREE.BufferAttribute(all(p.nrm), 3)); else b.computeVertexNormals(); b.computeBoundingBox(); box.union(b.boundingBox!); g.add(new THREE.Mesh(b, new THREE.MeshLambertMaterial({ map: tex[m.image] || null, color: new THREE.Color().setRGB(m.color[0], m.color[1], m.color[2], THREE.SRGBColorSpace), side: THREE.DoubleSide, transparent: m.alpha === 'blend', opacity: m.color[3], alphaTest: m.alpha === 'mask' ? 0.5 : 0 }))); }
    if (!g.children.length) return; const l = box.getSize(new THREE.Vector3()).length() || 1, a = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(box.max.x, (box.min.y + box.max.y) / 2, box.min.z), l * 0.36, '#ff7a4c', l * 0.14, l * 0.1); g.add(a); box.max.x += l * 0.36;
    const c = this.photo(g, box.min, box.max, to.width); g.traverse(o => { const m = o as THREE.Mesh; (m.material as THREE.Material | undefined)?.dispose?.(); }); for (const t of tex) t?.dispose(); const x = to.getContext('2d')!; x.clearRect(0, 0, to.width, to.height); x.drawImage(c, 0, 0);
  }
}
export { ALL, aboutOf, chapterOf, kindOf, nice, sortOf } from '../core/chapters.ts';
/** Pictures for what has no shape, in a box of 32. */
const SIGNS: [RegExp, string][] = [[/^light$/, 'M16 4A8 8 0 0 0 11 18V22H21V18A8 8 0 0 0 16 4ZM12 25H20M14 28H18'], [/^info_player_/, 'M12 28V4L25 9 12 14M7 28H17'], [/^ai_/, 'M16 4A4 4 0 1 0 16 12 4 4 0 1 0 16 4ZM10 28V18A4 4 0 0 1 14 14H18A4 4 0 0 1 22 18V28'], [/^sound_/, 'M6 12H11L18 6V26L11 20H6ZM22 11A7 7 0 0 1 22 21M25 8A11 11 0 0 1 25 24'], [/^trigger_/, 'M5 10V5H10M14 5H18M22 5H27V10M27 14V18M27 22V27H22M18 27H14M10 27H5V22M5 18V14M17 9 12 17H20L15 24'], [/^info_/, 'M16 5V12M16 20V27M5 16H12M20 16H27M16 13A3 3 0 1 0 16 19 3 3 0 1 0 16 13Z'], [/./, 'M6 11 16 6 26 11V22L16 27 6 22ZM6 11 16 16 26 11M16 16V27']];
export const signOf = (cls: string) => SIGNS.find(x => x[0].test(cls))![1];
