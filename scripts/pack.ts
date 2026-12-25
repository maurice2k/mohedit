/** Packs releases into release/: node scripts/pack.ts [--version 1.2.3] [--repo owner/name] [win-x64 mac-arm64 mac-x64]
 * Runs on a Mac: clang for the Mac versions, clang and mingw-w64 for Windows. mohmap/wasm goes into all of them and is built if it is missing or old. Node comes from nodejs.org and is checked. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { needWasm, takeMohmap } from './mohmap-files.ts';
const NODE = 'v26.13.0', root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'release'), pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), args = process.argv.slice(2);
const opt = (n: string) => { const i = args.indexOf('--' + n); return i < 0 ? '' : args.splice(i, 2)[1]; }, version = (opt('version') || pkg.version).replace(/^v/, ''), repo = opt('repo') || process.env.GITHUB_REPOSITORY || '', targets = args.length ? args : ['win-x64', 'mac-arm64', 'mac-x64'];
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version) || (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo))) throw new Error('Bad version or repo'); const sh = (c: string, a: string[], cwd = root, env = {}) => execFileSync(c, a, { cwd, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...env } });
const fetched = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
async function node(t: string): Promise<string> {
  const name = `node-${NODE}-${t.replace('mac', 'darwin')}`, dir = join(root, '.cache', name); if (existsSync(join(dir, 'LICENSE'))) return dir; const file = name + (t.startsWith('win') ? '.zip' : '.tar.gz'), base = `https://nodejs.org/dist/${NODE}/`; console.log('fetching', file);
  const [sums, b] = await Promise.all([fetched(base + 'SHASUMS256.txt'), fetched(base + file)]), want = sums.toString().split('\n').find(l => l.endsWith('  ' + file))?.slice(0, 64); if (!want || createHash('sha256').update(b).digest('hex') !== want) throw new Error('Wrong checksum: ' + file);
  mkdirSync(join(root, '.cache'), { recursive: true }); const f = join(root, '.cache', file); writeFileSync(f, b); sh('tar', ['-xf', f, '-C', join(root, '.cache')]); rmSync(f); return dir;
}
function compiler(t: string, to: string) {
  const tmp = mkdtempSync(join(tmpdir(), 'mohmap-')); try { cpSync(join(root, 'mohmap/src'), join(tmp, 'src'), { recursive: true }); cpSync(join(root, 'mohmap/Makefile'), join(tmp, 'Makefile')); const exe = t.startsWith('win') ? 'mohmap.exe' : 'mohmap'; execFileSync('make', ['-j8', ...(t.startsWith('win') ? ['win'] : [`CC=cc -arch ${t === 'mac-x64' ? 'x86_64' : 'arm64'} -mmacosx-version-min=13.5`])], { cwd: tmp, stdio: ['ignore', 'ignore', 'inherit'] });
    mkdirSync(to); cpSync(join(tmp, exe), join(to, exe)); takeMohmap(root, to); } finally { rmSync(tmp, { recursive: true, force: true }); }
}
needWasm(root, () => sh('make', ['-C', 'mohmap', 'wasm']));
rmSync(out, { recursive: true, force: true }); mkdirSync(out); sh('npx', ['vite', 'build', '--logLevel', 'warn']);
const nodes = await Promise.all(targets.map(node));
targets.forEach((t, i) => {
  const win = t.startsWith('win'), work = join(out, t), d = join(work, 'mohedit'); mkdirSync(d, { recursive: true });
  for (const f of ['bin', 'server', 'src/core', 'src/build', 'dist', 'LICENSE', 'README.md']) cpSync(join(root, f), join(d, f), { recursive: true });
  const from = win ? 'node.exe' : 'bin/node', exe = join(d, win ? 'node.exe' : 'node'); cpSync(join(nodes[i], from), exe); chmodSync(exe, 0o755); writeFileSync(join(d, 'package.json'), '{ "type": "module" }\n'); writeFileSync(join(d, 'app.json'), JSON.stringify({ version, repo }) + '\n');
  mkdirSync(join(d, 'licenses')); cpSync(join(nodes[i], 'LICENSE'), join(d, 'licenses/node.txt')); for (const m of ['three', 'svelte', 'esm-env', 'clsx', 'meshoptimizer']) { const f = existsSync(join(root, 'node_modules', m)) && readdirSync(join(root, 'node_modules', m)).find(x => /^licen[cs]e/i.test(x)); if (f) cpSync(join(root, 'node_modules', m, f), join(d, 'licenses', m + '.txt')); }
  /* The only package the server itself uses. */ mkdirSync(join(d, 'node_modules/meshoptimizer'), { recursive: true }); for (const f of ['package.json', 'meshopt_simplifier.js']) cpSync(join(root, 'node_modules/meshoptimizer', f), join(d, 'node_modules/meshoptimizer', f));
  if (win) cpSync(join(root, 'scripts/mingw-licenses.txt'), join(d, 'licenses/mingw-w64.txt')); compiler(t, join(d, 'mohmap'));
  if (win) sh('zip', ['-qrX', join(out, `mohedit-${t}.zip`), 'mohedit'], work); else sh('tar', ['-czf', join(out, `mohedit-${t}.tar.gz`), 'mohedit'], work, { COPYFILE_DISABLE: '1' }); rmSync(work, { recursive: true });
});
writeFileSync(join(out, 'SHA256SUMS'), readdirSync(out).filter(f => f.startsWith('mohedit-')).sort().map(f => `${createHash('sha256').update(readFileSync(join(out, f))).digest('hex')}  ${f}\n`).join('')); console.log(readFileSync(join(out, 'SHA256SUMS'), 'utf8'));
