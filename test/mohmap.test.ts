import { fileURLToPath } from 'node:url';
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, chmodSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import type { ChildProcess } from 'node:child_process';
import { findMohmap, geometryStep, lightSteps, leakPath, plainJpeg, Reader, runStep, runMohmap, saysWhich, NoStart, type Step } from '../server/mohmap.ts'; import { parseMap, writeMap } from '../src/core/map.ts'; import { boxFaces } from '../src/core/geom.ts'; import { brushesOf } from '../src/core/building.ts';
const args = (q: string, leak = false) => lightSteps(q, leak).map(s => s.args.join(' ')), dir = () => mkdtempSync(join(tmpdir(), 'mohmap-')), posix = process.platform !== 'win32';
test('qualities become options', () => {
  assert.deepEqual(args('geometry'), []); assert.deepEqual(args('fast'), ['-vis -fast', '-light -fast -bounce 0 -nodiffusesun']); assert.deepEqual(args('sky'), ['-vis -fast', '-light -fast -bounce 0']); assert.deepEqual(args('bounce'), ['-vis -fast', '-light -fast -bounce 8']); assert.deepEqual(args('final'), ['-vis', '-light -final']); assert.deepEqual(args('final', true), ['-light -final']);
  for (const q of ['geometry', 'fast']) assert.deepEqual(geometryStep(q, '').args, []); for (const q of ['sky', 'bounce', 'final']) { assert.deepEqual(geometryStep(q, '').args, ['-lightmapdensity', '16']); assert.deepEqual(geometryStep(q, '"lightmapdensity" "8"').args, []); }
});
test('the program is found, or the hint says what to do', () => {
  const find = (env = {}) => findMohmap(here, env, 'linux');
  const d = dir(), here = d, exe = join(d, 'mohmap/mohmap'); mkdirSync(join(d, 'mohmap')); try {
    assert.match(find().hint, /make/); assert.equal(find().path, ''); writeFileSync(exe, 'x', { mode: 0o644 }); if (posix) assert.equal(find().path, ''); rmSync(exe); writeFileSync(exe, 'x', { mode: 0o755 }); assert.deepEqual(find(), { path: exe, spare: '', hint: '', slow: '' });
    assert.equal(findMohmap(here, {}, 'win32').path, ''); writeFileSync(exe + '.exe', 'x', { mode: 0o755 }); assert.equal(findMohmap(here, {}, 'win32').path, exe + '.exe'); assert.equal(findMohmap(here, { MOHMAP: exe }).path, exe); assert.match(findMohmap(here, { MOHMAP: join(d, 'none') }).hint, /MOHMAP/); assert.equal(findMohmap(here, { MOHMAP: d }).path, '');
  } finally { rmSync(d, { recursive: true }); }
});
test('leak files', () => { assert.deepEqual(leakPath('1.000000 -2.500000 3.000000\r\n\n4 5 6\nnan 1 2\n7 8\n'), [[1, -2.5, 3], [4, 5, 6]]); assert.deepEqual(leakPath(''), []); });
test('printed lines become progress, errors and leaks, however they are cut', () => {
  const s = 'entering x\n0...1...2... (0)\n     0 surfaces joined\n    91 surfaces joined\n******* leaked *******\n@done 3\n\n************ ERROR ************\nline 7: texture name too long\r\n'; for (const n of [1, 3, 7, 1000]) { const l: string[] = [], r = new Reader(x => l.push(x)); for (let i = 0; i < s.length; i += n) r.eat(s.slice(i, i + n)); r.end();
    assert.equal(r.leak, true); assert.equal(r.error, 'line 7: texture name too long'); assert.ok(l.includes('@pct 20') && l.includes('    91 surfaces joined') && !l.some(x => /entering|\(0\)|@done/.test(x) && x[0] !== ' ')); }
});
test('only plain JPEGs are handed over', () => {
  const seg = (m: number, ...d: number[]) => [0xff, m, 0, d.length + 2, ...d], pic = (sof: number, comps = 3) => new Uint8Array([0xff, 0xd8, ...seg(0xdb, 0), ...seg(sof, 8, 0, 16, 0, 16, comps), ...seg(0xc4, 0), ...seg(0xda, 0), 1, 2, 3]); assert.equal(plainJpeg(pic(0xc0)), true); assert.equal(plainJpeg(pic(0xc0, 1)), true); assert.equal(plainJpeg(pic(0xc2)), false); assert.equal(plainJpeg(pic(0xc0, 4)), false); assert.equal(plainJpeg(pic(0xc0).slice(0, 20)), false); assert.equal(plainJpeg(new Uint8Array(0)), false);
});
const step: Step = { say: '', what: 'Light', args: ['-light'] };
test('errors, crashes and stopping of the program', { skip: !posix }, async () => {
  const d = dir(), exe = join(d, 'prog'), run = (body: string, started: (p: ChildProcess) => void = () => {}) => { rmSync(exe, { force: true }); writeFileSync(exe, '#!/bin/sh\n[ $# = 0 ] && echo usage && exit 1\n' + body, { mode: 0o755 }); return runStep(exe, step, { game: d, stock: d, map: join(d, 'a b.map'), out: s => out.push(s), started }); }; let out: string[] = [];
  try {
    await run('for a in "$@"; do echo "[$a]"; done'); assert.equal(out[0], '[-light]'); assert.equal(out[1], '[-threads]'); assert.deepEqual(out.slice(3), ['[-gamedir]', `[${d}]`, '[-stockdir]', `[${d}]`, `[${join(d, 'a b.map')}]`]); await assert.rejects(run('echo "************ ERROR ************"; echo "No folder"; exit 1'), /^Error: Light failed: No folder$/); await assert.rejects(run('echo "Unsupported JPEG" >&2; exit 1'), /Light failed: Unsupported JPEG/); await assert.rejects(run('exit 3'), /code 3/); await assert.rejects(run('kill -SEGV $$'), /SIGSEGV/); await assert.rejects(runStep(join(d, 'none'), step, { game: d, stock: d, map: 'x', out: () => {}, started: () => {} }), NoStart); await assert.rejects(run('exec sleep 20', p => setTimeout(() => p.kill(), 200)), /SIGTERM/);
  } finally { rmSync(d, { recursive: true }); }
});
/** An editor folder with a stand-in for the WebAssembly program, which writes down each start. `native` is a shell script, or nothing. */
const folder = (wasm: string, native?: string) => { const d = dir(), log = join(d, 'log'); mkdirSync(join(d, 'mohmap/wasm'), { recursive: true }); writeFileSync(join(d, 'mohmap/wasm/mohmap.wasm'), ''); writeFileSync(join(d, 'mohmap/wasm/mohmap.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(log)}, 'wasm\\n'); if (process.argv.length < 3) { console.log('usage'); process.exit(1); }\n${wasm}`);
  if (native !== undefined) writeFileSync(join(d, 'mohmap', posix ? 'mohmap' : 'mohmap.exe'), native, { mode: 0o755 }); const out: string[] = []; let stopped = false;
  return { d, out, stop: () => { stopped = true; }, ran: () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [], go: (started: (p: ChildProcess) => void = () => {}) => runMohmap(d, step, { game: d, stock: d, map: join(d, 'ä b.map'), out: s => out.push(s), started, stopped: () => stopped }, {}), end: () => rmSync(d, { recursive: true }) }; };
const note = (l: string[]) => l.filter(s => /^@note .*WebAssembly/.test(s)).length;
test('without the native program its WebAssembly twin runs, with the same arguments', async () => {
  const f = folder('console.log(JSON.stringify(process.argv.slice(2)))'); try { const m = findMohmap(f.d, {}); assert.match(m.path, /mohmap\.mjs$/); assert.match(m.slow, /missing/); assert.match(saysWhich(m), /WebAssembly/); await f.go(); const a = JSON.parse(f.out[0]); assert.equal(a[0], '-light'); assert.equal(Buffer.from(a.at(-1), 'latin1').toString('utf8'), join(f.d, 'ä b.map')); assert.equal(note(f.out), 0);
    rmSync(join(f.d, 'mohmap/wasm/mohmap.wasm')); assert.match(findMohmap(f.d, {}).hint, /make/); await assert.rejects(f.go(), /not built/); } finally { f.end(); }
});
test('MOHMAP decides alone', () => { const f = folder('', '#!/bin/sh\n'); try { const w = join(f.d, 'mohmap/wasm/mohmap.mjs'); assert.deepEqual(findMohmap(f.d, { MOHMAP: w }), { path: w, spare: '', hint: '', slow: 'MOHMAP asks for it' }); assert.equal(findMohmap(f.d, { MOHMAP: join(f.d, 'none') }).path, ''); assert.equal(findMohmap(f.d, { MOHMAP: process.execPath }).spare, ''); } finally { f.end(); } });
test('progress, leaks, errors and stopping are the same for the WebAssembly program', async () => {
  const f = folder("process.stdout.write('0...1...'); setTimeout(() => { console.log('2... (0)\\n******* leaked *******'); }, 100);"), bad = folder("console.log('************ ERROR ************\\nNo folder'); process.exitCode = 1;"), long = folder("console.log('on it'); setTimeout(() => {}, 20000);"); try {
    writeFileSync(join(long.d, 'mohmap/wasm/mohmap.mjs'), "console.log('rules'); setTimeout(() => { throw new RangeError('out of room'); }, 50);"); await assert.rejects(long.go(), /Light failed: RangeError: out of room$/); writeFileSync(join(long.d, 'mohmap/wasm/mohmap.mjs'), "console.log('on it'); setTimeout(() => {}, 20000);");
    assert.deepEqual(await f.go(), { leak: true }); assert.ok(f.out.includes('@pct 10')); await assert.rejects(bad.go(), /^Error: Light failed: No folder$/); assert.deepEqual(bad.ran(), ['wasm']); const t = Date.now(); await assert.rejects(long.go(p => setTimeout(() => p.kill(), 500)), /SIGTERM|ended/); assert.ok(Date.now() - t < 5000);
  } finally { f.end(); bad.end(); long.end(); }
});
test('a native program that will not start is replaced once, and said so once', { skip: !posix }, async () => {
  const cases: [string, string, boolean?][] = [['nothing said', '#!/bin/sh\nexit 1\n'], ['the loader complains', '#!/bin/sh\necho "dyld: Library not loaded: x.dylib" >&2\nexit 134\n'], ['killed by the system', '#!/bin/sh\nkill -KILL $$\n'], ['no interpreter', '#!/nowhere/sh\n'], ['not allowed', '#!/bin/sh\necho usage\n', true]];
  for (const [what, body, shut] of cases) { const f = folder("console.log('fine')", body); try { if (shut) chmodSync(join(f.d, 'mohmap/mohmap'), 0o644); assert.equal(findMohmap(f.d, {}).slow, ''); await f.go(); await f.go(); assert.equal(note(f.out), 1, what); assert.equal(f.out.filter(s => s === 'fine').length, 2, what); assert.ok(!f.out.some(s => /^dyld/.test(s))); assert.match(findMohmap(f.d, {}).slow, /does not start/); } finally { f.end(); } }
  const f = folder('', '#!/bin/sh\nexit 1\n'); rmSync(join(f.d, 'mohmap/wasm'), { recursive: true }); try { await assert.rejects(f.go(), /could not be started/); assert.deepEqual(f.ran(), []); } finally { f.end(); }
});
test('a real failure is never tried again', { skip: !posix }, async () => {
  for (const [body, says] of [['echo "************ ERROR ************"; echo "No folder"; exit 1', /No folder/], ['kill -SEGV $$', /SIGSEGV/], ['kill -KILL $$', /SIGKILL/], ['exit 3', /code 3/], ['echo "Unsupported JPEG" >&2; exit 1', /Unsupported JPEG/], ['echo hello; exit 1', /hello/]] as const) { const f = folder("console.log('fine')", `#!/bin/sh\n[ $# = 0 ] && echo usage && exit 1\n${body}\n`); try { await assert.rejects(f.go(), says); assert.deepEqual(f.ran(), [], body); assert.equal(findMohmap(f.d, {}).slow, ''); } finally { f.end(); } }
  const f = folder("console.log('fine')", '#!/bin/sh\nexec sleep 20\n'); try { await assert.rejects(f.go(p => setTimeout(() => { f.stop(); p.kill(); }, 200)), /SIGTERM/); assert.deepEqual(f.ran(), []); } finally { f.end(); }
});
const real = findMohmap(fileURLToPath(new URL('..', import.meta.url))).path;
test('the real program finds a leak and lights a closed room', { skip: !real }, async () => {
  const d = dir(), maps = join(d, 'main/maps'); mkdirSync(maps, { recursive: true }); try {
    const box = (hole: boolean) => { const w = [[-256, -256, -16, 256, 256, 0], [-256, -256, 192, 256, 256, 208], [-272, -256, -16, -256, 256, 208], [256, -256, -16, 272, 256, 208], [-272, -272, -16, 272, -256, 208], [-272, 256, -16, 272, 272, 208]].slice(hole ? 1 : 0), m = parseMap('{\n"classname" "worldspawn"\n}\n{\n"classname" "info_player_start"\n"origin" "0 0 40"\n}\n{\n"classname" "light"\n"origin" "0 0 150"\n"light" "300"\n}\n'), ent = m.objs[0].id; w.forEach((b, i) => m.objs.push({ t: 'brush', id: 1000 + i, ord: 0, ent, faces: boxFaces([b[0], b[1], b[2]], [b[3], b[4], b[5]], 'x/wall') })); return writeMap(m, brushesOf); };
    for (const hole of [true, false]) { const f = join(maps, `t${Number(hole)}.map`); writeFileSync(f, box(hole)); const go = (s: Step) => runStep(real, s, { game: d, stock: d, map: f, out: () => {}, started: () => {} }); const g = await go(geometryStep('sky', '')); assert.equal(g.leak, hole); if (hole) assert.ok(leakPath(readFileSync(f.replace('.map', '.lin'), 'latin1')).length > 1); for (const s of lightSteps('sky', g.leak)) await go(s); assert.ok(existsSync(f.replace('.map', '.bsp'))); }
  } finally { rmSync(d, { recursive: true }); }
});

test('EA\'s own rules are asked for in every step', () => { for (const s of [geometryStep('sky', '', true), ...lightSteps('bounce', false, true)]) assert.ok(s.args.includes('--use-legacy-ea-logic')); for (const s of [geometryStep('sky', ''), ...lightSteps('bounce', false)]) assert.ok(!s.args.includes('--use-legacy-ea-logic')); });
