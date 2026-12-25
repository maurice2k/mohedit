/**
 * Copying between maps. What is copied is plain .map text, so it also goes to other tabs and to other programs.
 * What comes in is text of strangers: it is read, checked piece by piece and built anew. Nothing is taken over as it stands.
 */
import { Doc, originOf, type Tx } from './doc.ts';
import { get, parseMap, writeMap, type Brush, type Entity, type Face, type Group, type Item, type Obj, type Patch, type Terrain } from './map.ts';
import { cleanMasonry } from './masonry.ts';
import { brushesOf, doorsOf, roofOk, simple, type Building, type Leaf } from './building.ts';
import { moveWall, type CutWall, type Gap } from './cutwall.ts';
import { isValid, solid } from './geom.ts';
import { ID, type Build } from './build-tools.ts';
import { freshNames, takenNames } from './find.ts';
import { boxOf, join, snap, type Box, type V2, type V3 } from './vec.ts';
export const BIGGEST = 32 << 20, MOST = 40000, FAR = 65536;

/* ---- out ---- */
/** The chosen things as .map text. Of an entity made of brushes only the chosen brushes go along; a wall keeps its openings if all of it is chosen. */
export function clipText(doc: Doc, ids: Iterable<number>): string {
  const take = new Set<number>(), ents = new Set<number>(); for (const i of ids) { const o = doc.objs.get(i); if (!o || i === doc.world) continue; if (o.t === 'ent') { ents.add(i); for (const k of originOf(o) ? [] : doc.kids(i)) take.add(k.id); } else take.add(i); }
  for (const i of take) { const e = (doc.objs.get(i) as Item).ent; if (e !== doc.world) ents.add(e); } if (!take.size && !ents.size) return '';
  const broken = new Set<number>(), groups = new Map<number, number>(); for (const o of doc.objs.values()) if (o.cut && !(o.t === 'ent' ? ents : take).has(o.id)) broken.add(o.cut.w.id); for (const i of [...take, ...ents]) { const g = doc.objs.get(i)!.g; if (g) groups.set(g.id, (groups.get(g.id) || 0) + 1); }
  const bare = <T extends Obj>(o: T): T => { const c = { ...o }; if (c.cut && broken.has(c.cut.w.id)) delete c.cut; if (c.g && groups.get(c.g.id)! < 2) delete c.g; if (c.t === 'ent') { delete c.head; delete c.tail; delete c.kvRaw; } return c; };
  return writeMap({ objs: [{ t: 'ent', id: doc.world, ord: -1, kv: [['classname', 'worldspawn']] }, ...[...ents, ...take].map(i => bare(doc.objs.get(i)!))], tail: '\n', eol: '\n' }, brushesOf, doorsOf);
}

/* ---- in ---- */
export interface Clip { doc: Doc; /** What had to be left out, in words. */ notes: string[] }
const num = (v: unknown, far = 1e6): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= far, nums = (v: unknown, n: number, far = FAR): boolean => Array.isArray(v) && v.length === n && v.every(x => num(x, far)), int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const TEX = /^[\w\/.+\-!@#$%&~^]{1,120}$/, texOk = (t: unknown): t is string => typeof t === 'string' && TEX.test(t) && !t.includes('//'), ext = (s: string) => /^[\w\s.+\-\/:]*$/.test(s) && !s.includes('//') ? s.slice(0, 400) : '', flag = (v: number) => int(v, -4294967296, 4294967295) ? v : 0;
const faceOk = (f: Face) => f.p.every(p => nums(p, 3)) && texOk(f.tex) && nums(f.shift, 2, 1e7) && num(f.rot) && nums(f.scale, 2);
const cleanFace = (f: Face): Face => ({ p: f.p, tex: f.tex, shift: f.shift, rot: f.rot, scale: f.scale, c: flag(f.c), f: flag(f.f), v: flag(f.v), ext: ext(f.ext) });
const leafOf = (l: unknown): Leaf | undefined => { const x = l as Leaf; return x && typeof x === 'object' && texOk(x.tex) ? { tex: x.tex, ...(x.double ? { double: true } : {}), ...(x.right ? { right: true } : {}) } : undefined; };
/** The description of a building, or null if anything in it is not as the editor writes it. It stands in a comment, so anybody can have written it. */
export function cleanBuilding(d: unknown): Building | null {
  const b = d as Building; if (!b || typeof b !== 'object' || !int(b.n, 1, 1e6) || !num(b.z, FAR) || !int(b.st, 1, 16) || !num(b.h) || b.h < 32 || b.h > 2048 || !num(b.t) || b.t < 1 || b.t > 256 || !num(b.rh) || b.rh < 1 || b.rh > 8192 || !['flat', 'gable', 'hip'].includes(b.roof)) return null;
  const list = (l: unknown, n: number): l is any[] => Array.isArray(l) && l.length <= n && l.every(x => x && typeof x === 'object'), map = (m: unknown) => { if (!m || typeof m !== 'object' || Array.isArray(m)) return null; const e = Object.entries(m); return e.length <= 2000 && e.every(([k, t]) => /^[\w:]{1,40}$/.test(k) && k !== '__proto__' && texOk(t)) ? Object.fromEntries(e) as Record<string, string> : null; }, id = (v: unknown) => int(v, 0, 1e6);
  if (!Array.isArray(b.pts) || b.pts.length < 3 || b.pts.length > 64 || !b.pts.every(p => nums(p, 2)) || !simple(b.pts) || !list(b.inner, 500) || !list(b.open, 1000) || !list(b.stairs, 100)) return null; const tex = map(b.tex), paint = map(b.paint || {}); if (!tex || !paint) return null;
  if (!b.inner.every(w => id(w.id) && int(w.s, 0, 16) && nums(w.a, 2) && nums(w.b, 2) && Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 1) || !b.stairs.every(s => id(s.id) && int(s.s, 0, 16) && nums(s.at, 2) && int(s.dir, 0, 3) && num(s.w, 4096) && s.w >= 8) || !b.open.every(o => id(o.id) && /^(e\d{1,2}:\d{1,2}|i\d{1,7})$/.test(o.k) && ['door', 'window'].includes(o.kind) && num(o.u, FAR) && num(o.w, FAR) && o.w > 0 && num(o.h, FAR) && o.h > 0 && num(o.sill, FAR))) return null;
  return { n: b.n, z: b.z, pts: b.pts.map(p => [p[0], p[1]] as V2), st: b.st, h: b.h, t: b.t, roof: roofOk(b, b.roof) ? b.roof : 'flat', rh: b.rh, tex, paint, inner: b.inner.map(w => ({ id: w.id, s: w.s, a: [...w.a] as V2, b: [...w.b] as V2 })), open: b.open.map(o => { const leaf = leafOf(o.leaf); return { id: o.id, k: o.k, kind: o.kind, u: o.u, w: o.w, h: o.h, sill: o.sill, ...(leaf ? { leaf } : {}) }; }), stairs: b.stairs.map(s => ({ id: s.id, s: s.s, at: [...s.at] as V2, dir: s.dir, w: s.w })) };
}
function cleanWall(w: CutWall): CutWall | null {
  if (!int(w.next, 1, 1e7) || !Array.isArray(w.open) || w.open.length > 500 || w.orig.length > 2000) return null; const gap = (g: Gap): Gap | null => { if (!g || !int(g.i, 0, 1e7) || !['door', 'window'].includes(g.kind) || !nums(g.p, 3) || !nums(g.n, 3, 1.01) || Math.abs(Math.hypot(...g.n) - 1) > 0.01 || !num(g.z, FAR) || !num(g.w, 4096) || g.w <= 0 || !num(g.h, 4096) || g.h <= 0 || !texOk(g.tex)) return null; const leaf = leafOf(g.leaf); return { i: g.i, kind: g.kind, p: g.p, n: g.n, z: g.z, w: g.w, h: g.h, frame: !!g.frame, tex: g.tex, ...(leaf ? { leaf } : {}) }; };
  const open = w.open.map(gap); if (open.some(g => !g) || !w.orig.every(o => int(o.i, 0, 1e7) && o.faces.length <= 200 && o.faces.every(faceOk))) return null; return { id: w.id, next: w.next, orig: w.orig.map(o => ({ i: o.i, ent: o.ent, faces: o.faces.map(cleanFace), ...(o.g ? { g: cleanGroup(o.g) } : {}) })), open: open as Gap[] };
}
const cleanGroup = (g: Group): Group => ({ id: g.id, name: g.name.replace(/[\x00-\x1f{}]/g, '').trim().slice(0, 60) || 'Group' });
const start = (s: string) => { let i = 0; for (;;) { while (i < s.length && s.charCodeAt(i) <= 32) i++; if (s.startsWith('//', i)) { const n = s.indexOf('\n', i); i = n < 0 ? s.length : n; } else return i; } };
/** Reads text from the clipboard or a file. Throws with words for the user if it holds no map objects. */
export function readClip(text: string): Clip {
  const none = 'There are no map objects in the clipboard. Select something and copy it first.'; if (text.length > BIGGEST) throw new Error('That is too much text for one paste.');
  let s = text.replace(/^\uFEFF/, '').replace(/[^\x00-\xff]/g, '?').replace(/\r\n?/g, '\n'); const i = start(s); if (s[i] !== '{') throw new Error(none);
  /* Some programs copy brushes without the entity around them. */ if (/^(\(|patchDef2|terrainDef)/.test(s.slice(i + 1 + start(s.slice(i + 1, i + 4096)), i + 4200))) s = `{\n"classname" "worldspawn"\n${s}\n}\n`;
  const read = (x: string) => { try { return parseMap(x); } catch (e) { throw new Error(`This is not a complete piece of a map. ${(e as Error).message}.`); } };
  let m = read(s); if (m.objs.some(o => (o.t === 'smart' && !cleanBuilding(o.data)) || (o.t === 'stones' && !cleanMasonry(o.data)))) /* Its brushes are still good. */ m = read(s.replace(/\/\/ @(building|stones) /g, '// '));
  if (m.objs.length > MOST) throw new Error(`That is too much for one paste: ${m.objs.length} objects.`);
  const bad = { shape: 0, key: 0, ent: 0 }, out: Obj[] = [], world: Entity = { t: 'ent', id: 0, ord: -1, kv: [['classname', 'worldspawn']] }, from = new Map<number, number>(), walls = new Map<number, CutWall | null>(), kids = new Set<number>(); let world0 = 0;
  for (const o of m.objs) if (o.t === 'ent' && /^(worldspawn|)$/i.test(get(o, 'classname') || '')) { world0 ||= o.id; from.set(o.id, world0); } world.id = world0 || Math.max(0, ...m.objs.map(o => o.id)) + 1; for (const k of from.keys()) from.set(k, world.id); out.push(world);
  const extra = (o: Obj) => { const r: Pick<Obj, 'g' | 'cut'> = {}; if (o.g) r.g = cleanGroup(o.g); if (o.cut) { const { w, part } = o.cut; if (!walls.has(w.id)) walls.set(w.id, cleanWall(w)); const c = walls.get(w.id); if (c) r.cut = { w: c, part }; } return r; };
  for (const o of m.objs) {
    if (o.t === 'ent') continue; const base = { id: o.id, ord: o.ord, ent: from.get(o.ent) ?? o.ent, ...extra(o) }; let n: Item | null = null;
    if (o.t === 'brush') { const b = { ...base, t: 'brush', faces: o.faces.map(cleanFace) } as Brush; if (o.faces.length > 3 && o.faces.length <= 200 && o.faces.every(faceOk) && isValid(solid(b))) n = b; }
    else if (o.t === 'patch') { const odd = (v: number) => int(v, 3, 63) && v % 2 === 1; if (odd(o.w) && odd(o.h) && texOk(o.tex) && o.pts.length === o.w * o.h && o.pts.every(p => nums(p.p, 3) && nums(p.uv, 2))) n = { ...base, t: 'patch', tex: o.tex, w: o.w, h: o.h, c: flag(o.c), f: flag(o.f), v: flag(o.v), ext: ext(o.ext), pts: o.pts } as Patch; }
    else if (o.t === 'terrain') { const side = (v: number) => int(v, 2, 1025), cells = (Math.round((o.w - 1) / 8) + 1) * (Math.round((o.h - 1) / 8) + 1); if (side(o.w) && side(o.h) && nums(o.origin, 3) && o.heights.length === o.w * o.h && o.heights.every(h => num(h, FAR)) && o.cells.length > 0 && o.cells.length <= cells * 4 && o.cells.every(c => texOk(c.tex) && nums(c.flags, 2, 4294967296) && nums(c.shift, 2, 1e7) && num(c.rot) && num(c.size) && nums(c.scale, 2))) n = { ...base, t: 'terrain', w: o.w, h: o.h, flags: flag(o.flags), origin: o.origin, heights: o.heights, cells: o.cells.map(c => ({ ...c, c: flag(c.c), f: flag(c.f), v: flag(c.v), ext: ext(c.ext) })), marks: o.marks.map(x => /^[\w\s().\-\/]*$/.test(x) && !x.includes('//') ? x : '( ) ( )') } as Terrain; }
    else if (o.t === 'smart') { const data = cleanBuilding(o.data); if (data) n = { ...base, t: 'smart', data } as Item; }
    else if (o.t === 'stones') { const data = cleanMasonry(o.data); if (data) n = { ...base, t: 'stones', data } as Item; }
    if (n) { out.push(n); kids.add(n.ent); } else bad.shape++;
  }
  for (const o of m.objs) {
    if (o.t !== 'ent' || from.has(o.id)) continue; const kv = o.kv.filter(([k, v]) => { const ok = !!k.trim() && !/["\n\r{}\x00-\x08]/.test(k + v) && k.length <= 200 && v.length <= 4000; if (!ok) bad.key++; return ok; }).map(([k, v]): [string, string] => [k, v]);
    const e: Entity = { t: 'ent', id: o.id, ord: o.ord, kv, ...extra(o) }, at = originOf(e); if (!/^[\w\-.]{1,100}$/.test(get(e, 'classname') || '') || (at ? !nums(at, 3) : !kids.has(o.id))) { bad.ent++; for (let i = out.length - 1; i > 0; i--) if ((out[i] as Item).ent === o.id && out[i].t !== 'ent') out.splice(i, 1); continue; } out.push(e);
  }
  /* A wall whose pieces are not all there cannot be made anew. */ const parts = new Map<number, number>(), had = new Map<number, number>(); for (const o of m.objs) if (o.cut) had.set(o.cut.w.id, (had.get(o.cut.w.id) || 0) + 1); for (const o of out) if (o.cut) parts.set(o.cut.w.id, (parts.get(o.cut.w.id) || 0) + 1); for (const o of out) if (o.cut && parts.get(o.cut.w.id) !== had.get(o.cut.w.id)) delete o.cut;
  if (out.length < 2) throw new Error(bad.shape + bad.ent ? 'Nothing in the clipboard can be used: its shapes are damaged.' : none); const doc = new Doc(); doc.load({ objs: out.sort((a, b) => a.ord - b.ord), tail: '\n', eol: '\n' });
  const notes: string[] = [], w = (n: number, one: string, more: string) => { if (n) notes.push(`${n} ${n > 1 ? more : one} left out.`); }; w(bad.shape, 'damaged shape was', 'damaged shapes were'); w(bad.ent, 'damaged entity was', 'damaged entities were'); w(bad.key, 'unusable key was', 'unusable keys were'); return { doc, notes };
}

/* ---- placing ---- */
/** Everything in a clip that has a place. */
export const inClip = (c: Doc): Obj[] => [...c.objs.values()].filter(o => o.id !== c.world);
export function clipBox(c: Build): Box { let b: Box | null = null; for (const o of inClip(c.doc)) { const x = c.space.box(o); if (x && Number.isFinite(x.min[0])) b = b ? join(b, x) : x; } return b || boxOf([[0, 0, 0]]); }
/** Turns a clip about the vertical, or says why not. */
export function turnClip(c: Build, deg: number, grid: number): string {
  const l = inClip(c.doc); if (!(deg % 360)) return ''; if (l.some(o => o.t === 'terrain')) return 'Terrain cannot be turned.'; if (deg % 90 && l.some(o => o.t === 'smart' && o.data.stairs.length)) return 'A building with stairs only turns by 90, 180 or 270 degrees.';
  const b = clipBox(c), m: V3 = [snap((b.min[0] + b.max[0]) / 2, grid), snap((b.min[1] + b.max[1]) / 2, grid), 0]; c.doc.edit('', t => c.turnAll(t, l, 2, deg, m)); return '';
}
/** How far a box has to move to rest on a surface: standing on it, hanging from it or against it. Sideways it goes in steps of the grid, so what was on the grid stays there. */
export function seat(b: Box, p: V3, n: V3, grid: number): V3 {
  const mid = b.min.map((v, i) => (v + b.max[i]) / 2), r8 = (v: number) => Math.round(v * 8) / 8, d = p.map((v, i) => snap(v - mid[i], grid)) as V3;
  if (Math.abs(n[2]) > 0.7) d[2] = r8(n[2] > 0 ? p[2] - b.min[2] : p[2] - b.max[2]); else for (const i of [0, 1]) if (Math.abs(n[i]) > 0.38) d[i] = Math.abs(n[i]) > 0.99 ? r8(n[i] > 0 ? p[i] - b.min[i] : p[i] - b.max[i]) : snap(p[i] - (n[i] > 0 ? b.min[i] : b.max[i]), grid) + Math.sign(n[i]) * grid; return d.map(v => v || 0) as V3;
}
/** Puts a clip into a map, moved by `d`, with numbers, groups and walls of its own. Names that are taken change, and links inside the clip follow. Gives what to select. */
export function putClip(b: Build, t: Tx, clip: Doc, d: V3): number[] {
  const doc = b.doc, ids: number[] = [], ents = new Map<number, number>([[clip.world, doc.world]]), groups = new Map<number, Group>(), walls = new Map<number, CutWall>(), used = new Set<string>(); for (const o of doc.objs.values()) if (o.g) used.add(o.g.name); const taken = takenNames(doc), all = [...clip.objs.values()].filter(o => o.id !== clip.world).sort((x, y) => x.ord - y.ord), list = all.filter((o): o is Entity => o.t === 'ent'), again = new Map(freshNames(list, taken).map(e => [e.id, e]));
  const group = (g: Group) => { let n = groups.get(g.id); if (!n) groups.set(g.id, n = { id: doc.fresh(), name: used.has(g.name) ? g.name.replace(/( copy)?$/, ' copy') : g.name }); return n; }, wall = (w: CutWall) => { let n = walls.get(w.id); if (!n) { const m = moveWall(w, ID, d); walls.set(w.id, n = { ...m, id: doc.fresh(), orig: m.orig.map(o => ({ ...o, ent: ents.get(o.ent) ?? doc.world, ...(o.g ? { g: group(o.g) } : {}) })) }); } return n; };
  const born = list.map(o => { const x = t.add<Entity>({ t: 'ent', kv: (b.moved(again.get(o.id) || o, ID, d) as Entity).kv }); ents.set(o.id, x.id); if (originOf(x)) ids.push(x.id); return x; }); list.forEach((o, i) => { if (o.g || o.cut) t.set({ ...born[i], ...(o.g ? { g: group(o.g) } : {}), ...(o.cut ? { cut: { w: wall(o.cut.w), part: o.cut.part } } : {}) }); });
  for (const o of all) { if (o.t === 'ent') continue; const { id: _i, ord: _o, raw: _r, g, cut, ...rest } = b.moved(o, ID, d) as Item; ids.push(t.add({ ...rest, ent: ents.get(o.ent) ?? doc.world, ...(g ? { g: group(g) } : {}), ...(cut ? { cut: { w: wall(cut.w), part: cut.part } } : {}) } as Item).id); } return ids;
}
/** Names of saved pieces: what every system takes as a file name. */
export const prefabName = (s: string): string => { const n = s.trim(); if (!/^[\w][\w -]{0,58}[\w]$|^\w$/.test(n) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) throw new Error('Use only letters, digits, spaces, - and _ in the name, up to 60.'); return n; };
