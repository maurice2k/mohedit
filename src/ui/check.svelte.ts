/** The check of the map: asks the server, remembers what is ignored, and goes to the places. */
import type { Editor } from './editor.ts';
import { ui, say, fail } from './state.svelte.ts';
import { post, q } from './api.ts';
import { coarser, shown, signOf, type Hint, type Place } from '../core/hints.ts';
import { doubles } from '../core/doubles.ts';
import type { V3 } from '../core/vec.ts';

type Hole = { text: string; at: V3; into: V3; ids: number[]; outside: boolean };
export class Checker {
  ed: Editor; all = $state.raw<Hint[]>([]); running = $state(false); /** It ran to its end at least once for this map. */ done = $state(false); /** What could not be looked at. */ skipped = $state(''); error = $state('');
  private ignored = $state.raw<ReadonlySet<string>>(new Set()); private head = $state(-1); private key = ''; private hole: Hole | null = null; private line: V3[] = []; private stop: AbortController | null = null; private over: Promise<void> = Promise.resolve();
  constructor(ed: Editor) { this.ed = ed; }
  /** What is left to say about the map as it is now: things that are gone do not count. */
  now = $derived.by(() => { void ui.rev; const objs = this.ed.map.objs; return shown(this.all.map(h => ({ ...h, places: h.places.filter(p => !p.ids.length || p.ids.some(i => objs.has(i))) })).filter(h => h.places.length), this.ignored); });
  /** The map was changed after the check began. */
  old = $derived.by(() => { void ui.rev; return this.head >= 0 && this.ed.map.head !== this.head; });
  must = $derived(this.now.hints.filter(h => h.level === 'must'));
  forget() { this.halt(); this.all = []; this.done = false; this.head = -1; this.skipped = this.error = ''; this.hole = null; this.line = []; }
  halt() { this.stop?.abort(); return this.over; }
  /** Ends when everything is known. A second call while it runs waits for the first. */
  run(name: string): Promise<void> { if (!this.running) this.over = this.go(name); return this.over; }
  private async go(name: string) {
    const stop = this.stop = new AbortController(); this.running = true; this.skipped = this.error = ''; this.read(); let ended = false; const got: Hint[] = [], again = this.done; this.done = false; if (!again) this.all = [];
    try {
      await this.ed.hist.flush(); this.key = ui.key; this.head = this.ed.map.head; const r = await post('check?' + q({ key: ui.key, name }), '', stop.signal);
      this.hole = null; this.line = []; const rd = r.body!.getReader(), dec = new TextDecoder(); let rest = '';
      for (;;) { const { value, done } = await rd.read(); if (done) break; const l = (rest + dec.decode(value, { stream: true })).split('\n'); rest = l.pop()!; for (const s of l) { if (s.startsWith('@hints ')) { got.push(...JSON.parse(s.slice(7))); if (!again) this.all = [...got]; } else if (s.startsWith('@hole ')) this.hole = JSON.parse(s.slice(6)); else if (s.startsWith('@leak ')) this.line = JSON.parse(s.slice(6)); else if (s.startsWith('@skip ')) this.skipped = s.slice(6); else if (s.startsWith('@fail ')) this.error = s.slice(6); else if (s === '@done') ended = true; } }
      if (ended && this.key === ui.key) { this.all = got; this.done = true; } else if (!this.error) this.error = 'The check was interrupted.';
    } catch (e) { this.error = stop.signal.aborted ? 'The check was stopped.' : (e as Error).message; } this.running = false;
  }

  /* ---- ignored places, kept in this browser for each map ---- */
  private get slot() { return 'ignored:' + ui.key; }
  private read() { try { this.ignored = new Set(JSON.parse(localStorage.getItem(this.slot) || '[]')); } catch { this.ignored = new Set(); } }
  private write(s: ReadonlySet<string>) { this.ignored = s; try { if (s.size) localStorage.setItem(this.slot, JSON.stringify([...s])); else localStorage.removeItem(this.slot); } catch { /* no storage: until the window is closed */ } }
  ignore(h: Hint, l: Place[]) { this.write(new Set([...this.ignored, ...l.map(p => signOf(h, p))])); }
  unignore() { this.write(new Set()); }

  /* ---- going there and fixing ---- */
  show(h: Hint, p: Place) {
    if (!this.ed.leave()) return; ui.page = 'map'; const ids = p.ids.filter(i => this.ed.map.objs.has(i));
    if (h.key === 'leak') { this.ed.showLeak(this.line); if (this.hole) this.ed.showHole(this.hole); return; }
    if (p.from) return this.ed.lookFrom(p.from, p.yaw || 0); if (ids.length) return this.ed.lookOver(ids);
    /* It is about the whole map: its settings show when nothing is selected. */ this.ed.select([]); ui.check = false;
  }
  fix(h: Hint) {
    if (!this.ed.leave()) return; const d = this.ed.doc, here = h.places.flatMap(p => p.ids);
    if (h.fix === 'coarser') { const l = coarser(here.map(i => d.objs.get(i)).filter(o => !!o)); if (l.length && d.edit('Coarser curves', t => l.forEach(o => t.set(o)))) this.fixed(h, `${l.length} curves are coarser now. Look at them, and undo if you do not like it.`); }
    else if (h.fix === 'undouble') { const mine = new Set(here), l = doubles(d.objs, d.world).filter(i => mine.has(i)); if (l.length && d.edit('Remove doubled parts', t => this.ed.dropAll(t, l))) this.fixed(h, `${l.length} doubled part${l.length === 1 ? '' : 's'} removed. One of each is still there.`); }
    else fail('This cannot be fixed by itself.');
  }
  private fixed(h: Hint, s: string) { this.all = this.all.filter(x => x.key !== h.key); say(s); }
}
