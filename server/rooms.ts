/**
 * The open maps. Each one is a room: the server holds the map, puts the changes of everybody in it in order and writes
 * each one to the history file at once. Nothing is lost when a room closes. docs/LIVE.md has the rules.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Project } from './project.ts'; import { scope } from './paks.ts';
import { Doc, type Tx } from '../src/core/doc.ts';
import { pack, packState, diff, type Start, type Swap, type Version } from '../src/core/history.ts';
import { parseMap, latin1, toLatin1, type Obj } from '../src/core/map.ts';
import { Refused, type Change, type Heard, type Presence, type Room, type RoomInfo, type Rooms, type Who } from '../src/core/rooms.ts';

/** How many numbers one participant gets for new objects at a time. */
export const SPAN = 1 << 20;
export interface Places { maps: string; work: string; /** Is this a name for a map? Throws if not. */ mapName: (n: string) => string; /** How long an empty room stays open, in ms. */ idle?: number; /** A map was saved under another key: what else belongs to it goes along. */ moved?: (from: string, to: string) => void; /** The map that had a name gave way to another one and lives on as a working file. */ replaced?: (key: string, now: string) => void; /** A map was opened or made. */ opened?: (r: OpenMap) => void }
export interface Next { undo: string; redo: string }
type Redo = { sid: number; /** It was taken back by a step of its own. Bringing it back takes back that one. */ back: boolean };
const sum = (b: Uint8Array) => createHash('sha256').update(b).digest('hex'), two = (v: number) => String(v).padStart(2, '0');
export const stamp = () => { const t = new Date(); return `${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}`; };
const changed = (n: number) => `The .map file was changed outside the editor (${n} object${n > 1 ? 's' : ''}). That is now a step in the history.`;
const same = (a: Obj | undefined, b: Obj | undefined) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));
const top = (objs: Iterable<Obj>) => { let n = 0; for (const o of objs) n = Math.max(n, o.id, Math.ceil(o.ord), o.g?.id || 0, o.cut?.w.id || 0); return n; };

export class OpenMap implements Room {
  key: string; p: Project; doc = new Doc(); seq = 0; /** New for each time the room opens: a change number from before says nothing. */ life: string = randomUUID(); note = '';
  people = new Map<string, Presence>(); private ears = new Set<(e: Heard) => void>();
  /** Who made a step, which step took back which, and what each one can bring back. Only for as long as the room is open. */
  owner = new Map<number, string>(); undoOf = new Map<number, number>(); redos = new Map<string, Redo[]>();
  /** The last change of every object, and whose direct edit it was, for changes that were made before they had arrived. */
  private last = new Map<number, { seq: number; by: string }>(); private blocks = new Map<string, [number, number]>(); private cursors = new Map<string, number>(); private next = 1; private used = 1; private snap: NodeJS.Timeout | null = null;
  /** Somebody lost the connection and may come back with numbers of their own, so those stay reserved. */ lost = false; /** Made only to look at a map. If nothing happens, it goes away again. */ passing = false; viewers = 0; empty: NodeJS.Timeout | null = null;
  constructor(key: string, p: Project) { this.key = key; this.p = p; this.load(); }
  private load() { const m = this.p.meta; this.doc.load({ objs: this.p.stateAt(m.head), tail: m.tail, eol: m.eol }); this.doc.at = m.head; this.used = this.next = Math.max(m.nextId, top(this.doc.objs.values()) + 1); }
  get name() { return this.p.meta.name; } get pak() { return this.p.meta.pak; } get src() { return this.p.meta.src; } get look() { return scope(this.pak, this.key); } get head() { return this.p.meta.head; }
  /** The step at which nothing is unsaved, or -1. A new or freshly opened map has nothing to save yet. */
  get clean() { const m = this.p.meta; return m.saved >= 0 ? m.saved : /^(new|map)$/.test(m.start.kind) ? 0 : -1; }
  info(): RoomInfo { return { key: this.key, name: this.name, dirty: this.head !== this.clean, people: [...this.people.values()].map(p => p.who), objects: this.doc.objs.size }; }
  listen(fn: (e: Heard) => void) { this.ears.add(fn); return () => { this.ears.delete(fn); }; }
  tell(e: Heard) { for (const f of [...this.ears]) try { f(e); } catch (x) { console.error(x); } }

  /* ---- people ---- */
  /** Someone comes in. `had` are numbers from before the connection broke; they are kept if they are still free. */
  enter(who: Who, had?: [number, number]): [number, number] {
    if (this.empty) { clearTimeout(this.empty); this.empty = null; } if (!this.people.has(who.id)) { this.people.set(who.id, { who, doing: '', held: [] }); this.tell({ people: this.crowd() }); }
    if (had && !this.blocks.has(who.id) && Number.isSafeInteger(had[0]) && had[0] > 0 && had[1] - had[0] === SPAN && had[1] <= this.next && ![...this.blocks.values()].some(b => b[0] < had[1] && had[0] < b[1])) this.blocks.set(who.id, had); return this.blocks.get(who.id) || this.block(who);
  }
  /** Numbers for new objects, walls and groups that nobody else uses. The file remembers how far they were given away, for when the server stops without a word. */
  block(who: Who): [number, number] { const b: [number, number] = [this.next, this.next + SPAN]; this.p.set({ nextId: b[1] }); this.next = b[1]; this.blocks.set(who.id, b); this.cursors.delete(who.id); return b; }
  exit(who: Who, lost = false) {
    const b = this.blocks.get(who.id); if (!this.people.delete(who.id)) return; this.blocks.delete(who.id); this.cursors.delete(who.id); this.redos.delete(who.id);
    if (lost) this.lost = true; else if (b && b[1] === this.next && !this.lost) try { this.p.set({ nextId: Math.max(this.used, b[0]) }); this.next = Math.max(this.used, b[0]); } catch (e) { console.error('Leaving a map:', e); } this.tell({ people: this.crowd() });
  }
  crowd() { return [...this.people.values()]; }
  alone(who: Who) { for (const k of this.people.keys()) if (k !== who.id) return false; return true; }
  private holder(ids: Iterable<number>, who: Who) { for (const p of this.people.values()) if (p.who.id !== who.id && p.held.length) { const h = new Set(p.held); for (const i of ids) if (h.has(i)) return p.who; } return null; }
  presence(p: Presence) { const h = this.holder(p.held, p.who), now = this.people.get(p.who.id); if (!now) return; this.people.set(p.who.id, { who: now.who, doing: String(p.doing).slice(0, 80), held: h ? [] : [...p.held] }); this.tell({ people: this.crowd() }); if (h) throw new Refused(`${h.name} is moving this right now.`); }

  /* ---- changes ---- */
  edit(who: Who, label: string, fn: (t: Tx) => void): Change | null {
    const d = this.doc, had = this.blocks.get(who.id) || this.block(who), at = this.cursors.get(who.id) ?? had[0]; d.nextId = d.nextOrd = at;
    try { return this.run(who, label, fn); } finally { this.cursors.set(who.id, Math.max(d.nextId, d.nextOrd)); if (Math.max(d.nextId, d.nextOrd) > had[1] - SPAN / 2) this.block(who); }
  }
  /** A step from a tab, which has applied it already. `seen` is the last change the tab knew then, `into` the step it wants to make longer. */
  take(who: Who, label: string, list: [number, Obj | undefined][], seen: number, into = 0): Change | null {
    const [a, b] = this.blocks.get(who.id) || [0, 0]; for (const [id] of list) { const l = this.last.get(id); if (l && l.seq > seen && l.by !== who.id) throw new Refused(this.doc.objs.has(id) ? 'Someone else changed the same thing first.' : 'Someone else deleted it first.'); if (!this.doc.objs.has(id) && (id < a || id >= b)) throw new Refused('Someone else deleted it first.'); }
    return this.run(who, label, t => { for (const [id, o] of list) if (o) t.set(o, true); else t.del(id); }, { seen, into, direct: true });
  }
  private run(who: Who, label: string, fn: (t: Tx) => void, o: { seen?: number; into?: number; direct?: boolean; undoes?: number; redoes?: number } = {}): Change | null {
    const d = this.doc, p = this.p, t = d.begin(); let list: Swap[];
    try {
      fn(t); list = [...t.swaps.values()].filter(([, a, b]) => a !== b); if (!list.length) return null; this.check(who, list, o.undoes !== undefined || o.redoes !== undefined || (o.seen ?? this.seq) < this.seq); label = label.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) || 'Change'; const time = Date.now(), head = this.head;
      if (o.into && o.into === head && head !== p.meta.saved && this.owner.get(head) === who.id && !p.ahead(head).length) {
        const m = new Map(p.swaps(head).map(s => [s[0], [...s] as Swap])); for (const s of list) { const h = m.get(s[0]); if (h) h[2] = s[2]; else m.set(s[0], s); } p.all(() => p.amend(head, pack(m.values())));
        return this.done({ kind: 'amend', who, entry: { sid: head, label: p.steps.get(head)!.label, swaps: list }, parent: p.steps.get(head)!.parent, time }, !!o.direct);
      }
      const sid = [...p.steps.keys()].reduce((a, b) => Math.max(a, b)) + 1; try { p.all(() => p.add({ id: sid, parent: head, time, label, data: pack(list) })); } catch (e) { p.steps.delete(sid); throw e; }
      this.owner.set(sid, who.id); if (o.undoes !== undefined) this.undoOf.set(sid, o.undoes); if (o.direct || (o.undoes === undefined && o.redoes === undefined)) this.redos.delete(who.id);
      return this.done({ kind: 'step', who, entry: { sid, label, swaps: list }, parent: head, time, ...(o.undoes !== undefined ? { took: o.undoes } : {}), ...(o.redoes !== undefined ? { gave: o.redoes } : {}) }, !!o.direct);
    } catch (e) { d.reset(); throw e; } finally { d.open = null; }
  }
  /** Rules that hold whoever made the change. `late`: others may have changed something it did not know of. */
  private check(who: Who, list: Swap[], late: boolean) {
    const h = this.holder(list.map(s => s[0]), who); if (h) throw new Refused(`${h.name} is moving this right now.`); const gone = new Set<number>(), walls = new Map<number, string>();
    for (const [id, a, b] of list) { if (b && b.t !== 'ent' && this.doc.objs.get(b.ent)?.t !== 'ent') throw new Refused('What it belongs to was deleted.'); if (a?.t === 'ent' && b?.t !== 'ent') gone.add(id); if (late) for (const o of [a, b]) if (o?.cut) walls.set(o.cut.w.id, ''); }
    if (gone.size || walls.size) for (const o of this.doc.objs.values()) { if (o.t !== 'ent' && gone.has(o.ent)) throw new Refused('Something else was put into it meanwhile.'); if (o.cut && walls.has(o.cut.w.id)) { const w = JSON.stringify(o.cut.w), k = walls.get(o.cut.w.id); if (!k) walls.set(o.cut.w.id, w); else if (k !== w) throw new Refused('The same wall was changed meanwhile.'); } }
  }
  private done(c: Omit<Change, 'seq'>, direct = false): Change {
    const x: Change = { ...c, seq: ++this.seq }; for (const [id, , b] of c.entry.swaps) { this.last.set(id, { seq: x.seq, by: direct ? c.who.id : '' }); this.used = Math.max(this.used, id + 1); if (b) this.used = Math.max(this.used, (b.g?.id || 0) + 1, (b.cut?.w.id || 0) + 1, Math.ceil(b.ord) + 1); } this.doc.at = this.head; this.doc.open = null;
    this.snap ||= setTimeout(() => { this.snap = null; if (this.p.db.isOpen) try { this.p.snapshot(); } catch (e) { console.error(e); } }, 50); this.tell({ change: x }); return x;
  }
  private move(who: Who, to: number, label: string, o: { took?: number; gave?: number } = {}): Change {
    const from = this.head, list = this.p.between(from, to); const h = this.holder(list.map(s => s[0]), who); if (h) throw new Refused(`${h.name} is moving something in it right now.`);
    this.p.move(to); for (const [id, , b] of list) this.doc.swap(id, b); return this.done({ kind: 'head', who, entry: { sid: to, label, swaps: list }, parent: from, time: Date.now(), ...o });
  }

  /* ---- back and forth ---- */
  label(sid: number) { return this.p.steps.get(sid)?.label || ''; }
  /** Steps of those who have left belong to every tab. Claude only ever takes back its own. */
  private may(who: Who, sid: number) { const o = this.owner.get(sid); return o === who.id || (who.kind === 'tab' && (o === undefined || !this.people.has(o))); }
  /** The step plain Undo would take back: one's own last one that still counts. 0 if there is none. */
  private mine(who: Who): number { const gone = new Set<number>(); for (let s = this.p.steps.get(this.head); s && s.id > 0; s = this.p.steps.get(s.parent)) { if (gone.has(s.id)) continue; const u = this.undoOf.get(s.id); if (u !== undefined) { gone.add(u); continue; } if (this.may(who, s.id)) return s.id; } return 0; }
  private ahead(who: Who) { const n = this.p.ahead(this.head)[0]; return n && this.may(who, n) ? n : 0; }
  /** What Undo and Redo would do for this one. */
  can(who: Who): Next { const u = this.mine(who), r = this.redos.get(who.id)?.at(-1), n = r ? 0 : this.ahead(who); return { undo: u ? this.label(u) : '', redo: r ? this.label(r.back ? this.undoOf.get(r.sid)! : r.sid) : n ? this.label(n) : '' }; }
  /** Why the map is not as step `sid` left it, or '' if it is. */
  private later(who: Who, sid: number, ids: Set<number>) { const line = this.p.line(this.head), i = line.indexOf(sid); for (const s of line.slice(i + 1).reverse()) if (this.p.swaps(s).some(x => ids.has(x[0]))) { const o = this.people.get(this.owner.get(s) || ''); return `"${this.label(s)}" (step ${s}${o && o.who.id !== who.id ? ', ' + o.who.name : ''}) changed the same things later.`; } return 'The same things were changed later.'; }
  /** At the end of the history this only moves back. With later steps on top it becomes a new step that does the opposite. */
  private back(who: Who, sid: number, label: string, o: { undoes?: number; redoes?: number }): Change {
    if (sid === this.head) return this.move(who, this.p.steps.get(sid)!.parent, label, o.redoes !== undefined ? { gave: o.redoes } : { took: sid }); const sw = this.p.swaps(sid);
    if (sw.some(([id, , b]) => !same(this.doc.objs.get(id), b))) throw new Refused(this.later(who, sid, new Set(sw.map(s => s[0]))));
    const c = this.run(who, label, t => { for (const [id, a] of sw) if (a) t.set(a, true); else t.del(id); }, { undoes: sid, ...(o.redoes !== undefined ? { redoes: o.redoes } : {}) }); if (!c) throw new Refused('That step changed nothing.'); return c;
  }
  undo(who: Who, sid?: number): Change {
    const id = sid ?? this.mine(who); if (!id) throw new Refused(sid === undefined ? 'There is nothing of yours to undo.' : 'This is where the map began.'); if (sid !== undefined && !this.p.line(this.head).includes(id)) throw new Refused('This step is not part of the current map.'); if (who.kind === 'claude' && !this.may(who, id)) throw new Refused('Someone else made this step.');
    const c = this.back(who, id, sid === undefined ? 'Undo ' + this.label(id) : `Undo only step ${id}`, {}), l = this.redos.get(who.id) || []; l.push(c.kind === 'head' ? { sid: id, back: false } : { sid: c.entry.sid, back: true }); this.redos.set(who.id, l); return c;
  }
  redo(who: Who): Change {
    const l = this.redos.get(who.id), r = l?.at(-1); if (!r) { const n = this.ahead(who); if (!n) throw new Refused('There is nothing to redo.'); return this.move(who, n, 'Redo ' + this.label(n), { gave: n }); }
    const own = r.back ? this.undoOf.get(r.sid)! : r.sid, label = 'Redo ' + this.label(own); let c: Change | null;
    if (r.back) c = this.back(who, r.sid, label, { redoes: own }); else if (this.p.steps.get(r.sid)!.parent === this.head) c = this.move(who, r.sid, label, { gave: r.sid });
    else { const sw = this.p.swaps(r.sid); if (sw.some(([id, a]) => !same(this.doc.objs.get(id), a))) throw new Refused('The same things were changed since.'); c = this.run(who, this.label(own), t => { for (const [id, , b] of sw) if (b) t.set(b, true); else t.del(id); }, { redoes: r.sid }); if (!c) throw new Refused('That step changed nothing.'); }
    l!.pop(); return c;
  }
  /** To any step. Alone, the map just goes there and later steps stay ahead. With others in the room it is a new step, so that nobody's work disappears under them. */
  jump(who: Who, to: number): Change | null {
    if (!this.p.steps.has(to)) throw new Refused('There is no such step.'); if (to === this.head) return null; this.redos.delete(who.id); if (this.alone(who)) return this.move(who, to, 'Back to step ' + to);
    const net = this.p.between(this.head, to); return this.run(who, `Back to step ${to}`, t => { for (const [id, , b] of net) if (b) t.set(b, true); else t.del(id); });
  }

  /** This room is a copy of another one, which `who` leaves for it. Numbers, order and Undo go on as they were. */
  follow(r: OpenMap, who: Who) { this.seq = r.seq; this.owner = new Map(r.owner); this.undoOf = new Map(r.undoOf); this.redos.set(who.id, [...r.redos.get(who.id) || []]); const b = r.blocks.get(who.id), at = r.cursors.get(who.id); if (at) this.cursors.set(who.id, at); this.enter(who, b); }
  steps() { const on = new Set(this.p.line(this.head)); return [...this.p.steps.values()].map(s => ({ ...s, on: on.has(s.id) })); }
  versions(): Version[] { return this.p.versions(); }
  version(_: Who | null, step: number, name: string) { if (!this.p.steps.has(step)) throw new Refused('There is no such step.'); this.p.name(step, String(name).replace(/[\x00-\x1f\x7f]/g, ' ').trim()); this.tell({ about: true }); }
  compiled(step: number, quality: string, bsp: string) { if (!this.p.steps.has(step)) throw new Refused('There is no such step.'); this.p.compiled(step, String(quality).slice(0, 20), bsp); this.passing = false; }
  /** The .map says something else than what was saved: that becomes a step after the saved one. The map only goes there if nothing newer is in the way. */
  outside(file: string, stay = false): number {
    const p = this.p, b = readFileSync(file), s = sum(b), m = p.meta; if (m.saved < 0 || s === m.savedSum) return 0; const at = m.head, now = parseMap(latin1(b)), d = diff(p.stateAt(m.saved), now.objs, this.next), was = m.saved;
    p.all(() => { if (d.swaps.length) { const id = [...p.steps.keys()].reduce((a, b) => Math.max(a, b)) + 1; p.add({ id, parent: was, time: Date.now(), label: 'Changed outside the editor', data: pack(d.swaps) }); p.set({ saved: id }); if (stay || at !== was) p.move(at); } p.set({ savedSum: s, nextId: Math.max(d.nextId, this.next), ...(stay ? {} : { tail: now.tail, eol: now.eol }) }); }); if (!stay) { this.doc.tail = now.tail; this.doc.eol = now.eol; }
    if (!stay && at === was) this.load(); else this.used = this.next = Math.max(this.next, d.nextId); return d.swaps.length;
  }
  /** Goes to the step that was saved. */
  toSaved() { const m = this.p.meta; if (m.saved >= 0 && m.head !== m.saved) { this.p.move(m.saved); this.load(); this.life = randomUUID(); } }
  close() {
    if (this.snap) clearTimeout(this.snap); this.snap = null; if (this.empty) clearTimeout(this.empty); this.ears.clear(); const bare = this.passing && this.p.steps.size === 1 && !this.p.versions().length;
    if (!bare && this.p.db.isOpen) try { if (!this.lost) this.p.set({ nextId: this.used }); this.p.snapshot(); } catch (e) { console.error('Closing a map:', e); } if (this.p.db.isOpen) this.p.close(); if (bare) rmSync(this.p.path, { force: true });
  }
}

export class MapRooms implements Rooms {
  private x: Places; private rooms = new Map<string, OpenMap>(); private olds = new Map<string, string>();
  constructor(x: Places) { this.x = x; mkdirSync(x.work, { recursive: true }); mkdirSync(x.maps, { recursive: true }); }
  /** 'm:' is the file next to a saved map, 'w:' a working file. */
  fileOf(key: string) { const m = /^([mw]):([\w~-]{1,100})$/.exec(key); if (!m) throw new Refused('There is no such map.'); return join(m[1] === 'm' ? this.x.maps : this.x.work, m[2] + '.mohedit'); }
  private fresh(name: string) { const base = `${name.replace(/[^\w-]/g, '_').slice(0, 60) || 'untitled'}~${stamp()}`; let k = `w:${base}`; for (let i = 2; existsSync(this.fileOf(k)); i++) k = `w:${base}-${i}`; return k; }
  list() { return [...this.rooms.values()].map(r => r.info()); }
  /** The room of a key, opened if need be, without anyone in it. */
  at(key: string): OpenMap {
    while (!this.rooms.has(key) && this.olds.has(key)) key = this.olds.get(key)!; const open = this.rooms.get(key); if (open && existsSync(open.p.path)) return open; if (open) this.shut(open); const f = this.fileOf(key), map = join(this.x.maps, key.slice(2) + '.map'); let r: OpenMap | null = null, note = '';
    if (key[0] === 'm') {
      if (!existsSync(map)) throw new Refused('There is no such map.');
      if (existsSync(f)) try { const p = Project.open(f); try { r = new OpenMap(key, p); if (p.meta.saved < 0) p.set({ saved: p.meta.head }); const n = r.outside(map); if (n) note = changed(n); } catch (e) { r = null; p.close(); throw e; } }
        catch (e) { const to = join(this.x.work, `${key.slice(2)}~${stamp()}.broken`); renameSync(f, to); console.error('History set aside:', (e as Error).message); note = 'Its history file could not be read, so it was set aside and a new history begins. The map itself is complete.'; }
      if (!r) { const b = readFileSync(map), d = new Doc(); d.load(parseMap(latin1(b))); const p = this.begin(f, d, key.slice(2), { kind: 'map', name: key.slice(2) + '.map' }); p.set({ saved: 0, savedSum: sum(b) }); r = new OpenMap(key, p); r.passing = true; }
    } else { if (!existsSync(f)) throw new Refused('There is no such map.'); r = new OpenMap(key, Project.open(f)); }
    r.note = note; this.rooms.set(key, r); this.idle(r); this.x.opened?.(r); return r;
  }
  /** For "Open" in a tab: the saved state, read from the disk again. If somebody works on it, it stays as it is, and what other programs wrote is a step on the side. */
  saved(key: string): OpenMap {
    const r = this.at(key), map = join(this.x.maps, r.key.slice(2) + '.map'); if (!r.people.size && !r.viewers) { this.shut(r); const n = this.at(r.key); n.toSaved(); return n; }
    if (r.key[0] === 'm' && existsSync(map)) { const n = r.outside(map, true); if (n) { r.note = changed(n); r.tell({ about: true }); } } return r;
  }
  private begin(file: string, d: Doc, name: string, start: Start, pak = '', src = '') { return Project.create(file, { start, name, tail: d.tail, eol: d.eol, nextId: d.nextId, pak, src, state: packState(d.objs.values()) }); }
  open(key: string, who: Who, had?: [number, number]): OpenMap { const r = this.at(key); if (who.kind === 'claude') r.passing = false; r.enter(who, had); return r; }
  create(name: string, text: string, who: Who, from: { pak?: string; src?: string; start?: Start } = {}): OpenMap {
    const d = new Doc(); d.load(parseMap(text)); const key = this.fresh(name), r = new OpenMap(key, this.begin(this.fileOf(key), d, name.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 60) || 'untitled', from.start || { kind: 'new', name: '' }, from.pak, from.src)); r.passing = who.kind === 'tab'; this.rooms.set(key, r); r.enter(who); this.x.opened?.(r); return r;
  }
  leave(key: string, who: Who, lost = false) { const r = this.rooms.get(key) || this.rooms.get(this.now(key)); if (!r) return; r.exit(who, lost); this.idle(r); }
  /** Tells everybody that own objects are different now: of one map, or those for all. */
  objects(key: string) { for (const r of this.rooms.values()) if (!key || r.key === key) { if (key) r.passing = false; r.tell({ objects: true }); } }
  /** The key a map has now. */
  now(key: string) { while (!this.rooms.has(key) && this.olds.has(key)) key = this.olds.get(key)!; return key; }
  /** An empty room stays open a little, for whoever only loads the page again. */
  idle(r: OpenMap) { if (r.people.size || r.viewers) return; if (r.empty) clearTimeout(r.empty); r.empty = setTimeout(() => { r.empty = null; if (!r.people.size && !r.viewers && this.rooms.get(r.key) === r) this.shut(r); }, this.x.idle ?? 60000); r.empty.unref(); }
  shut(r: OpenMap) { this.rooms.delete(r.key); for (const [a, b] of [...this.olds]) if (b === r.key) this.olds.delete(a); r.close(); }
  /** The server stops. Tabs that are open come back later, so their numbers stay theirs. */
  stop() { for (const r of [...this.rooms.values()]) { if (r.people.size) r.lost = true; this.shut(r); } }
  shutAll() { for (const r of [...this.rooms.values()]) this.shut(r); }

  save(key: string, who: Who, name: string, over = false): { key: string; name: string } {
    const r = this.at(key), n = this.x.mapName(name), to = 'm:' + n, map = join(this.x.maps, n + '.map'), target = to === r.key ? null : this.rooms.get(to); if (to !== r.key && existsSync(map) && !over) throw new Refused('A map with this name exists already.'); if (target && (target.people.size || target.viewers)) throw new Refused('A map with this name is open right now. Choose another name.');
    const text = toLatin1(r.doc.text()); parseMap(latin1(text)); if (target) this.shut(target); if (to === r.key && existsSync(map)) r.outside(map, true); const write = () => { writeFileSync(map + '.tmp', text); renameSync(map + '.tmp', map); }, step = r.head, s = sum(text); r.passing = false;
    if (to === r.key) { write(); r.p.set({ saved: step, savedSum: s, name: n }); r.p.listOpenings([...r.doc.objs.values()]); r.tell({ about: true }); return { key: to, name: n }; }
    /* The history moves next to the map. One that was there already is kept in the work folder. */
    const f = this.fileOf(to), tmp = join(this.x.work, `saving-${randomUUID()}.tmp`); r.p.copyTo(tmp); write(); if (existsSync(f)) { const k = this.fresh(n + '-replaced'); renameSync(f, this.fileOf(k)); this.x.replaced?.(to, k); } renameSync(tmp, f); const p = Project.open(f); p.set({ saved: step, savedSum: s, name: n }); p.listOpenings([...r.doc.objs.values()]);
    if (r.key[0] === 'w') { const old = r.key, was = r.p; r.p = p; r.key = to; this.rooms.delete(old); this.rooms.set(to, r); this.olds.set(old, to); was.close(); rmSync(was.path, { force: true }); this.x.moved?.(old, to); r.tell({ about: true }); return { key: to, name: n }; }
    /* A saved map under another name: the one who saves goes on in the copy, others stay. */
    this.x.moved?.(r.key, to); const c = new OpenMap(to, p); c.follow(r, who); this.rooms.set(to, c); r.exit(who); if (!r.people.size && !r.viewers) r.toSaved(); this.idle(r); return { key: to, name: n };
  }
}
