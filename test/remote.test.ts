import { test, type TestContext } from 'node:test'; import assert from 'node:assert/strict'; import { createSocket } from 'node:dgram';
import { Remote, request, answer, readPlace, checkPlace, goLines, startArgs } from '../server/remote.ts';
import { placeOf, viewOf } from '../src/ui/game.ts';
const ans = (s: string) => Buffer.concat([Buffer.from([255, 255, 255, 255, 1]), Buffer.from('print\n' + s, 'latin1')]), PW = 'abcdef0123456789';
test('requests are one plain line', () => {
  assert.equal(request(PW, 'coord').toString('latin1'), '\xff\xff\xff\xff\x02rcon "abcdef0123456789" coord'); for (const c of ['', 'a\nquit', 'a\0b', 'x'.repeat(901), 'ü']) assert.throws(() => request(PW, c)); for (const p of ['', 'a b', '"; quit']) assert.throws(() => request(p, 'coord'));
});
test('answers from the game, and everything else', () => {
  const a = answer(ans('location: 448.00 -160.00 32.13\nangles: 10.00 135.00 0.00\n(use)\n'))!; assert.deepEqual(readPlace(a), { p: [448, -160, 32.13], a: [10, 135] }); for (const b of [Buffer.alloc(0), Buffer.from('print\n'), Buffer.alloc(70000, 255), Buffer.from([255, 255, 255, 255, 2, 1, 2, 3, 4, 5, 6, 7])]) assert.equal(answer(b), null); assert.equal(readPlace('location: 1 2'), null); for (let i = 0; i < 2000; i++) { const b = Buffer.from(ans('location: 1.00 2.00 3.00\nangles: 1.00 2.00 0.00')); b[Math.floor(Math.random() * b.length)] = Math.floor(Math.random() * 256); const t = answer(b); if (t !== null) readPlace(t); }
});
test('positions are checked before they become commands', () => {
  assert.deepEqual(goLines(checkPlace({ p: [1, -2.005, 1e-9], a: [0, 90] })), ['tele 1.00 -2.00 0.00', 'face 0.00 90.00 0']); for (const v of [null, {}, { p: [1, 2], a: [0, 0] }, { p: [1, 2, '3;quit'], a: [0, 0] }, { p: [1, 2, Infinity], a: [0, 0] }, { p: [1, 2, 1e9], a: [0, 0] }]) assert.throws(() => checkPlace(v));
});
test('the camera and the player match', () => { const v = viewOf(placeOf([10, 20, 300], -1, 0.4)); assert.ok(Math.abs(v.pitch - 0.4) < 1e-9 && Math.abs(((v.yaw + 1) / (2 * Math.PI)) % 1) < 1e-9); assert.deepEqual(v.pos, [10, 20, 300]); });
test('the game only listens on this computer', () => { const o = { port: 5, password: PW, name: 'x', dm: true }, a = startArgs({ ...o, original: null }).args; assert.equal(a[a.indexOf('net_ip') + 1], '127.0.0.1'); assert.equal(a.at(-1), 'editor/x'); const b = startArgs({ ...o, original: { base: 'C:\\my maps', game: 'G' } }); assert.deepEqual(b.args, ['+set', 'fs_basepath', 'C:\\my maps', '+set', 'fs_cdpath', 'G', '+devmap', 'editor/x']); assert.match(b.file, /^set net_ip 127\.0\.0\.1\nset net_port 5\nset rconPassword \w+\n/); assert.match(b.file, /set g_gametype 1\nset sv_gamespy 0\nset sv_maxclients 4\n$/); assert.throws(() => startArgs({ ...o, original: { base: 'x'.repeat(480), game: 'G' } }), /too long/); });
/** Stands in for the game. It goes away with the test, also with one that fails: an open socket keeps the process alive for ever. */
async function standIn(t: TestContext, hear: (command: string, say: (s: string | Buffer) => void) => void) {
  const s = createSocket('udp4'); t.after(() => new Promise<void>(r => s.close(() => r()))); await new Promise<void>((ok, no) => { s.once('error', no); s.bind(0, '127.0.0.1', ok); });
  s.on('message', (m, f) => hear(m.toString('latin1').split('" ')[1], x => s.send(typeof x === 'string' ? ans(x) : x, f.port, f.address))); const r = new Remote(s.address().port); t.after(() => r.close()); return r;
}
const LIMIT = { timeout: 60000 }, LONG = 20000, later = (ms: number, f: () => void) => { setTimeout(f, ms); };
test('one command at a time, not too fast, and silence is no answer', LIMIT, async t => {
  const at: number[] = [], r = await standIn(t, (c, say) => { at.push(Date.now()); if (c !== 'silent') { say(Buffer.from('junk')); say('one '); say('two'); } });
  assert.deepEqual(await Promise.all([r.ask('a', LONG), r.ask('silent', 200), r.ask('b', LONG)]), ['one two', null, 'one two']); assert.ok(at[1] - at[0] > 500 && at[2] - at[1] > 500, String(at)); r.close(); assert.equal(await r.ask('c'), null);
});
test('an answer that was there before the time was up counts, even if this program was busy', LIMIT, async t => {
  /* The packet leaves within this tick. Then nothing is read until the time is up. */
  const r = await standIn(t, (_, say) => { say('there'); process.nextTick(() => process.nextTick(() => { for (const end = Date.now() + 1100; Date.now() < end;); })); }); assert.equal(await r.ask('a', 1000), 'there');
});
test('what comes too late is no answer to the next command, and a slow game still gets its pause', LIMIT, async t => {
  let told = 0, next = 0, held = () => {}; const r = await standIn(t, (c, say) => { if (c === 'late') held = () => say('late'); else if (c === 'slow') later(300, () => { told = Date.now(); say('slow'); }); else { next = Date.now(); later(200, () => say(c)); } });
  const first = r.ask('late', 600), rest = Promise.all([r.ask('b', LONG), r.ask('slow', LONG), r.ask('c', LONG)]); assert.equal(await first, null); held(); assert.deepEqual(await rest, ['b', 'slow', 'c']); assert.ok(next - told > 500, String(next - told));
});
