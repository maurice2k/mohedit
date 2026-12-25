/**
 * Own models: a .glb becomes the .tik, .skd and .skc the game reads, with its pictures and a shader script, under a new
 * name. The game's files stay as they are. Everything is kept in the editor's data folder; in the list of the game's files
 * the models form a pak of their own, MODELS, so the editor, the compilers and the game all read the same files.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'; import { dirname, join } from 'node:path';
import type { Assets } from './assets.ts'; import { readEntry, type Pak } from './paks.ts'; import { writeZip } from './zip.ts'; import { encodeJpeg } from './jpeg.ts'; import { decodePng, encodePng, encodeTga, isPng, resize, type Pic } from './png.ts'; import { plainJpeg } from './mohmap.ts';
import { decodeTga } from '../src/core/image.ts'; import { isGlb, readGlb, writeGlb, type Glb, type GlbImage, type GlbMat } from '../src/core/glb.ts'; import { CELLS, MOST, blocksOf, remodel, toParts, type Front, type How, type Made, type Skin } from '../src/core/remodel.ts'; import { SCALE, pieces, tikOf, writeSkc, writeSkd, type SkdSurface } from '../src/core/skd.ts';
import type { V3 } from '../src/core/vec.ts';
export const MODELS = 'mohedit_models', FRONTS: Front[] = ['+z', '-z', '+x', '-x'];
export interface Report { name: string; class: string; model: string; size: [number, number, number]; triangles: number; before: number; /** Largest distance from the original shape, in units. */ off: number; surfaces: number; points: number; pictures: { path: string; w: number; h: number }[]; blocks: { min: V3; max: V3 }[]; /** The game cannot use it. */ wrong: string[]; hints: string[]; how: How }
interface Built { report: Report; files: { name: string; data: Uint8Array }[] }
const LARGEST = 2048, pow = (v: number) => Math.min(LARGEST, 2 ** Math.max(3, Math.round(Math.log2(Math.max(1, v))))), sizeOfJpeg = (b: Buffer): [number, number] | null => { for (let o = 2; o + 9 < b.length && b[o] === 0xff;) { if (b[o + 1] >= 0xc0 && b[o + 1] <= 0xc2) return [b.readUInt16BE(o + 7), b.readUInt16BE(o + 5)]; o += 2 + b.readUInt16BE(o + 2); } return null; };
/** What the game shows on one surface: the picture of the material in its colour, or the chart of plain colours. */
function paint(s: Skin, images: GlbImage[], wrong: string[]): { end: string; data: Uint8Array; w: number; h: number } | null {
  let p: Pic;
  if (s.image < 0) { const n = CELLS * 8; p = { w: n, h: n, data: new Uint8Array(n * n * 4) }; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = s.chart[Math.min(s.chart.length - 1, (y >> 3) * CELLS + (x >> 3))]; for (let q = 0; q < 4; q++) p.data[(y * n + x) * 4 + q] = Math.round(c[q] * 255); } }
  else {
    const i = images[s.image], b = Buffer.from(i?.data || []); if (!b.length) { wrong.push(`The picture "${i?.name || s.image}" is missing in the file.`); return null; }
    if (isPng(b)) p = decodePng(b); else { const z = b[0] === 0xff && b[1] === 0xd8 ? sizeOfJpeg(b) : null; if (z && plainJpeg(b) && z.every(v => v >= 8 && v <= LARGEST && (v & v - 1) === 0) && s.tint.every(v => v > 0.99)) return { end: '.jpg', data: b, w: z[0], h: z[1] }; wrong.push(`The picture "${i.name}" is ${z ? 'a JPEG' : 'no PNG'}. Export the model with PNG pictures, or load it in the editor's own window, which can read it.`); return null; }
    p = resize(p, pow(p.w), pow(p.h)); if (s.tint.some(v => v < 0.99)) { p = { ...p, data: p.data.slice() }; for (let k = 0; k < p.data.length; k++) p.data[k] = Math.round(p.data[k] * s.tint[k & 3]); }
  }
  if (s.alpha === 'opaque') { p = { ...p, data: p.data.slice() }; for (let k = 3; k < p.data.length; k += 4) p.data[k] = 255; }
  // sharp borders between the colours of a chart would blur in a JPEG
  return s.alpha === 'opaque' && s.image >= 0 ? { end: '.jpg', data: encodeJpeg(p), w: p.w, h: p.h } : { end: '.tga', data: encodeTga(p), w: p.w, h: p.h };
}
export async function build(name: string, g: Glb, how: How): Promise<Built> {
  const m: Made = await remodel(g, how), wrong: string[] = [], hints = [...m.notes], files: Built['files'] = [], pictures: Report['pictures'] = [], shaders: string[] = [], l: SkdSurface[] = [], size = [0, 1, 2].map(q => Math.round((m.max[q] - m.min[q]) * 10) / 10) as Report['size'];
  m.skins.forEach((s, i) => { const id = `${name}_${i + 1}`, p = paint(s, g.images, wrong), path = `textures/models/mohedit/${id}`; if (p) { files.push({ name: path + p.end, data: p.data }); pictures.push({ path, w: p.w, h: p.h }); } const file = path + (p?.end || '.tga'); shaders.push(`${id}\n{\n\tqer_editorimage ${file}\n${s.two ? '\tcull none\n' : ''}${s.alpha === 'opaque' ? '' : '\tsurfaceparm trans\n'}\t{\n\t\tmap ${file}\n${s.alpha === 'mask' ? '\t\talphaFunc GE128\n\t\tdepthWrite\n' : s.alpha === 'blend' ? '\t\tblendFunc blend\n' : ''}\t\trgbGen static\n\t}\n}\n`); l.push(...pieces({ name: id, shader: id, pos: s.pos.map(v => v / SCALE), nrm: s.nrm, uv: s.uv, idx: s.idx })); });
  const points = l.reduce((n, s) => n + s.pos.length / 3, 0), top = Math.max(...size), min = m.min.map(v => v / SCALE) as V3, max = m.max.map(v => v / SCALE) as V3;
  if (top > 4096) wrong.push(`It is ${Math.round(top)} units large. Give a smaller "scale", or its height.`); else if (top > 1024) hints.push(`It is ${Math.round(top)} units large, ${Math.round(top / 52.5)} metres. If that is wrong, set the scale or its height.`); if (top < 2) wrong.push(`It is only ${size.join(' x ')} units large. Give a larger "scale", or its height.`);
  if (m.after > MOST) hints.push(`${m.after} triangles are more than any model of the game has (6150). Use it sparingly.`); if (l.length > 24) hints.push(`It has ${l.length} surfaces, the game's own models at most 24. Fewer pictures and materials help.`);
  let volume = 0; for (const s of m.skins) for (let t = 0; t < s.idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map(k => s.pos.slice(s.idx[t + k] * 3, s.idx[t + k] * 3 + 3)); volume += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } if (volume > size[0] * size[1] * size[2] * 0.3 && m.skins.some(s => !s.two)) hints.push('Its surfaces seem to face inwards, so it may look hollow. Turn the normals around.');
  const dir = `models/static/${name}/${name}`; files.push({ name: `models/static/${name}.tik`, data: Buffer.from(tikOf(name, l, m.min, m.max, 'Made with mohedit.'), 'latin1') }, { name: dir + '.skd', data: writeSkd(name, l) }, { name: dir + '.skc', data: writeSkc(min, max) }, { name: `scripts/mohedit_${name}.shader`, data: Buffer.from(shaders.join('\n'), 'latin1') });
  return { files, report: { name, class: 'static_' + name, model: `static/${name}.tik`, size, triangles: m.after, before: m.before, off: Math.round(m.off * 100) / 100, surfaces: l.length, points, pictures, blocks: blocksOf(m.skins, m.min, m.max), wrong, hints, how } };
}
export class Models {
  private mine: Pak = { name: MODELS, path: '', fd: -1, stock: false, files: new Map() }; private as: Assets; private dir: string; private pak: string; private all = new Map<string, Report>();
  constructor(as: Assets, dir: string, pak: string) { this.as = as; this.dir = dir; this.pak = pak; as.game.paks.push(this.mine); if (existsSync(dir)) for (const f of readdirSync(dir)) { if (f.endsWith('.tmp')) rmSync(join(dir, f), { recursive: true, force: true }); else try { this.all.set(f, JSON.parse(readFileSync(join(dir, f, 'model.json'), 'utf8')).report); } catch { console.warn(`${join(dir, f)} is no complete model.`); } } if (this.all.size) this.list(); }
  get count() { return this.all.size; } get reports() { return [...this.all.values()].sort((a, b) => a.name < b.name ? -1 : 1); }
  private list() { this.mine.files.clear(); for (const n of this.all.keys()) for (const f of JSON.parse(readFileSync(join(this.dir, n, 'model.json'), 'utf8')).files as { name: string; size: number }[]) this.mine.files.set(f.name.toLowerCase(), { pak: this.mine, file: join(this.dir, n, 'game', ...f.name.split('/')), name: f.name, method: 0, csize: f.size, size: f.size, at: 0 }); this.as.changed(this.mine); }
  /** Why a name cannot be used. */
  why(n: string): string { return !/^[a-z][a-z0-9_]{1,30}$/.test(n) ? 'The name needs 2 to 31 small letters, digits and _, beginning with a letter.' : !this.all.has(n) && this.as.game.find(`models/static/${n}.tik`) ? `The game already has a model named ${n}. Choose another name.` : ''; }
  /** Without `keep` it only says what would come out. */
  async take(name: string, b: Uint8Array, how: How, keep: boolean, over = false): Promise<Report> {
    const bad = this.why(name); if (bad) throw new Error(bad); if (keep && this.all.has(name) && !over) throw new Error(`There already is a model of yours named ${name}. Choose another name, or say that it should be replaced.`); const r = await build(name, readGlb(b), how); if (!keep || r.report.wrong.length) return r.report;
    const to = join(this.dir, name), tmp = to + '.tmp'; rmSync(tmp, { recursive: true, force: true }); for (const f of r.files) { const p = join(tmp, 'game', ...f.name.split('/')); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.data); } writeFileSync(join(tmp, 'source.glb'), b); writeFileSync(join(tmp, 'model.json'), JSON.stringify({ report: r.report, files: r.files.map(f => ({ name: f.name, size: f.data.length })) }, null, 1));
    rmSync(to, { recursive: true, force: true }); renameSync(tmp, to); this.all.set(name, r.report); this.list(); this.publish(); return r.report;
  }
  source(name: string): Buffer | null { return this.all.has(name) ? readFileSync(join(this.dir, name, 'source.glb')) : null; }
  /** All files of the models a map uses. */
  filesOf(models: Iterable<string>): { name: string; data: Buffer }[] { const out: { name: string; data: Buffer }[] = [], seen = new Set<string>(); for (const m of models) { const n = /(?:^|\/)static\/([a-z0-9_]+)\.tik$/i.exec(m)?.[1].toLowerCase(); if (!n || seen.has(n) || !this.all.has(n)) continue; seen.add(n); const at = join(this.dir, n) + '/'; for (const e of this.mine.files.values()) if (join(e.file!).replace(/\\/g, '/').startsWith(at.replace(/\\/g, '/'))) out.push({ name: e.name, data: readEntry(e) }); } return out; }
  remove(name: string) { if (!this.all.has(name)) return; rmSync(join(this.dir, name), { recursive: true, force: true }); this.all.delete(name); this.list(); this.publish(); }
  pk3(): Buffer { return writeZip([...this.mine.files.values()].map(e => ({ name: e.name, data: readEntry(e) })), 1); }
  publish() { if (!this.all.size) { rmSync(this.pak, { force: true }); return; } mkdirSync(dirname(this.pak), { recursive: true }); writeFileSync(this.pak + '.tmp', this.pk3()); try { renameSync(this.pak + '.tmp', this.pak); } catch { rmSync(this.pak + '.tmp', { force: true }); throw new Error('The model is kept, but the game is using the old file. Close the game and load the model again.'); } }
  /** Any model of the game as a .glb with its pictures. */
  export(model: string, pak = ''): { data: Uint8Array; size: number[]; triangles: number; pictures: number } | null {
    const m = this.as.model(model, pak); if (!m) return null; const images: GlbImage[] = [], at = new Map<string, number>(), mats: GlbMat[] = m.surfaces.map(s => { const t = this.as.tex(s.shader, pak, true); let image = -1; if (t.path) { image = at.get(t.path) ?? -1; if (image < 0) { const e = this.as.image(t.path, pak)!, b = readEntry(e), jpg = /\.jpe?g$/i.test(e.name); let data: Uint8Array = b; if (!jpg) { const p = decodeTga(b); if (!t.mask && t.blend !== 'blend') for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255; data = encodePng(p); } image = images.push({ name: t.path.replace(/\.\w+$/, ''), mime: jpg ? 'image/jpeg' : 'image/png', data }) - 1; at.set(t.path, image); } } return { name: s.shader, color: image < 0 ? [0.6, 0.6, 0.6, 1] : [1, 1, 1, 1], image, alpha: t.mask ? 'mask' : t.blend ? 'blend' : 'opaque', two: t.two }; });
    const size = [0, 1, 2].map(q => Math.round((m.max[q] - m.min[q]) * m.scale * 10) / 10), triangles = m.surfaces.reduce((n, s) => n + s.idx.length / 3, 0), tags = this.as.tags(model, pak).map(t => ({ name: t.name, at: t.p.map((v: number) => Math.round(v * m.scale * 100) / 100) }));
    return { data: writeGlb({ name: model.replace(/^.*\//, '').replace(/\.tik.*$/i, ''), parts: toParts(m), mats, images, extras: { model, size_in_units: size, units_per_metre: 52.49, ...(tags.length ? { tags } : {}) } }), size, triangles, pictures: images.length };
  }
}
export { isGlb };
