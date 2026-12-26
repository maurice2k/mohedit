/** The game's files: loose folders and .pk3 archives, read without unpacking anything. */
import { openSync, readSync, readdirSync, fstatSync, statSync, readFileSync, existsSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { join } from 'node:path';
interface Entry { pak: Pak; /** A loose file instead of one in the pak. */ file?: string; name: string; method: number; csize: number; size: number; at: number }
export interface Pak { name: string; path: string; fd: number; stock: boolean; files: Map<string, Entry>; /** Belongs to maps from elsewhere and does not lie in the game's folder. */ apart?: boolean }
/** What a map prefers: the package it came with and its own objects. `prefer` in Game and Assets is the name of a pak or this. */
export const scope = (pak: string, key: string) => key ? `${pak}|${key}` : pak;
export const inScope = (s: string): [pak: string, key: string] => { const m = /^(.*)\|([mw]:[\w~-]+)$/.exec(s); return m ? [m[1], m[2]] : [s, '']; };
export function openPak(path: string, name: string): Pak {
  const fd = openSync(path, 'r'), size = fstatSync(fd).size, pak: Pak = { name, path, fd, stock: /^pak\d+[a-z]*\.pk3$/i.test(name), files: new Map() }, n = Math.min(size, 65557), tail = Buffer.alloc(n); readSync(fd, tail, 0, n, size - n);
  let e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); if (e < 0) return pak; const len = tail.readUInt32LE(e + 12), off = tail.readUInt32LE(e + 16), dir = Buffer.alloc(len); readSync(fd, dir, 0, len, off);
  for (let o = 0; o + 46 <= len && dir.readUInt32LE(o) === 0x02014b50;) { const nl = dir.readUInt16LE(o + 28), f = dir.toString('latin1', o + 46, o + 46 + nl).replace(/\\/g, '/'); if (!f.endsWith('/')) pak.files.set(f.toLowerCase(), { pak, name: f, method: dir.readUInt16LE(o + 10), csize: dir.readUInt32LE(o + 20), size: dir.readUInt32LE(o + 24), at: dir.readUInt32LE(o + 42) }); o += 46 + nl + dir.readUInt16LE(o + 30) + dir.readUInt16LE(o + 32); }
  return pak;
}
const LIMIT = 128 << 20;
export function readEntry(e: Entry): Buffer {
  if (e.file) return readFileSync(e.file);
  if (e.size > LIMIT) throw new Error(`${e.name} is too large`); const h = Buffer.alloc(30); readSync(e.pak.fd, h, 0, 30, e.at); const b = Buffer.alloc(e.csize); readSync(e.pak.fd, b, 0, e.csize, e.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28));
  return e.method === 0 ? b : inflateRawSync(b, { maxOutputLength: LIMIT });
}
export class Game {
  paks: Pak[] = []; dir: string; /** Files only one map sees, by the key of the map. */ layers = new Map<string, Pak>(); /** A map that was saved has another key now. */ now = (key: string) => key;
  constructor(dir: string) {
    this.dir = dir; const main = join(dir, 'main'); const bad: string[] = [];
    for (const f of readdirSync(main).filter(f => /\.pk3$/i.test(f)).sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1)) try { this.paks.push(openPak(join(main, f), f)); } catch { bad.push(f); }
    if (bad.length) console.warn('Skipped unreadable paks:', bad.join(', '));
  }
  layer(prefer: string): Pak | undefined { const key = inScope(prefer)[1], l = key ? this.layers.get(this.now(key)) : undefined; return l?.files.size ? l : undefined; }
  /** Also a layer, by the name it has. */
  pak(name: string): Pak | undefined { return this.paks.find(p => p.name === name) || this.layer(name); }
  /** Stock files win, so textures have the size EA's compiler sees; `prefer` names the pak a map came from. */
  find(name: string, prefer = ''): Entry | undefined {
    const k = name.toLowerCase().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\//, ''); const own = this.layer(prefer)?.files.get(k); if (own) return own; const pak = inScope(prefer)[0], p = pak && this.paks.find(p => p.name === pak)?.files.get(k); if (p) return p; let other: Entry | undefined;
    for (let i = this.paks.length - 1; i >= 0; i--) { const e = this.paks[i].files.get(k); if (e) { if (this.paks[i].stock) return e; other ||= e; } } return other;
  }
  read(name: string, prefer = ''): Buffer | null { const e = this.find(name, prefer); return e ? readEntry(e) : null; }
}
export const listDir = (dir: string, ext: RegExp): { path: string; size: number; time: number }[] => { const out: { path: string; size: number; time: number }[] = [], walk = (d: string, rel: string, depth: number) => { if (!existsSync(d) || depth > 5) return; for (const f of readdirSync(d, { withFileTypes: true })) { if (f.name[0] === '.') continue; const p = join(d, f.name); if (f.isDirectory()) walk(p, rel + f.name + '/', depth + 1); else if (ext.test(f.name)) { const s = statSync(p); out.push({ path: rel + f.name, size: s.size, time: s.mtimeMs }); } } }; walk(dir, '', 0); return out; };
export const text = (p: string) => readFileSync(p, 'latin1');
