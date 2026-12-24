/** Starts the real editor on a free port, with its data and maps in a folder of its own. */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME } from './game.ts';
export async function editor(settings: object = {}) {
  const port = await new Promise<number>(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)); }); }), dir = mkdtempSync(join(tmpdir(), 'mohedit-test-')), maps = join(dir, 'maps'); mkdirSync(maps); writeFileSync(join(dir, 'settings.json'), JSON.stringify({ maps, claude: true, ...settings }));
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../bin/mohedit.ts', import.meta.url))], { env: { ...process.env, MOH_DIR: GAME, MOHEDIT_DATA: dir, PORT: String(port), MOHEDIT_QUIET: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', b => { log += b; });
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://localhost:${port}/api/version`)).ok) break; } catch { /* not yet */ } if (p.exitCode !== null || i === 199) throw new Error('The editor did not start: ' + log); await new Promise(r => setTimeout(r, 100)); }
  return { port, dir, maps, pid: p.pid!, log: () => log, async stop(sig: NodeJS.Signals = 'SIGTERM') { const gone = new Promise(r => p.on('exit', r)); p.kill(sig); await gone; rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}
