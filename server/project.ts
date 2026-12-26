/**
 * The history of one map in one SQLite file (.mohedit): where it began, every step, snapshots, named versions,
 * compiles, and every door and window with the wall it was cut into. The .map next to it is complete without it.
 *
 * Steps form a tree. Undo only moves the place we are at, so nothing that was undone is lost.
 */
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { existsSync, rmSync } from 'node:fs';
import { pack, packState, unpack, unpackState, cleanPack, openingsOf, type Packed, type Start, type StartKind, type StepInfo, type Swap, type Version } from '../src/core/history.ts';
import type { Obj } from '../src/core/map.ts';
import type { CutWall } from '../src/core/cutwall.ts';

const FORMAT = 1, SNAP = 100, TABLES: Record<string, string> = {
  meta: 'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  steps: 'CREATE TABLE steps (id INTEGER PRIMARY KEY, parent INTEGER NOT NULL, time INTEGER NOT NULL, label TEXT NOT NULL, data BLOB)',
  snapshots: 'CREATE TABLE snapshots (step INTEGER PRIMARY KEY, data BLOB NOT NULL)',
  openings: 'CREATE TABLE openings (id TEXT PRIMARY KEY, kind TEXT NOT NULL, x REAL, y REAL, z REAL, width REAL, height REAL, opens INTEGER, original TEXT NOT NULL)',
  versions: 'CREATE TABLE versions (id INTEGER PRIMARY KEY, step INTEGER NOT NULL, name TEXT NOT NULL, time INTEGER NOT NULL)',
  compiles: 'CREATE TABLE compiles (id INTEGER PRIMARY KEY, step INTEGER NOT NULL, quality TEXT NOT NULL, time INTEGER NOT NULL, bsp TEXT NOT NULL)',
};
const zip = (v: unknown) => deflateRawSync(JSON.stringify(v), { level: 4 }), unzip = (b: Uint8Array, max = 512 << 20) => JSON.parse(inflateRawSync(b, { maxOutputLength: max }).toString('utf8')), copy = (b: unknown) => Buffer.from(b as Uint8Array);
export interface Meta { start: Start; name: string; head: number; saved: number; savedSum: string; tail: string; eol: string; nextId: number; pak: string; src: string; token: string }
const FRESH = { head: 0, saved: -1, savedSum: '', token: '', pak: '', src: '' };
export interface Begin { start: Start; name: string; tail: string; eol: string; nextId: number; pak?: string; src?: string; state: Packed }
export interface Step extends StepInfo { data: Packed }

export class Project {
  path: string; db: DatabaseSync; steps = new Map<number, StepInfo>(); private walls = new Map<string, CutWall>();
  private constructor(path: string, db: DatabaseSync) { this.path = path; this.db = db; }
  static open(path: string): Project {
    if (!existsSync(path)) throw new Error('There is no such history file.'); const db = new DatabaseSync(path, { defensive: true });
    try { checkTables(db); db.exec('PRAGMA synchronous=NORMAL'); const p = new Project(path, db); if (p.get('format') !== FORMAT) throw new Error('This history file was made by a newer editor.'); for (const r of db.prepare('SELECT id, parent, time, label FROM steps ORDER BY id').all() as unknown as StepInfo[]) p.steps.set(r.id, { ...r }); if (!p.steps.has(p.meta.head)) throw new Error('This history file is damaged.'); return p; } catch (e) { db.close(); throw e; }
  }
  static create(path: string, b: Begin): Project {
    rmSync(path, { force: true }); const db = new DatabaseSync(path, { defensive: true }); db.exec('PRAGMA page_size=4096; PRAGMA synchronous=NORMAL;' + Object.values(TABLES).join(';')); const p = new Project(path, db), time = Date.now();
    p.all(() => { p.set({ ...FRESH, start: b.start, name: b.name, tail: b.tail, eol: b.eol, nextId: b.nextId, pak: b.pak || '', src: b.src || '' }); p.put('format', FORMAT); db.prepare('INSERT INTO steps VALUES (0, -1, ?, ?, NULL)').run(time, 'Start'); db.prepare('INSERT INTO snapshots VALUES (0, ?)').run(zip(b.state)); }); p.steps.set(0, { id: 0, parent: -1, time, label: 'Start' }); return p;
  }
  close() { this.db.close(); }
  /** All of it or nothing. */
  all<T>(f: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try { const r = f(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  private get(k: string): unknown { const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined; return r && JSON.parse(r.value); }
  private put(k: string, v: unknown) { this.db.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v)); }
  private kept: Meta | null = null;
  get meta(): Meta { return this.kept ||= Object.fromEntries((this.db.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]).map(r => [r.key, JSON.parse(r.value)])) as unknown as Meta; }
  set(m: Partial<Meta>) { for (const [k, v] of Object.entries(m)) this.put(k, v); this.kept = null; }

  /* ---- steps ---- */
  add(s: Step) {
    const had = this.steps.get(s.id); if (had) { if (had.parent === s.parent) return; throw new Error('This step exists already.'); }
    if (!Number.isInteger(s.id) || s.id < 1 || !this.steps.has(s.parent)) throw new Error('The step before this one is missing.'); this.db.prepare('INSERT INTO steps VALUES (?, ?, ?, ?, ?)').run(s.id, s.parent, s.time, s.label, zip(s.data)); this.steps.set(s.id, { id: s.id, parent: s.parent, time: s.time, label: s.label });
    this.set({ head: s.id, nextId: s.data.swaps.reduce((m, x) => Math.max(m, x[0] + 1), this.meta.nextId) });
  }
  /** Turning the wheel makes the last step longer instead of adding new ones. */
  amend(id: number, data: Packed) { for (const s of this.steps.values()) if (s.parent === id) throw new Error('Only the last step can grow.'); if (!id || !this.steps.has(id)) throw new Error('There is no such step.'); this.db.prepare('UPDATE steps SET data = ? WHERE id = ?').run(zip(data), id); this.db.prepare('DELETE FROM snapshots WHERE step = ?').run(id); }
  move(id: number) { if (!this.steps.has(id)) throw new Error('There is no such step.'); this.set({ head: id }); }
  swaps(id: number): Swap[] { const r = this.db.prepare('SELECT data FROM steps WHERE id = ?').get(id) as { data: Uint8Array | null } | undefined; return r?.data ? unpack(unzip(copy(r.data)), this.walls) : []; }
  /** From the start to this step, both included. */
  line(id: number): number[] { const r: number[] = []; for (let s = this.steps.get(id); s; s = this.steps.get(s.parent)) { r.push(s.id); if (r.length > this.steps.size) throw new Error('This history file is damaged.'); } return r.reverse(); }
  /** What comes after a step, along the branch that was worked on last. */
  ahead(id: number): number[] { const next = new Map<number, number>(); for (const s of this.steps.values()) next.set(s.parent, Math.max(next.get(s.parent) || 0, s.id)); const r: number[] = []; for (let n = next.get(id); n; n = next.get(n)) r.push(n); return r; }
  stateAt(id: number): Obj[] {
    const line = this.line(id), has = new Set((this.db.prepare('SELECT step FROM snapshots').all() as { step: number }[]).map(r => r.step)); let i = line.length - 1; while (i >= 0 && !has.has(line[i])) i--; if (i < 0) throw new Error('This history file is damaged.');
    const r = this.db.prepare('SELECT data FROM snapshots WHERE step = ?').get(line[i]) as { data: Uint8Array }, m = new Map(unpackState(unzip(copy(r.data)), this.walls).map(o => [o.id, o])); for (const s of line.slice(i + 1)) for (const [id, , b] of this.swaps(s)) if (b) m.set(id, b); else m.delete(id); return [...m.values()];
  }
  /** A full copy now and then, so a long history opens fast. */
  snapshot(force = false) { const h = this.meta.head, has = new Set((this.db.prepare('SELECT step FROM snapshots').all() as { step: number }[]).map(r => r.step)); let n = 0; for (const s of this.line(h).reverse()) { if (has.has(s)) break; n++; } if (n < (force ? 1 : SNAP)) return false; this.db.prepare('INSERT OR REPLACE INTO snapshots VALUES (?, ?)').run(h, zip(packState(this.stateAt(h)))); return true; }
  /** What changes between two steps, as the state it leads to. */
  between(from: number, to: number): Swap[] {
    const a = this.line(from), b = this.line(to); let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; const net = new Map<number, Swap>(), put = (id: number, x: Obj | undefined, y: Obj | undefined) => { const h = net.get(id); if (h) h[2] = y; else net.set(id, [id, x, y]); };
    for (const s of a.slice(k).reverse()) for (const [id, x, y] of this.swaps(s)) put(id, y, x); for (const s of b.slice(k)) for (const [id, x, y] of this.swaps(s)) put(id, x, y); return [...net.values()];
  }
  /** The steps around one, with their contents: enough for Undo and Redo without asking again. */
  around(id: number, n = 60): { undo: Step[]; redo: Step[] } {
    let room = 24 << 20; const size = this.db.prepare('SELECT length(data) AS n FROM steps WHERE id = ?'), take = (l: number[]) => { const r: Step[] = []; for (const s of l.slice(0, n)) { room -= ((size.get(s) as { n: number }).n || 0) * 6; if (room < 0) break; r.push({ ...this.steps.get(s)!, data: pack(this.swaps(s)) }); } return r; };
    return { undo: take(this.line(id).slice(1).reverse()).reverse(), redo: take(this.ahead(id)) };
  }
  /** May this one step be taken back while the later ones stay? */
  alone(id: number): { swaps?: Packed; why?: string } {
    const line = this.line(this.meta.head), i = line.indexOf(id); if (i < 1) return { why: 'This step is not part of the current map.' }; const mine = this.swaps(id), ids = new Set(mine.map(s => s[0]));
    for (const s of line.slice(i + 1)) if (this.swaps(s).some(x => ids.has(x[0]))) return { why: `"${this.steps.get(s)!.label}" (step ${s}) changed the same things later.` }; return { swaps: pack(mine.map(([a, b, c]) => [a, c, b])) };
  }

  /* ---- versions, compiles, openings ---- */
  versions(): Version[] { return (this.db.prepare('SELECT id, step, name, time FROM versions ORDER BY id').all() as unknown as Version[]).map(v => ({ ...v })); }
  name(step: number, name: string) { if (!this.steps.has(step)) throw new Error('There is no such step.'); this.db.prepare('DELETE FROM versions WHERE step = ?').run(step); if (name) this.db.prepare('INSERT INTO versions (step, name, time) VALUES (?, ?, ?)').run(step, name.slice(0, 120), Date.now()); }
  compiled(step: number, quality: string, bsp: string) { if (!this.steps.has(step)) throw new Error('There is no such step.'); this.db.prepare('INSERT INTO compiles (step, quality, time, bsp) VALUES (?, ?, ?, ?)').run(step, quality, Date.now(), bsp); }
  compileOf(bsp: string) { const r = this.db.prepare('SELECT step, quality, time FROM compiles WHERE bsp = ? ORDER BY id DESC').get(bsp) as { step: number; quality: string; time: number } | undefined; return r ? { ...r } : null; }
  /** Writes down every door and window with the brushes its wall had before. */
  listOpenings(objs = this.stateAt(this.meta.head)) { const l = openingsOf(objs), q = this.db.prepare('INSERT INTO openings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'); this.all(() => { this.db.exec('DELETE FROM openings'); for (const o of l) q.run(o.key, o.kind, ...o.at, o.w, o.h, o.opens ? 1 : 0, JSON.stringify(o.orig)); }); return l.length; }

  /** Every state and step as text, for changing names all through a copy. Nothing else may be changed. */
  rewrite(fn: (s: string) => string) { for (const [t, k] of [['steps', 'id'], ['snapshots', 'step']]) { const put = this.db.prepare(`UPDATE ${t} SET data = ? WHERE ${k} = ?`); for (const r of this.db.prepare(`SELECT ${k} AS k, data FROM ${t} WHERE data IS NOT NULL`).all() as { k: number; data: Uint8Array }[]) { const s = inflateRawSync(copy(r.data)).toString('utf8'), n = fn(s); if (n !== s) put.run(deflateRawSync(n, { level: 4 }), r.k); } } }
  /** A copy in one tidy file. */
  copyTo(path: string) { rmSync(path, { force: true }); this.db.prepare('VACUUM INTO ?').run(path); }
  /** What goes to other people: everything, or only the map as it is with its doors and windows. */
  share(path: string, name: string, mode: 'full' | 'openings') {
    let p: Project; if (mode === 'full') { this.copyTo(path); p = Project.open(path); p.set({ token: '', name, saved: -1, savedSum: '' }); } else { const { tail, eol, nextId, pak } = this.meta; p = Project.create(path, { start: { kind: 'shared', name }, name, tail, eol, nextId, pak, state: packState(this.stateAt(this.meta.head)) }); }
    try { p.listOpenings(); p.db.exec('VACUUM'); } finally { p.close(); }
  }
}
function checkTables(db: DatabaseSync) {
  const l = db.prepare('SELECT type, name, sql FROM sqlite_schema').all() as { type: string; name: string; sql: string | null }[], tables = l.filter(r => r.type === 'table');
  if (tables.length !== Object.keys(TABLES).length || tables.some(t => TABLES[t.name] !== t.sql) || l.some(r => r.type !== 'table' && !(r.type === 'index' && r.sql === null))) throw new Error('This is not a history file of this editor.');
}

const KINDS: StartKind[] = ['new', 'source', 'bsp', 'autosave', 'file', 'map', 'shared'], MAX = 256 << 20;
/**
 * Copies someone else's history into a new file of our own. Theirs is only read, in memory, with nothing in it
 * allowed to run; every object is checked and built anew, and what a step replaced is worked out here, not believed.
 */
export function adopt(bytes: Uint8Array, path: string): Project {
  if (bytes.length > MAX) throw new Error('This history file is too large.'); if (Buffer.from(bytes.subarray(0, 15)).toString('latin1') !== 'SQLite format 3') throw new Error('This is not a history file of this editor.');
  const db = new DatabaseSync(':memory:', { defensive: true, allowExtension: false }), damaged = () => new Error('This history file is damaged.'); let mine: Project | null = null;
  try {
    try { db.deserialize(bytes); db.exec('PRAGMA trusted_schema=OFF; PRAGMA cell_size_check=ON; PRAGMA query_only=ON'); checkTables(db); if ((db.prepare('PRAGMA quick_check(1)').get() as Record<string, unknown>)?.quick_check !== 'ok') throw damaged(); } catch (e) { throw /history file/.test((e as Error).message) ? e : damaged(); }
    let room = MAX; const open = (b: unknown): unknown => { if (!(b instanceof Uint8Array)) throw damaged(); let t: Buffer; try { t = inflateRawSync(b, { maxOutputLength: Math.max(1, room) }); } catch { throw new Error('This history file is damaged or too large.'); } room -= t.length; try { return JSON.parse(t.toString('utf8')); } catch { throw damaged(); } };
    const text = (v: unknown, max: number, re = /^[^\x00-\x1f\x7f]*$/) => typeof v === 'string' && re.test(v) ? v.slice(0, max) : '', count = (q: string) => Number((db.prepare(q).get() as { n: number }).n); if (count('SELECT count(*) AS n FROM steps') > 50000 || count('SELECT count(*) AS n FROM versions') > 5000) throw new Error('This history file is too large.');
    const raw = new Map((db.prepare('SELECT key, value FROM meta WHERE length(value) < 100000 LIMIT 100').all() as { key: string; value: string }[]).map(r => [r.key, r.value])), get = (k: string): unknown => { try { return JSON.parse(raw.get(k) ?? 'null'); } catch { return null; } };
    if (get('format') !== FORMAT) throw new Error('This history file was made by a newer editor.');
    const rows = (db.prepare('SELECT id, parent, time, label FROM steps ORDER BY id').all() as unknown as StepInfo[]), kids = new Map<number, StepInfo[]>(), time = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0 ? v as number : 0, known = new Set<number>();
    for (const r of rows) { if (!Number.isSafeInteger(r.id) || (r.id === 0 ? r.parent !== -1 : r.id < 0 || !known.has(r.parent))) throw damaged(); known.add(r.id); if (r.id) { const k = kids.get(r.parent); if (k) k.push(r); else kids.set(r.parent, [r]); } } if (!known.has(0)) throw damaged();
    const first = db.prepare('SELECT data FROM snapshots WHERE step = 0').get() as { data: unknown } | undefined, now = new Map<number, Obj>(); if (!first) throw damaged(); let next = 1; const step = (l: [number, Obj | undefined][]): Swap[] => {
      const out = new Map<number, Swap>(); let entGone = false; for (const [id, b] of l) { const a = now.get(id); if (!a && !b) continue; if (out.has(id)) throw damaged(); out.set(id, [id, a, b]); next = Math.max(next, id + 1); if (b) now.set(id, b); else now.delete(id); if (a?.t === 'ent' && b?.t !== 'ent') entGone = true; }
      for (const [, , b] of out.values()) if (b && b.t !== 'ent' && now.get(b.ent)?.t !== 'ent') throw damaged(); if (entGone) for (const o of now.values()) if (o.t !== 'ent' && now.get(o.ent)?.t !== 'ent') throw damaged(); return [...out.values()];
    };
    const start0 = step(cleanPack(open(first.data))), s = get('start') as { kind?: StartKind; name?: string } | null, eol = get('eol') === '\r\n' ? '\r\n' : '\n', name = text(get('name'), 60, /^[\w-]+$/) || 'shared';
    mine = Project.create(path, { start: { kind: KINDS.includes(s?.kind as StartKind) ? s!.kind! : 'shared', name: text(s?.name, 200) }, name, tail: text(get('tail'), 100000, /^\s*$/) || eol, eol, nextId: 1, pak: text(get('pak'), 200, /^[^\/\\\x00-\x1f]*\.pk3$/i), state: pack(start0) }); const me = mine, one = db.prepare('SELECT data FROM steps WHERE id = ?'), put = me.db.prepare('INSERT INTO steps VALUES (?, ?, ?, ?, ?)');
    me.all(() => {
      /* Walk the tree with one state, going forward into each branch and back out of it. */
      const todo: ({ in: StepInfo } | { out: Swap[] })[] = [...(kids.get(0) || [])].reverse().map(r => ({ in: r }));
      while (todo.length) { const t = todo.pop()!; if ('out' in t) { for (const [id, a] of t.out) if (a) now.set(id, a); else now.delete(id); continue; } const r = t.in, sw = step(cleanPack(open((one.get(r.id) as { data: unknown }).data))), label = text(r.label, 200) || 'Change'; put.run(r.id, r.parent, time(r.time), label, zip(pack(sw))); me.steps.set(r.id, { id: r.id, parent: r.parent, time: time(r.time), label }); todo.push({ out: sw }); for (const k of [...(kids.get(r.id) || [])].reverse()) todo.push({ in: k }); }
      const head = get('head'); if (!me.steps.has(head as number)) throw damaged(); me.set({ head: head as number, nextId: next });
      for (const v of db.prepare('SELECT step, name, time FROM versions ORDER BY id').all() as unknown as Version[]) { const n = text(v.name, 120); if (n && me.steps.has(v.step)) me.db.prepare('INSERT INTO versions (step, name, time) VALUES (?, ?, ?)').run(v.step, n, time(v.time)); }
    });
    me.snapshot(); return me;
  } catch (e) { if (mine) { mine.close(); rmSync(path, { force: true }); } throw e; } finally { db.close(); }
}
