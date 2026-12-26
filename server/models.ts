/**
 * Own objects: a .glb, blocks of a map or another model become the .tik, .skd and .skc the game reads, with a shader script,
 * under a new name. The game's files stay as they are. Everything is kept in the editor's data folder: objects for all maps in
 * <name>/, those of one map in ~maps/<map>/<name>/, and what was removed or replaced in ~trash/. In the list of the game's files the
 * first form a pak of their own, MODELS, and those of each map a layer that only this map sees, so the editor, the compilers
 * and the game all read the same files.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, cpSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { createHash, randomUUID } from 'node:crypto';
import type { Assets } from './assets.ts'; import { inScope, readEntry, scope, type Pak } from './paks.ts'; import { writeZip } from './zip.ts'; import { encodeJpeg } from './jpeg.ts'; import { decodePng, encodePng, encodeTga, isPng, resize, type Pic } from './png.ts'; import { plainJpeg } from './mohmap.ts';
import { decodeTga } from '../src/core/image.ts'; import { isGlb, readGlb, writeGlb, type Glb, type GlbImage, type GlbMat } from '../src/core/glb.ts'; import { CELLS, MOST, blocksOf, remodel, toParts, type Front, type How, type Made, type Skin } from '../src/core/remodel.ts'; import { POINTS, SCALE, SURFACES, pieces, tikOf, writeSkc, writeSkd, type SkdSurface } from '../src/core/skd.ts';
import type { V3 } from '../src/core/vec.ts'; import { blockMesh } from '../src/core/blockmesh.ts'; import { looksOf } from '../src/core/model.ts'; import { clean } from '../src/core/shader.ts'; import { latin1, parseMap, toLatin1, writeMap, type Obj } from '../src/core/map.ts'; import { brushesOf } from '../src/core/building.ts'; import { boxFaces, planeOf, solidOf } from '../src/core/geom.ts'; import { detailed } from '../src/core/build-tools.ts'; import type { Origin, Own, Stop } from '../src/core/objects.ts';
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
  let m: Made = await remodel(g, how); const count = () => m.skins.reduce((n, s) => n + pieces({ name: '', shader: '', ...s }).length, 0), first = count();
  /* Too many for the game: fewer triangles until it fits. */ for (let i = 0, n = first; n > SURFACES && i < 6 && m.skins.length <= SURFACES; i++) { m = await remodel(g, { ...how, triangles: Math.max(100, Math.floor(m.after * SURFACES / n * 0.97)) }); n = count(); } if (first > SURFACES && count() <= SURFACES) m.notes.push(`The game takes at most ${SURFACES} surfaces of ${POINTS} points, so it was simplified further, to ${m.after} triangles.`);
  const wrong: string[] = [], hints = [...m.notes], files: Built['files'] = [], pictures: Report['pictures'] = [], shaders: string[] = [], l: SkdSurface[] = [], size = [0, 1, 2].map(q => Math.round((m.max[q] - m.min[q]) * 10) / 10) as Report['size'];
  m.skins.forEach((s, i) => { const id = `${name}_${i + 1}`, p = paint(s, g.images, wrong), path = `textures/models/mohedit/${id}`; if (p) { files.push({ name: path + p.end, data: p.data }); pictures.push({ path, w: p.w, h: p.h }); } const file = path + (p?.end || '.tga'); shaders.push(`${id}\n{\n\tqer_editorimage ${file}\n\tnopicmip\n${s.two ? '\tcull none\n' : ''}${s.alpha === 'opaque' ? '' : '\tsurfaceparm trans\n'}\t{\n\t\tmap ${file}\n${s.alpha === 'mask' ? '\t\talphaFunc GE128\n\t\tdepthWrite\n' : s.alpha === 'blend' ? '\t\tblendFunc blend\n' : ''}\t\trgbGen static\n\t}\n}\n`); l.push(...pieces({ name: id, shader: id, pos: s.pos.map(v => v / SCALE), nrm: s.nrm, uv: s.uv, idx: s.idx })); });
  const points = l.reduce((n, s) => n + s.pos.length / 3, 0), top = Math.max(...size), min = m.min.map(v => v / SCALE) as V3, max = m.max.map(v => v / SCALE) as V3;
  if (top > 4096) wrong.push(`It is ${Math.round(top)} units large. Give a smaller "scale", or its height.`); else if (top > 1024) hints.push(`It is ${Math.round(top)} units large, ${Math.round(top / 52.5)} metres. If that is wrong, set the scale or its height.`); if (top < 2) wrong.push(`It is only ${size.join(' x ')} units large. Give a larger "scale", or its height.`);
  if (m.after > MOST) hints.push(`${m.after} triangles are more than any model of the game has (6150). Use it sparingly.`); if (l.length > SURFACES) wrong.push(`It has ${l.length} surfaces and the game crashes with more than ${SURFACES}. Use fewer pictures and materials.`);
  let volume = 0; for (const s of m.skins) for (let t = 0; t < s.idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map(k => s.pos.slice(s.idx[t + k] * 3, s.idx[t + k] * 3 + 3)); volume += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } if (volume > size[0] * size[1] * size[2] * 0.3 && m.skins.some(s => !s.two)) hints.push('Its surfaces seem to face inwards, so it may look hollow. Turn the normals around.');
  files.push(...mesh(name, l, m.min, m.max, shaders));
  return { files, report: { name, class: 'static_' + name, model: `static/${name}.tik`, size, triangles: m.after, before: m.before, off: Math.round(m.off * 100) / 100, surfaces: l.length, points, pictures, blocks: blocksOf(m.skins, m.min, m.max), wrong, hints, how } };
}
/** What the kinds of files have in common: the mesh, its one frame, the definition and the shaders. `min` and `max` in units. */
function mesh(name: string, l: SkdSurface[], min: V3, max: V3, shaders: string[]): Built['files'] {
  const dir = `models/static/${name}/${name}`; return [{ name: `models/static/${name}.tik`, data: Buffer.from(tikOf(name, l, min, max, 'Made with mohedit.'), 'latin1') }, { name: dir + '.skd', data: writeSkd(name, l) }, { name: dir + '.skc', data: writeSkc(min.map(v => v / SCALE) as V3, max.map(v => v / SCALE) as V3) }, { name: `scripts/mohedit_${name}.shader`, data: Buffer.from(shaders.join('\n'), 'latin1') }];
}
/** A shader for a model that shows a texture or picture of the game as it is, with its own light instead of a light map. It points at the game's own files. */
export function shaderLike(id: string, as: Assets, name: string, prefer: string, full = false): string {
  const t = as.tex(name, prefer, full), sh = as.shader(full ? name : 'textures/' + name, prefer)?.sh, file = t.path || (full ? name : 'textures/' + name) + '.tga', top: string[] = [], stage: string[] = []; let how = 'map';
  if (sh?.text) {
    /* The layer whose picture the editor shows. What it does with it stays: see-through parts, blending, movement. */ let d = 0, l: string[] = [], got = false; for (const raw of sh.text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/[{}]/g, '\n$&\n').split('\n')) {
      const s = raw.replace(/\/\/.*/, '').trim(); if (s === '{') { if (++d === 2) l = []; continue; } if (s === '}') { if (d-- === 2 && !got && l.some(x => { const w = x.split(/\s+/); return /^(clamp)?map[xy]?$/i.test(w[0]) && clean(w[1] || '') === sh.img || /^animmap/i.test(w[0]) && clean(w[2] || '') === sh.img; })) { got = true; for (const x of l) { if (/^nextbundle/i.test(x)) break; if (/^(clampmap[xy]?|animmap\w*)\s/i.test(x)) how = x; else if (/^tcmod\s/i.test(x) || (t.mask && /^alphafunc\s/i.test(x)) || (t.blend && /^(blendfunc|alphagen)\s/i.test(x)) || (t.blend === 'add' && /^rgbgen\s/i.test(x))) stage.push(x); } } continue; }
      if (d === 1 && /^(deformvertexes|sort|polygonoffset)\b/i.test(s)) top.push(s); else if (d === 2 && s) l.push(s);
    }
  }
  if (t.mask && !stage.some(x => /^alphafunc/i.test(x))) stage.push('alphaFunc GE128'); if (t.mask && !t.blend) stage.push('depthWrite'); if (t.blend && !stage.some(x => /^blendfunc/i.test(x))) stage.push('blendFunc ' + t.blend); const line = /^anim/i.test(how) ? how : `${how.split(/\s/)[0]} ${file}`;
  if (!stage.some(x => /^rgbgen/i.test(x))) stage.push(t.blend === 'add' || t.blend === 'filter' ? 'rgbGen identity' : 'rgbGen static');
  return `${id}\n{\n\tqer_editorimage ${file}\n\tnopicmip\n${t.two ? '\tcull none\n' : ''}${t.mask || t.blend ? '\tsurfaceparm trans\n' : ''}${top.map(s => `\t${s}\n`).join('')}\t{\n\t\t${line}\n${stage.map(s => `\t\t${s}\n`).join('')}\t}\n}\n`;
}
const round = (v: number) => Math.round(v * 10) / 10, sizeOf = (min: V3, max: V3) => [0, 1, 2].map(q => round(max[q] - min[q])) as Report['size'], corners = (l: SkdSurface[]) => l.reduce((n, s) => n + s.pos.length / 3, 0), sides = (l: SkdSurface[]) => l.reduce((n, s) => n + s.idx.length / 3, 0);
export const tooMany = (n: number, textures: number) => textures > SURFACES ? `These blocks have ${textures} different textures. The game takes at most ${SURFACES} in one object and crashes with more. Save it as two objects, or use fewer textures.` : `This would become ${n} surfaces of ${POINTS} points each. The game takes at most ${SURFACES} in one object and crashes with more. Save it as two objects, or leave out some blocks or curves.`;
/** Blocks, given as map text with the origin of the object at 0 0 0. */
function fromBlocks(name: string, text: string, as: Assets, prefer: string): Built & { skins: Skinned[] } {
  let objs: Obj[]; try { objs = parseMap(text).objs; } catch (e) { throw new Error(`These blocks cannot be read. ${(e as Error).message}`); } const m = blockMesh(objs, t => as.tex(t, prefer)), skins = m.skins.map((s, i) => ({ id: `mohedit_${name}_${i + 1}`, tex: s.tex })), l = m.skins.flatMap((s, i) => pieces({ name: `s${i + 1}`, shader: skins[i].id, pos: s.pos.map(v => v / SCALE), nrm: s.nrm, uv: s.uv, idx: s.idx }));
  if (l.length > SURFACES) throw new Error(tooMany(l.length, skins.length)); const size = sizeOf(m.min, m.max), top = Math.max(...size); if (top > 4096) throw new Error(`It is ${Math.round(top)} units large. An object can have at most 4096.`);
  const hints: string[] = [], n = sides(l); if (n > MOST) hints.push(`${n} triangles are more than any model of the game has (6150). Use it sparingly.`);
  return { files: mesh(name, l, m.min, m.max, skins.map(s => shaderLike(s.id, as, s.tex, prefer))), skins, report: { name, class: 'static_' + name, model: `static/${name}.tik`, size, triangles: n, before: n, off: 0, surfaces: l.length, points: corners(l), pictures: [], blocks: m.boxes.length ? m.boxes : blocksOf(m.skins, m.min, m.max, 12), wrong: [], hints, how: {} } };
}
/** `tex` is what the user knows the surface by. */
interface Skinned { id: string; tex: string }
/** One object as it is kept, in model.json. Those of before 0.4 have only the first two. */
interface Kept { report: Report; files: { name: string; size: number }[]; from?: Origin; of?: string; stop?: Stop; skins?: Skinned[]; /** Names it had before. Maps that still use them find it. */ was?: string[] }
interface Item extends Kept { from: Origin; stop: Stop; skins: Skinned[]; was: string[]; dir: string; /** The map it belongs to, or ''. */ key: string }
interface Extra { from: Origin; of?: string; stop: Stop; skins: Skinned[]; was?: string[]; source?: Uint8Array; blocks?: string }
const NAME = /^[a-z][a-z0-9_]{1,30}$/, TRASH = 100, folder = (key: string) => key.replace(':', '-'), nameOf = (model: string) => /^(?:models\/)?static\/([a-z0-9_]+)\.tik$/i.exec(looksOf(model)[0].replace(/\/+/g, '/'))?.[1].toLowerCase() || '';
/** What stops players: a map of clip brushes next to the model, as the game's own furniture has. The compilers put it wherever the model stands. */
const clipMap = (l: { min: V3; max: V3 }[]) => writeMap({ objs: [{ t: 'ent', id: 1, ord: 0, kv: [['classname', 'worldspawn']] }, ...l.map((b, i): Obj => ({ t: 'brush', id: i + 2, ord: i + 1, ent: 1, faces: boxFaces(b.min, b.max, 'common/clip').map(f => detailed(f, true)) }))], tail: '\n', eol: '\n' }, brushesOf);
const whole = (b: { min: V3; max: V3 }) => { const min = b.min.map(v => Math.floor(v + 0.02) + 0) as V3; return { min, max: b.max.map((v, q) => Math.max(Math.ceil(v - 0.02) + 0, min[q] + 1)) as V3 }; };
/** One shader of a script in the place of another. */
function swapShader(text: string, id: string, by: string): string { const at = new RegExp(`^${id}\\s*\\n?\\{`, 'm').exec(text); if (!at) return text + '\n' + by; let d = 0, e = at.index; for (; e < text.length; e++) { if (text[e] === '{') d++; else if (text[e] === '}' && !--d) break; } return text.slice(0, at.index) + by.trimEnd() + text.slice(e + 1); }
/** The files under another name: model, class, shaders and pictures made for it. Pictures of the game keep their names. `short` is the name of the files inside its folder. */
function renamed(b: Built, skins: Skinned[], from: string, to: string, short = to): Built & { skins: Skinned[] } {
  const ids = new Map(skins.map(s => [s.id, s.id.replace(new RegExp(`^(mohedit_)?${from}(?=_\\d+$)`), `$1${to}`)])), pics = new Map(b.files.filter(f => /^textures\//.test(f.name)).map(f => [f.name, f.name.replace(/^.*\//, short === to ? 'textures/models/mohedit/' : 'textures/mohedit/').replace(new RegExp(`/${from}(?=_\\d+\\.\\w+$)`), '/' + to)])), base = `models/static/${from}`, old = /^\s*skelmodel\s+(\S+)\.skd/m.exec(latin1(b.files.find(f => f.name.endsWith('.tik'))!.data))?.[1] || from;
  const files = b.files.map(f => {
    if (pics.has(f.name)) return { name: pics.get(f.name)!, data: f.data }; if (f.name === base + '.map') return { name: `models/static/${to}.map`, data: f.data }; const m = /\.(skd|skc)$/.exec(f.name); if (m) return { name: `models/static/${to}/${short}${m[0]}`, data: f.data };
    let t = latin1(f.data); if (f.name.endsWith('.tik')) return { name: `models/static/${to}.tik`, data: toLatin1(t.replace(/^(\s*path\s+)\S+/m, `$1models/static/${to}`).replace(new RegExp(`(\\s)${old}(?=\\.sk[cd])`, 'g'), `$1${short}`).replace(/^(\s*surface\s+\S+\s+shader\s+)(\S+)/gm, (_, a, s) => a + (ids.get(s) || s)).replace(/(QUAKED\s+)\S+/, `$1static_${to}`)) };
    if (f.name.endsWith('.shader')) { for (const [a, c] of ids) t = t.replace(new RegExp(`^${a}(?=\\s*\\n?\\{)`, 'm'), c); for (const [a, c] of pics) t = t.split(a).join(c); return { name: `scripts/mohedit_${to}.shader`, data: toLatin1(t) }; } return f;
  });
  return { files, skins: skins.map(s => ({ id: ids.get(s.id)!, tex: s.tex === s.id ? ids.get(s.id)! : s.tex })), report: { ...b.report, name: to, class: 'static_' + to, model: `static/${to}.tik`, pictures: b.report.pictures.map(p => ({ ...p, path: [...pics].find(([a]) => a.replace(/\.\w+$/, '') === p.path)?.[1].replace(/\.\w+$/, '') || p.path })) } };
}
export class Models {
  private mine: Pak = { name: MODELS, path: '', fd: -1, stock: false, files: new Map() }; private as: Assets; private dir: string; private out: string; private all = new Map<string, Map<string, Item>>([['', new Map()]]); /** The map whose objects the game gets. */ private shown = ''; private now = (prefer: string) => this.at(prefer)[0];
  /** Other maps, not `key`, that use a model with one of these names. */ usedBy: (names: string[], key: string) => string[] = () => []; /** The objects of this map have changed, or those of all maps if ''. */ changed: (key: string) => void = () => {};
  constructor(as: Assets, dir: string, pak: string) {
    this.as = as; this.dir = dir; this.out = pak; as.game.paks.push(this.mine); this.read('', dir); const maps = join(dir, '~maps'); if (existsSync(maps)) for (const f of readdirSync(maps)) if (/^[mw]-[\w~-]+$/.test(f)) this.read(f.replace('-', ':'), join(maps, f)); for (const k of this.all.keys()) if (this.all.get(k)!.size) this.list(k);
  }
  private read(key: string, dir: string) { const m = this.map(key); if (existsSync(dir)) for (const f of readdirSync(dir)) { if (f[0] === '~') continue; if (f.endsWith('.tmp')) rmSync(join(dir, f), { recursive: true, force: true }); else try { const k = JSON.parse(readFileSync(join(dir, f, 'model.json'), 'utf8')) as Kept; const i = this.item(k, key, join(dir, f)); m.set(f, i); /* Made before there were collision maps. */ if (!k.stop && i.report.blocks.length && !i.files.some(x => /\.map$/.test(x.name))) { const n = `models/static/${f}.map`, b = toLatin1(clipMap(i.report.blocks.map(whole))); writeFileSync(join(i.dir, 'game', ...n.split('/')), b); i.files.push({ name: n, size: b.length }); this.note(i); } } catch { console.warn(`${join(dir, f)} is no complete model.`); } } }
  private item(k: Kept, key: string, dir: string): Item { const n = k.report.name; return { ...k, from: k.from || 'file', stop: k.stop || 'shape', skins: k.skins || k.report.pictures.map(p => { const id = p.path.replace(/^.*\//, ''); return { id, tex: id }; }), was: (k.was || []).filter(x => x !== n), key, dir }; }
  private map(key: string) { let m = this.all.get(key); if (!m) this.all.set(key, m = new Map()); return m; }
  private at(prefer: string): [key: string, pak: string] { const [pak, key] = inScope(prefer); return [key && this.as.game.now(key), pak]; }
  private home(key: string) { return key ? join(this.dir, '~maps', folder(key)) : this.dir; }
  get count() { return this.all.get('')!.size; } get reports() { return [...this.all.get('')!.values()].map(i => i.report).sort((a, b) => a.name < b.name ? -1 : 1); }
  /** Does the game need the file with own objects for this map? */ any(prefer = '') { return this.seen(prefer).size > 0; }
  /** Every object a map may use, by name. Its own come before those for all maps, and what its package brings hides these. */
  private seen(prefer: string): Map<string, Item> { const [key, pak] = this.at(prefer); return new Map([...[...this.all.get('')!].filter(([n]) => !this.brought(n, pak)), ...(key ? this.all.get(key) || [] : [])]); }
  find(model: string, prefer = ''): Item | null { const n = nameOf(model); if (!n) return null; const l = this.seen(prefer), [, pak] = this.at(prefer); if (!l.has(n) && this.brought(n, pak)) return null; return l.get(n) || [...l.values()].find(i => i.was.includes(n)) || null; }
  private brought(n: string, pak: string) { return !!pak && !!this.as.game.paks.find(p => p.name === pak)?.files.has(`models/static/${n}.tik`); }
  report(model: string, prefer = '') { return this.find(model, prefer)?.report || null; }
  private own(i: Item): Own { return { name: i.report.name, class: i.report.class, model: i.report.model, from: i.from, ...(i.of ? { of: i.of } : {}), only: !!i.key, stop: i.stop, blocks: existsSync(join(i.dir, 'blocks.map')), size: i.report.size, triangles: i.report.triangles, surfaces: i.report.surfaces, textures: [...new Set(i.skins.map(s => s.tex))], solid: this.solid(i) }; }
  private solid(i: Item): { min: V3; max: V3 }[] { if (i.stop === 'none') return []; if (i.stop === 'shape') return i.report.blocks.map(whole); const m = this.as.model(i.report.model, scope('', i.key)); return m ? [whole({ min: m.min.map(v => v * m.scale) as V3, max: m.max.map(v => v * m.scale) as V3 })] : []; }
  owns(prefer = ''): Own[] { return [...this.seen(prefer).values()].map(i => this.own(i)).sort((a, b) => a.name < b.name ? -1 : 1); }

  /* ---- what the editor, the compilers and the game read ---- */
  private entries(i: Item, pak: Pak, to: Pak['files']) { for (const f of i.files) { const e = { pak, file: join(i.dir, 'game', ...f.name.split('/')), name: f.name, method: 0, csize: f.size, size: f.size, at: 0 }; to.set(f.name.toLowerCase(), e); const m = /^models\/static\/\w+\.(tik|map)$/.exec(f.name); if (m) for (const w of i.was) { const n = `models/static/${w}.${m[1]}`; if (!to.has(n)) to.set(n, { ...e, name: n }); } } }
  private list(key: string) {
    let p = this.mine; if (key) { const l = this.as.game.layers.get(key); p = l || { name: `${MODELS}|${key}`, path: '', fd: -1, stock: false, files: new Map() }; this.as.game.layers.set(key, p); } p.files.clear(); const m = this.map(key); for (const i of m.values()) for (const w of i.was) if (m.has(w)) i.was = i.was.filter(x => x !== w); for (const i of m.values()) this.entries(i, p, p.files);
    if (key && !m.size) { this.all.delete(key); this.as.game.layers.delete(key); this.as.gone(p); } else this.as.changed(p);
  }
  private tell(key: string) { this.list(key); if (!key || key === this.now(this.shown)) this.publish(); this.changed(key); }
  /** Why a name cannot be used. */
  why(n: string, prefer = ''): string {
    if (!NAME.test(n)) return 'The name needs 2 to 31 small letters, digits and _, beginning with a letter.'; if (this.seen(prefer).has(n)) return ''; const [, pak] = this.at(prefer), file = `models/static/${n}.tik`;
    if (this.as.game.paks.some(p => p !== this.mine && (!p.apart || p.name === pak) && p.files.has(file)) || this.as.classes().some(c => c.name.toLowerCase() === 'static_' + n && !c.own)) return `The game or this map already uses the name ${n}. Choose another.`; return '';
  }
  private free(n: string, prefer: string, over: boolean): Item | null { const bad = this.why(n, prefer), had = this.seen(prefer).get(n) || null; if (bad) throw new Error(bad); if (had && !over) throw new Error(`You already have an object called ${n}. Choose another name, or change the existing one everywhere.`); return had; }
  private need(name: string, prefer: string): Item { const i = this.seen(prefer).get(name) || this.find(`static/${name}.tik`, prefer); if (!i) throw Object.assign(new Error(`There is no object of yours called ${String(name).slice(0, 60)}.`), { code: 404 }); return i; }

  /* ---- keeping ---- */
  /** Writes an object. One that is there already goes to the trash, and `undo` brings it back. */
  private keep(key: string, name: string, b: Built, x: Extra): { item: Item; undo?: string } {
    const to = join(this.home(key), name), tmp = to + '.tmp', files = b.files.filter(f => f.name !== `models/static/${name}.map`), item = this.item({ report: b.report, files: [], from: x.from, ...(x.of ? { of: x.of } : {}), stop: x.stop, skins: x.skins, was: x.was || [] }, key, to); rmSync(tmp, { recursive: true, force: true });
    const min = b.files.find(f => f.name.endsWith('.skc')); if (x.stop !== 'none' && min) { const d = Buffer.from(min.data), box = whole({ min: [0, 1, 2].map(q => d.readFloatLE(48 + q * 4) * SCALE) as V3, max: [0, 1, 2].map(q => d.readFloatLE(60 + q * 4) * SCALE) as V3 }), l = x.stop === 'box' ? [box] : b.report.blocks.map(whole); if (l.length) files.push({ name: `models/static/${name}.map`, data: toLatin1(clipMap(l)) }); }
    for (const f of files) { const p = join(tmp, 'game', ...f.name.split('/')); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.data); } if (x.source) writeFileSync(join(tmp, 'source.glb'), x.source); if (x.blocks !== undefined) writeFileSync(join(tmp, 'blocks.map'), toLatin1(x.blocks)); item.files = files.map(f => ({ name: f.name, size: f.data.length })); this.note(item, tmp);
    const old = this.map(key).get(name), undo = old ? this.bin(old) : undefined; rmSync(to, { recursive: true, force: true }); renameSync(tmp, to); this.map(key).set(name, item); return { item, undo };
  }
  private note(i: Item, dir = i.dir) { const { key: _k, dir: _d, ...k } = i; writeFileSync(join(dir, 'model.json.tmp'), JSON.stringify(k, null, 1)); renameSync(join(dir, 'model.json.tmp'), join(dir, 'model.json')); }
  private built(i: Item): Built { return { report: i.report, files: i.files.map(f => ({ name: f.name, data: readFileSync(join(i.dir, 'game', ...f.name.split('/'))) })) }; }
  private extra(i: Item): Extra { const get = (f: string) => existsSync(join(i.dir, f)) ? readFileSync(join(i.dir, f)) : undefined, b = get('blocks.map'); return { from: i.from, of: i.of, stop: i.stop, skins: i.skins, was: i.was, source: get('source.glb'), blocks: b && latin1(b) }; }
  /** Takes an object out of the list but keeps its files, and says how to bring it back. */
  private bin(i: Item): string { const t = join(this.dir, '~trash'), id = `${Date.now()}-${randomUUID().slice(0, 8)}`, to = join(t, id); mkdirSync(to, { recursive: true }); writeFileSync(join(to, 'what.json'), JSON.stringify({ key: i.key, name: i.report.name })); renameSync(i.dir, join(to, 'object')); this.map(i.key).delete(i.report.name); for (const f of readdirSync(t).sort().slice(0, -TRASH)) rmSync(join(t, f), { recursive: true, force: true }); return id; }
  /** Undoes a removal or a change. What stands in its place goes to the trash itself. */
  restore(id: string): { undo?: string; name: string } {
    const at = join(this.dir, '~trash', id); if (!/^[\w-]+$/.test(id) || !existsSync(join(at, 'what.json'))) throw Object.assign(new Error('This object is no longer kept.'), { code: 404 }); const w = JSON.parse(readFileSync(join(at, 'what.json'), 'utf8')) as { key: string; name: string }, key = w.key && this.as.game.now(w.key), old = this.map(key).get(w.name), undo = old ? this.bin(old) : undefined, to = join(this.home(key), w.name);
    mkdirSync(dirname(to), { recursive: true }); renameSync(join(at, 'object'), to); rmSync(at, { recursive: true, force: true }); this.map(key).set(w.name, this.item(JSON.parse(readFileSync(join(to, 'model.json'), 'utf8')), key, to)); this.tell(key); return { undo, name: w.name };
  }
  private put(i: Item, key: string) { const to = join(this.home(key), i.report.name); mkdirSync(dirname(to), { recursive: true }); rmSync(to, { recursive: true, force: true }); renameSync(i.dir, to); this.map(i.key).delete(i.report.name); i.key = key; i.dir = to; this.map(key).set(i.report.name, i); }
  private give(i: Item, key: string) { if (this.map(key).has(i.report.name)) return; const to = join(this.home(key), i.report.name); mkdirSync(dirname(to), { recursive: true }); cpSync(i.dir, to, { recursive: true }); this.map(key).set(i.report.name, { ...i, key, dir: to }); this.list(key); this.changed(key); }
  /** Only for this map, or for all. Other maps that use it get their own copy first, so that they lose nothing. */
  private only(i: Item, key: string, only: boolean) {
    if (only === !!i.key) return; if (only && !key) throw new Error('Open the map first that this object is for.'); const from = i.key, n = i.report.name;
    if (only) for (const k of this.usedBy([n, ...i.was], key)) this.give(i, k); else if (this.all.get('')!.has(n)) throw new Error(`Another object for all your maps is already called ${n}. Give one of them another name first.`); this.put(i, only ? key : ''); for (const k of [from, i.key]) this.tell(k);
  }
  /** Without `keep` it only says what would come out. */
  async take(name: string, b: Uint8Array, how: How, keep: boolean, over = false, o: { prefer?: string; only?: boolean; stop?: Stop } = {}): Promise<Report & { undo?: string }> {
    const prefer = o.prefer || '', [key] = this.at(prefer); if (keep) this.free(name, prefer, over); else if (!NAME.test(name)) throw new Error(this.why(name, prefer)); const r = await build(name, readGlb(b), how); if (!keep || r.report.wrong.length) return r.report;
    const had = this.free(name, prefer, over), only = o.only ?? !!had?.key; if (only && !key) throw new Error('Open the map first that this object is for.'); if (had) this.only(had, key, only); const { undo } = this.keep(only ? key : '', name, r, { from: 'file', stop: o.stop || had?.stop || 'shape', skins: r.report.pictures.map(p => { const id = p.path.replace(/^.*\//, ''); return { id, tex: id }; }), was: had?.was, source: b }); this.tell(only ? key : ''); return { ...r.report, ...(undo ? { undo } : {}) };
  }
  save(name: string, text: string, prefer: string, o: { only: boolean; stop: Stop; over?: boolean }): Own & { undo?: string } {
    const [key] = this.at(prefer), had = this.free(name, prefer, !!o.over); if (o.only && !key) throw new Error('Open the map first that this object is for.'); const b = fromBlocks(name, text, this.as, prefer); if (had) this.only(had, key, o.only);
    const { item, undo } = this.keep(o.only ? key : '', name, b, { from: 'blocks', of: had?.of, stop: o.stop, skins: b.skins, was: had?.was, blocks: text }); this.tell(item.key); return { ...this.own(item), ...(undo ? { undo } : {}) };
  }
  blocks(name: string, prefer = ''): string | null { const i = this.seen(prefer).get(name) || this.find(`static/${name}.tik`, prefer), f = i && join(i.dir, 'blocks.map'); return f && existsSync(f) ? latin1(readFileSync(f)) : null; }
  set(name: string, prefer: string, o: { name?: string; only?: boolean; stop?: Stop; textures?: Record<string, string> }): Own & { undo?: string } {
    let i = this.need(name, prefer), undo: string | undefined; const [key] = this.at(prefer), n = o.name;
    if (n !== undefined && n !== i.report.name) { if (this.seen(prefer).has(n) || !i.key && this.all.get('')!.has(n)) throw new Error('Another object already has this name.'); const bad = this.why(n, prefer); if (bad) throw new Error(bad); }
    if (o.textures && Object.keys(o.textures).length) { const r = this.dress(i, o.textures, prefer); i = r.item; undo = r.undo; }
    if (o.stop && o.stop !== i.stop) i = this.redo(i, { ...this.extra(i), stop: o.stop }); if (o.only !== undefined) this.only(i, key, o.only);
    if (n !== undefined && n !== i.report.name) { const old = i.report.name, b = renamed(this.built(i), i.skins, old, n), k = i.key, x = this.extra(i), dir = i.dir; this.map(k).delete(old); i = this.keep(k, n, b, { ...x, skins: b.skins, was: [...new Set([...i.was, old])] }).item; rmSync(dir, { recursive: true, force: true }); undo = undefined; }
    this.tell(i.key); return { ...this.own(i), ...(undo ? { undo } : {}) };
  }
  /** The same object, written anew. Nothing goes to the trash. */
  private redo(i: Item, x: Extra): Item { const b = this.built(i); this.map(i.key).delete(i.report.name); return this.keep(i.key, i.report.name, b, x).item; }
  /** Other textures. An object from blocks is made anew, because the size of a texture counts on blocks; others only show another picture. */
  private dress(i: Item, change: Record<string, string>, prefer: string): { item: Item; undo?: string } {
    const x = this.extra(i), n = i.report.name, to = new Map(Object.entries(change).map(([a, b]) => [a.toLowerCase(), String(b).replace(/^textures\//i, '')])); for (const [a, b] of to) { if (!i.skins.some(s => s.tex.toLowerCase() === a)) throw new Error(`${n} has no texture "${a}".`); if (!/^[\w\/.+\-!@#$%&~^]{1,120}$/.test(b) || !this.as.tex(b, prefer).path) throw new Error(`There is no texture "${b.slice(0, 80)}".`); }
    if (x.blocks !== undefined) { const m = parseMap(x.blocks), t = (s: string) => to.get(s.toLowerCase()) || s, text = writeMap({ ...m, objs: m.objs.map(o => o.t === 'brush' && o.faces.some(f => to.has(f.tex.toLowerCase())) ? { ...o, raw: undefined, faces: o.faces.map(f => ({ ...f, tex: t(f.tex) })) } : o.t === 'patch' && to.has(o.tex.toLowerCase()) ? { ...o, raw: undefined, tex: t(o.tex) } : o) }, brushesOf), b = fromBlocks(n, text, this.as, prefer); return this.keep(i.key, n, b, { ...x, skins: b.skins, blocks: text }); }
    const b = this.built(i), sh = b.files.find(f => /^scripts\/.*\.shader$/.test(f.name))!, skins = i.skins.map(s => ({ ...s })); let text = latin1(sh.data); for (const s of skins) { const t = to.get(s.tex.toLowerCase()); if (!t) continue; s.tex = t; text = swapShader(text, s.id, shaderLike(s.id, this.as, t, prefer)); } sh.data = toLatin1(text);
    const report = { ...b.report, pictures: b.report.pictures.filter(p => text.includes(p.path + '.')) }; return this.keep(i.key, n, { report, files: b.files.filter(f => !/^textures\//.test(f.name) || text.includes(f.name)) }, { ...x, skins });
  }
  /** A copy of any model, for this map. One of the user's own keeps its blocks or its .glb. */
  copy(model: string, name: string, prefer: string): Own {
    const [key] = this.at(prefer); if (!key) throw new Error('Open the map first that this object is for.'); this.free(name, prefer, false); const own = this.find(model, prefer); let item: Item;
    if (own) { const b = renamed(this.built(own), own.skins, own.report.name, name), x = this.extra(own); item = this.keep(key, name, b, { ...x, from: x.blocks !== undefined ? 'blocks' : 'copy', of: own.report.name, was: [], skins: b.skins }).item; }
    else {
      const m = this.as.model(model, prefer); if (!m || !m.surfaces.length) throw Object.assign(new Error('The game has no such model.'), { code: 404 }); const by = new Map<string, SkdSurface>(), k = m.scale / SCALE; for (const s of m.surfaces) { const id = s.shader.toLowerCase(); let t = by.get(id); if (!t) by.set(id, t = { name: `s${by.size + 1}`, shader: s.shader, pos: [], nrm: [], uv: [], idx: [] }); const n = t.pos.length / 3; for (const v of s.pos) t.pos.push(v * k); for (const v of s.nrm) t.nrm.push(v); for (const v of s.uv) t.uv.push(v); for (const v of s.idx) t.idx.push(n + v); }
      const skins: Skinned[] = [], shaders: string[] = [], l = [...by.values()].flatMap((s, i) => { const id = `mohedit_${name}_${i + 1}`, sh = this.as.shader(s.shader, prefer)?.sh, pic = this.as.tex(s.shader, prefer, true).path; let tex = (pic || s.shader).replace(/\.\w+$/, '').replace(/^textures\//i, ''); if (skins.some(x => x.tex === tex)) tex = s.shader; skins.push({ id, tex }); shaders.push(sh?.text ? sh.text.replace(/^\s*\S+/, id) + '\n' : shaderLike(id, this.as, s.shader, prefer, true)); return pieces({ ...s, shader: id }); });
      if (l.length > SURFACES) throw new Error(`It has ${l.length} surfaces and the game takes at most ${SURFACES} in one object.`); const min = m.min.map(v => v * m.scale) as V3, max = m.max.map(v => v * m.scale) as V3, n = sides(l), shape = [...by.values()].map(s => ({ pos: s.pos.map(v => v * SCALE), idx: s.idx })), /* What stops players at the original stops them at the copy too. */ clip = (this.as.props(looksOf(model)[0], prefer) || []).map(b => { const { min, max } = solidOf(b.faces.map(planeOf)).box; return { min, max }; });
      item = this.keep(key, name, { files: mesh(name, l, min, max, shaders), report: { name, class: 'static_' + name, model: `static/${name}.tik`, size: sizeOf(min, max), triangles: n, before: n, off: 0, surfaces: l.length, points: corners(l), pictures: [], blocks: clip.length ? clip : blocksOf(shape, min, max), wrong: [], hints: [], how: {} } }, { from: 'copy', of: looksOf(model)[0].replace(/^.*\/|\.tik$/gi, ''), stop: clip.length ? 'shape' : 'none', skins }).item;
    }
    this.tell(key); return this.own(item);
  }
  source(name: string, prefer = ''): Buffer | null { const i = this.seen(prefer).get(name), f = i && join(i.dir, 'source.glb'); return f && existsSync(f) ? readFileSync(f) : null; }
  remove(name: string, prefer = ''): string { const i = this.need(name, prefer), id = this.bin(i); this.tell(i.key); return id; }

  /* ---- maps come and go ---- */
  /** A map is saved under another key. A working copy takes its objects along, a saved map keeps them and the new one gets the same. */
  moved(from: string, to: string) {
    const l = this.all.get(from); if (from === to) return; const old = this.all.get(to); /* A map that was there under this name is replaced. */ if (old) { for (const i of [...old.values()]) if (!l?.has(i.report.name)) this.bin(i); this.list(to); } if (!l?.size) return this.changed(to);
    for (const i of [...l.values()]) { const had = this.all.get(to)?.get(i.report.name); if (had) this.bin(had); if (from[0] === 'w') this.put(i, to); else this.give(i, to); } if (from[0] === 'w') { this.list(from); rmSync(this.home(from), { recursive: true, force: true }); } this.list(to); this.changed(to);
  }
  /** The map that was called `from` lives on under `to`, because another one took its name. */
  kept(from: string, to: string) { const l = this.all.get(from); if (!l) return; for (const i of [...l.values()]) this.put(i, to); this.list(from); this.list(to); }
  /** Models a map names but does not have, because it was opened from a backup: found with the map of the same name. After pasting (`any`) also with any other. */
  heal(models: Iterable<string>, prefer: string, name: string, any = false) {
    const [key] = this.at(prefer); if (!key) return; let gone: Set<string> | null = null; for (const m of models) { const n = nameOf(m); if (!n || this.as.game.find(`models/static/${n}.tik`, prefer) || (gone ||= this.binned(key)).has(n)) continue; const l = [...this.all].filter(([k]) => k && k !== key).flatMap(([k, x]) => { const i = x.get(n) || [...x.values()].find(q => q.was.includes(n)); return i ? [{ k, i }] : []; }), best = l.find(x => x.k === 'm:' + name) || l.filter(x => x.k.replace(/^w:|~.*$/g, '') === name).at(-1) || (any ? l.at(-1) : null); if (best) this.give(best.i, key); }
  }
  private binned(key: string) { const r = new Set<string>(), t = join(this.dir, '~trash'); if (existsSync(t)) for (const f of readdirSync(t)) try { const w = JSON.parse(readFileSync(join(t, f, 'what.json'), 'utf8')); if (w.key === key) r.add(w.name); } catch { /* half gone */ } return r; }

  /* ---- out ---- */
  /** Pictures the shaders of these files name that did not come with the game and are not among them. */
  private pictures(files: { name: string; data: Uint8Array }[], prefer: string, out: Map<string, { name: string; data: Uint8Array }>) { for (const f of files) if (/\.shader$/.test(f.name)) for (const w of latin1(f.data).match(/[\w\/\\.+\-!@#$%&~^]+\.(tga|jpe?g)/gi) || []) { const e = this.as.image(w, prefer); if (e && !e.pak.stock && !out.has(e.name.toLowerCase())) out.set(e.name.toLowerCase(), { name: e.name, data: readEntry(e) }); } }
  private filesOfItem(i: Item, as = i.report.name) { const l = this.built(i).files; if (as !== i.report.name) for (const f of [...l]) { const m = /^models\/static\/\w+\.(tik|map)$/.exec(f.name); if (m) l.push({ name: `models/static/${as}.${m[1]}`, data: f.data }); } return l; }
  /** All files of the models a map uses. */
  filesOf(models: Iterable<string>, prefer = ''): { name: string; data: Uint8Array }[] { const out = new Map<string, { name: string; data: Uint8Array }>(); for (const m of models) { const i = this.find(m, prefer); if (!i) continue; const l = this.filesOfItem(i, nameOf(m)); for (const f of l) out.set(f.name.toLowerCase(), f); this.pictures(l, prefer, out); } return [...out.values()]; }
  /** The same for a package that others get. Every name has that of the map in front, so that nothing collides there. `text` changes the names in a map. */
  packed(models: Iterable<string>, prefer: string, map: string): { files: { name: string; data: Uint8Array }[]; names: Map<string, string>; text: (s: string) => string } {
    const out = new Map<string, { name: string; data: Uint8Array }>(), names = new Map<string, string>(), front = map.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '') || 'map'; const long = (n: string) => { const s = `${front}_${n}`; return s.length <= 38 ? s : `${front.slice(0, Math.max(3, 33 - n.length))}_${n}`.slice(0, 33) + '_' + createHash('sha256').update(`${map}|${n}`).digest('hex').slice(0, 4); };
    for (const m of models) { const i = this.find(m, prefer), n = nameOf(m); if (!i || names.has(n)) continue; const to = long(i.report.name); names.set(n, to); const l = renamed(this.built(i), i.skins, i.report.name, to, 'm').files; for (const f of l) out.set(f.name.toLowerCase(), f); this.pictures(l, prefer, out); }
    return { files: [...out.values()], names, text: s => s.replace(/(static[\\/]+)(\w+)(?=\.tik)/gi, (x, a, n) => names.has(n.toLowerCase()) ? a + names.get(n.toLowerCase()) : x).replace(/(?<!\w)static_(\w+)/gi, (x, n) => names.has(n.toLowerCase()) ? 'static_' + names.get(n.toLowerCase()) : x) };
  }
  /** What the game gets for a map: every object it may use, without those its own package brings. */
  pk3(prefer = ''): Buffer { const out = new Map<string, { name: string; data: Uint8Array }>(), l = [...this.seen(prefer).values()]; for (const i of l) { const f = this.filesOfItem(i); for (const w of i.was) if (!l.some(x => x.report.name === w)) f.push(...this.filesOfItem(i, w)); for (const x of f) out.set(x.name.toLowerCase(), x); this.pictures(f, prefer, out); } return writeZip([...out.values()], 1); }
  /** Writes the file the game reads. `prefer` says for which map, from now on. */
  publish(prefer?: string) { if (prefer !== undefined) this.shown = prefer; if (!this.any(this.shown)) { rmSync(this.out, { force: true }); return; } mkdirSync(dirname(this.out), { recursive: true }); writeFileSync(this.out + '.tmp', this.pk3(this.shown)); try { renameSync(this.out + '.tmp', this.out); } catch { rmSync(this.out + '.tmp', { force: true }); throw new Error('The object is kept, but the game is using the old file. Close the game and do it again.'); } }
  /** Any model of the game as a .glb with its pictures. */
  export(model: string, pak = ''): { data: Uint8Array; size: number[]; triangles: number; pictures: number } | null {
    const m = this.as.model(model, pak); if (!m) return null; const images: GlbImage[] = [], at = new Map<string, number>(), mats: GlbMat[] = m.surfaces.map(s => { const t = this.as.tex(s.shader, pak, true); let image = -1; if (t.path) { image = at.get(t.path) ?? -1; if (image < 0) { const e = this.as.image(t.path, pak)!, b = readEntry(e), jpg = /\.jpe?g$/i.test(e.name); let data: Uint8Array = b; if (!jpg) { const p = decodeTga(b); if (!t.mask && t.blend !== 'blend') for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255; data = encodePng(p); } image = images.push({ name: t.path.replace(/\.\w+$/, ''), mime: jpg ? 'image/jpeg' : 'image/png', data }) - 1; at.set(t.path, image); } } return { name: s.shader, color: image < 0 ? [0.6, 0.6, 0.6, 1] : [1, 1, 1, 1], image, alpha: t.mask ? 'mask' : t.blend ? 'blend' : 'opaque', two: t.two }; });
    const size = [0, 1, 2].map(q => Math.round((m.max[q] - m.min[q]) * m.scale * 10) / 10), triangles = m.surfaces.reduce((n, s) => n + s.idx.length / 3, 0), tags = this.as.tags(model, pak).map(t => ({ name: t.name, at: t.p.map((v: number) => Math.round(v * m.scale * 100) / 100) }));
    return { data: writeGlb({ name: model.replace(/^.*\//, '').replace(/\.tik.*$/i, ''), parts: toParts(m), mats, images, extras: { model, size_in_units: size, units_per_metre: 52.49, ...(tags.length ? { tags } : {}) } }), size, triangles, pictures: images.length };
  }
}
export { isGlb };
