/** The open map of this tab: it lives in a room on the server, together with its history. Goes back and forth in it. */
import type { Editor } from './editor.ts';
import type { MapFile, Smart } from '../core/map.ts';
import type { OpeningInfo, Start, StepInfo } from '../core/history.ts';
import { Sync, mapOf } from '../core/sync.ts';
import type { Joined, ToTab } from '../core/wire.ts';
import { Failed, Line } from './room-client.ts';
import { post } from './api.ts';
import { ui, say, fail } from './state.svelte.ts';
import { refresh } from './objects.ts';
export { mapOf };
export type { Joined };

export interface Ready { compile: { step: number; quality: string; time: number } | null; current: boolean; dm: boolean; needs: { from: { pak: string; files: string[] }[]; missing: string[] } }
const KEY = 'history', ask = async <T>(path: string, v: unknown): Promise<T> => (await post('hist/' + path, JSON.stringify(v))).json();
/** The map this tab had open before it was loaded again. */
export const lastKey = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
const remember = (k: string) => { try { if (k) sessionStorage.setItem(KEY, k); else sessionStorage.removeItem(KEY); } catch { /* private window */ } };
export const importFile = async (b: Uint8Array, name: string) => (await post('hist/import?name=' + encodeURIComponent(name), b as BodyInit)).json() as Promise<{ key: string; note: string } | { /** The package is kept, and the map is in it. */ pak: string; path: string; name: string; note: string; key?: undefined; bsp?: undefined } | { bsp: { text: string; notes: string[]; stats: Record<string, number> }; name: string; note: string; key?: undefined }>;

export class History {
  sync: Sync; private ed: Editor; private line: Line; /** What came after the first state while the editor still loads. */ private wait: ToTab[] | null = null; /** The state is on its way again, so single changes mean nothing. */ private lost = false;
  constructor(ed: Editor) {
    this.ed = ed; this.line = new Line(m => this.hear(m), up => { if (up) { if (this.key) void this.again(); } else { this.lost = true; this.sync.down(); } });
    this.sync = new Sync(ed.doc, m => this.line.send(m), {
      lost: (label, why) => fail(`"${label}" was not kept. ${why}`), stop: why => { ed.cancel(); if (why) fail(why); }, news: () => this.news(),
      change: (m, ids) => { if (m.who.id !== this.sync.me) { this.last.set(m.who.id, m.label); ed.others(ids); } this.news(); },
    });
  }
  get key() { return this.sync.about.key; } get steps() { return this.sync.steps; } get versions() { return this.sync.about.versions; } /** The step at which nothing is unsaved. */ get clean() { return this.sync.about.clean; }
  private hear(m: ToTab) { if ((m as { t: string }).t === 'objects') { void this.objects(); return; } if (m.t === 'room') { this.wait = []; this.lost = false; } else if (this.wait) this.wait.push(m); else if (!this.lost && 'q' in m === false && !this.sync.hear(m)) void this.again(); }
  /** An object was changed, here or in another window. Several at once are looked at once. */
  private seen = 0; private async objects() { if (this.seen) return; this.seen = window.setTimeout(() => { this.seen = 0; void refresh(this.ed).catch(() => {}); }, 150); }
  /** From here on changes of others go into the map. */
  go() { const l = this.wait || []; this.wait = null; for (const m of l) this.hear(m); this.news(); }
  /** After the line broke, or if something is missing: the whole state once more. What the server does not have yet is sent then. */
  private async again() {
    this.lost = true; const s = this.sync; try { const m = await this.line.ask<Joined>({ t: 'join', key: this.key, me: s.me, ids: s.ids }); s.back(m); this.go(); }
    catch (e) { if (e instanceof Failed && e.gone) { /* An untouched map leaves no file, so this is normal after a restart. */ const ed = this.ed, eye = { pos: ed.pos, yaw: ed.yaw, pitch: ed.pitch, at: ed.at, zoom: ed.zoom }, bare = s.steps.size < 2 && !s.pend.length; const left = ed.unfinished(); await ed.open(ed.map.text(), ui.name, ui.pak, { kind: bare && ui.key[0] === 'w' && !ui.dirty ? 'new' : 'file', name: ui.name }, ui.src); Object.assign(ed, eye); ed.redraw(); if (left) await ed.editBlocks(left.name, left.at, left.text).catch(() => {}); if (!bare) fail('The server no longer had this map, so it begins a new history. The map itself is complete.'); } }
  }
  private last = new Map<string, string>();
  /** Everything around the map: who is here, names, what Undo would do. */
  private news() {
    const s = this.sync; ui.key = this.ed.as.key = this.key; if (this.key) remember(this.key); if (s.about.name) ui.name = s.about.name; ui.people = s.others.map(p => ({ name: p.who.name, text: p.doing || this.last.get(p.who.id) || 'is here' }));
    ui.unrecorded = s.online || !this.key ? '' : 'Not connected to the editor. Your changes are kept in this window and sent as soon as it answers.'; this.ed.labels(); if (ui.history) ui.rev++;
  }
  /** What this tab is doing, and what it drags. Others see it and cannot change it. */
  here(doing: string, held: number[]) { if (this.sync.online && !this.sync.view) this.line.send({ t: 'here', doing, held }); }

  /* ---- opening and saving ---- */
  /** Goes to an open or stored map. `saved` asks for the saved state, unless somebody works on it right now. */
  join(key: string, saved = false) { return this.line.ask<Joined>({ t: 'join', key, saved, me: this.sync.me }); }
  create(text: string, name: string, pak: string, src: string, start: Start) { return this.line.ask<Joined>({ t: 'create', name: name || 'untitled', text, pak, src, start, me: this.sync.me }); }
  begin(m: Joined, map?: MapFile) { this.last.clear(); this.sync.load(m, map); }
  /** Resolves once the server has every step. */
  flush() { return this.sync.settled(); }
  async save(name: string, over: boolean) { await this.flush(); return this.line.ask<Extract<ToTab, { t: 'done' }>>({ t: 'save', name, over }); }

  /* ---- going back and forth ---- */
  private async go1(m: Parameters<Sync['ask']>[0]) { this.ed.cancel(); await this.sync.ask(m); }
  undo() { return this.go1({ t: 'undo' }); } redo() { return this.go1({ t: 'redo' }); }
  async jump(to: number) { if (!this.ed.leave() || to === this.ed.doc.head) return; const l = this.steps.get(to)?.label, all = this.sync.others.length; await this.flush(); await this.go1({ t: 'jump', to }); say(all ? `The map is as it was after step ${to}, "${l}". You are not alone in it, so this is a new step that everyone can undo.` : `The map as it was after step ${to}, "${l}". Later steps are kept.`); }
  /** Takes one earlier step back and leaves the later ones as they are. */
  async onlyThis(id: number) { if (!this.ed.leave()) return; await this.flush(); try { await this.go1({ t: 'undo', sid: id }); } catch (e) { return fail('Cannot undo only this step: ' + (e as Error).message); } say(`Step ${id} is undone. Everything after it stayed.`); }
  async name(step: number, name: string) { await this.flush(); await ask('version', { key: this.key, step, name }); }
  /** Every step, newest first, and whether it is part of the map as it is now. */
  list(): (StepInfo & { state: 'done' | 'undone' | 'aside' })[] { const d = this.ed.map, on = new Set<number>(); for (let s = this.steps.get(d.head); s; s = this.steps.get(s.parent)) on.add(s.id); const next = new Map<number, number>(); for (const s of this.steps.values()) next.set(s.parent, Math.max(next.get(s.parent) || 0, s.id)); const later = new Set<number>(); for (let n = next.get(d.head); n; n = next.get(n)) later.add(n); return [...this.steps.values()].sort((a, b) => b.id - a.id).map(s => ({ ...s, state: on.has(s.id) ? 'done' : later.has(s.id) ? 'undone' : 'aside' })); }

  /* ---- doors and windows ---- */
  show(o: OpeningInfo) { const ed = this.ed; if (!ed.leave()) return; if (o.gap) ed.select(ed.gapIds(o.gap.wall, o.gap.i)); else ed.select([o.smart!.id], null, { id: o.smart!.id, ref: { o: o.smart!.open } }); ed.frame(); }
  restore(o: OpeningInfo) { if (!this.ed.leave()) return; if (o.gap) this.ed.editGap(o.gap.wall, o.gap.i, () => null); else if ((this.ed.doc.objs.get(o.smart!.id) as Smart | undefined)?.t === 'smart') { this.ed.smart(o.smart!.id, 'Remove ' + o.kind, b => { b.open = b.open.filter(x => x.id !== o.smart!.open); }); say(`The ${o.kind} is gone and the wall is closed.`); } }

  /* ---- compiling and sharing ---- */
  async compiled(step: number, quality: string, name: string) { await ask('compiled', { key: this.key, step, quality, name }); }
  async ready(name: string) { await this.flush(); return ask<Ready>('ready', { key: this.key, name }); }
  async export(name: string, mode: string, dir: string, anyway: boolean) { await this.flush(); return new Uint8Array(await (await post('hist/export', JSON.stringify({ key: this.key, name, mode, dir, anyway }))).arrayBuffer()); }
}
