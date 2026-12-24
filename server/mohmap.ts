/** Runs mohmap, a map compiler of its own (GPL). Only as a separate program: command line in, files and printed lines out. */
import { spawn, type ChildProcess } from 'node:child_process';
import { accessSync, statSync, constants } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

type Env = Record<string, string | undefined>;
export interface Program { path: string; /** The WebAssembly one, for when `path` will not start. */ spare: string; /** How to get it, if there is none. */ hint: string; /** Why the slower WebAssembly one is used, '' if it is not. */ slow: string }
/** Native programs that would not start, and why. They are not tried again until the server starts anew. */
const dead = new Map<string, string>();
/** Where the program is, or how to get it. `here` is the editor's folder. The native one comes first, then the same code as WebAssembly, which our own Node runs. */
export function findMohmap(here: string, env: Env = process.env, platform: string = process.platform): Program {
  const file = (f: string) => { try { return statSync(f).isFile(); } catch { return false; } }, may = (f: string) => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } }, set = env.MOHMAP;
  if (set) return file(set) && (isWasm(set) || may(set)) ? { path: set, spare: '', hint: '', slow: isWasm(set) ? 'MOHMAP asks for it' : '' } : { path: '', spare: '', hint: `MOHMAP points to ${set}, but there is no program.`, slow: '' };
  const own = join(here, 'mohmap', platform === 'win32' ? 'mohmap.exe' : 'mohmap'), dir = join(here, 'mohmap/wasm'), wasm = file(join(dir, 'mohmap.mjs')) && file(join(dir, 'mohmap.wasm')) ? join(dir, 'mohmap.mjs') : '', there = file(own), why = dead.get(own);
  if (there && !why && (wasm || may(own))) return { path: own, spare: wasm, hint: '', slow: '' };
  if (wasm) return { path: wasm, spare: '', hint: '', slow: there ? `the native one does not start: ${why}` : 'the native one is missing' };
  return { path: '', spare: '', hint: why ? `mohmap does not start: ${why}.` : 'mohmap is not built yet. Run "make" in the mohmap folder.', slow: '' };
}
const isWasm = (path: string) => /\.mjs$/i.test(path);
/** The program and its arguments. The WebAssembly one is a process of its own too, never loaded into the server. */
const command = (path: string, args: string[]): [string, string[]] => isWasm(path) ? [process.execPath, [path, ...args]] : [path, args];

/** The program never ran. Anything it does itself, however wrong, is an ordinary error instead. */
export class NoStart extends Error {}
const WHY: Record<string, string> = { ENOENT: 'it is missing, or something it needs is', EACCES: 'the system does not allow it', EPERM: 'the system does not allow it', ENOEXEC: 'it is not a program for this computer', 'Unknown system error -86': 'it is made for another kind of processor', 'Unknown system error -88': 'it is damaged', SIGKILL: 'the system stopped it', 3221225781: 'a DLL is missing', 3221225595: 'it is made for another kind of processor' };
/** Too little memory or too many open files say nothing about the program. */
const BUSY = ['EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM'];
/** Some errors come as an event, others are thrown at once. */
function launch(path: string, args: string[], cwd: string, failed: (e: Error) => void): ChildProcess & { stdout: Readable; stderr: Readable } | null {
  const no = (e: Error) => { const code = (e as { code?: string }).code || ''; failed(BUSY.includes(code) ? new Error(`mohmap could not be started: ${e.message}`) : new NoStart(WHY[code] || e.message)); };
  try { const [exe, all] = command(path, args), p = spawn(exe, all, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); p.on('error', no); return p; } catch (e) { no(e as Error); return null; }
}
/** Whether the program runs at all: without arguments it says how to use it. Only asked after a step that printed nothing. */
const starts = (path: string, cwd: string) => new Promise<boolean>(ok => {
  const p = launch(path, [], cwd, () => ok(false)); if (!p) return; let said = false; const late = setTimeout(() => { p.kill('SIGKILL'); }, 10000);
  p.stdout.on('data', () => { said = true; }); p.stderr.resume(); p.on('close', () => { clearTimeout(late); ok(said); });
});

export interface Step { say: string; what: string; args: string[] }
/** The same qualities as with EA's tools, in mohmap's options. A leaking map gets no visibility. */
/** `legacy` asks for EA's own rules with all their mistakes instead of the improved ones. Every step needs to know. */
const LEGACY = '--use-legacy-ea-logic';
export function geometryStep(quality: string, text: string, legacy = false): Step { return { say: 'Building geometry', what: 'Geometry', args: [...(legacy ? [LEGACY] : []), ...(['sky', 'bounce', 'final'].includes(quality) && !/"lightmapdensity"/i.test(text) ? ['-lightmapdensity', '16'] : [])] }; }
export function lightSteps(quality: string, leak: boolean, legacy = false): Step[] {
  const own = legacy ? [LEGACY] : [];
  if (quality === 'geometry') return [];
  return [...(leak ? [] : [{ say: 'Working out visibility', what: 'Visibility', args: ['-vis', ...own, ...(quality === 'final' ? [] : ['-fast'])] }]),
    { say: 'Calculating light', what: 'Light', args: ['-light', ...own, ...(quality === 'final' ? ['-final'] : quality === 'bounce' ? ['-fast', '-bounce', '8'] : quality === 'sky' ? ['-fast', '-bounce', '0'] : ['-fast', '-bounce', '0', '-nodiffusesun'])] }];
}
/** The points of a leak file, one per line. Anything else in it is skipped. */
export const leakPath = (s: string): number[][] => s.split(/\r?\n/).map(l => l.trim().split(/\s+/).map(Number)).filter(p => p.length === 3 && p.every(Number.isFinite));

/** Turns what the program prints into the editor's lines, and remembers errors and leaks. */
export class Reader {
  leak = false; error = ''; last = ''; crash = ''; private rest = ''; private next = false; private pct = -1; private out: (s: string) => void;
  constructor(out: (s: string) => void) { this.out = out; }
  eat(s: string) { const l = (this.rest + s).split(/\r\n|\n|\r/); this.rest = l.pop()!; l.forEach(x => this.line(x)); this.progress(this.rest); }
  end() { if (this.rest.trim()) this.line(this.rest); this.rest = ''; }
  /** "0...1...2..." grows on one line, a digit for each tenth. */
  private progress(s: string) { const n = /^(?:\d\.\.\.)*(\d)\.\.\./.exec(s)?.[1]; if (n === undefined) return false; if (Number(n) !== this.pct) this.out(`@pct ${(this.pct = Number(n)) * 10}`); return true; }
  private line(s: string) {
    if (this.progress(s)) { this.pct = -1; return; } if (!s.trim() || /^entering |^\s*0 surfaces joined/.test(s)) return;
    if (/\*+ ERROR \*+/.test(s)) this.next = true; else if (this.next) { this.next = false; this.error ||= s.trim(); } else if (/\*+ leaked \*+/.test(s)) this.leak = true;
    /* When Node itself gives up on the WebAssembly program, the line that counts is not its last. */ if (/^(\w*Error|node:internal\/|Node\.js v)|^\s+at /.test(s)) { if (/^\w*Error\b/.test(s)) this.crash ||= s.trim(); } else this.last = s.trim(); this.out(s[0] === '@' ? ' ' + s : s);
  }
}

export interface Run { game: string; /** The game's own folder; its stock paks are read from there. */ stock: string; map: string; out: (s: string) => void; started: (p: ChildProcess) => void; /** Stopped by the user: then nothing is tried again. */ stopped?: () => boolean }
/** Runs one step to its end. `started` gets the process, so that it can be stopped. Rejects with NoStart if the program never ran. */
export function runStep(path: string, step: Step, o: Run): Promise<{ leak: boolean }> {
  return new Promise((ok, no) => {
    const threads = Math.max(1, Math.min(64, availableParallelism() - 2)), p = launch(path, [...step.args, '-threads', String(threads), '-gamedir', o.game, '-stockdir', o.stock, o.map], o.game, no), r = new Reader(o.out); if (!p) return;
    /* What the system says about a program it cannot load comes without a word from the program itself, so it waits for that. */
    let said = false, held = ''; o.started(p); for (const s of [p.stdout, p.stderr]) s.setEncoding('latin1'); p.stdout.on('data', (t: string) => { if (!said) { said = true; r.eat(held); } r.eat(t); }); p.stderr.on('data', (t: string) => { if (said) r.eat(t); else held += t; });
    p.on('close', async (code, signal) => {
      if (!said && (code || signal) && !o.stopped?.() && !await starts(path, o.game)) { const line = held.split(/\r?\n/).find(l => l.trim())?.trim().slice(0, 200); return no(new NoStart(WHY[String(signal || code)] || line || `it ended at once (${signal || `code ${code}`})`)); }
      if (!said) r.eat(held); r.end(); if (code === 0 && !r.error) ok({ leak: r.leak }); else no(new Error(`${step.what} failed: ${r.error || (signal ? `mohmap ended unexpectedly (${signal})` : r.crash || r.last || `mohmap ended with code ${code}`)}`)); });
  });
}
/** Runs a step with the program that works here. If the native one will not start, the WebAssembly one takes over for good. */
export async function runMohmap(here: string, step: Step, o: Run, env: Env = process.env): Promise<{ leak: boolean }> {
  const m = findMohmap(here, env); if (!m.path) throw new Error(m.hint);
  try { return await runStep(m.path, step, o); } catch (e) {
    if (!(e instanceof NoStart)) throw e; if (!m.spare || o.stopped?.()) throw new Error(`mohmap could not be started: ${e.message}`);
    dead.set(m.path, e.message); o.out(`@note The native mohmap does not start (${e.message}). The slower WebAssembly version takes over.`); return runStep(m.spare, step, o).catch(x => { throw x instanceof NoStart ? new Error(`mohmap could not be started: ${x.message}`) : x; });
  }
}
/** Which one is running, for the log. */
export const saysWhich = (m: Program) => m.slow ? `mohmap, the slower WebAssembly version (${m.slow})` : 'mohmap, native';

/** mohmap reads plain JPEGs only and ends at any other. */
export function plainJpeg(b: Uint8Array): boolean {
  if (b[0] !== 0xff || b[1] !== 0xd8) return false; let frame = false, huff = false, quant = false;
  for (let o = 2; o + 4 <= b.length;) {
    if (b[o] !== 0xff) return false; const m = b[o + 1]; if (m === 0xff) { o++; continue; } const n = b[o + 2] << 8 | b[o + 3]; if (n < 2) return false;
    if (m === 0xda) return frame && huff && quant; if (m === 0xc4) huff = true; else if (m === 0xdb) quant = true; else if (m === 0xc0 || m === 0xc1) { if (b[o + 4] !== 8 || (b[o + 9] !== 1 && b[o + 9] !== 3) || !(b[o + 5] | b[o + 6]) || !(b[o + 7] | b[o + 8])) return false; frame = true; } else if (m > 0xc1 && m < 0xd0 && m !== 0xc8) return false;
    o += 2 + n;
  }
  return false;
}
