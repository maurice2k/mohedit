/**
 * The pictures of a map as a .zip for remastering, and new ones back in. The new ones are kept in the editor's own data
 * folder; the game's files stay as they are. The game looks for a .jpg first and then for a .tga, in all
 * its files, so a new picture becomes a .jpg, or a .tga if parts of it are see-through. Sizes on walls come from the originals everywhere, see Game.find and Assets.tex.
 * A picture in a folder of textures/ that the game does not have is an entirely new texture. Those form a pak of their own, OWN, in the list of the game's files.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'; import { dirname, join } from 'node:path';
import type { Assets } from './assets.ts'; import { listDir, readEntry, type Pak } from './paks.ts'; import { readZip, writeZip } from './zip.ts'; import { encodeJpeg } from './jpeg.ts'; import { clear, decodePng, encodePng, encodeTga, isPng, resize, type Pic } from './png.ts';
import { decodeTga } from '../src/core/image.ts'; import { isTool, type Obj } from '../src/core/map.ts'; import { geo, modelOf } from '../src/core/space.ts';
export const NEW = ':new', LARGEST = 2048, OWN = 'mohedit_textures';
export interface Used { /** Path in the game, without ending. */ path: string; names: string[]; w: number; h: number; clear: boolean; sides: number; on: string[] }
export interface Taken { done: { path: string; w: number; h: number; /** The game has no such texture. */ fresh?: true }[]; /** Left out, and why. */ left: string[]; /** Only a browser can read these; it sends them again as PNG. */ later: { name: string; data: string }[] }
const bare = (n: string) => n.toLowerCase().replace(/\\/g, '/').replace(/\.(tga|jpe?g|png|webp|avif)$/, ''), last = (n: string) => n.slice(n.lastIndexOf('/') + 1), pow = (v: number) => 2 ** Math.round(Math.log2(Math.max(1, v)));
/** The size a new picture gets: the shape of the original, in steps the graphics card likes. */
export function sizeFor(old: [number, number], got: [number, number]): [number, number] { let w = pow(old[0]), h = pow(old[1]), k = pow(Math.sqrt(got[0] * got[1] / (w * h))); while (k > 1 && Math.max(w, h) * k > LARGEST) k /= 2; k = Math.max(1, k); return [w * k, h * k]; }
const PROMPT = (list: Used[]) => `Remaster the textures of a Second World War game from 2002.

Work on every picture in the folder "pictures" by itself. textures.csv says what each one is used for.

Rules for every picture:
- Keep the content, the layout and the colours. Every stone, board and crack stays where it is.
- Make it four times as wide and four times as high, at most ${LARGEST} pixels, with the same proportions.
- Add real, fine detail for the material: wood grain, mortar, plaster, rust, cloth.
- Pictures used on walls, floors, ceilings and ground repeat. Left and right edge and top and bottom edge have to fit together without a seam.
- Pictures used on models are wrapped around a shape. Do not move, turn or crop anything in them.
- Add no light, no shadows and no highlights. The game does the lighting.
- Add no text, no logos, no frame and no watermark. Keep existing writing readable.
- Where textures.csv says "yes" under see_through, keep the transparent parts transparent.
- Save as PNG, with the same file name in the same folder.

Afterwards put the folder "pictures" into a .zip and load it in the editor: Menu > Textures.

There are ${list.length} pictures:
${list.map(u => `${u.path}: ${u.w} x ${u.h}, ${u.on.join(', ')}${u.clear ? ', see-through' : ''}`).join('\n')}
`;
export class Textures {
  private mine: Pak = { name: OWN, path: '', fd: -1, stock: false, files: new Map() }; private as: Assets; private dir: string; private pak: string; private own = new Map<string, { t: number; end: string }>(); private short: Map<string, string[]> | null = null;
  /** `dir` keeps the new pictures, `pak` is the file the game reads them from when it is started here. */
  constructor(as: Assets, dir: string, pak: string) { this.as = as; this.dir = dir; this.pak = pak; as.game.paks.push(this.mine); for (const f of listDir(dir, /\.(tga|jpg)$/i)) this.own.set(bare(f.path), { t: Math.round(f.time), end: f.path.slice(-4).toLowerCase() }); this.list(); let old = 0; /* The first version wrote everything as .tga. */ for (const [k, v] of this.own) if (v.end === '.tga') { const b = readFileSync(this.file(k)); if (b[16] === 24) { this.keep(k, { ...decodeTga(b) }); old++; } } if (old) this.publish(); }
  get count() { return this.own.size; }
  /** Folders of the game itself or of a mod. A name in them that nobody knows is a mistake, not a new texture. */
  private taken(k: string) { const d = k.slice(0, k.lastIndexOf('/') + 1); return !/^textures\/[\w+-]+(\/[\w+-]+)+$/.test(k) || k.length > 60 || this.as.game.paks.some(p => { if (p !== this.mine) for (const f of p.files.keys()) if (f.startsWith(d)) return true; return false; }); }
  /** Pictures that replace nothing are files like those of the game: the editor and the compilers find them by their name. */
  private list() { this.mine.files.clear(); for (const [k, v] of this.own) if (!this.as.image(k)) { const file = this.file(k), size = statSync(file).size; this.mine.files.set(k + v.end, { pak: this.mine, file, name: k + v.end, method: 0, csize: size, size, at: 0 }); } this.as.resized(); }
  private file(k: string, end = this.own.get(k)!.end) { return join(this.dir, ...k.split('/')) + end; }
  private keep(k: string, p: Pic) { const was = this.own.get(k), end = clear(p) ? '.tga' : '.jpg', f = this.file(k, end); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f + '.tmp', end === '.tga' ? encodeTga(p) : encodeJpeg(p)); renameSync(f + '.tmp', f); if (was && was.end !== end) rmSync(this.file(k, was.end), { force: true }); this.own.set(k, { end, t: Math.max((was?.t || 0) + 1, Math.round(statSync(f).mtimeMs)) }); }
  /** What the 3D view shows for a picture of the game. */
  shown<T extends { path: string | null; pak: string }>(t: T): T { const k = t.path && bare(t.path), at = k && this.own.get(k); return at ? { ...t, path: k + at.end, pak: NEW + at.t } : t; }
  read(path: string): Buffer | null { const k = bare(path); return this.own.has(k) ? readFileSync(this.file(k)) : null; }
  private original(k: string): Pic | null { const e = this.as.image(k); if (!e || e.pak === this.mine || !/\.tga$/i.test(e.name)) return null; try { return decodeTga(readEntry(e)); } catch { return null; } }
  used(objs: Iterable<Obj>, o: { models?: boolean; pak?: string } = {}): Used[] {
    const out = new Map<string, Used & { set: Set<string>; all: Set<string> }>(), pak = o.pak || '';
    const add = (name: string, full: boolean, on: string) => { if (!full && (isTool(name) || /^(sky|common)\//i.test(name))) return; const t = this.as.tex(name, pak, full); if (!t.path || t.parms.includes('sky')) return; const k = bare(t.path); let u = out.get(k); if (!u) { const [w, h] = this.as.size(k, pak); out.set(k, u = { path: k, names: [], w, h, clear: t.mask || t.blend === 'blend', sides: 0, on: [], set: new Set(), all: new Set() }); } u.sides++; u.set.add(on); u.all.add(name.toLowerCase()); if (t.mask || t.blend === 'blend') u.clear = true; };
    for (const x of objs) {
      if (x.t === 'patch') add(x.tex, false, 'curve'); else if (x.t === 'terrain') for (const c of x.cells) add(c.tex, false, 'ground');
      else if (x.t === 'ent') { const m = o.models && modelOf(x); if (m) for (const s of this.as.model(m, pak)?.surfaces || []) add(s.shader, true, 'model ' + last(m.split('?')[0]).replace(/\.tik$/i, '')); }
      else for (const { s, faces, gen } of geo(x).solids) if (!gen?.hole) for (const p of s.polys) add(faces[p.face].tex, false, p.n[2] > 0.7 ? 'floor' : p.n[2] < -0.7 ? 'ceiling' : Math.abs(p.n[2]) > 0.2 ? 'slope' : 'wall');
    }
    return [...out.values()].map(({ set, all, ...u }) => ({ ...u, on: [...set].sort(), names: [...all].sort() })).sort((a, b) => a.path < b.path ? -1 : 1);
  }
  /** The originals, or what replaced them if `now`. JPEGs go as they are, everything else as PNG. */
  pack(list: Used[], pak = ''): Buffer {
    const files: { name: string; data: Uint8Array }[] = [], q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`, rows = ['picture,texture_names,width,height,see_through,sides,used_on'];
    for (const u of list) { const e = this.as.image(u.path, pak)!, b = readEntry(e), jpg = /\.jpe?g$/i.test(e.name); let data: Uint8Array = b, end = '.jpg'; if (!jpg) { const p = decodeTga(b); if (!u.clear) for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255; data = encodePng(p); end = '.png'; } files.push({ name: 'pictures/' + u.path + end, data }); rows.push([q(u.path + end), q(u.names.join(' ')), u.w, u.h, u.clear ? 'yes' : 'no', u.sides, q(u.on.join('; '))].join(',')); }
    return writeZip([{ name: 'prompt.txt', data: Buffer.from(PROMPT(list)) }, { name: 'textures.csv', data: Buffer.from(rows.join('\r\n') + '\r\n') }, ...files]);
  }
  /** The picture of the game that a file is meant for: by its path, or by its name alone if only one has it. */
  private target(name: string): string | string[] {
    const n = bare(name).replace(/^\/+/, ''), at = n.search(/(^|\/)(textures|models)\//); if (at >= 0) { const k = n.slice(n[at] === '/' ? at + 1 : at); if (!/(^|\/)\.\.?(\/|$)/.test(k) && (this.as.image(k) || !this.taken(k))) return k; }
    if (!this.short) { this.short = new Map(); for (const p of this.as.game.paks) if (p.stock) for (const f of p.files.keys()) if (/^(textures|models)\/.+\.(tga|jpe?g)$/.test(f)) { const k = bare(f), l = this.short.get(last(k)); if (!l) this.short.set(last(k), [k]); else if (!l.includes(k)) l.push(k); } }
    return this.short.get(last(n)) || [];
  }
  /** Takes a .zip or a single picture. With `more` the caller calls publish itself after the last one. */
  take(name: string, b: Buffer, more = false): Taken {
    const r: Taken = { done: [], left: [], later: [] }, zip = b.length > 4 && b.readUInt32LE(0) === 0x04034b50, l = zip ? readZip(b).filter(e => /\.(png|jpe?g|webp|avif|tga)$/i.test(e.name) && !/(^|\/)(__macosx\/|\.)/i.test(e.name)) : [{ name, size: b.length, read: () => b }];
    if (l.length > 5000) throw new Error('There are more than 5000 pictures in it.'); let total = 0;
    for (const e of l) {
      const t = this.target(e.name), k = typeof t === 'string' ? t : t.length === 1 ? t[0] : ''; if (!k) { r.left.push(`${e.name}: ${t.length ? `${t.length} textures have this name, so it needs its folders` : 'the game has no such texture'}`); continue; }
      if ((total += e.size) > 2 ** 31 || e.size > 128 << 20) { r.left.push(`${e.name}: too large`); continue; }
      try {
        const d = e.read(); let p: Pic; if (isPng(d)) p = decodePng(d); else if (/\.tga$/i.test(e.name)) p = decodeTga(d); else { r.later.push({ name: k + '.png', data: d.toString('base64') }); continue; }
        const old = this.as.image(k), fresh = !old || old.pak === this.mine, [w, h] = sizeFor(old ? this.as.size(k) : [p.w, p.h], [p.w, p.h]); p = resize(p, w, h); if (!clear(p)) { const o = this.original(k); /* Image models like to lose the transparent parts. */ if (o && clear(o)) { const a = resize(o, w, h); p = { w, h, data: p.data.slice() }; for (let i = 3; i < p.data.length; i += 4) p.data[i] = a.data[i]; } }
        this.keep(k, p); if (fresh) this.list(); r.done.push({ path: k, w, h, ...(fresh ? { fresh: true as const } : {}) });
      } catch (x) { r.left.push(`${e.name}: ${(x as Error).message}`); }
    }
    if (r.done.length && !more) this.publish(); return r;
  }
  /** All new pictures as a file for the game's main folder. */
  pk3(): Buffer { return writeZip([...this.own.keys()].sort().map(k => ({ name: k + this.own.get(k)!.end, data: readFileSync(this.file(k)) })), 1); }
  publish() { if (!this.own.size) { rmSync(this.pak, { force: true }); return; } mkdirSync(dirname(this.pak), { recursive: true }); writeFileSync(this.pak + '.tmp', this.pk3()); try { renameSync(this.pak + '.tmp', this.pak); } catch { rmSync(this.pak + '.tmp', { force: true }); throw new Error('The new pictures are kept, but the game is using the old file. Close the game and load them again.'); } }
  /** Back to the originals. New textures have none, and maps use them, so they stay. */
  forget() { for (const [k, v] of this.own) if (!this.mine.files.has(k + v.end)) { rmSync(this.file(k), { force: true }); this.own.delete(k); } this.publish(); }
}
