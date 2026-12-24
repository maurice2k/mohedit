/** Pieces of maps kept for later, in the folder "prefabs" next to the maps: name.map, which any editor opens, and name.png. */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { latin1, toLatin1 } from '../src/core/map.ts';
import { prefabName, readClip } from '../src/core/clip.ts';
export interface Prefab { name: string; size: number; time: number; /** When its picture was made, 0 without one. */ pic: number }
export const FOLDER = 'prefabs/';
const no = (m: string, code = 400) => Object.assign(new Error(m), { code });
export function prefabs(maps: string) {
  const dir = join(maps, FOLDER), name = (n: string) => { try { return prefabName(n); } catch (e) { throw no((e as Error).message); } };
  /** Only plain files in this folder, never what a link points to. */
  const plain = (f: string) => { try { return lstatSync(f).isFile(); } catch { return false; } }, file = (n: string, end: string) => join(dir, name(n) + end), put = (f: string, b: Uint8Array) => { mkdirSync(dir, { recursive: true }); writeFileSync(f + '.tmp', b); renameSync(f + '.tmp', f); }, there = (n: string) => { const f = file(n, '.map'); if (!plain(f)) throw no(`There is no prefab "${name(n)}".`, 404); return f; };
  return {
    list(): Prefab[] { if (!existsSync(dir)) return []; return readdirSync(dir).filter(f => /\.map$/i.test(f) && plain(join(dir, f))).flatMap(f => { const n = f.slice(0, -4); try { prefabName(n); } catch { return []; } const s = lstatSync(join(dir, f)), p = join(dir, n + '.png'); return [{ name: n, size: s.size, time: Math.round(s.mtimeMs), pic: plain(p) ? Math.round(lstatSync(p).mtimeMs) : 0 }]; }).sort((a, b) => a.name.localeCompare(b.name)); },
    read(n: string): string { return latin1(readFileSync(there(n))); },
    save(n: string, text: string, over = false) {
      n = name(n); try { readClip(text); } catch (e) { throw no((e as Error).message.replace(/the clipboard/, 'this')); } const old = existsSync(dir) && readdirSync(dir).find(f => f.toLowerCase() === (n + '.map').toLowerCase()); if (old && !over) throw no(`A prefab named "${old.slice(0, -4)}" exists already.`, 409); if (old && old !== n + '.map') { rmSync(join(dir, old), { force: true }); rmSync(join(dir, old.slice(0, -4) + '.png'), { force: true }); }
      put(file(n, '.map'), toLatin1(text)); rmSync(file(n, '.png'), { force: true });
    },
    picture(n: string): Uint8Array { const f = file(n, '.png'); if (!plain(f)) throw no('No picture', 404); return readFileSync(f); },
    keepPicture(n: string, b: Uint8Array) { there(n); if (b.length > 400000 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v)) throw no('That is not a small PNG picture.'); put(file(n, '.png'), b); },
    remove(n: string) { rmSync(there(n)); rmSync(file(n, '.png'), { force: true }); },
  };
}
