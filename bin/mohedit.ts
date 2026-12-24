#!/usr/bin/env node
/** The command line: start, update, rollback, game, version. */
import { spawn } from 'node:child_process';
import { app, PORT, DATA, keep, gameRoot, gameTrouble, mapsDir } from '../server/setup.ts';

const [what = 'start', ...rest] = process.argv.slice(2), url = `http://localhost:${PORT}/`;
const open = () => { if (process.env.MOHEDIT_QUIET) return; const [c, ...a] = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url]; spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => console.log(`Open ${url} in Chrome or Edge.`)).unref(); };
const up = async () => { try { const r = await fetch(url + 'api/version', { signal: AbortSignal.timeout(1500) }); return r.ok && (await r.json()).app === 'mohedit'; } catch { return false; } };
async function start() {
  if (await up()) { console.log('The editor is running already.'); return open(); }
  console.log(`MOHAA editor ${app?.version || '(checkout)'}. Close this window to stop it.`); void (async () => { for (let i = 0; i < 240; i++) { if (await up()) return open(); await new Promise(r => setTimeout(r, 250)); } })();
  try { await import('../server/index.ts'); } catch (e) { if ((e as { code?: string }).code === 'EADDRINUSE') throw new Error(`Port ${PORT} is in use by another program. Set PORT to another number.`); throw e; }
}
const say = (s: string) => console.log(s);
const HELP = `mohedit              start the editor and open it in the browser
mohedit update       install the newest version
mohedit rollback     go back to the version before
mohedit game FOLDER  use this game folder
mohedit where        show where your maps and settings are
mohedit version      show the version`;
try {
  if (what === 'start') await start();
  else if (what === 'update') await (await import('../server/install.ts')).update(say);
  else if (what === 'rollback') (await import('../server/install.ts')).rollback(say);
  else if (what === 'activate') (await import('../server/install.ts')).use(app!.version); /* for the installers */
  else if (what === 'game') { const d = gameRoot(rest.join(' ')), bad = gameTrouble(d); if (bad) throw new Error(bad); keep({ game: d }); say(`Game folder: ${d}`); }
  else if (what === 'where') say(`Maps:     ${mapsDir()}\nSettings: ${DATA}`);
  else if (/^(-?-?version|-v)$/.test(what)) say(app?.version || 'checkout');
  else { say(HELP); if (!/^(-?-?help|-h)$/.test(what)) process.exitCode = 1; }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
