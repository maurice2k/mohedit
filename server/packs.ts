/**
 * Maps from elsewhere bring their own textures, models and scripts in the same .pk3. When one is opened, the whole file is kept
 * in the editor's data folder and stands in the list of the game's files, as if it lay in the main folder. That folder stays as it is.
 */
import { createHash } from 'node:crypto'; import { closeSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
import type { Assets } from './assets.ts'; import { openPak, type Pak } from './paks.ts';
const sum = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export class Packs {
  private mine = new Set<Pak>(); private as: Assets; private dir: string;
  constructor(as: Assets, dir: string) { this.as = as; this.dir = dir; if (existsSync(dir)) for (const f of readdirSync(dir).sort()) { if (f.endsWith('.tmp')) rmSync(join(dir, f), { force: true }); else if (/\.pk3$/i.test(f)) try { this.open(f); } catch { console.warn(`${join(dir, f)} cannot be read.`); } } }
  private open(f: string): Pak { const p = openPak(join(this.dir, f), f); p.stock = false; p.apart = true; const g = this.as.game.paks; /* files of the main folder come first; the editor's own ones stay last */ const at = g.findIndex(x => x.fd < 0); g.splice(at < 0 ? g.length : at, 0, p); this.mine.add(p); this.as.changed(p); return p; }
  /** Keeps a package, once, and says under which name. The one in the main folder is used if it is the same. */
  add(name: string, b: Uint8Array): Pak {
    const id = sum(b), same = this.as.game.paks.find(p => p.fd >= 0 && !p.stock && statSync(p.path).size === b.length && sum(readFileSync(p.path)) === id); if (same) return same;
    let n = name.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '').replace(/[^\w-]/g, '_').slice(0, 60) || 'map'; if (/^pak\d/i.test(n)) n = 'map_' + n; const used = new Set(this.as.game.paks.map(p => p.name.toLowerCase())); let f = n + '.pk3'; for (let i = 2; used.has(f.toLowerCase()); i++) f = `${n}-${i}.pk3`;
    mkdirSync(this.dir, { recursive: true }); const to = join(this.dir, f); writeFileSync(to + '.tmp', b); renameSync(to + '.tmp', to); try { return this.open(f); } catch (e) { rmSync(to, { force: true }); throw e; }
  }
  /** The file of a package kept here. Those in the main folder are found by the game itself. */
  file(name: string): string | null { for (const p of this.mine) if (p.name === name) return p.path; return null; }
  /** For tests. */
  close() { for (const p of this.mine) closeSync(p.fd); }
}
