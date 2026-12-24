/**
 * Starts the game with a map and talks to it while it runs. Works with every version of the game as it is, without
 * extra files: the engine has a remote console ("rcon"), and this uses nothing else.
 *
 * The game is told to listen on this computer only (net_ip 127.0.0.1), on a free port and with a new random password
 * for each start. The engine answers only while it runs a map itself: in its menu or on someone else's server it does not.
 */
import { createSocket, type Socket } from 'node:dgram';
import { randomBytes } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type V3 = [number, number, number];
export interface Place { p: V3; /** Up and down (down is positive), and the compass direction, in degrees. */ a: [number, number] }
/** The eyes are this far above the player's position. */
export const EYE = 82;
const HEAD = Buffer.from([255, 255, 255, 255]), MAX = 65535;
/** The engine ignores commands that come faster than two a second. */
export const PAUSE = 530;

export function request(password: string, command: string): Buffer {
  if (!/^\w{8,64}$/.test(password)) throw new Error('Bad password'); if (!command || command.length > 900 || /[^\x20-\x7e]/.test(command)) throw new Error('Bad command'); return Buffer.concat([HEAD, Buffer.from([2]), Buffer.from(`rcon "${password}" ${command}`, 'latin1')]);
}
/** The text of an answer, or null if it is none. */
export function answer(b: Buffer): string | null { if (b.length > MAX || b.length < 11 || !b.subarray(0, 4).equals(HEAD) || b[4] !== 1 || b.toString('latin1', 5, 11) !== 'print\n') return null; return b.toString('latin1', 11).replace(/[^\x20-\x7e\n]/g, ''); }
export function readPlace(s: string): Place | null { const n = '(-?\\d{1,7}(?:\\.\\d+)?)', m = new RegExp(`location: ${n} ${n} ${n}\\nangles: ${n} ${n} ${n}`).exec(s); if (!m) return null; const v = m.slice(1).map(Number); return { p: [v[0], v[1], v[2]], a: [v[3], v[4]] }; }
export function checkPlace(v: unknown): Place { const o = v as Place, ok = (l: unknown, n: number, max: number) => Array.isArray(l) && l.length === n && l.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max); if (!o || !ok(o.p, 3, 65536) || !ok(o.a, 2, 720)) throw new Error('Bad position'); return { p: [...o.p], a: [...o.a] }; }
const num = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
export const goLines = (at: Place) => [`tele ${at.p.map(num).join(' ')}`, `face ${at.a.map(num).join(' ')} 0`];

export class Remote {
  port: number; password: string; private s: Socket; private last = 0; private line: Promise<unknown> = Promise.resolve(); private got: ((t: string) => void) | null = null;
  constructor(port: number, password = randomBytes(16).toString('hex')) { this.port = port; this.password = password; this.s = createSocket('udp4'); this.s.on('error', () => {}); this.s.on('message', (b, from) => { if (from.address !== '127.0.0.1' || from.port !== port) return; const t = answer(b); if (t !== null) this.got?.(t); }); this.s.unref(); }
  /**
   * One command at a time. Null means the game did not answer. Answers carry no number, so what comes late would pass for
   * the answer to the next command, and the engine ignores a command that reaches it too soon after the one before. A busy
   * game or computer takes both late. So the pause counts from the end of each command, not from when it was sent.
   */
  ask(command: string, wait = 1500): Promise<string | null> {
    const m = request(this.password, command), one = async () => { const w = this.last + PAUSE - Date.now(); if (w > 0) await new Promise<void>(r => setTimeout(() => setImmediate(r), w)); if (!this.open) return null;
      return new Promise<string | null>(ok => {
        let text: string | null = null; const done = () => { this.got = null; clearTimeout(t); this.last = Date.now(); ok(text); };
        /* After a stall timers run before anything is read, though the answer may be there already. So look once more. */
        const late = () => { const was = text; setImmediate(() => { if (text === was) done(); }); }; let t = setTimeout(late, wait);
        this.got = s => { text = ((text ?? '') + s).slice(0, 1 << 18); clearTimeout(t); t = setTimeout(late, 25); }; this.s.send(m, this.port, '127.0.0.1', e => { if (e) done(); });
      }); };
    const r = this.line.then(one, one); this.line = r.catch(() => {}); return r;
  }
  open = true; close() { if (this.open) { this.open = false; this.s.close(); } }
}
/** A port nobody uses right now. */
export const freePort = () => new Promise<number>((ok, no) => { const s = createSocket('udp4'); s.on('error', no); s.bind(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

export interface Setup { /** The program, and the folder with the game's files. */ exe: string; root: string; /** Our own folder: maps, settings and saves of test runs go here, never into the game's. */ user: string; /** Without the game's compressed .dds pictures, which would win over new textures. */ plain?: boolean; /** Wine, for a Windows version on another system, and how it names a folder. */ wine?: { path: string; prefix: string; name: (p: string) => string } }
/**
 * What the game is started with. The original finds our folder through its own path settings, the ports through
 * MOH_USER_DIR. The original also cuts its command line off after 511 characters, so there everything else goes into
 * the autoexec.cfg of our own folder, which it reads before it opens its network port.
 */
export function startArgs(o: { port: number; password: string; name: string; dm: boolean; plain?: boolean; original: null | { base: string; game: string } }): { args: string[]; file: string } {
  const set = (k: string, v: string | number) => ['+set', k, String(v)], q = o.original; const all = [...set('net_ip', '127.0.0.1'), ...set('net_port', o.port), ...set('rconPassword', o.password), ...set('ui_console', 1), ...set('cheats', 1), /* the teleport commands ask for this one too */ ...set('thereisnomonkey', 1), ...set('ui_skip_legalscreen', 1), ...set('ui_skip_eamovie', 1), ...set('ui_skip_titlescreen', 1), ...set('cl_playintro', 0), ...set('g_gametype', o.dm ? 1 : 0), ...(o.plain ? set('r_ext_compressed_textures', 0) : []), ...(o.dm ? [.../* or it would open a second port and announce itself on the internet */ set('sv_gamespy', 0), ...set('sv_maxclients', 4)] : [])], map = ['+devmap', 'editor/' + o.name]; if (!q) return { args: [...all, ...map], file: '' }; const args = [...set('fs_basepath', q.base), ...set('fs_cdpath', q.game), ...map]; if (/["%]/.test(q.base + q.game) || args.join(' ').length + 8 > 500) throw new Error('The path to the game or the editor is too long for the game. Move one of them closer to the top of the drive.'); return { args, file: all.reduce((s, v, i) => s + (i % 3 === 0 ? 'set' : ' ' + v) + (i % 3 === 2 ? '\n' : ''), '') };
}
export type State = 'off' | 'loading' | 'on' | 'menu';
export interface Status { state: State; name: string; place: Place | null; error: string }

export class Game {
  private proc: ChildProcess | null = null; private link: Remote | null = null; private name = ''; private error = ''; private place: Place | null = null; private seen = 0; private began = 0; private wanted = 0; private looking = false; private busy = 0; log = ''; ended: (log: string) => void = () => {};
  get running() { return !!this.proc; }
  async start(s: Setup, name: string, dm: boolean, at: Place | null = null, extra: NodeJS.ProcessEnv = {}) {
    if (this.proc) throw new Error('The game is already running.'); const link = new Remote(await freePort()); if (this.proc) throw new Error('The game is already running.');
    const original = /\.exe$/i.test(s.exe) && !/recomp/i.test(s.exe), w = s.wine, path = w?.name || ((p: string) => p), { args, file } = startArgs({ port: link.port, password: link.password, name, dm: dm && !at, plain: s.plain, original: original ? { base: path(s.user), game: path(s.root) } : null }); mkdirSync(join(s.user, 'main'), { recursive: true }); if (original) writeFileSync(join(s.user, 'main/autoexec.cfg'), file, 'latin1');
    const env = { ...process.env, ...extra, ...(original ? {} : { MOH_GAME_DIR: s.root, MOH_USER_DIR: s.user, MOH_ARGS: args.join(' ') }), ...(w ? { WINEPREFIX: w.prefix, WINEDEBUG: '-all', WINEDLLOVERRIDES: 'mscoree,mshtml=' } : {}) };
    const p = this.proc = spawn(w ? w.path : s.exe, original ? [...(w ? [s.exe] : []), ...args] : [], { cwd: original ? dirname(s.exe) : s.root, env, stdio: ['ignore', 'pipe', 'pipe'] }); this.link = link; this.user = s.user; this.name = name; this.error = ''; this.place = null; this.seen = 0; this.began = this.wanted = Date.now(); this.log = '';
    const keep = (b: Buffer) => { this.log = (this.log + b.toString('latin1')).slice(-200000); }; p.stdout!.on('data', keep); p.stderr!.on('data', keep); const end = (m = '') => { if (this.proc !== p) return; this.proc = null; this.link = null; link.close(); this.place = null; this.error = m; this.ended(this.log); }; p.on('error', e => end('The game did not start: ' + e.message)); p.on('close', c => end(this.seen || c === 0 ? '' : 'The game closed before the map was loaded.')); void this.look(); if (at) void this.arrive(at, false).catch(() => {});
  }
  private user = '';
  /** Several commands at once: the engine reads them from a file in our own folder. */
  private async all(lines: string[]) { const l = this.link; if (!l) return null; writeFileSync(join(this.user, 'main/editor_go.cfg'), lines.join('\n') + '\n', 'latin1'); return l.ask('exec editor_go.cfg'); }
  /** Asks where the player is, but only while somebody wants to know. */
  private async look() { if (this.looking) return; this.looking = true; try { while (this.link && Date.now() - this.wanted < 5000) { if (this.busy) await new Promise(r => setTimeout(r, 100)); else await this.where(); } } finally { this.looking = false; } }
  private async where(): Promise<Place | null> { const l = this.link, t = l && await l.ask('coord', 1000); if (!l || l !== this.link) return null; const at = t ? readPlace(t) : null; if (at) { this.place = at; this.seen = Date.now(); } else if (Date.now() - this.seen > 4000) this.place = null; return at; }
  status(): Status { this.wanted = Date.now(); if (this.link) void this.look(); const state: State = !this.proc ? 'off' : this.place ? 'on' : this.seen < this.began && Date.now() - this.began < 40000 ? 'loading' : 'menu'; return { state, name: this.name, place: this.place, error: this.error }; }
  private async arrive(at: Place, fly: boolean) { this.busy++; try { for (const end = Date.now() + 90000; Date.now() < end && this.link;) if (await this.where()) return await this.put(at, fly); } finally { this.busy--; } }
  private async put(at: Place, fly: boolean) {
    await this.all(goLines(at)); if (!fly) return void await this.where(); /* Flying is a switch whose position cannot be read. Someone who falls is not flying. */ await new Promise(r => setTimeout(r, 200)); const a = await this.where(); if (a && at.p[2] - a.p[2] > 2) { await this.all(['noclip', ...goLines(at)]); await this.where(); }
  }
  private ready() { if (!this.link || !this.place) throw new Error(this.proc ? 'The game is not in a map right now.' : 'The game is not running.'); }
  async go(at: Place, fly: boolean) { this.ready(); this.busy++; try { await this.put(at, fly); } finally { this.busy--; } }
  /** Loads the map again after a compile. The player stays where they were. */
  async reload(name: string) {
    this.ready(); this.busy++; const back = name === this.name ? this.place : null; try { this.began = Date.now(); this.place = null; const t = await this.link!.ask('devmap editor/' + name, 20000); if (t === null) throw new Error('The game did not answer.'); if (/Can't find map/i.test(t)) throw new Error('The game cannot find this map. Compile it first.'); this.name = name; if (back) await this.arrive(back, false); else await this.where(); } finally { this.busy--; }
  }
}
