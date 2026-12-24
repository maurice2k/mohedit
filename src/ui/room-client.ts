/** The line between this page and the server's open maps. The editor uses Line; pages that only show a map use watch(). */
import type { Doc } from '../core/doc.ts';
import { Sync } from '../core/sync.ts';
import type { Joined, ToServer, ToTab } from '../core/wire.ts';

type Ask = ToServer extends infer M ? M extends { q: number } ? Omit<M, 'q'> : never : never;
/** The server refused, or the map is not there (`gone`). */
export class Failed extends Error { gone: boolean; constructor(m: string, gone = false) { super(m); this.gone = gone; } }
/** A WebSocket that comes back by itself: after the server was restarted, or the computer slept. */
export class Line {
  up = false; private ws: WebSocket | null = null; private hear: (m: ToTab) => void; private state: (up: boolean) => void; private asks = new Map<number, { ok: (m: ToTab) => void; no: (e: Error) => void }>(); private q = 0; private tries = 0; private timer = 0; private last = 0; private done = false; private watch: number; private first: (() => void)[] = [];
  constructor(hear: (m: ToTab) => void, state: (up: boolean) => void) {
    this.hear = hear; this.state = state; const now = () => { if (this.up) this.check(); else if (!this.done && this.ws?.readyState !== WebSocket.CONNECTING) { this.tries = 0; this.connect(); } };
    this.watch = window.setInterval(() => this.check(), 5000); addEventListener('online', now); document.addEventListener('visibilitychange', () => { if (!document.hidden) now(); }); this.connect();
  }
  /** The server says something every 15 seconds. */
  private check() { if (this.up && performance.now() - this.last > 40000) this.drop(); }
  private drop() { const w = this.ws; this.ws = null; if (w) { w.onopen = w.onclose = w.onmessage = null; try { w.close(4000); } catch { /* never opened */ } } this.fell(); }
  private fell() { const was = this.up; this.up = false; for (const a of this.asks.values()) a.no(new Failed('The connection broke. Please try again.')); this.asks.clear(); if (was) this.state(false); if (!this.done) { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.connect(), Math.min(4000, 200 * 2 ** this.tries++)); } }
  private connect() {
    clearTimeout(this.timer); const w = this.ws = new WebSocket(`ws://${location.host}/live`); w.onopen = () => { this.up = true; this.tries = 0; this.last = performance.now(); this.state(true); for (const f of this.first.splice(0)) f(); };
    w.onclose = () => { if (this.ws === w) { this.ws = null; this.fell(); } }; w.onmessage = e => { this.last = performance.now(); const m = JSON.parse(e.data) as ToTab; this.hear(m); if ('q' in m) { const a = this.asks.get(m.q); this.asks.delete(m.q); if (m.t === 'fail') a?.no(new Failed(m.why, !!m.gone)); else a?.ok(m); } };
  }
  send(m: ToServer) { if (this.up) this.ws!.send(JSON.stringify(m)); }
  /** Waits for the first connection, but not for one that broke. */
  async ask<T extends ToTab>(m: Ask): Promise<T> { if (!this.up) await new Promise<void>((ok, no) => { const t = setTimeout(() => no(new Failed('Not connected to the editor. Is it still running?')), 8000); this.first.push(() => { clearTimeout(t); ok(); }); }); const q = ++this.q; return new Promise<T>((ok, no) => { this.asks.set(q, { ok: ok as (m: ToTab) => void, no }); this.send({ ...m, q } as ToServer); }); }
  close() { this.done = true; clearInterval(this.watch); clearTimeout(this.timer); this.ws?.close(1000); this.ws = null; this.up = false; }
}

export interface Watch { /** Resolves when the first state is in the Doc. Rejects with words for the user if there is no such map. */ ready: Promise<void>; /** The last change that is in the Doc. */ readonly seq: number; readonly key: string; readonly name: string; readonly pak: string; /** 'pak|path' of the compiled map it came from. */ readonly src: string; readonly online: boolean; close(): void }
/** Shows a map without taking part: nobody sees this page among the people, and the server takes no changes from it. Calls doc.changed for every change. */
export function watch(key: string, doc: Doc, on: { change?(ids: number[]): void; about?(): void; online?(yes: boolean): void } = {}): Watch {
  let begun = false; const line = new Line(m => { if (begun && m.t !== 'room' && !sync.hear(m)) void again(); }, up => { on.online?.(up); if (!begun) return; if (up) void again(); else sync.down(); }), sync = new Sync(doc, () => {}, { change: (_, ids) => on.change?.(ids), news: () => on.about?.() }, true);
  const again = async () => { try { sync.back(await line.ask<Joined>({ t: 'join', key: sync.about.key, view: true })); } catch { /* the line says when it is back */ } };
  return { ready: line.ask<Joined>({ t: 'join', key, view: true }).then(m => { begun = true; sync.load(m); doc.changed([...doc.objs.keys()]); }), get seq() { return sync.seq; }, get key() { return sync.about.key; }, get name() { return sync.about.name; }, get pak() { return sync.pak; }, get src() { return sync.src; }, get online() { return line.up; }, close: () => line.close() };
}
