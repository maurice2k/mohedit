/** Where things are: the program, your maps, the game. Works from a checkout and from an installed release. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface Settings { /** The game's folder, the one that holds main/. */ game?: string; /** Your maps. */ maps?: string; /** The program Play starts. */ exe?: string; /** EA's compilers (MOHTools). */ tools?: string; /** Set to false to never ask GitHub for a newer version. */ updateCheck?: boolean; /** Claude Code may connect at /mcp. */ claude?: boolean; /** Claude may start the game. */ claudePlay?: boolean; /** The browser that takes pictures for Claude, if not the one found. */ browser?: string }
export interface App { version: string; repo: string }
const win = process.platform === 'win32';
/** The folder of the program itself. */
export const here = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** Written when a release is packed. A checkout does not have it. */
export const app: App | null = existsSync(join(here, 'app.json')) ? JSON.parse(readFileSync(join(here, 'app.json'), 'utf8')) : null;
export const PORT = Number(process.env.PORT || 5180);

/** Settings, backups and compiled maps of an installed release. An update never touches this folder. */
export const dataHome = (env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, home = homedir()) => env.MOHEDIT_DATA || (platform === 'win32' ? join(env.LOCALAPPDATA || join(home, 'AppData/Local'), 'mohedit-data') : platform === 'darwin' ? join(home, 'Library/Application Support/mohedit') : join(env.XDG_DATA_HOME || join(home, '.local/share'), 'mohedit-data'));
export const DATA = app || process.env.MOHEDIT_DATA ? dataHome() : join(here, 'work');
const FILE = join(DATA, 'settings.json');
export function settings(): Settings { try { return JSON.parse(readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')) || {}; } catch { return {}; } }
export function keep(v: Settings) { mkdirSync(DATA, { recursive: true }); writeFileSync(FILE + '.tmp', JSON.stringify({ ...settings(), ...v }, null, 2)); renameSync(FILE + '.tmp', FILE); }
export const mapsDir = () => settings().maps || (app || process.env.MOHEDIT_DATA ? join(homedir(), 'Documents', 'MOH Editor') : join(here, 'maps'));

/** What is wrong with a game folder, or '' if it is one. */
export function gameTrouble(dir: string): string {
  if (!dir || !existsSync(dir)) return 'That folder does not exist.'; let l: string[]; try { l = readdirSync(join(dir, 'main')); } catch { return 'There is no "main" folder in it. Choose the folder that holds "main", for example "MOHAA".'; }
  return l.some(f => /^pak0\.pk3$/i.test(f)) ? '' : 'Its "main" folder has no Pak0.pk3, so this is not a complete game.';
}
/** Someone may well choose main/ itself. */
export const gameRoot = (dir: string) => { const d = dir.trim().replace(/^"(.*)"$/, '$1'); if (!d) return ''; const r = resolve(d); return gameTrouble(r) && !gameTrouble(resolve(r, '..')) ? resolve(r, '..') : r; };
export function guesses(): string[] {
  const l = win ? ['C:', 'D:', 'E:'].flatMap(d => ['Program Files (x86)', 'Program Files', 'Games', 'GOG Games', ''].flatMap(p => ['EA GAMES/MOHAA', 'MOHAA', 'Medal of Honor Allied Assault', 'Medal of Honor - Allied Assault War Chest', 'Origin Games/Medal of Honor Allied Assault'].map(n => join(d + '/', p, n)))) : ['MOHAA', 'Games/MOHAA', 'Applications/MOHAA'].map(n => join(homedir(), n));
  return [...new Set(l)].filter(d => !gameTrouble(d));
}
/** The system's own window for choosing a folder. */
export const pickFolder = () => new Promise<string>(ok => {
  const done = (e: unknown, out: string) => ok(e ? '' : String(out).trim()), ask = 'Choose the folder of Medal of Honor: Allied Assault';
  if (win) execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $o=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description='${ask}'; if($d.ShowDialog($o) -eq 'OK'){$d.SelectedPath}`], { windowsHide: true }, done);
  else if (process.platform === 'darwin') execFile('osascript', ['-e', `POSIX path of (choose folder with prompt "${ask}")`], done); else ok('');
});
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const page = (l: string[]) => `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MOHAA editor</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#1d211c;color:#e9e6da;max-width:38rem;margin:12vh auto;padding:0 1rem}h1{font-size:1.5rem}input{width:100%;box-sizing:border-box;font:inherit;padding:.6rem;background:#111410;color:inherit;border:1px solid #6b7263;border-radius:4px}button{font:inherit;padding:.5rem 1rem;margin:.75rem .5rem 0 0;border:0;border-radius:4px;background:#d7a13b;color:#1d211c;cursor:pointer}button.b{background:#3b4238;color:inherit}#e{color:#ffb08a;min-height:1.5em}</style>
<h1>Where is Medal of Honor: Allied Assault?</h1><p>The editor needs the game's textures and models. Choose the folder that holds <b>main</b>. Nothing in it is changed.</p>
<form><label for="p">Game folder</label><input id="p" autofocus value="${esc(l[0] || '')}"><button>Use this folder</button>${win || process.platform === 'darwin' ? '<button type="button" class="b" id="b">Browse…</button>' : ''}</form><p id="e" role="alert"></p>
<script>const $=i=>document.getElementById(i),go=(u,b)=>fetch(u,{method:'POST',headers:{'x-editor':'1'},body:b}).then(async r=>{const t=await r.text();if(!r.ok)throw Error(t);return t});
document.querySelector('form').onsubmit=async e=>{e.preventDefault();$('e').textContent='';try{await go('/setup',$('p').value);$('e').textContent='Reading the game files…';for(;;){await new Promise(r=>setTimeout(r,500));try{const r=await fetch('/api/version');if(r.ok&&(await r.json()).ready)return location.reload()}catch{}}}catch(x){$('e').textContent=x.message}};
if($('b'))$('b').onclick=async()=>{const t=await go('/pick','').catch(()=>'');if(t)$('p').value=t}</script></html>`;
/** Only this computer, and only pages of our own. */
export const mine = (q: IncomingMessage) => { const ok = [`localhost:${PORT}`, `127.0.0.1:${PORT}`]; return ok.includes(q.headers.host || '') && (!q.headers.origin || ok.some(h => q.headers.origin === 'http://' + h)); };
/** The game's folder. Asks in the browser if it is not known yet. */
export async function gameFolder(): Promise<string> {
  const set = process.env.MOH_DIR || settings().game || (app ? '' : join(here, '..')); if (set && !gameTrouble(set)) return resolve(set); if (process.env.MOH_DIR) throw new Error(`MOH_DIR: ${gameTrouble(set)}`);
  return new Promise((ok, no) => {
    const s = createServer((q, r) => {
      if (!mine(q)) { r.statusCode = 403; return r.end('Refused'); } if (q.method !== 'POST') { r.setHeader('content-type', q.url === '/api/version' ? 'application/json' : 'text/html; charset=utf-8'); return r.end(q.url === '/api/version' ? JSON.stringify({ app: 'mohedit', ready: false }) : page(guesses())); }
      if (q.headers['x-editor'] !== '1') { r.statusCode = 403; return r.end('Refused'); } if (q.url === '/pick') return void pickFolder().then(p => r.end(p));
      let b = ''; q.setEncoding('utf8'); q.on('data', c => { b += c; if (b.length > 4096) q.destroy(); }); q.on('end', () => { const d = gameRoot(b), bad = gameTrouble(d); if (bad) { r.statusCode = 400; return r.end(bad); } keep({ game: d }); r.setHeader('connection', 'close'); r.end('ok', () => { s.close(() => ok(d)); s.closeAllConnections(); }); });
    }); s.on('error', no); s.listen(PORT, '127.0.0.1', () => console.log(`Choose your game folder: http://localhost:${PORT}`));
  });
}
/** What Play starts: the setting, or what is found in the game's folder. */
export function gameExe(root: string): string {
  const set = process.env.MOHAA || settings().exe; if (set) return set; const own = win ? [] : [join(root, 'recomp/build/mohaa')]; let l: string[] = []; try { l = readdirSync(root); } catch { /* gone */ }
  return [...own, ...['mohaa.exe', 'moh_aa.exe'].flatMap(n => l.filter(f => f.toLowerCase() === n).map(f => join(root, f)))].find(f => existsSync(f)) || '';
}
/** 1.10.0 is newer than 1.9.2. */
export function newer(a: string, b: string): boolean { const n = (s: string) => s.replace(/^v/, '').split(/[.-]/).slice(0, 3).map(x => parseInt(x, 10) || 0), x = n(a), y = n(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; }
/** The newest release, asked for once per start and at most every 12 hours. '' if there is none or no answer. */
export async function latest(): Promise<string> {
  if (!app?.repo || settings().updateCheck === false) return ''; const f = join(DATA, 'update.json'); try { const v = JSON.parse(readFileSync(f, 'utf8')); if (Date.now() - v.at < 12 * 3600e3 && Date.now() >= v.at) return newer(v.tag, app.version) ? v.tag : ''; } catch { /* never asked */ }
  try { const r = await fetch(`${process.env.MOHEDIT_FEED || 'https://api.github.com'}/repos/${app.repo}/releases/latest`, { headers: { 'user-agent': 'mohedit', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(5000) }); if (!r.ok) return ''; const tag = String((await r.json() as { tag_name: string }).tag_name); writeFileSync(f, JSON.stringify({ at: Date.now(), tag })); return newer(tag, app.version) ? tag : ''; } catch { return ''; }
}
