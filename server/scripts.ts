/**
 * The script of a map, a .scr file that the game runs with it, and the smaller one for what it loads beforehand.
 * A saved map has them next to its .map, a working copy next to its history in the work folder, so none is lost before
 * the first save. For a test run they are copied next to our compiled map. Nothing is ever written into the game's folder.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MapRooms } from './rooms.ts';
import { stamp } from './rooms.ts';
import { listDir, type Game } from './paks.ts';
import { latin1, toLatin1 } from '../src/core/map.ts';

export type Part = 'main' | 'pre';
export const PARTS: [Part, string][] = [['main', '.scr'], ['pre', '_precache.scr']];
const END = Object.fromEntries(PARTS) as Record<Part, string>, KEEP = 20, BIG = 2 << 20;
export interface Script { /** null: there is none. */ text: string | null; /** Names this very text. Give it back when you write. */ sum: string; file: string }
/** What the game has for the map this one was made from. */
export interface Stock { path: string; pak: string; text: string }
export interface Places { rooms: MapRooms; maps: string; work: string; backups: string; /** Where our compiled maps are. */ built: string; game: Game; /** Remembers what `place` put there. */ list: string }
const sum = (b: Uint8Array | null) => b ? createHash('sha256').update(b).digest('hex').slice(0, 32) : '';

export class Scripts {
  private x: Places;
  constructor(x: Places) { this.x = x; }
  private base(key: string) { const f = this.x.rooms.fileOf(key).replace(/\.mohedit$/, ''); return key[0] === 'm' ? join(this.x.maps, key.slice(2)) : f; }
  private file(key: string, part: Part) { return this.base(this.x.rooms.at(key).key) + END[part]; }
  private bytes(f: string) { return existsSync(f) && statSync(f).isFile() ? readFileSync(f) : null; }
  read(key: string, part: Part): Script { const f = this.file(key, part), b = this.bytes(f), k = this.x.rooms.at(key); return { text: b && latin1(b), sum: sum(b), file: k.key[0] === 'm' ? `${k.key.slice(2)}${END[part]}` : '' }; }
  /** Writes it, unless it is not what the writer has seen last. Then nothing happens, and `newer` says what is there now. `text` null takes the script away. */
  write(key: string, part: Part, text: string | null, seen: string): { sum: string; newer?: Script } {
    const f = this.file(key, part), old = this.bytes(f); if (sum(old) !== seen) return { sum: sum(old), newer: this.read(key, part) }; const r = this.x.rooms.at(key), b = text === null ? null : toLatin1(text.replace(/\0/g, '')); if (b && b.length > BIG) throw new Error('A script can be 2 MB at most.'); if (sum(b) === seen) return { sum: seen };
    if (old) this.backup(f, old); r.passing = false; if (b) put(f, b); else rmSync(f); return { sum: sum(b) };
  }
  /** The last twenty of each file stay in the backup folder. */
  private backup(f: string, b: Uint8Array) {
    const name = f.replace(/^.*[\\/]/, '').replace(/\.scr$/, ''), dir = join(this.x.backups, 'scripts'); mkdirSync(dir, { recursive: true }); let to = join(dir, `${name}~${stamp()}.scr`); for (let i = 2; existsSync(to); i++) to = join(dir, `${name}~${stamp()}-${i}.scr`); writeFileSync(to, b);
    const own = (x: string) => x.startsWith(name + '~') && /^\d{8}-\d{6}(-\d+)?\.scr$/.test(x.slice(name.length + 1)), l = readdirSync(dir).filter(own).map(x => ({ x, t: statSync(join(dir, x)).mtimeMs })).sort((a, c) => a.t - c.t); for (const o of l.slice(0, -KEEP)) rmSync(join(dir, o.x));
  }
  /** The map was saved under another key. Its scripts go along; ones that were there already are kept in the backups. A map without any leaves those alone. */
  moved(from: string, to: string) { for (const [part, end] of PARTS) { const a = this.base(from) + end, b = this.base(to) + end, x = this.bytes(a), y = this.bytes(b); void part; if (!x) continue; if (y && sum(x) !== sum(y)) this.backup(b, y); put(b, x); if (from[0] === 'w') rmSync(a); } }
  /** Scripts that came with someone's map. */
  adopt(key: string, l: Partial<Record<Part, Uint8Array>>) { for (const [p] of PARTS) if (l[p] && l[p]!.length <= BIG) { const f = this.file(key, p); if (!existsSync(f)) put(f, l[p]!); } }
  /** What goes next to the compiled map in a .pk3. */
  files(key: string) { return PARTS.flatMap(([p, end]) => { const b = this.bytes(this.file(key, p)); return b ? [{ end, data: b }] : []; }); }
  /** Puts the scripts beside our compiled map for a test run, and takes away those we put there before. A file somebody else changed there stays. */
  place(name: string, key: string) {
    let did: Record<string, string> = {}; try { did = JSON.parse(readFileSync(this.x.list, 'utf8')); } catch { /* the first time */ }
    for (const [p, end] of PARTS) { const f = join(this.x.built, name + end), b = this.bytes(this.file(key, p)), there = this.bytes(f); if (b) { if (sum(b) !== sum(there)) { if (there && did[name + end] !== sum(there)) this.backup(f, there); put(f, b); } did[name + end] = sum(b); } else if (there && did[name + end] === sum(there)) { rmSync(f); delete did[name + end]; } }
    put(this.x.list, Buffer.from(JSON.stringify(did)));
  }
  /** The game's script for the map this one began as, found by the compiled map or by the name of the source. */
  stock(key: string, part: Part): Stock | null {
    const r = this.x.rooms.at(key), m = r.p.meta, [pak, path] = r.src.includes('|') ? r.src.split('|') : [r.pak, ''], name = (/^(source|map|bsp|autosave|file)$/.test(m.start.kind) ? m.start.name : r.name).replace(/^.*[\\/ ]/, '').replace(/(~[\d-]+)?\.\w+$/, ''); if (!/^[\w-]+$/.test(name) && !path) return null;
    const get = (n: string): Stock | null => { const e = this.x.game.find(n, pak); return e ? { path: e.name, pak: e.pak.name, text: latin1(this.x.game.read(n, pak)!) } : null; };
    if (path) { const e = get(path.replace(/^(?!maps\/)/i, 'maps/').replace(/\.bsp$/i, END[part])); if (e) return e; if (!pak) { const f = listDir(join(this.x.game.dir, 'main/maps'), /\.scr$/i).find(q => ('maps/' + q.path).toLowerCase() === path.replace(/\.bsp$/i, END[part]).toLowerCase()); if (f) return { path: 'maps/' + f.path, pak: '', text: latin1(readFileSync(join(this.x.game.dir, 'main/maps', f.path))) }; } }
    for (const d of ['', 'dm/', 'obj/']) { const e = get(`maps/${d}${name}${END[part]}`); if (e && this.x.game.paks.find(p => p.name === e.pak)?.stock) return e; } return null;
  }
}
function put(f: string, b: Uint8Array) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f + '.tmp', b); renameSync(f + '.tmp', f); }

