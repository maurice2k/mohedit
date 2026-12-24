/** The open map. Objects are never changed in place: an edit swaps them, so undo is a list of swaps. */
import { parseMap, writeMap, touched, get, vecOf, type Obj, type Entity, type Item, type MapFile } from './map.ts';
import { brushesOf, doorsOf, type Ref } from './building.ts';
export interface Sel { ids: Set<number>; face: { id: number; face: number } | null; /** All chosen faces; `face` is the last one. */ faces: { id: number; face: number }[]; part: { id: number; ref: Ref } | null }
type Swap = [number, Obj | undefined, Obj | undefined];
/** One step. `sid` is its number in the history file. */
export interface Entry { sid: number; label: string; swaps: Swap[]; sel: Sel }
/** Hears about every step, so it can be written down. */
export interface Hook { step(e: Entry, parent: number): void; amend(e: Entry, gone: number): void; head(id: number): void; /** May these objects not be changed right now? Then the edit is taken back; the hook tells the user why. */ bars?(ids: number[]): boolean }
export const noSel = (): Sel => ({ ids: new Set(), face: null, faces: [], part: null });
export class Tx {
  swaps = new Map<number, Swap>(); doc: Doc;
  constructor(doc: Doc) { this.doc = doc; }
  /** `same` keeps the saved text: for changes that do not touch what the compiler sees. */
  set(o: Obj, same = false) { const s = this.swaps.get(o.id), n = same ? o : touched(o); if (s) s[2] = n; else this.swaps.set(o.id, [o.id, this.doc.objs.get(o.id), n]); this.doc.swap(o.id, n); }
  del(id: number) { const s = this.swaps.get(id); if (s) s[2] = undefined; else this.swaps.set(id, [id, this.doc.objs.get(id), undefined]); this.doc.swap(id, undefined); }
  add<T extends Obj>(o: Omit<T, 'id' | 'ord'>): T { const n = { ...o, id: this.doc.nextId++, ord: this.doc.nextOrd++ } as T; this.set(n); return n; }
}
export class Doc {
  objs = new Map<number, Obj>(); tail = '\n'; eol = '\n'; nextId = 1; nextOrd = 1; sel = noSel(); world = 0;
  undo: Entry[] = []; redo: Entry[] = []; hook: Hook | null = null; nextStep = 1; /** The step below everything in `undo`. */ base = 0; /** Set for a map that others change too: where its history stands, which need not be one's own last step. */ at: number | null = null; changed: (ids: number[]) => void = () => {}; open: Tx | null = null; private before = noSel();
  load(m: MapFile) { this.objs = new Map(m.objs.map(o => [o.id, o])); this.tail = m.tail; this.eol = m.eol; this.nextId = Math.max(0, ...this.objs.keys()) + 1; this.nextOrd = m.objs.reduce((a, o) => Math.max(a, o.ord), 0) + 1; this.undo = []; this.redo = []; this.base = 0; this.at = null; this.nextStep = 1; this.sel = noSel(); this.world = 0; for (const o of m.objs) if (o.t === 'ent' && get(o, 'classname') === 'worldspawn') { this.world = o.id; break; } if (!this.world) { const w = { t: 'ent', id: this.nextId++, ord: -1, kv: [['classname', 'worldspawn']] } as Entity; this.objs = new Map([[w.id, w], ...this.objs]); this.world = w.id; } }
  text() { return writeMap({ objs: this.objs.values(), tail: this.tail, eol: this.eol }, brushesOf, doorsOf); }
  swap(id: number, o: Obj | undefined) { if (o) this.objs.set(id, o); else this.objs.delete(id); }
  begin() { this.open = new Tx(this); this.before = this.copySel(); return this.open; }
  /** Puts everything back that the running edit changed, so a drag can apply itself afresh. */
  reset() { const t = this.open; if (!t) return; const ids = [...t.swaps.keys()]; for (const [id, a] of t.swaps.values()) this.swap(id, a); t.swaps.clear(); this.changed(ids); }
  touch() { if (this.open) this.changed([...this.open.swaps.keys()]); }
  end(label: string) { const t = this.open; this.open = null; if (!t || !t.swaps.size) return false; const ids = [...t.swaps.keys()]; if (this.hook?.bars?.(ids)) { for (const [id, a] of t.swaps.values()) this.swap(id, a); this.changed(ids); return false; } const parent = this.head, e: Entry = { sid: this.nextStep++, label, swaps: [...t.swaps.values()], sel: this.before }; this.undo.push(e); if (this.undo.length > 300) this.base = this.undo.shift()!.sid; this.redo = []; if (this.at !== null) this.at = e.sid; this.hook?.step(e, parent); this.changed(ids); return true; }
  /** The step the map is at. */
  get head() { return this.at ?? this.undo.at(-1)?.sid ?? this.base; }
  /** A new number for a cut wall or a group. It comes from the same store as those of objects, so two people never pick the same one. */
  fresh() { return this.nextId++; }
  /** The last step became part of the one before it. */
  merged(e: Entry, gone: Entry) { this.nextStep = gone.sid; this.hook?.amend(e, gone.sid); }
  edit(label: string, fn: (t: Tx) => void) { const t = this.begin(); try { fn(t); } catch (e) { this.reset(); this.open = null; throw e; } return this.end(label); }
  private go(from: Doc['undo'], to: Doc['undo'], back: boolean) { const e = from.pop(); if (!e) return false; to.push({ ...e, sel: this.copySel() }); for (const [id, a, b] of e.swaps) this.swap(id, back ? a : b); this.sel = e.sel; this.prune(); this.hook?.head(this.head); this.changed(e.swaps.map(s => s[0])); return true; }
  back() { return this.go(this.undo, this.redo, true); }
  forward() { return this.go(this.redo, this.undo, false); }
  copySel(): Sel { return { ids: new Set(this.sel.ids), face: this.sel.face && { ...this.sel.face }, faces: this.sel.faces.map(f => ({ ...f })), part: this.sel.part && { ...this.sel.part } }; }
  prune() { for (const i of this.sel.ids) if (!this.objs.has(i)) this.sel.ids.delete(i); this.sel.faces = this.sel.faces.filter(f => this.objs.has(f.id)); if (this.sel.face && !this.objs.has(this.sel.face.id)) this.sel.face = this.sel.faces.at(-1) || null; if (this.sel.part && !this.objs.has(this.sel.part.id)) this.sel.part = null; }
  ent(o: Obj) { return (o.t === 'ent' ? o : this.objs.get(o.ent)) as Entity; }
  kids(id: number) { const r: Item[] = []; for (const o of this.objs.values()) if (o.t !== 'ent' && o.ent === id) r.push(o); return r; }
  selected() { return [...this.sel.ids].map(i => this.objs.get(i)!).filter(Boolean); }
  static parse = parseMap;
}
export const originOf = (e: Entity) => vecOf(get(e, 'origin'));
