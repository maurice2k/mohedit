/** Textures and models for the 3D view, fetched when first needed. */
import * as THREE from 'three';
import { post, getBytes, getJson, q, type TexInfo, type EntClass } from './api.ts';
import { decodeTga } from '../core/image.ts';
import { isTool } from '../core/map.ts';
import type { ModelMesh } from '../core/model.ts';
export const image = async (path: string, pak: string) => { const b = await getBytes('image?' + q({ path, pak })); if (/\.tga$/i.test(path)) return decodeTga(b); const m = await createImageBitmap(new Blob([b as BlobPart])), c = new OffscreenCanvas(m.width, m.height), x = c.getContext('2d')!; x.drawImage(m, 0, 0); return { w: m.width, h: m.height, data: new Uint8Array(x.getImageData(0, 0, m.width, m.height).data.buffer) }; };
export const mean = (d: Uint8Array): [number, number, number] => { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 28) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } n = n * 255 || 1; return [r / n, g / n, b / n]; };
export const helper = (t: string) => isTool(t) || /^sky\//i.test(t);
export const see = (t: string) => t.toLowerCase();
export class Assets {
  info = new Map<string, TexInfo>(); mats = new Map<string, THREE.MeshLambertMaterial>(); models = new Map<string, ModelMesh | null>(); classes = new Map<string, EntClass>(); pak = ''; /** The room of the open map. The server finds the objects of its own by it. */ key = ''; redraw = () => {}; /** The average colour of every picture shown, 0 to 1. */ average = new Map<string, [number, number, number]>(); private asked = new Set<string>(); private queue: (() => Promise<void>)[] = []; private active = 0;
  private had = '';
  /** For another map: another package, or other objects of its own. */
  clear(pak: string) { if (pak === this.pak && this.key === this.had) return; this.pak = pak; this.had = this.key; this.info.clear(); this.models.clear(); for (const m of this.mats.values()) { m.map?.dispose(); m.dispose(); } this.mats.clear(); }
  /** Fetches everything again, because the pictures have changed. */
  async again() { const t = [...this.info.keys()], m = [...this.models.keys()], pak = this.pak; this.pak = '\0'; this.clear(pak); this.asked.clear(); await this.need(t.filter(x => x[0] !== '*')); await this.need(t.filter(x => x[0] === '*').map(x => x.slice(1)), true); await this.needModels(m); }
  /** Fetches some models again with their pictures, because they were changed. What is still drawn with the old ones has to be made anew. */
  async renew(models: string[]) { const bare = (m: string) => m.toLowerCase().replace(/\?.*/, '').replace(/^models\//, ''), l = new Set(models.map(bare)), again = [...this.models.keys()].filter(k => l.has(bare(k))); for (const k of again) { for (const s of this.models.get(k)?.surfaces || []) { const x = '*' + see(s.shader); this.info.delete(x); for (const id of [x, x + '|2']) { this.mats.get(id)?.map?.dispose(); this.mats.get(id)?.dispose(); this.mats.delete(id); } } this.models.delete(k); } await this.needModels(again); }
  async loadClasses() { for (const c of await getJson<EntClass[]>('classes?' + q({ key: this.key, pak: this.pak }))) this.classes.set(c.name, c); }
  async need(names: Iterable<string>, full = false) { const n = [...new Set([...names].map(see))].filter(x => !this.info.has((full ? '*' : '') + x)); if (!n.length) return; const r: Record<string, TexInfo> = await (await post('tex', JSON.stringify({ names: n, pak: this.pak, full, key: this.key }))).json(); for (const k in r) this.info.set((full ? '*' : '') + k, r[k]); }
  async needModels(names: Iterable<string>) { const n = [...new Set(names)].filter(x => !this.models.has(x)); await Promise.all(n.map(async m => { this.models.set(m, null); const r = await getJson<ModelMesh | null>('model?' + q({ name: m, pak: this.pak, key: this.key })).catch(() => null); this.models.set(m, r); if (r) await this.need(r.surfaces.map(s => s.shader), true); })); }
  helper(t: string) { return helper(t) || !!this.info.get(see(t))?.parms.includes('sky'); }
  /** Surfaces of models that are drawn elsewhere, like halos, or not at all. */
  apart(shader: string) { const i = this.info.get('*' + see(shader)); return !!i?.turn || !!i?.none; }
  size(t: string): [number, number] { const i = this.info.get(see(t)); return i ? [i.w, i.h] : [64, 64]; }
  get loading() { return this.active + this.queue.length > 0; }
  private run() { while (this.active < 8 && this.queue.length) { this.active++; this.queue.shift()!().catch(() => {}).finally(() => { this.active--; this.redraw(); this.run(); }); } }
  /** `key` starts with * for model shaders. */
  mat(key: string, two = false): THREE.MeshLambertMaterial {
    const id = key + (two ? '|2' : ''); let m = this.mats.get(id); if (m) return m; const t = this.info.get(key), h = this.helper(key), glass = t?.blend === 'blend' || t?.blend === 'add' || t?.blend === 'filter';
    m = new THREE.MeshLambertMaterial({ color: '#8d8a80', side: two || t?.two ? THREE.DoubleSide : THREE.FrontSide, transparent: h || glass, opacity: h ? 0.35 : 1, alphaTest: t?.mask ? 0.5 : 0, depthWrite: !(h || glass), blending: t?.blend === 'add' ? THREE.AdditiveBlending : t?.blend === 'filter' ? THREE.MultiplyBlending : THREE.NormalBlending }); this.mats.set(id, m); const mat = m; if (t?.none) m.visible = false;
    if (key === 'common/caulk') m.color.set('#57544b'); else if (t?.path) { const p = t.path; this.queue.push(async () => { const i = await image(p, t.pak); this.average.set(key, mean(i.data)); const x = new THREE.DataTexture(i.data, i.w, i.h, THREE.RGBAFormat); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.magFilter = THREE.LinearFilter; x.minFilter = THREE.LinearMipmapLinearFilter; x.generateMipmaps = true; x.anisotropy = 8; x.needsUpdate = true; mat.map = x; if (t.tint) mat.color.setRGB(t.tint[0], t.tint[1], t.tint[2], THREE.SRGBColorSpace); else mat.color.set('#ffffff'); mat.needsUpdate = true; }); this.run(); }
    return m;
  }
  /** Small picture of what a model wears, whole and not stretched. The name is a shader of a model or a texture of the list. Gives the size of the real picture. */
  async skin(t: string, c: HTMLCanvasElement, still = () => true): Promise<[number, number] | null> {
    await Promise.all([this.need([t], true), this.need([t])]); const a = this.info.get('*' + see(t)), b = this.info.get(see(t)), i = (/^(?!models\/|textures\/).+\//i.test(t) ? [b, a] : [a, b]).find(x => x?.path); if (!i?.path) return null;
    const m = await image(i.path, i.pak); if (!still()) return null; const s = new OffscreenCanvas(m.w, m.h), x = c.getContext('2d')!, k = Math.min(c.width / m.w, c.height / m.h), w = m.w * k, h = m.h * k; s.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(m.data.buffer), m.w, m.h), 0, 0); x.clearRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(s, (c.width - w) / 2, (c.height - h) / 2, w, h); return [m.w, m.h];
  }
  /** Small picture for the texture list. */
  thumb(t: string, c: HTMLCanvasElement) { if (this.asked.has(t + c.dataset.n)) return; void (async () => { await this.need([t]); const i = this.info.get(see(t)); if (!i?.path) return; const m = await image(i.path, i.pak), s = new OffscreenCanvas(m.w, m.h); s.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(m.data.buffer), m.w, m.h), 0, 0); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, c.width, c.height); })().catch(() => {}); }
}
