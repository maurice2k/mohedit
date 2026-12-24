/** Pictures of a map, taken by an invisible browser that is started when the first one is asked for. It talks through two pipes, so no port is open. */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import type { Room } from '../src/core/rooms.ts';
import type { View } from './mcp-tools.ts';

type Vars = Record<string, string | undefined>;
/** Chrome, Edge or Chromium. `set` is the user's own choice. */
export function findBrowser(set = '', env: Vars = process.env, platform: string = process.platform, there: (f: string) => boolean = existsSync, home = homedir()): { path: string; hint: string } {
  const own = env.MOHEDIT_BROWSER || set; if (own) return there(own) ? { path: own, hint: '' } : { path: '', hint: `The browser for pictures is set to ${own}, but there is no such file.` };
  const l = platform === 'darwin' ? ['', home].flatMap(d => ['Google Chrome', 'Microsoft Edge', 'Chromium'].map(n => `${d}/Applications/${n}.app/Contents/MacOS/${n}`))
    : platform === 'win32' ? ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'Chromium/Application/chrome.exe'].flatMap(n => [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).map(d => join(d!, n)))
    : (env.PATH || '').split(':').filter(Boolean).flatMap(d => ['google-chrome-stable', 'google-chrome', 'microsoft-edge-stable', 'microsoft-edge', 'chromium', 'chromium-browser'].map(n => join(d, n)));
  const path = l.find(there) || ''; return { path, hint: path ? '' : 'Pictures need Chrome, Edge or Chromium, and none was found. Install one, or set "browser" in settings.json to its program file.' };
}
const MARK = 'mohedit-shot-', IDLE = 5 * 60000;
/** Folders of servers that ended without a word. */
function sweep() { try { for (const f of readdirSync(tmpdir())) { const m = new RegExp(`^${MARK}(\\d+)-`).exec(f); if (!m || Number(m[1]) === process.pid) continue; try { process.kill(Number(m[1]), 0); } catch (e) { if ((e as { code?: string }).code === 'ESRCH') rmSync(join(tmpdir(), f), { recursive: true, force: true }); } } } catch { /* not worth a word */ } }
interface Answer { id?: number; method?: string; result?: Record<string, any>; error?: { message: string }; sessionId?: string }
class Browser {
  private p: ChildProcess; private dir: string; private asks = new Map<number, { ok: (v: Record<string, any>) => void; no: (e: Error) => void }>(); private n = 0; private rest = ''; private session = ''; gone = false; onend = () => {}; private bye = () => this.kill();
  constructor(exe: string) {
    sweep(); this.dir = mkdtempSync(join(tmpdir(), `${MARK}${process.pid}-`));
    const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${this.dir}`, ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--metrics-recording-only', '--mute-audio', '--password-store=basic', '--use-mock-keychain', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=Translate,MediaRouter,OptimizationHints',
      /* It only ever talks to this server. */ '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1', 'about:blank'];
    this.p = spawn(exe, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true }); process.on('exit', this.bye); this.p.on('error', e => this.end(new Error(`The browser for pictures could not be started: ${e.message}`))); this.p.on('exit', () => this.end(new Error('The browser for pictures ended unexpectedly.')));
    (this.p.stdio[3] as Writable).on('error', () => {}); const r = this.p.stdio[4] as Readable; r.setEncoding('utf8'); r.on('error', () => {}); r.on('data', (s: string) => { const l = (this.rest + s).split('\0'); this.rest = l.pop()!; for (const m of l) this.hear(JSON.parse(m)); });
  }
  private hear(m: Answer) { if (m.method === 'Inspector.targetCrashed') return this.kill(); const a = m.id && this.asks.get(m.id); if (!a) return; this.asks.delete(m.id!); if (m.error) a.no(new Error(m.error.message)); else a.ok(m.result || {}); }
  private end(e: Error) { if (this.gone) return; this.gone = true; process.off('exit', this.bye); for (const a of this.asks.values()) a.no(e); this.asks.clear(); this.onend(); setTimeout(() => this.clear(), 300); }
  private clear() { try { rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the next start sweeps it up */ } }
  send(method: string, params: object = {}, ms = 30000): Promise<Record<string, any>> {
    if (this.gone) return Promise.reject(new Error('The browser for pictures is closed.')); const id = ++this.n; return new Promise((ok, no) => { const t = setTimeout(() => { this.asks.delete(id); no(new Error('The browser for pictures does not answer.')); }, ms); this.asks.set(id, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } }); (this.p.stdio[3] as Writable).write(JSON.stringify({ id, method, params, ...(this.session && !/^(Target|Browser)\./.test(method) ? { sessionId: this.session } : {}) }) + '\0'); });
  }
  async page(url: string) { const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true }); this.session = sessionId; await this.send('Inspector.enable'); await this.send('Page.navigate', { url }); for (let i = 0; i < 600; i++) { if (await this.run('!!window.shot').catch(() => false)) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('The page for pictures did not load.'); }
  async run(expression: string, ms = 30000): Promise<any> { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, ms); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text); return r.result?.value; }
  close() { if (this.gone) return; this.send('Browser.close', {}, 1500).catch(() => {}); setTimeout(() => this.kill(), 2000).unref(); }
  /** At once. Also as the server ends, so nothing is left behind. */
  kill() { this.p.kill('SIGKILL'); if (!this.gone) { this.end(new Error('The browser for pictures was closed.')); this.clear(); } }
}
export class Shots {
  private b: Browser | null = null; private ready: Promise<Browser> | null = null; private busy: Promise<unknown> = Promise.resolve(); private idle: NodeJS.Timeout | null = null; private url: string; private exe: () => { path: string; hint: string }; private wait: number; /** Does live light run on the graphics card? Known after the first one. */ gpu: boolean | null = null;
  constructor(url: string, exe: () => { path: string; hint: string }, wait = IDLE) { this.url = url; this.exe = exe; this.wait = wait; }
  private start(): Promise<Browser> { return this.ready ||= (async () => { const x = this.exe(); if (!x.path) throw Object.assign(new Error(x.hint), { code: 400 }); const b = this.b = new Browser(x.path); b.onend = () => { if (this.b === b) { this.b = null; this.ready = null; } }; await b.page(this.url); return b; })().catch(e => { this.b?.kill(); this.b = null; this.ready = null; throw e; }); }
  /** One after the other. The browser stays for the next picture and goes after a while without one. */
  take(room: Room & { seq?: number }, v: View): Promise<{ data: string; mime: string; note: string }> { const p = this.busy.then(() => this.one(room, v)); this.busy = p.catch(() => {}); return p; }
  private async one(room: Room & { seq?: number }, v: View) {
    if (this.idle) clearTimeout(this.idle); this.idle = null; const ask = `shot.take(${JSON.stringify(room.key)},${JSON.stringify(v)},${room.seq ?? 0})`;
    try { let r; try { r = await (await this.start()).run(ask, 90000); } catch (e) { if ((e as { code?: number }).code) throw e; /* once more with a new one */ this.b?.kill(); r = await (await this.start()).run(ask, 90000); } if (r.error) throw Object.assign(new Error(r.error), { code: 400 }); if (v.light === 'live') this.gpu = !!r.gpu; return { data: r.data, mime: r.mime, note: r.note }; }
    catch (e) { throw (e as { code?: number }).code ? e : Object.assign(new Error(`No picture: ${(e as Error).message}`), { code: 500 }); } finally { this.idle = setTimeout(() => this.close(), this.wait); this.idle.unref(); }
  }
  get running() { return !!this.b; }
  close() { if (this.idle) clearTimeout(this.idle); this.idle = null; const b = this.b; this.b = null; this.ready = null; b?.close(); }
}
