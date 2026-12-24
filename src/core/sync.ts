/**
 * One tab's copy of a map that lives in the server. Own changes show at once and are sent; the server's order counts.
 * If someone else changed the same objects first, the own change is taken back, and so are later ones that build on it.
 * No browser in here, so that tests can run it.
 */
import { noSel, type Doc, type Entry } from './doc.ts';
import { unpackState, type StepInfo } from './history.ts';
import type { MapFile, Obj, Smart } from './map.ts';
import type { Presence } from './rooms.ts';
import { fromWire, toWire, type About, type After, type Can, type Changed, type Joined, type ToServer, type ToTab } from './wire.ts';

export interface Ears {
  /** An own change could not stay. */ lost?(label: string, why: string): void;
  /** What is being dragged was changed under the cursor, or belongs to someone else. */ stop?(why: string): void;
  /** Someone's finished change is in the map now. */ change?(m: Changed, ids: number[]): void;
  /** Steps, names or people are different. */ news?(): void;
}
interface Pending { n: number; e: Entry; time: number; /** The step to make longer, instead of a new one. */ into?: Entry; sent: boolean }
const same = (a: Obj | undefined, b: Obj | undefined) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b)), meet = (a: Iterable<number>, b: Set<number>) => { for (const i of a) if (b.has(i)) return true; return false; };
export const mapOf = (m: Joined): MapFile => ({ objs: unpackState(m.state!), tail: m.tail, eol: m.eol });

export class Sync {
  doc: Doc; me = ''; about: About = { key: '', name: '', life: '', seq: 0, head: 0, clean: -1, versions: [], steps: [] }; pak = ''; src = ''; seq = 0; ids: [number, number] = [0, 0]; /** Every step, also those still on their way. */ steps = new Map<number, StepInfo>(); people: Presence[] = []; can: Can = { undo: '', redo: '' }; pend: Pending[] = [];
  online = false; readonly view: boolean; private out: (m: ToServer) => void; private on: Ears; private n = 0; private top = 0; private due = false; private guess: number[] = []; private asks = new Map<number, { yes: () => void; no: (e: Error) => void }>(); /** Own steps that were taken back, for the selection Redo brings back. */ private undone = new Map<number, Entry>(); private idle: (() => void)[] = [];
  constructor(doc: Doc, out: (m: ToServer) => void, on: Ears = {}, view = false) {
    this.doc = doc; this.out = out; this.on = on; this.view = view; doc.hook = {
      step: e => { this.pend.push({ n: ++this.n, e, time: Date.now(), sent: false }); this.number(); this.soon(); },
      amend: (e, gone) => { const p = this.pend.at(-1); if (p?.e.sid !== gone) return; const first = this.pend.at(-2); if (first && !first.sent && first.e === e) this.pend.pop(); else p.into = e; this.number(); },
      head: () => {}, bars: ids => this.bars(ids),
    };
  }
  /** The step the map is at, as far as the server has said. */ get head() { return this.about.head; }
  get others() { return this.people.filter(p => p.who.id !== this.me); }
  /** Who holds one of these, if it is not oneself. */ holder(ids: Iterable<number>) { const s = new Set(ids); return this.others.find(p => meet(p.held, s))?.who; }
  private bars(ids: number[]) { const w = this.holder(ids); if (!w && !this.view) return false; setTimeout(() => this.on.stop?.(w ? `${w.name} is moving this right now.` : 'This window only looks.')); return true; }

  /* ---- coming in ---- */
  /** The first state of a map. `map` is what the server knows already because this tab sent it. */
  load(m: Joined, map = mapOf(m)) { this.pend = []; this.undone.clear(); for (const a of this.asks.values()) a.no(new Error('')); this.asks.clear(); this.doc.load(map); this.take(m); this.doc.nextId = this.doc.nextOrd = m.ids[0]; this.number(); }
  private take(m: Joined) { this.me = m.me; this.told(m); this.pak = m.pak; this.src = m.src; this.people = m.people; this.can = m.can; this.ids = m.ids; this.online = true; }
  private told(a: About) { this.about = { key: a.key, name: a.name, life: a.life, seq: a.seq, head: a.head, clean: a.clean, versions: a.versions, steps: [] }; this.seq = a.seq; this.steps = new Map(a.steps.map(s => [s.id, s])); this.top = a.steps.reduce((n, s) => Math.max(n, s.id), 0); this.guess = []; }
  /** The line was broken. The server says how the map is now; what it does not have yet is put on top and sent. */
  back(m: Joined) {
    if (this.doc.open) this.on.stop?.(''); const d = this.doc, touched = new Set<number>(), put = (id: number, o: Obj | undefined) => { d.swap(id, o); touched.add(id); }, first = new Map<number, Obj | undefined>(), old = this.ids; for (const p of this.pend) for (const [id, a] of p.e.swaps) if (!first.has(id)) first.set(id, a); for (const p of [...this.pend].reverse()) for (const [id, a] of p.e.swaps) put(id, a);
    const now = new Map(unpackState(m.state!).map(o => [o.id, o])); for (const id of [...d.objs.keys()]) if (!now.has(id)) put(id, undefined); for (const [id, o] of now) if (!same(d.objs.get(id), o)) put(id, o); d.tail = m.tail; d.eol = m.eol;
    /* Some may have arrived just before the line broke, always the earlier ones. */ let k = this.pend.length; for (; k > 0; k--) { const v = new Map(first); for (const p of this.pend.slice(0, k)) for (const [id, , b] of p.e.swaps) v.set(id, b); if ([...v].every(([id, o]) => same(d.objs.get(id), o))) break; } const there = this.pend.splice(0, k); d.undo = d.undo.filter(e => !there.some(p => p.e === e));
    const keep: Pending[] = [], lost: string[] = []; for (const p of this.pend) { p.sent = false; if (p.e.swaps.every(([id, a]) => same(d.objs.get(id), a)) && p.e.swaps.every(([, , b]) => !b || b.t === 'ent' || p.e.swaps.some(s => s[0] === b.ent && s[2]) || d.objs.get(b.ent)?.t === 'ent')) { for (const [id, , b] of p.e.swaps) put(id, b); keep.push(p); } else { lost.push(p.e.label); d.undo = d.undo.filter(e => e !== p.e); } } this.pend = keep;
    for (const a of this.asks.values()) a.no(new Error('The connection broke. Please try again.')); this.asks.clear(); this.take(m); if (old[0] !== m.ids[0]) d.nextId = d.nextOrd = m.ids[0]; this.number(); this.tidy(touched); d.changed([...touched]); for (const l of lost) this.on.lost?.(l, 'Someone else changed the same thing while this window was not connected.'); this.on.news?.(); this.send(); this.rest();
  }
  down() { this.online = false; for (const p of this.pend) p.sent = false; for (const a of this.asks.values()) a.no(new Error('The connection broke. Please try again.')); this.asks.clear(); this.people = []; this.on.news?.(); }

  /* ---- own changes ---- */
  /** Steps on their way get the numbers they will most likely have. */
  private number() { for (const g of this.guess) this.steps.delete(g); this.guess = []; let n = this.top, h = this.head; for (const p of this.pend) if (!p.into) { p.e.sid = ++n; this.steps.set(n, { id: n, parent: h, time: p.time, label: p.e.label }); this.guess.push(n); h = n; } this.doc.nextStep = n + 1; this.doc.at = h; }
  private soon() { if (!this.due) { this.due = true; queueMicrotask(() => { this.due = false; this.send(); }); } }
  private send() { if (this.online) for (const p of this.pend) if (!p.sent) { p.sent = true; this.out({ t: 'step', n: p.n, seen: this.seq, label: p.e.label, now: toWire(p.e.swaps.map(([id, , b]): After => [id, b])), ...(p.into ? { into: p.into.sid } : {}) }); } }
  /** Resolves once the server has everything. */
  settled(): Promise<void> { if (!this.online) return Promise.reject(new Error('Not connected to the editor. Is it still running?')); return this.pend.length ? new Promise(ok => { this.idle.push(ok); }) : Promise.resolve(); }
  private rest() { if (this.pend.length) return; const l = this.idle; this.idle = []; for (const f of l) f(); }
  /** Undo, redo or going to a step. The server decides; its answer comes as a change like any other. */
  ask(m: { t: 'undo'; sid?: number } | { t: 'redo' } | { t: 'jump'; to: number }): Promise<void> { if (!this.online) return Promise.reject(new Error('Not connected to the editor. Is it still running?')); this.send(); const n = ++this.n; return new Promise((yes, no) => { this.asks.set(n, { yes, no }); this.out({ ...m, n } as ToServer); }); }
  /** Takes back own changes that cannot stay, and all later ones that build on them. */
  private drop(hit: Set<Pending>, why: string): number[] {
    const ids = new Set<number>(), out: Pending[] = []; for (const p of this.pend) if (hit.has(p) || meet(p.e.swaps.map(s => s[0]), ids)) { out.push(p); for (const s of p.e.swaps) ids.add(s[0]); } if (!out.length) return []; if (this.doc.open && meet([...this.doc.open.swaps.keys(), ...this.doc.sel.ids], ids)) this.on.stop?.('');
    for (const p of [...out].reverse()) for (const [id, a] of p.e.swaps) this.doc.swap(id, a); this.pend = this.pend.filter(p => !out.includes(p)); this.doc.undo = this.doc.undo.filter(e => !out.some(p => p.e === e)); this.on.lost?.(out[0].e.label, why); return [...ids];
  }

  /* ---- what the server says ---- */
  /** False if something is missing: then the whole state is needed again. */
  hear(m: ToTab): boolean {
    if (m.t === 'change') {
      if (m.seq !== this.seq + 1) return false; const list = fromWire(m.now), ids = new Set(list.map(x => x[0])), d = this.doc, mine = m.who.id === this.me; if (d.open && meet([...d.open.swaps.keys(), ...d.sel.ids], ids)) this.on.stop?.(mine ? '' : `${m.who.name} changed this just now.`);
      const back = this.drop(new Set(this.pend.filter(p => meet(p.e.swaps.map(s => s[0]), ids))), `${mine ? 'Your undo' : m.who.name} changed the same thing first.`); for (const [id, o] of list) d.swap(id, o); this.seq = m.seq; this.about.head = m.sid; if (m.kind === 'step') this.known({ id: m.sid, parent: m.parent, time: m.time, label: m.label }); this.can = m.can; this.number();
      if (mine) this.choice(m); const all = [...new Set([...back, ...ids])]; this.tidy(all); d.changed(all); if (m.n) { this.asks.get(m.n)?.yes(); this.asks.delete(m.n); } this.on.change?.(m, all); this.rest(); return true;
    }
    if (m.t === 'ok') { const p = this.pend[0]; if (p?.n !== m.n || (m.kind !== 'none' && m.seq !== this.seq + 1)) return false; this.pend.shift(); this.seq = m.seq; this.about.head = m.sid; this.can = m.can; if (m.kind === 'step') { p.e.sid = m.sid; this.known({ id: m.sid, parent: m.parent, time: m.time, label: p.e.label }); } this.number(); this.on.news?.(); this.rest(); return true; }
    if (m.t === 'no') {
      const a = this.asks.get(m.n); if (a) { this.asks.delete(m.n); if (m.why) a.no(new Error(m.why)); else a.yes(); } if (!m.step) return true; for (const [n, x] of [...this.asks]) if (n > m.n) { this.asks.delete(n); x.no(new Error('')); }
      const p = this.pend.find(x => x.n === m.n), ids = p ? this.drop(new Set([p]), m.why) : []; for (const x of this.pend) x.sent = false; this.number(); this.out({ t: 'again' }); this.send(); if (ids.length) { this.tidy(ids); this.doc.changed(ids); } this.on.news?.(); this.rest(); return true;
    }
    if (m.t === 'about') { this.told(m.about); this.can = m.can; this.number(); this.on.news?.(); } else if (m.t === 'people') { this.people = m.people; this.on.news?.(); } else if (m.t === 'ids') { this.ids = m.ids; this.doc.nextId = this.doc.nextOrd = m.ids[0]; } else if (m.t === 'nohold') this.on.stop?.(m.why); return true;
  }
  private known(s: StepInfo) { this.top = Math.max(this.top, s.id); this.guess = this.guess.filter(g => g !== s.id); this.steps.set(s.id, s); }
  /** Undo and Redo bring back what was selected then. */
  private choice(m: Changed) {
    const d = this.doc; if (m.gave !== undefined) { const e = this.undone.get(m.gave); this.undone.delete(m.gave); if (e) { d.undo.push({ ...e, sid: m.kind === 'step' && m.took === undefined ? m.sid : m.gave, sel: d.copySel() }); d.sel = e.sel; } }
    else if (m.took !== undefined) { const i = d.undo.findIndex(e => e.sid === m.took); if (i >= 0) { const [e] = d.undo.splice(i, 1); this.undone.set(m.took, { ...e, sel: d.copySel() }); d.sel = e.sel; } else d.sel = noSel(); }
  }
  /** What is selected may be gone, or have fewer faces or other parts now. */
  private tidy(ids: Iterable<number>) {
    const d = this.doc, s = d.sel, l = new Set(ids); d.prune(); const fits = (f: { id: number; face: number }) => { const o = d.objs.get(f.id); return !l.has(f.id) || (o?.t === 'brush' && f.face < o.faces.length); }; s.faces = s.faces.filter(fits); if (s.face && !fits(s.face)) s.face = s.faces.at(-1) || null;
    if (s.part && l.has(s.part.id)) { const b = (d.objs.get(s.part.id) as Smart).data, r = s.part.ref, on = r.k?.[0] === 'i' ? b.inner.some(w => 'i' + w.id === r.k) : true; if ((r.o !== undefined && !b.open.some(o => o.id === r.o)) || (r.stair !== undefined && !b.stairs.some(x => x.id === r.stair)) || !on) s.part = null; }
  }
}
