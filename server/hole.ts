/** Looks for the hole of a leaking map in a thread of its own. Never fails a compile: without an answer there is still the line. */
import { Worker } from 'node:worker_threads';
import type { Assets } from './assets.ts';
import { texturesOf } from '../src/core/space.ts';
import type { Obj } from '../src/core/map.ts';
import type { Hole, Shader } from '../src/build/hole.ts';

/** `objs` are those of the open map, so that the numbers in the answer are the ones the editor uses. */
export function holeIn(objs: Obj[], as: Pick<Assets, 'shader'>, line: number[][], most = 15000): Promise<Hole | null> {
  const looks = new Map<string, Shader>(); for (const o of objs) for (const t of texturesOf(o)) if (!looks.has(t)) { const s = as.shader('textures/' + t)?.sh; looks.set(t, { parms: s?.parms || [], two: !!s?.two }); }
  return new Promise(ok => { const w = new Worker(new URL('./hole.thread.ts', import.meta.url), { workerData: { objs, looks, line } }), end = (h: Hole | null) => { clearTimeout(t); ok(h); void w.terminate(); }, t = setTimeout(() => end(null), most); w.on('message', end); w.on('error', () => end(null)); w.on('exit', () => end(null)); });
}
