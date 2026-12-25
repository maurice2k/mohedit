/** Small pictures of models for the entity list, drawn once and kept. */
import * as THREE from 'three';
import { see, type Assets } from './assets.ts';
const SIZE = 144;
export class Thumbs {
  private as: Assets; private ren: THREE.WebGLRenderer | null = null; private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(); private done = new Map<string, HTMLCanvasElement | null>(); private chain: Promise<void> = Promise.resolve();
  constructor(as: Assets) { this.as = as; this.cam.up.set(0, 0, 1); const sun = new THREE.DirectionalLight('#fff', 2.2); sun.position.set(1, -2, 3); this.scene.add(new THREE.HemisphereLight('#ffffff', '#8d8a80', 2), sun); }
  /** Draws into a canvas as soon as it is in sight. The returned function cancels it. */
  show(model: string, to: HTMLCanvasElement): () => void {
    let off = false; const put = (c: HTMLCanvasElement | null | undefined) => { if (c && !off) { const x = to.getContext('2d')!; x.clearRect(0, 0, to.width, to.height); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, to.width, to.height); } }, key = this.as.pak + '|' + model, start = () => { if (this.done.has(key)) return put(this.done.get(key)); this.chain = this.chain.then(async () => { if (off) return; if (!this.done.has(key)) this.done.set(key, await this.draw(model).catch(() => null)); put(this.done.get(key)); }); };
    const w = new IntersectionObserver(l => { if (l.some(e => e.isIntersecting)) { w.disconnect(); start(); } }, { rootMargin: '200px' }); w.observe(to); return () => { off = true; w.disconnect(); };
  }
  private async draw(model: string): Promise<HTMLCanvasElement | null> {
    await this.as.needModels([model]); const m = this.as.models.get(model); if (!m) return null; const g = new THREE.Group(), lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity), mats = [];
    for (const s of m.surfaces) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2)); b.setIndex(s.idx); b.computeBoundingBox(); lo.min(b.boundingBox!.min); hi.max(b.boundingBox!.max); const mat = this.as.mat('*' + see(s.shader), true); mats.push([mat, this.as.info.get('*' + see(s.shader))] as const); g.add(new THREE.Mesh(b, mat)); }
    if (!g.children.length) return null; for (let i = 0; i < 40 && mats.some(([x, t]) => t?.path && !x.map); i++) await new Promise(r => setTimeout(r, 50));
    this.ren ||= (() => { const r = new THREE.WebGLRenderer({ alpha: true, antialias: true }); r.setSize(SIZE, SIZE, false); return r; })(); const c = lo.clone().add(hi).multiplyScalar(0.5), r = Math.max(1, hi.distanceTo(lo) / 2), cam = this.cam; cam.position.copy(c).add(new THREE.Vector3(1.1, -1.5, 0.8).normalize().multiplyScalar(r * 3)); cam.lookAt(c); cam.updateMatrixWorld(); const inv = cam.matrixWorldInverse; let x = 0, y = 0;
    for (const a of [lo.x, hi.x]) for (const b of [lo.y, hi.y]) for (const d of [lo.z, hi.z]) { const v = new THREE.Vector3(a, b, d).applyMatrix4(inv); x = Math.max(x, Math.abs(v.x)); y = Math.max(y, Math.abs(v.y)); } const k = Math.max(x, y) * 1.04; cam.left = cam.bottom = -k; cam.right = cam.top = k; cam.near = 0.1; cam.far = r * 6; cam.updateProjectionMatrix();
    this.scene.add(g); this.ren.render(this.scene, cam); this.scene.remove(g); const out = document.createElement('canvas'); out.width = out.height = SIZE; out.getContext('2d')!.drawImage(this.ren.domElement, 0, 0); for (const q of g.children) (q as THREE.Mesh).geometry.dispose(); return out;
  }
}
export { ALL, chapterOf, nice } from '../core/chapters.ts';
