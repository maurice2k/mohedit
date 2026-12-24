// node src/wasm/test.mjs [native mohmap]     SPDX-License-Identifier: GPL-2.0-or-later
// Compiles a small room of our own with the WebAssembly program, in a folder with spaces and umlauts, without any of the game's
// files. The result must be the one known below and, if a native mohmap is given, the same bytes as it makes.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KNOWN = '5e129651e30978c6b6b5b06d4b27cff63acf10c28d73222db4d809b07b975ba4';
const box = (x, y, z, X, Y, Z) => '{\n' + [[[x, y, z], [x, Y, z], [x, y, Z]], [[X, y, z], [X, y, Z], [X, Y, z]], [[x, y, z], [x, y, Z], [X, y, z]], [[x, Y, z], [X, Y, z], [x, Y, Z]], [[x, y, z], [X, y, z], [x, Y, z]], [[x, y, Z], [x, Y, Z], [X, y, Z]]]
  .map(p => p.map(v => `( ${v.join(' ')} )`).join(' ') + ' test/wall 0 0 0 1 1 0 0 0').join('\n') + '\n}\n';
let room = '{\n"classname" "worldspawn"\n"ambientlight" "10 12 14"\n' + box(-528, -528, -16, 528, 528, 0) + box(-528, -528, 256, 528, 528, 272) + box(-528, -528, 0, -512, 528, 256) + box(512, -528, 0, 528, 528, 256) + box(-512, -528, 0, 512, -512, 256) + box(-512, 512, 0, 512, 528, 256) + box(-8, -512, 0, 8, 300, 256);
for (let i = 0; i < 24; i++) room += box(-480 + 40 * i, -100 + 7 * i, 0, -460 + 40 * i, -80 + 11 * i, 40 + 5 * i);
room += '}\n{\n"classname" "light"\n"origin" "-200 -300 200"\n"light" "400"\n"_color" "1 .7 .4"\n}\n{\n"classname" "light"\n"origin" "200 310.5 180"\n"light" "300"\n}\n{\n"classname" "info_player_start"\n"origin" "-200 -200 40"\n}\n';

const here = fileURLToPath(new URL('../../', import.meta.url)), top = mkdtempSync(join(tmpdir(), 'mohmap täst ')); let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); failed ||= !ok; };
function compile(name, exe, first, threads) {
  const game = join(top, `Spiel für ${name}`), base = join(game, 'main', 'maps', 'räum 1'), hash = createHash('sha256'); let text = ''; mkdirSync(join(game, 'main', 'maps'), { recursive: true }); writeFileSync(base + '.map', room);
  for (const args of [['-maptime', 'x'], ['-vis'], ['-light', '-fast', '-bounce', '8']]) {
    const p = spawnSync(exe, [...first, ...args, '-threads', String(threads), '-gamedir', game, base + '.map'], { cwd: top }); text += p.stdout; if (p.status !== 0) check(false, `${name} ${args}: exit ${p.status} ${p.error ?? ''}\n${p.stdout}${p.stderr}`);
    hash.update(readFileSync(base + '.bsp'));
  }
  return { hash: hash.digest('hex'), text };
}
try {
  const wasm = [join(here, 'wasm', 'mohmap.mjs')], a = compile('wasm', process.execPath, wasm, 4), b = compile('wasm 1', process.execPath, wasm, 1); console.log(`${process.platform} Node ${process.version} ${a.hash}`);
  check(a.hash === KNOWN, 'the known result'); check(a.hash === b.hash, 'the same with one thread'); check(!/leaked/.test(a.text) && /0\.\.\.1\.\.\./.test(a.text), 'no leak, progress shown');
  if (process.argv[2]) check(compile('native', resolve(process.argv[2]), [], 4).hash === a.hash, 'the same bytes as the native program');
  const p = spawnSync(process.execPath, [...wasm, '-gamedir', join(top, 'Spiel für wasm'), join(top, 'fehlt.map')], { encoding: 'utf8' }); check(p.status === 1 && /ERROR[\s\S]*fehlt\.map: No such file/.test(p.stdout), 'a missing map is an error');
} finally { rmSync(top, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
