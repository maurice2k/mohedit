/**
 * What the history file stores, without the file itself: packing changes, checking objects that come from
 * someone else's file, comparing two versions of a map, and listing doors and windows.
 */
import { parseMap, writeFace, writeItem, type Obj, type Entity, type Item, type Face, type Group } from './map.ts';
import type { CutWall, Gap } from './cutwall.ts';
import { cleanMasonry, stonesOf, type Masonry } from './masonry.ts';
import { frame, along, floorZ, fitOpening, generate, brushesOf, type Building } from './building.ts';
import type { V2, V3 } from './vec.ts';

export type Swap = [number, Obj | undefined, Obj | undefined];
/** Pieces of one wall share its memory. It is stored once and pointed to. */
export interface Packed { walls: CutWall[]; swaps: [number, Stored | null, Stored | null][] }
type Stored = Omit<Obj, 'cut'> & { cut?: { w: number; part: string } };
export interface StepInfo { id: number; parent: number; time: number; label: string }
export interface Version { id: number; step: number; name: string; time: number }
export type StartKind = 'new' | 'source' | 'bsp' | 'autosave' | 'file' | 'map' | 'shared';
export interface Start { kind: StartKind; name: string; sum?: string }

export function pack(swaps: Iterable<Swap>): Packed {
  const walls: CutWall[] = [], at = new Map<CutWall, number>();
  const one = (o: Obj | undefined): Stored | null => { if (!o) return null; if (!o.cut) return o as Stored; let i = at.get(o.cut.w); if (i === undefined) { at.set(o.cut.w, i = walls.length); walls.push(o.cut.w); } return { ...o, cut: { w: i, part: o.cut.part } } as Stored; };
  const list: Packed['swaps'] = []; for (const [id, a, b] of swaps) if (a || b) list.push([id, one(a), one(b)]); return { walls, swaps: list };
}
export const packState = (objs: Iterable<Obj>) => { const l: Swap[] = []; for (const o of objs) l.push([o.id, undefined, o]); return pack(l); };
/** `known` keeps one copy of each wall across several packs. */
export function unpack(p: Packed, known = new Map<string, CutWall>()): Swap[] {
  const walls = p.walls.map(w => { const k = JSON.stringify(w), h = known.get(k); if (h) return h; known.set(k, w); return w; });
  const one = (o: Stored | null): Obj | undefined => o ? (o.cut ? { ...o, cut: { w: walls[o.cut.w], part: o.cut.part } } : o) as Obj : undefined;
  return p.swaps.map(([id, a, b]) => [id, one(a), one(b)]);
}
export const unpackState = (p: Packed, known?: Map<string, CutWall>) => unpack(p, known).map(s => s[2]!);

/* ---- doors and windows ---- */
export interface OpeningInfo { key: string; kind: 'door' | 'window'; at: V3; w: number; h: number; opens: boolean; /** An opening in a remembered wall, or in a building. */ gap?: { wall: number; i: number }; smart?: { id: number; open: number }; orig: string[][] }
export function openingsOf(objs: Iterable<Obj>): OpeningInfo[] {
  const out: OpeningInfo[] = [], seen = new Set<number>();
  for (const o of objs) {
    if (o.cut && !seen.has(o.cut.w.id)) { const w = o.cut.w; seen.add(w.id); const orig = w.orig.map(q => q.faces.map(f => writeFace(f).trim())); for (const g of w.open) out.push({ key: `w${w.id}.${g.i}`, kind: g.kind, at: [g.p[0], g.p[1], g.z + g.h / 2], w: g.w, h: g.h, opens: !!g.leaf, gap: { wall: w.id, i: g.i }, orig }); }
    if (o.t === 'smart') for (const p of o.data.open) { const f = frame(o.data, p.k); if (!f) continue; const c = fitOpening(o.data, p, f), q = along(f.o, f.d, c.u); out.push({ key: `b${o.id}.${p.id}`, kind: p.kind, at: [q[0], q[1], floorZ(o.data, f.s) + c.sill + c.h / 2], w: c.w, h: c.h, opens: !!p.leaf, smart: { id: o.id, open: p.id }, orig: [] }); }
  }
  return out;
}

/* ---- the map file was changed by another program ---- */
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const written = (o: Obj) => squash(o.t === 'ent' ? '' : o.raw ?? writeItem(o, '\n', brushesOf));
/** Does the file still say what the object said? Things without stored text are compared by what would be written. */
const same = (a: Obj, b: Obj) => { const eq = (x: unknown, y: unknown) => JSON.stringify(plain(x)) === JSON.stringify(plain(y)), kept = (x?: string, y?: string) => x === undefined || x === y; if (a.ord !== b.ord || !eq([a.g, a.cut], [b.g, b.cut])) return false; if (a.t === 'ent' || b.t === 'ent') return a.t === 'ent' && b.t === 'ent' && eq(a.kv, b.kv) && kept(a.head, b.head) && kept(a.kvRaw, b.kvRaw) && kept(a.tail, b.tail); return a.ent === b.ent && kept(a.raw, b.raw) && written(a) === written(b); };
/** Keys in a fixed order, so objects made in different places compare equal. */
function plain(v: unknown): unknown { if (Array.isArray(v)) return v.map(plain); if (v && typeof v === 'object') { const o: Record<string, unknown> = {}; for (const k of Object.keys(v).sort()) { const x = (v as Record<string, unknown>)[k]; if (x !== undefined) o[k] = plain(x); } return o; } return v; }
/** The longest run of numbers that already stand in order: those objects keep their place. */
function inOrder(l: number[]): Set<number> { const tail: number[] = [], from: number[] = []; l.forEach((v, i) => { let a = 0, b = tail.length; while (a < b) { const m = (a + b) >> 1; if (l[tail[m]] < v) a = m + 1; else b = m; } from[i] = a ? tail[a - 1] : -1; tail[a] = i; }); const r = new Set<number>(); for (let i = tail.at(-1) ?? -1; i >= 0; i = from[i]) r.add(i); return r; }
/**
 * What turns `old` into `now`. `now` comes fresh from a file, so its numbers mean nothing: things are matched by
 * their text, and entities also by kind and order. What stays the same keeps its number and is not mentioned.
 */
export function diff(old: Obj[], now: Obj[], nextId: number): { swaps: Swap[]; nextId: number } {
  const by = (a: Obj, b: Obj) => a.ord - b.ord, oldE = old.filter((o): o is Entity => o.t === 'ent').sort(by), nowE = now.filter((o): o is Entity => o.t === 'ent').sort(by), like = new Map<Obj, Obj>(), used = new Set<Obj>();
  const cls = (e: Entity) => e.kv.find(k => k[0].toLowerCase() === 'classname')?.[1] || '', link = (l: Obj[], m: Obj[], key: (o: Obj) => string) => { const pool = new Map<string, Obj[]>(); for (const o of l) if (!used.has(o)) { const k = key(o), x = pool.get(k); if (x) x.push(o); else pool.set(k, [o]); } for (const n of m) { if (like.has(n)) continue; const o = pool.get(key(n))?.shift(); if (o) { like.set(n, o); used.add(o); } } };
  link(oldE, nowE, o => JSON.stringify((o as Entity).kv)); link(oldE, nowE, o => cls(o as Entity));
  const kids = (l: Obj[]) => { const m = new Map<number, Item[]>(); for (const o of l) if (o.t !== 'ent') { const x = m.get(o.ent); if (x) x.push(o); else m.set(o.ent, [o]); } for (const x of m.values()) x.sort(by); return m; }, A = kids(old), B = kids(now), text = (o: Obj) => { return written(o); }, body = (o: Obj) => { const { id: _i, ord: _o, raw: _r, cut: _c, g: _g, ...rest } = o as Item; delete (rest as Partial<Item>).ent; return JSON.stringify(plain(rest)); };
  for (const e of nowE) { const o = like.get(e), a = (o && A.get(o.id)) || [], b = B.get(e.id) || []; link(a, b, text); link(a, b, body); }
  const ids = new Map<number, number>(), swaps: Swap[] = []; for (const n of now) { const o = like.get(n); ids.set(n.id, o ? o.id : nextId++); }
  const place = (l: Obj[], had: Obj[]) => { const keep = inOrder(l.map(n => like.get(n)?.ord ?? -Infinity)); let last = had.reduce((m, o) => Math.min(m, o.ord), 0) - 1; const out: number[] = []; for (let i = 0; i < l.length;) { const o = like.get(l[i]); if (o && keep.has(i)) { out.push(last = o.ord); i++; continue; } let j = i; while (j < l.length && !(like.get(l[j]) && keep.has(j))) j++; const end = j < l.length ? like.get(l[j])!.ord : last + (j - i) + 1; for (let k = i; k < j; k++) out.push(last + (end - last) * (k - i + 1) / (j - i + 1)); last = out.at(-1)!; i = j; } return out; };
  const settle = (l: Obj[], had: Obj[]) => { const ord = place(l, had); l.forEach((n, i) => { const o = like.get(n), m = { ...n, id: ids.get(n.id)!, ord: ord[i] } as Obj; if (m.t !== 'ent') m.ent = ids.get(m.ent)!; if (!o) swaps.push([m.id, undefined, m]); else if (!same(o, m)) swaps.push([m.id, o, m]); }); };
  settle(nowE, oldE); for (const e of nowE) { const o = like.get(e); settle(B.get(e.id) || [], (o && A.get(o.id)) || []); }
  for (const o of old) if (!used.has(o)) swaps.push([o.id, o, undefined]); return { swaps, nextId };
}

/* ---- objects out of a file someone else made ---- */
const bad = (m: string): never => { throw new Error('This history file is damaged: ' + m); };
type R = Record<string, unknown>;
const rec = (v: unknown): R => v && typeof v === 'object' && !Array.isArray(v) ? v as R : bad('an object is missing'), arr = (v: unknown, max: number): unknown[] => Array.isArray(v) && v.length <= max ? v : bad('a list is missing or too long');
const nu = (v: unknown, lo = -1e9, hi = 1e9): number => typeof v === 'number' && v >= lo && v <= hi ? v : bad('a number is out of range'), int = (v: unknown, lo = 0, hi = 2 ** 40): number => Number.isInteger(nu(v, lo, hi)) ? v as number : bad('a number is not whole');
const at = (v: unknown): number => nu(v, -262144, 262144), v3 = (v: unknown, f = at): V3 => { const a = arr(v, 3); return a.length === 3 ? [f(a[0]), f(a[1]), f(a[2])] : bad('a point is incomplete'); }, v2 = (v: unknown, f = nu as (v: unknown) => number): V2 => { const a = arr(v, 2); return a.length === 2 ? [f(a[0]), f(a[1])] : bad('a point is incomplete'); };
const str = (v: unknown, re: RegExp, max: number): string => typeof v === 'string' && v.length <= max && re.test(v) ? v : bad('a text has characters that do not belong there');
const TEX = /^[^\s"{}()\\\x00-\x1f\x7f][^\s"{}()\x00-\x1f\x7f]*$/, WORDS = /^[^"{}\r\n\x00-\x08\x0e-\x1f\x7f]*$/, VALUE = /^[^"\r\n\x00-\x08\x0e-\x1f\x7f]*$/;
const tex = (v: unknown) => str(v, TEX, 128), flag = (v: unknown) => int(v, -(2 ** 32), 2 ** 32);
const faces = (v: unknown): Face[] => { const l = arr(v, 512).map(x => { const f = rec(x), p = arr(f.p, 3); if (p.length !== 3) bad('a face is incomplete'); return { p: [v3(p[0]), v3(p[1]), v3(p[2])] as [V3, V3, V3], tex: tex(f.tex), shift: v2(f.shift), rot: nu(f.rot), scale: v2(f.scale), c: flag(f.c), f: flag(f.f), v: nu(f.v), ext: str(f.ext, WORDS, 400) }; }); return l.length > 3 ? l : bad('a brush has too few sides'); };
const leafOf = (v: unknown) => { const l = rec(v); return { tex: tex(l.tex), ...(l.double ? { double: true } : {}), ...(l.right ? { right: true } : {}) }; };
const kindOf = (v: unknown) => v === 'door' || v === 'window' ? v : bad('an opening is unknown');
export function cleanWall(v: unknown): CutWall {
  const w = rec(v), group = (g: unknown) => g === undefined ? {} : { g: groupOf(g) };
  return { id: int(w.id), next: int(w.next), orig: arr(w.orig, 4000).map(x => { const o = rec(x); return { i: int(o.i), faces: faces(o.faces), ent: int(o.ent), ...group(o.g) }; }), open: arr(w.open, 1000).map((x): Gap => { const g = rec(x); return { i: int(g.i), kind: kindOf(g.kind), p: v3(g.p), n: v3(g.n, v => nu(v, -1.01, 1.01)), z: at(g.z), w: nu(g.w, 1, 8192), h: nu(g.h, 1, 8192), frame: !!g.frame, tex: tex(g.tex), ...(g.leaf ? { leaf: leafOf(g.leaf) } : {}) }; }) };
}
const groupOf = (v: unknown): Group => { const g = rec(v); return { id: int(g.id), name: str(g.name, /^[^\r\n\x00-\x1f]*$/, 200) }; };
function building(v: unknown): Building {
  const b = rec(v), key = (k: unknown) => str(k, /^[\w:.-]+$/, 40), names = (v: unknown) => Object.fromEntries(Object.entries(rec(v)).slice(0, 20000).map(([k, t]) => [str(k, /^[\w:.,|/-]+$/, 80), tex(t)])), st = int(b.st, 1, 40), pts = arr(b.pts, 256).map(p => v2(p, at)); if (pts.length < 3) bad('a building has no outline');
  const r: Building = { n: int(b.n), z: at(b.z), pts, st, h: nu(b.h, 8, 4096), t: nu(b.t, 1, 512), roof: b.roof === 'flat' || b.roof === 'gable' || b.roof === 'hip' ? b.roof : bad('a roof is unknown'), rh: nu(b.rh, 0, 8192), tex: names(b.tex), paint: names(b.paint), inner: arr(b.inner, 2000).map(x => { const w = rec(x); return { id: int(w.id), s: int(w.s, 0, 40), a: v2(w.a, at), b: v2(w.b, at) }; }), open: arr(b.open, 2000).map(x => { const o = rec(x); return { id: int(o.id), k: key(o.k), kind: kindOf(o.kind), u: at(o.u), w: nu(o.w, 1, 8192), h: nu(o.h, 1, 8192), sill: at(o.sill), ...(o.leaf ? { leaf: leafOf(o.leaf) } : {}) }; }), stairs: arr(b.stairs, 200).map(x => { const s = rec(x); return { id: int(s.id), s: int(s.s, 0, 40), at: v2(s.at, at), dir: int(s.dir, 0, 3), w: nu(s.w, 8, 2048) }; }) };
  try { generate(r); } catch { bad('a building cannot be built'); } return r;
}
const masonry = (v: unknown): Masonry => { const m = cleanMasonry(v); if (!m) return bad('a wall is damaged'); try { stonesOf(m); } catch { bad('a wall cannot be built'); } return m; };
const LONG = 4 << 20;
/** The one object a piece of map text holds. The text is the truth, not what the file claims about it. */
function fromText(raw: unknown, t: string): Item | null { if (typeof raw !== 'string' || raw.length > LONG || /\x00/.test(raw)) return null; try { const m = parseMap(`{\n"classname" "worldspawn"${raw}\n}\n`), o = m.objs[1]; return m.objs.length === 2 && o.t === t && o.raw === raw ? o as Item : null; } catch { return null; } }
/** Builds a clean copy out of nothing but checked values. Throws if anything is wrong. */
export function clean(v: unknown, walls: CutWall[]): Obj {
  const o = rec(v), base = { id: int(o.id, 1), ord: nu(o.ord, -1e12, 1e12), ...(o.g === undefined ? {} : { g: groupOf(o.g) }), ...(o.cut === undefined ? {} : { cut: (() => { const c = rec(o.cut), w = walls[int(c.w, 0, walls.length - 1)]; return { w, part: str(c.part, /^[wo]\d{1,12}$/, 14) }; })() }) };
  if (o.t === 'ent') {
    const kv = arr(o.kv, 4000).map(x => { const p = arr(x, 2); return p.length === 2 ? [str(p[0], VALUE, 1024), str(p[1], VALUE, 65536)] as [string, string] : bad('a key is incomplete'); }), e: Entity = { ...base, t: 'ent', kv }, s = [o.head, o.kvRaw, o.tail];
    if (s.every(x => x === undefined || (typeof x === 'string' && x.length < LONG && !/\x00/.test(x)))) try { const m = parseMap(`${o.head ?? '{'}${o.kvRaw ?? ''}${o.tail ?? '\n}'}`), p = m.objs[0]; if (m.objs.length === 1 && p.t === 'ent' && !m.tail.trim() && (o.kvRaw === undefined ? !p.kv.length : JSON.stringify(p.kv) === JSON.stringify(kv))) { if (o.head !== undefined) e.head = o.head as string; if (o.kvRaw !== undefined) e.kvRaw = o.kvRaw as string; if (o.tail !== undefined) e.tail = o.tail as string; } } catch { /* written anew */ } return e;
  }
  const kid = { ...base, ent: int(o.ent, 1) }, t = o.t; if (o.raw !== undefined && typeof t === 'string') { const p = fromText(o.raw, t); if (p) return { ...p, ...kid } as Obj; if (t === 'unknown') bad('an object is unknown'); }
  if (t === 'brush') return { ...kid, t, faces: faces(o.faces) };
  if (t === 'smart') return { ...kid, t, data: building(o.data) };
  if (t === 'stones') return { ...kid, t, data: masonry(o.data) };
  if (t === 'patch') { const w = int(o.w, 3, 257), h = int(o.h, 3, 257), pts = arr(o.pts, 70000).map(x => { const p = rec(x); return { p: v3(p.p), uv: v2(p.uv) }; }); if (pts.length !== w * h) bad('a patch is incomplete'); return { ...kid, t, tex: tex(o.tex), w, h, c: flag(o.c), f: flag(o.f), v: nu(o.v), ext: str(o.ext, /^[^"{}()\r\n\x00-\x1f]*$/, 400), pts }; }
  if (t === 'terrain') { const w = int(o.w, 2, 257), h = int(o.h, 2, 257), heights = arr(o.heights, 70000).map(at); if (heights.length !== w * h) bad('a terrain is incomplete'); return { ...kid, t, w, h, flags: flag(o.flags), origin: v3(o.origin), heights, marks: arr(o.marks, 70000).map(m => str(m, /^[\w\s()./+-]*$/, 400)), cells: arr(o.cells, 70000).map(x => { const c = rec(x); return { flags: v2(c.flags), tex: tex(c.tex), shift: v2(c.shift), rot: nu(c.rot), size: nu(c.size), scale: v2(c.scale), c: flag(c.c), f: flag(c.f), v: nu(c.v), ext: str(c.ext, /^[^"{}()\r\n\x00-\x1f]*$/, 400) }; }) }; }
  return bad('an object is unknown');
}
/** A pack out of someone else's file. Only what it leaves behind counts; what was there before is known already. */
export function cleanPack(v: unknown): [number, Obj | undefined][] { const p = rec(v), walls = arr(p.walls, 20000).map(cleanWall); return arr(p.swaps, 400000).map(x => { const s = arr(x, 3), id = int(s[0], 1); if (s[2] === null || s[2] === undefined) return [id, undefined]; const o = clean(s[2], walls); return o.id === id ? [id, o] : bad('a number does not fit'); }); }
