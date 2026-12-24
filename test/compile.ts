/** Compiles a small map with mohmap in a folder of its own, for tests of what comes back out of a .bsp. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMohmap, geometryStep, lightSteps, runStep } from '../server/mohmap.ts';
const program = findMohmap(fileURLToPath(new URL('..', import.meta.url))).path;
/** Pass as options of a test. */
export const needsMohmap = { skip: !program && 'needs mohmap' };
/** `after` is the .bsp of the geometry step, `bsp` the finished one with light, or the same if only shapes are asked for. */
export async function compiled(text: string, quality = 'geometry'): Promise<{ after: Uint8Array; bsp: Uint8Array; leak: boolean; said: string[] }> {
  const d = mkdtempSync(join(tmpdir(), 'compiled-')), f = join(d, 'main/maps/c.map'), said: string[] = [], bsp = () => readFileSync(f.replace(/\.map$/, '.bsp')); mkdirSync(join(d, 'main/maps'), { recursive: true }); writeFileSync(f, text, 'latin1');
  try { const go = (s: Parameters<typeof runStep>[1]) => runStep(program, s, { game: d, stock: d, map: f, out: s => said.push(s), started: () => {} }), { leak } = await go(geometryStep(quality, text)), after = bsp(); for (const s of lightSteps(quality, leak)) await go(s); return { after, bsp: bsp(), leak, said }; } finally { rmSync(d, { recursive: true, force: true }); }
}
