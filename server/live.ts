/** One tab at the other end of a WebSocket: what it sends goes to its room, what happens in the room goes to it. Messages are in src/core/wire.ts. */
import { randomUUID } from 'node:crypto';
import type { Socket } from './ws.ts';
import { SPAN, type MapRooms, type OpenMap } from './rooms.ts';
import { packState } from '../src/core/history.ts';
import { Refused, type Change, type Heard, type Who } from '../src/core/rooms.ts';
import { fromWire, toWire, type About, type ToServer, type ToTab } from '../src/core/wire.ts';

let changes = 0; const tabs = new Map<string, Tab>(), sure = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{8,40}$/.test(s);
export const attach = (rooms: MapRooms, sock: Socket) => new Tab(rooms, sock);
class Tab {
  private R: MapRooms; private s: Socket; private who: Who | null = null; private room: OpenMap | null = null; private off = () => {}; private view = false; private ids: [number, number] = [0, 0]; private top = 0; private beat: NodeJS.Timeout;
  /** A step was refused, and this tab does not know yet. */ private deaf = false; /** The request being answered. */ private now = 0;
  constructor(R: MapRooms, s: Socket) {
    this.R = R; this.s = s; s.onclose = code => { clearInterval(this.beat); this.leave(code !== 1000 && code !== 1001); };
    s.onmessage = t => { let m: ToServer; try { m = JSON.parse(t); if (!m || typeof m !== 'object') throw 0; } catch { return s.close(1008, 'not a message'); } try { this.hear(m); } catch (e) { this.refuse(m, e as Error); } };
    /* Lets the tab notice a dead line: a page cannot see pings. */ this.beat = setInterval(() => this.send({ t: 'hi' }), 15000); this.beat.unref();
  }
  private send(m: ToTab) { this.s.send(JSON.stringify(m)); }
  private refuse(m: ToServer, e: Error) { if (!(e instanceof Refused)) console.error(e); const why = e.message; if ('q' in m) this.send({ t: 'fail', q: m.q, why, gone: m.t === 'join' && /There is no such map/.test(why) }); else if ('n' in m) { const step = m.t === 'step'; if (step) this.deaf = true; this.send({ t: 'no', n: m.n, why, step }); } }
  private leave(lost = false) { const r = this.room; this.off(); this.off = () => {}; this.room = null; if (this.who && tabs.get(this.who.id) === this) tabs.delete(this.who.id); if (!r) return; if (this.view) { r.viewers--; this.R.idle(r); } else this.R.leave(r.key, this.who!, lost); }
  /** The same tab came back on a new line before the old one was found dead. Its place in the room stays. */
  private yield() { this.off(); this.off = () => {}; this.room = null; tabs.delete(this.who!.id); this.s.destroy(); }
  private about(r: OpenMap): About { return { key: r.key, name: r.name, life: r.life, seq: r.seq, head: r.head, clean: r.clean, versions: r.p.versions(), steps: [...r.p.steps.values()] }; }
  private listen(r: OpenMap) { this.off(); this.room = r; this.off = r.listen(e => this.tell(r, e)); }
  private can(r: OpenMap) { return this.view ? { undo: '', redo: '' } : r.can(this.who!); }
  private tell(r: OpenMap, e: Heard) {
    if (e.people) this.send({ t: 'people', people: e.people }); if (e.about) this.send({ t: 'about', about: this.about(r), can: this.can(r) }); if (e.objects) this.send({ t: 'objects', n: ++changes }); const c = e.change; if (!c) return;
    this.send({ t: 'change', seq: c.seq, kind: c.kind, who: c.who, sid: c.entry.sid, parent: c.parent, label: c.entry.label, time: c.time, took: c.took, gave: c.gave, now: toWire(c.entry.swaps.map(([id, , b]) => [id, b])), can: this.can(r), ...(this.now ? { n: this.now } : {}) });
  }
  private hear(m: ToServer) {
    if (m.t === 'join' || m.t === 'create') return this.join(m); const r = this.room; if (!r) throw new Refused('Open a map first.'); if (this.view) throw new Refused('This window only looks.'); const who = this.who!;
    if (m.t === 'again') { this.deaf = false; return; }
    if (m.t === 'here') { try { r.presence({ who, doing: String(m.doing || ''), held: Array.isArray(m.held) ? m.held.filter(Number.isInteger) : [] }); } catch (e) { if (!(e instanceof Refused)) throw e; this.send({ t: 'nohold', why: e.message }); } return; }
    if (m.t === 'save') { const k = this.R.save(r.key, who, String(m.name), !!m.over), n = this.R.at(k.key); if (n !== r) { this.listen(n); this.send({ t: 'about', about: this.about(n), can: n.can(who) }); this.send({ t: 'people', people: n.crowd() }); } return this.send({ t: 'done', q: m.q, ...k }); }
    if (this.deaf) return;
    if (m.t === 'step') {
      /* Its own step comes back as a short 'ok', the others hear all of it. */
      const list = fromWire(m.now); let c: Change | null = null; this.off(); try { c = r.take(who, String(m.label), list, m.seen, m.into); } finally { this.listen(r); }
      this.send({ t: 'ok', n: m.n, seq: r.seq, sid: c?.entry.sid ?? r.head, parent: c?.parent ?? r.head, kind: c ? c.kind as 'step' : 'none', time: c?.time ?? 0, can: r.can(who) });
      for (const [id] of list) if (id < this.ids[1]) this.top = Math.max(this.top, id); if (this.top > this.ids[1] - SPAN / 2) { this.ids = r.block(who); this.top = 0; this.send({ t: 'ids', ids: this.ids }); } return;
    }
    this.now = m.n; try { if (m.t === 'undo') r.undo(who, m.sid); else if (m.t === 'redo') r.redo(who); else if (m.t === 'jump' && !r.jump(who, m.to)) this.send({ t: 'no', n: m.n, why: '', step: false }); } finally { this.now = 0; }
  }
  private join(m: Extract<ToServer, { t: 'join' | 'create' }>) {
    /* Look first: if the map is not there, the tab stays where it is. */ let r = m.t === 'join' ? this.R.at(String(m.key)) : null; const me = sure(m.me) ? m.me : randomUUID(), old = tabs.get(me); if (old && old !== this) old.yield(); this.leave(); this.deaf = false; this.view = m.t === 'join' && !!m.view; if (r && m.t === 'join' && m.saved) r = this.R.saved(r.key);
    const used = new Set(r?.crowd().filter(p => p.who.id !== me).map(p => p.who.name)); let k = 1; while (used.has('Window ' + k)) k++; const who: Who = this.who = { id: me, kind: 'tab', name: 'Window ' + k };
    if (this.view) { r!.viewers++; this.ids = [0, 0]; } else { if (m.t === 'create') r = this.R.create(String(m.name), String(m.text), who, { pak: String(m.pak || ''), src: String(m.src || ''), start: m.start }); this.ids = r!.enter(who, m.t === 'join' ? m.ids : undefined); this.top = 0; tabs.set(me, this); }
    const o = r!, p = o.p, x = p.meta, note = o.note; if (!this.view) o.note = ''; this.listen(o);
    this.send({ t: 'room', q: m.q, me, ids: this.ids, ...this.about(o), pak: x.pak, src: x.src, tail: x.tail, eol: x.eol, people: o.crowd(), can: this.can(o), later: o.head === x.saved ? p.ahead(o.head).length : 0, note, ...(m.t === 'join' ? { state: packState(o.doc.objs.values()) } : {}) });
  }
}
