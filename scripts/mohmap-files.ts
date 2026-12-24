/** What a release takes along of mohmap besides the native program: its whole source, as the GPL asks, and the same program as WebAssembly. */
import { cpSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
/** The licences of the libraries inside mohmap.wasm. */
const LICENSES = 'wasm-licenses.txt', WASM = ['mohmap.mjs', 'mohmap.wasm'], MADE = ['build', 'wasm', 'mohmap', 'mohmap.exe', '.DS_Store'];
const newest = (p: string): number => { const s = statSync(p); return s.isDirectory() ? Math.max(0, ...readdirSync(p).map(f => newest(join(p, f)))) : s.mtimeMs; };
/** Makes sure that mohmap/wasm is there and not older than the source. `make` builds it. On GitHub (`ci`) another job has just built it, and dates of files say nothing there. */
export function needWasm(root: string, make: () => void, ci = !!process.env.CI) {
  const dir = join(root, 'mohmap'), files = WASM.map(f => join(dir, 'wasm', f)), good = (f: string) => existsSync(f) && statSync(f).size > 0, fresh = () => files.every(good) && (ci || Math.min(...files.map(f => statSync(f).mtimeMs)) >= newest(join(dir, 'src')));
  if (!good(join(dir, LICENSES))) throw new Error(`${join(dir, LICENSES)} is missing. The licences of the libraries in mohmap.wasm belong in every release.`);
  if (fresh()) return; let why = ''; try { make(); } catch (e) { why = ` (${(e as Error).message.split('\n')[0]})`; }
  const missing = files.filter(f => !good(f)); if (why || missing.length) throw new Error(`The WebAssembly build of mohmap is ${missing.length ? 'missing' : 'older than its source'}: ${(missing.length ? missing : files).join(', ')}. "make -C mohmap wasm" did not make it${why}. Build it, then pack again.`);
}
/** Copies source, licence and the WebAssembly program. The native one is built for each system and put next to them. */
export function takeMohmap(root: string, to: string) {
  const dir = join(root, 'mohmap'); for (const f of readdirSync(dir)) if (!MADE.includes(f)) cpSync(join(dir, f), join(to, f), { recursive: true }); for (const f of WASM) cpSync(join(dir, 'wasm', f), join(to, 'wasm', f));
}
