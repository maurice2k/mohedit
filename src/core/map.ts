/**
 * MOHAA .map reader and writer.
 *
 * Every object keeps the exact text it was read from. Writing puts that text back for everything
 * that has not been edited, so an untouched map is saved byte for byte.
 */
import type { V2, V3 } from './vec.ts';
import type { Building, DoorEnt } from './building.ts';
import { stonesOf, type Masonry } from './masonry.ts';
import type { CutRef, CutWall, Gap } from './cutwall.ts';

export interface Face { p: [V3, V3, V3]; tex: string; shift: V2; rot: number; scale: V2; c: number; f: number; v: number; ext: string }
/** Things that belong together in the editor. Saved as a comment in front of each one, which other programs skip. */
export interface Group { id: number; name: string }
interface Base { id: number; ord: number; raw?: string; g?: Group; cut?: CutRef }
export interface Entity extends Base { t: 'ent'; kv: [string, string][]; head?: string; kvRaw?: string; tail?: string }
interface Child extends Base { ent: number }
export interface Brush extends Child { t: 'brush'; faces: Face[] }
export interface PatchPoint { p: V3; uv: V2 }
export interface Patch extends Child { t: 'patch'; tex: string; w: number; h: number; c: number; f: number; v: number; ext: string; pts: PatchPoint[] }
export interface TerrainCell { flags: V2; tex: string; shift: V2; rot: number; size: number; scale: V2; c: number; f: number; v: number; ext: string }
export interface Terrain extends Child { t: 'terrain'; w: number; h: number; flags: number; origin: V3; cells: TerrainCell[]; heights: number[]; marks: string[] }
export interface Smart extends Child { t: 'smart'; data: Building }
/** A garden wall, see masonry.ts. */
export interface Stones extends Child { t: 'stones'; data: Masonry }
export interface Unknown extends Child { t: 'unknown' }
export type Item = Brush | Patch | Terrain | Smart | Stones | Unknown;
export type Obj = Entity | Item;
export interface MapFile { objs: Obj[]; tail: string; eol: string }

export const DETAIL = 0x8000000;
/** The editor-only textures in common/. The folder also holds real ones, such as wood trim and steel beams. */
export const isTool = (t: string) => /^common\/(\w*clip(all)?|vis|trigger|rain|origin|sunblock|caulksky|caulkshadow|nodraw|monster|weapon|hint|skip|waterskip|areaportal|portal|skyportal|ladder|modelshader|patharea|light|donotenter|fog|blank_lightmap)$/i.test(t);
export const get = (e: Entity, k: string) => { for (const [a, b] of e.kv) if (a.toLowerCase() === k) return b; return undefined; };
export const withKey = (e: Entity, k: string, v: string | null): Entity => {
  const kv = e.kv.map(x => [...x] as [string, string]), i = kv.findIndex(x => x[0].toLowerCase() === k.toLowerCase());
  if (v === null) { if (i >= 0) kv.splice(i, 1); } else if (i >= 0) kv[i][1] = v; else kv.push([k, v]);
  return { ...e, kv };
};
export const vecOf = (s: string | undefined): V3 | null => { if (!s) return null; const v = s.trim().split(/\s+/).map(Number); return v.length === 3 && v.every(Number.isFinite) ? v as V3 : null; };
export const num = (v: number) => { const r = Math.round(v); return Math.abs(v - r) < 5e-7 ? String(r === 0 ? 0 : r) : v.toFixed(6).replace(/0+$/, ''); };
export const hash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16); };
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const SMART = '// @building ', STONES = '// @stones ', LEAF = '// @leaf ';
/** Takes one of our comments out of the text in front of an object, so the text stays as it was before. */
function note(s: string, tag: string): [string, any] { const m = new RegExp(`\\r?\\n// @${tag} (\\{[^\\n]*\\})(?=\\r?\\n)`).exec(s); if (!m || /[^\s/]/.test(s.slice(0, m.index).replace(/\/\/[^\n]*/g, ''))) return [s, null]; try { return [s.slice(0, m.index) + s.slice(m.index + m[0].length), JSON.parse(m[1])]; } catch { return [s, null]; } }
interface WallNote { id: number; part: string; data?: { next: number; orig: { i: number; f: string[] }[]; open: Gap[] } }
/** Group and wall notes, in the order they are written. */
function notes(s: string): [string, { g?: Group; wall?: WallNote }] { const o: { g?: Group; wall?: WallNote } = {}; let v; [s, v] = note(s, 'group'); if (v && Number.isInteger(v.id) && typeof v.name === 'string') o.g = { id: v.id, name: v.name }; [s, v] = note(s, 'wall'); if (v && Number.isInteger(v.id) && /^[wo]\d+$/.test(v.part)) o.wall = v; return [s, o]; }

class Lexer {
  i = 0;
  s: string;
  constructor(s: string) { this.s = s; }
  skip() {
    const s = this.s;
    for (;;) {
      const c = s.charCodeAt(this.i);
      if (c <= 32) this.i++;
      else if (c === 47 && s.charCodeAt(this.i + 1) === 47) { const n = s.indexOf('\n', this.i); this.i = n < 0 ? s.length : n; }
      else if (c === 47 && s.charCodeAt(this.i + 1) === 42) { const n = s.indexOf('*/', this.i); this.i = n < 0 ? s.length : n + 2; }
      else return;
    }
  }
  next(): string {
    this.skip(); const s = this.s, a = this.i;
    if (a >= s.length) return '';
    if (s[a] === '"') { const n = s.indexOf('"', a + 1); if (n < 0) this.fail('unclosed quote'); this.i = n + 1; return s.slice(a, n + 1); }
    let c; while (this.i < s.length && (c = s.charCodeAt(this.i)) > 32) this.i++;
    return s.slice(a, this.i);
  }
  peek() { const i = this.i, t = this.next(); this.i = i; return t; }
  want(t: string) { const g = this.next(); if (g !== t) this.fail(`expected ${t}, found ${g || 'end of file'}`); }
  num() { const t = this.next(), v = Number(t); if (t === '' || !Number.isFinite(v)) this.fail(`expected a number, found ${t || 'end of file'}`); return v; }
  until(t: string) { const r: string[] = []; for (;;) { const k = this.next(); if (!k) this.fail(`expected ${t}`); if (k === t) return r.join(' '); r.push(k); } }
  line() { let n = this.s.indexOf('\n', this.i); if (n < 0) n = this.s.length; const r = this.s.slice(this.i, n); this.i = n; return r.trim(); }
  fail(m: string): never { throw new Error(`Line ${this.s.slice(0, this.i).split('\n').length}: ${m}`); }
}

const vec = (x: Lexer): V3 => { x.want('('); const v: V3 = [x.num(), x.num(), x.num()]; x.want(')'); return v; };
function face(x: Lexer): Face {
  const p: [V3, V3, V3] = [vec(x), vec(x), vec(x)], tex = x.next(), n = [0, 1, 2, 3, 4].map(() => x.num());
  const rest = x.line().replace(/\/\/.*/, '').trim().split(/\s+/).filter(Boolean), k = [0, 0, 0];
  let i = 0; while (i < 3 && i < rest.length && Number.isFinite(Number(rest[i]))) { k[i] = Number(rest[i]); i++; }
  return { p, tex, shift: [n[0], n[1]], rot: n[2], scale: [n[3], n[4]], c: k[0], f: k[1], v: k[2], ext: rest.slice(i).join(' ') };
}
type Body = { t: 'brush'; faces: Face[] } | Omit<Patch, keyof Child> | Omit<Terrain, keyof Child> | { t: 'unknown' };
function body(x: Lexer): Body {
  const t = x.peek();
  if (t === '(') { const faces: Face[] = []; while (x.peek() === '(') faces.push(face(x)); x.want('}'); return { t: 'brush', faces }; }
  if (t === 'patchDef2') {
    x.next(); x.want('{'); const tex = x.next(); x.want('(');
    const w = x.num(), h = x.num(), c = x.num(), f = x.num(), v = x.num(), ext = x.until(')'); x.want('(');
    const pts: PatchPoint[] = [];
    for (let i = 0; i < w; i++) { x.want('('); for (let j = 0; j < h; j++) { x.want('('); pts.push({ p: [x.num(), x.num(), x.num()], uv: [x.num(), x.num()] }); x.want(')'); } x.want(')'); }
    x.want(')'); x.want('}'); x.want('}'); return { t: 'patch', tex, w, h, c, f, v, ext, pts };
  }
  if (t === 'terrainDef') {
    x.next(); x.want('{'); const w = x.num(), h = x.num(), flags = x.num(), origin: V3 = [x.num(), x.num(), x.num()], cells: TerrainCell[] = [], heights: number[] = [], marks: string[] = [];
    x.want('{'); while (x.peek() !== '}') { const fl: V2 = [x.num(), x.num()]; x.want('('); const tex = x.next(), n = Array.from({ length: 9 }, () => x.num()), ext = x.until(')'); cells.push({ flags: fl, tex, shift: [n[0], n[1]], rot: n[2], size: n[3], scale: [n[4], n[5]], c: n[6], f: n[7], v: n[8], ext }); }
    x.want('}'); x.want('{'); while (x.peek() !== '}') { heights.push(x.num()); marks.push(x.line()); }
    x.want('}'); x.want('}'); x.want('}');
    if (heights.length !== w * h) x.fail(`terrain has ${heights.length} heights, expected ${w * h}`);
    return { t: 'terrain', w, h, flags, origin, cells, heights, marks };
  }
  let d = 1; while (d) { const k = x.next(); if (!k) x.fail('unclosed brace'); if (k === '{') d++; else if (k === '}') d--; } return { t: 'unknown' };
}

export function parseMap(s: string): MapFile {
  const x = new Lexer(s), objs: Obj[] = [], walls = new Map<Obj, WallNote>(); let id = 1, end = 0;
  for (;;) {
    const at = end; x.i = at; const t = x.next(); if (!t) break; if (t !== '{') x.fail(`expected {, found ${t}`);
    const [head, en] = notes(s.slice(at, x.i)), e: Entity = { t: 'ent', id: id++, ord: objs.length, kv: [], head, kvRaw: '', tail: '', ...(en.g ? { g: en.g } : {}) }; if (en.wall) walls.set(e, en.wall); objs.push(e); end = x.i; let last: Item | null = null;
    for (;;) {
      const k = x.next();
      if (k[0] === '"') { const v = x.next(); if (v[0] !== '"') x.fail('expected a quoted value'); e.kv.push([k.slice(1, -1), v.slice(1, -1)]); if (last) throw new Error(`Line ${s.slice(0, x.i).split('\n').length}: key after a brush`); e.kvRaw += s.slice(end, x.i); end = x.i; }
      else if (k === '{') { const b = body(x), [raw, k] = notes(s.slice(end, x.i)); last = { id: id++, ord: objs.length, ent: e.id, ...b, raw, ...(k.g ? { g: k.g } : {}) } as Item; if (k.wall) walls.set(last, k.wall); objs.push(last); end = x.i; }
      else if (k === '}') { e.tail = s.slice(end, x.i); end = x.i; break; }
      else x.fail(k ? `unexpected ${k}` : 'unclosed entity');
    }
  }
  return { objs: rejoin(leaves(smartBlocks(objs)), walls), tail: s.slice(end), eol: s.includes('\r\n') ? '\r\n' : '\n' };
}

/** Doors of a building are entities, so they stand at the end of the file. They come back out of the building. */
function leaves(objs: Obj[]): Obj[] {
  const sums = new Set<string>(), drop = new Set<number>(); for (const o of objs) if (o.t === 'smart') sums.add(sumOf(o.raw!)); const out: Obj[] = [];
  for (const o of objs) { if (o.t === 'ent') { const m = /\r?\n\/\/ @leaf (\w+)(?=\r?\n)/.exec(o.head || ''); if (m) { if (sums.has(m[1])) { drop.add(o.id); continue; } out.push({ ...o, head: o.head!.replace(m[0], '') }); continue; } } else if (drop.has(o.ent)) continue; out.push(o); } return out;
}
const sumOf = (raw: string) => /"sum":"(\w+)"/.exec(raw)?.[1] || '';
/** Gives cut walls their memory back. Without it, or if it is damaged, the pieces are ordinary brushes. */
function rejoin(objs: Obj[], walls: Map<Obj, WallNote>): Obj[] {
  if (!walls.size) return objs; const by = new Map<number, CutWall>(), world = objs.find(o => o.t === 'ent')?.id || 1; for (const k of walls.values()) if (k.data && !by.has(k.id)) try { const w: CutWall = { id: k.id, next: k.data.next, orig: k.data.orig.map(o => ({ i: o.i, ent: world, faces: o.f.map(l => face(new Lexer(l + '\n'))) })), open: k.data.open }; if (w.orig.every(o => o.faces.length > 3) && w.open.every(g => g.p.length === 3 && g.n.length === 3 && g.w > 0 && g.h > 0)) by.set(k.id, w); } catch { /* damaged */ }
  for (const o of objs) { const k = walls.get(o), w = k && by.get(k.id); if (!w) continue; o.cut = { w, part: k.part }; if (o.t !== 'ent' && k.part[0] === 'w') { const q = w.orig.find(x => 'w' + x.i === k.part); if (q) { q.ent = o.ent; if (o.g) q.g = o.g; } } } return objs;
}
/** A building is saved as ordinary brushes behind a comment holding its description. If another
 *  editor touched the brushes the check no longer fits, and they simply stay brushes. */
function smartBlocks(objs: Obj[]) {
  const out: Obj[] = [];
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i], front = o.t === 'ent' ? '' : o.raw!.slice(0, o.raw!.indexOf('{')), tag = front.includes(STONES) ? STONES : SMART, at = front.indexOf(tag);
    if (at >= 0 && o.t !== 'ent') {
      const line = o.raw!.slice(at + tag.length).split(/\r?\n/, 1)[0];
      try {
        const { n, sum, data } = JSON.parse(line), part = objs.slice(i, i + n) as Item[], raw = part.map(p => p.raw).join('');
        if (part.length === n && part.every(p => p.t === 'brush' && p.ent === o.ent) && hash(squash(raw.slice(raw.indexOf(line) + line.length))) === sum) { out.push({ t: tag === STONES ? 'stones' : 'smart', id: o.id, ord: o.ord, ent: o.ent, data, raw, ...(o.g ? { g: o.g } : {}) } as Item); i += n - 1; continue; }
      } catch { /* not ours any more: keep the brushes */ }
      out.push({ ...o, raw: o.raw!.replace(tag + line, `// ${tag === STONES ? 'wall' : 'building'}, edited elsewhere`) }); continue;
    }
    out.push(o);
  }
  return out;
}

const V = (p: V3) => `( ${num(p[0])} ${num(p[1])} ${num(p[2])} )`;
/** How far apart a face's light points are, if it says so itself. Smaller means sharper shadows. */
export const densityOf = (ext: string): number | null => { const v = parseFloat(/surfaceDensity\s+([\d.]+)/i.exec(ext)?.[1] || ''); return v > 0 ? v : null; };
export const withDensity = (ext: string, v: number | null) => (ext.replace(/\s*surfaceDensity\s+[\d.]+/i, '') + (v ? ` surfaceDensity ${v}` : '')).trim();
export const writeFace = (f: Face) => `${V(f.p[0])} ${V(f.p[1])} ${V(f.p[2])} ${f.tex} ${num(f.shift[0])} ${num(f.shift[1])} ${num(f.rot)} ${num(f.scale[0])} ${num(f.scale[1])} ${f.c} ${f.f} ${f.v}${f.ext ? ' ' + f.ext : ''} `;
const writeBrush = (faces: Face[], n: string) => `{${n}${faces.map(f => writeFace(f) + n).join('')}}`;
export function writeItem(o: Item, n: string, generate: (b: Building) => { faces: Face[] }[]): string {
  if (o.raw !== undefined) return o.raw;
  switch (o.t) {
    case 'brush': return n + writeBrush(o.faces, n);
    case 'smart': { const b = generate(o.data).map(x => writeBrush(x.faces, n)).join(n), c = generate(o.data).length; return `${n}${SMART}${JSON.stringify({ n: c, sum: hash(squash(b)), data: o.data })}${n}${b}`; }
    case 'stones': { const l = stonesOf(o.data), b = l.map(x => writeBrush(x.faces, n)).join(n); return `${n}${STONES}${JSON.stringify({ n: l.length, sum: hash(squash(b)), data: o.data })}${n}${b}`; }
    case 'patch': return `${n} {${n}  patchDef2${n}  {${n}   ${o.tex}${n}   ( ${o.w} ${o.h} ${o.c} ${o.f} ${o.v} ${o.ext} )${n}(${n}${Array.from({ length: o.w }, (_, i) => `( ${o.pts.slice(i * o.h, i * o.h + o.h).map(q => `( ${num(q.p[0])} ${num(q.p[1])} ${num(q.p[2])} ${q.uv[0].toFixed(6)} ${q.uv[1].toFixed(6)} )`).join(' ')} )${n}`).join('')})${n}  }${n} }`;
    case 'terrain': return `${n} {${n}  terrainDef${n}  {${n}   ${o.w} ${o.h} ${o.flags}${n}   ${o.origin.map(v => v.toFixed(6)).join(' ')}${n}\t\t{${n}${o.cells.map(c => `\t\t\t${c.flags.join(' ')} ( ${c.tex} ${num(c.shift[0])} ${num(c.shift[1])} ${c.rot.toFixed(2)} ${num(c.size)} ${num(c.scale[0])} ${num(c.scale[1])} ${c.c} ${c.f} ${c.v} ${c.ext ? c.ext + ' ' : ''})${n}`).join('')}\t\t}${n}\t\t{${n}${o.heights.map((h, i) => `\t\t\t${h.toFixed(6)} ${o.marks[i] || '( ) ( )'}${n}`).join('')}\t\t}${n}  }${n} }`;
    case 'unknown': return '';
  }
}
export function writeMap(m: { objs: Iterable<Obj>; tail: string; eol: string }, generate: (b: Building) => { faces: Face[] }[], doors?: (b: Building) => DoorEnt[]): string {
  const n = m.eol, ents: Entity[] = [], kids = new Map<number, Item[]>(), out: string[] = [];
  for (const o of m.objs) if (o.t === 'ent') ents.push(o); else { const k = kids.get(o.ent); if (k) k.push(o); else kids.set(o.ent, [o]); }
  const by = (a: Obj, b: Obj) => a.ord - b.ord, told = new Set<number>(), leaf: string[] = [];
  const mark = (o: Obj) => { let s = o.g ? `${n}// @group ${JSON.stringify({ id: o.g.id, name: o.g.name })}` : ''; if (o.cut) { const { w, part } = o.cut, first = !told.has(w.id); told.add(w.id); s += `${n}// @wall ${JSON.stringify({ id: w.id, part, ...(first ? { data: { next: w.next, orig: w.orig.map(q => ({ i: q.i, f: q.faces.map(f => writeFace(f).trim()) })), open: w.open } } : {}) })}`; } return s; };
  for (const e of ents.sort(by)) {
    out.push(mark(e)); out.push(e.head ?? (out.length ? n : '') + '{', e.kvRaw ?? e.kv.map(([k, v]) => `${n}"${k}" "${v}"`).join(''));
    for (const o of (kids.get(e.id) || []).sort(by)) { const t = writeItem(o, n, generate); out.push(mark(o), t); if (o.t === 'smart' && doors) for (const d of doors(o.data)) leaf.push(`${n}${LEAF}${sumOf(t)}${n}{${d.kv.map(([k, v]) => `${n}"${k}" "${v}"`).join('')}${n}${writeBrush(d.leaf, n)}${n}${writeBrush(d.hinge, n)}${n}}`); }
    out.push(e.tail ?? n + '}');
  }
  return out.join('') + leaf.join('') + (m.tail || n);
}
/** Drops the stored text of an object that is about to change. */
export function touched<T extends Obj>(o: T): T { const c = { ...o } as T & { raw?: string; kvRaw?: string }; delete c.raw; if (c.t === 'ent') delete c.kvRaw; return c; }
export const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
export const toLatin1 = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) > 255 ? 63 : s.charCodeAt(i); return b; };
