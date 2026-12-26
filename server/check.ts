/** The check before a map is given to others. What the map itself tells comes first; for leaks and for what is visible from where, it is compiled without light into a folder of its own. The last compile that can be played stays as it is. */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Assets } from './assets.ts';
import type { ChildProcess } from 'node:child_process';
import type { EntClass } from './assets.ts';
import type { ModelMesh } from '../src/core/model.ts';
import type { Hole } from '../src/build/hole.ts';
import type { Seen, Things } from './check.thread.ts';
import { modelOf, texturesOf } from '../src/core/space.ts';
import { get, type Obj } from '../src/core/map.ts';
import { modelsIn } from '../src/core/views.ts';
import { leakHint, missingHint, nameHint, type Hint } from '../src/core/hints.ts';
import { geometryStep, leakPath, lightSteps, runMohmap } from './mohmap.ts';
import { holeIn } from './hole.ts';

export const CHECK = 'zz_check';
export interface CheckOf { objs: Obj[]; text: string; look: string; name: string; world: number }
export interface With { assets: Assets; classes(look: string): EntClass[]; here: string; root: string; build: string; missing(objs: Obj[], look: string): string[]; /** Is there a map of the game with this name? */ taken(name: string): boolean; /** Writes the map and what it needs into the build folder. */ put(text: string, look: string): void }
/** One check. `stop` ends it at once; `over` is settled when nothing of it runs any more. */
export class Check {
  over: Promise<void>; private halted = false; private proc: ChildProcess | null = null; private workers = new Set<Worker>();
  constructor(m: CheckOf, w: With, say: (line: string) => void, compile: boolean) { this.over = this.go(m, w, l => { if (!this.halted) say(l); }, compile); }
  stop() { this.halted = true; this.proc?.kill(); for (const w of this.workers) void w.terminate(); }
  private think(data: { things?: Things; seen?: Seen }): Promise<Hint[]> {
    return new Promise((ok, no) => { if (this.halted) return no(new Error('Stopped.')); const w = new Worker(new URL('./check.thread.ts', import.meta.url), { workerData: data }); this.workers.add(w); w.on('message', (l: Hint[]) => { ok(l); void w.terminate(); }); w.on('error', no); w.on('exit', () => { this.workers.delete(w); no(new Error('Stopped.')); }); });
  }
  private async go(m: CheckOf, w: With, say: (line: string) => void, compile: boolean) {
    const tell = (l: Hint[]) => { if (l.length) say('@hints ' + JSON.stringify(l)); }, fast = (async () => { tell([...missingHint(w.missing(m.objs, m.look)), ...nameHint(m.name, w.taken(m.name))]); tell(await this.think({ things: thingsOf(m, w) })); })(), slow = compile ? this.compiled(m, w, tell, say) : Promise.resolve(say('@skip Another map is being compiled, so leaks and views were left out.'));
    const [a, b] = await Promise.allSettled([fast, slow]); if (a.status === 'rejected') say('@fail ' + (a.reason as Error).message); else { if (b.status === 'rejected') say('@skip Leaks and views could not be checked: ' + (b.reason as Error).message); say('@done'); }
  }
  private async compiled(m: CheckOf, w: With, tell: (l: Hint[]) => void, say: (line: string) => void) {
    const f = join(w.build, 'main/maps', CHECK + '.map'), base = f.slice(0, -4), clean = () => { for (const e of ['map', 'bsp', 'vis', 'prt', 'lin']) rmSync(`${base}.${e}`, { force: true }); };
    try {
      clean(); w.put(m.text, m.look); const run = (s: ReturnType<typeof geometryStep>) => { if (this.halted) throw new Error('Stopped.'); return runMohmap(w.here, s, { game: w.build, stock: w.root, map: f, out: () => {}, started: p => { this.proc = p; if (this.halted) p.kill(); }, stopped: () => this.halted }); };
      const { leak } = await run(geometryStep('geometry', m.text)); if (!existsSync(base + '.bsp')) throw new Error('mohmap wrote no file.');
      if (leak) { const line = existsSync(base + '.lin') ? leakPath(readFileSync(base + '.lin', 'latin1')) : [], h: Hole | null = line.length ? await holeIn(m.objs, w.assets, line).catch(() => null) : null; tell([leakHint(h)]); if (line.length) say('@leak ' + JSON.stringify(line)); if (h) say('@hole ' + JSON.stringify({ text: h.text, at: h.at, into: h.into, ids: h.ids, outside: h.outside })); return; }
      await run(lightSteps('fast', false)[0]); const bsp = new Uint8Array(readFileSync(base + '.bsp')), world = m.objs.find(o => o.id === m.world), own = world?.t === 'ent' ? Number(get(world, 'farplane')) : 0;
      const triangles = new Map(modelsIn(bsp).map(n => { const x = w.assets.model(n, m.look); return [n, x ? x.surfaces.reduce((a, s) => a + count(s), 0) : 0]; })); tell(await this.think({ seen: { bsp, triangles, farplane: own > 0 ? own : 0 } }));
    } finally { clean(); }
  }
}
const count = (s: ModelMesh['surfaces'][number]) => s.idx.length / 3;
/** Only what this map uses, since all of it is copied for the thread. */
function thingsOf(m: CheckOf, w: With): Things {
  const models = new Map<string, ModelMesh | null>(), flat = new Set<string>(), sizes = new Map<string, [number, number]>();
  for (const o of m.objs) { if (o.t === 'ent') { const n = modelOf(o); if (n && !models.has(n)) { const x = w.assets.model(n, m.look); models.set(n, x); if (x?.surfaces.length && x.surfaces.every(s => !!w.assets.tex(s.shader, m.look, true).turn)) flat.add(n); } } else for (const t of texturesOf(o)) if (!sizes.has(t)) { const i = w.assets.tex(t, m.look); sizes.set(t, [i.w, i.h]); } }
  return { objs: m.objs, models, flat, sizes, classes: w.classes(m.look).map(c => ({ ...c })) };
}
