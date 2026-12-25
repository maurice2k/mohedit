import test from 'node:test'; import assert from 'node:assert/strict'; import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { decodePng, encodePng, encodeTga, resize, type Pic } from '../server/png.ts'; import { encodeJpeg } from '../server/jpeg.ts'; import { decodeTga } from '../src/core/image.ts'; import { readZip, writeZip } from '../server/zip.ts'; import { sizeFor, Textures } from '../server/textures.ts'; import { Assets } from '../server/assets.ts'; import { Game } from '../server/paks.ts'; import { parseMap } from '../src/core/map.ts'; import { GAME, needsGame } from './game.ts';
const pic = (w: number, h: number, a = false): Pic => ({ w, h, data: Uint8Array.from({ length: w * h * 4 }, (_, i) => i % 4 === 3 ? a ? i * 7 % 256 : 255 : i * 31 % 256) });
test('PNG and TGA give back every pixel', () => { for (const a of [false, true]) { const p = pic(13, 7, a); assert.deepEqual(decodePng(encodePng(p)), { ...p, data: p.data }); assert.deepEqual([...decodeTga(encodeTga(p)).data], [...p.data]); } });
test('a broken picture is an error and not a crash', () => { const b = encodePng(pic(8, 8)); assert.throws(() => decodePng(b.subarray(0, 40))); assert.throws(() => decodePng(Buffer.from('hello world, this is no picture'))); });
test('a new size keeps the average', () => { const p: Pic = { w: 4, h: 4, data: new Uint8Array(64).fill(100) }; for (const [w, h] of [[2, 2], [16, 8]]) assert.ok(resize(p, w, h).data.every(v => v === 100)); });
test('new pictures keep the shape of the old ones', () => { assert.deepEqual(sizeFor([128, 256], [512, 1024]), [512, 1024]); assert.deepEqual(sizeFor([128, 256], [1000, 1000]), [512, 1024]); assert.deepEqual(sizeFor([256, 256], [9000, 9000]), [2048, 2048]); assert.deepEqual(sizeFor([256, 256], [10, 10]), [256, 256]); });
test('out as a zip and back in, with the game', needsGame, () => {
  const dir = mkdtempSync(join(tmpdir(), 'mohedit-tex-')); try {
    const as = new Assets(new Game(GAME)), pak = join(dir, 'user/new.pk3'), t = new Textures(as, join(dir, 'new'), pak), box = (tex: string) => `{\n${['( 0 0 64 ) ( 0 64 64 ) ( 64 0 64 )', '( 0 0 0 ) ( 64 0 0 ) ( 0 64 0 )', '( 0 0 0 ) ( 0 64 0 ) ( 0 0 64 )', '( 64 0 0 ) ( 64 0 64 ) ( 64 64 0 )', '( 0 0 0 ) ( 0 0 64 ) ( 64 0 0 )', '( 0 64 0 ) ( 64 64 0 ) ( 0 64 64 )'].map(p => `${p} ${tex} 0 0 0 0.5 0.5 0 0 0`).join('\n')}\n}\n`;
    const m = parseMap(`{\n"classname" "worldspawn"\n${box('misc_outside/fieldstone_wall')}${box('common/clip')}}\n{\n"classname" "static_furniture_table"\n"model" "furniture/table.tik"\n"origin" "0 0 0"\n}\n`), bare = t.used(m.objs), all = t.used(m.objs, { models: true });
    assert.deepEqual(bare.map(u => u.names[0]), ['misc_outside/fieldstone_wall']); assert.deepEqual(bare[0].on, ['ceiling', 'floor', 'wall']); assert.ok(all.length > bare.length); assert.ok(all.some(u => u.on.includes('model table')));
    const z = readZip(t.pack(all)); assert.equal(z.length, all.length + 2); const p = z.find(e => e.name.startsWith('pictures/' + bare[0].path))!; assert.ok(p); assert.match(z[0].read().toString(), /fieldstone_wall/);
    const before = as.tex('misc_outside/fieldstone_wall'), big = encodePng(pic(before.w * 4, before.h * 4)), r = t.take('x.zip', writeZip([{ name: `out/${bare[0].path}.png`, data: big }, { name: 'nothing_like_it.png', data: big }, { name: '../../textures/../evil.png', data: big }]));
    assert.deepEqual(r.done, [{ path: bare[0].path, w: before.w * 4, h: before.h * 4 }]); assert.equal(r.left.length, 1); assert.equal(existsSync(join(dir, 'evil.tga')), false); assert.equal(t.take('fieldstone_wall.png', big).done.length, 1);
    const after = t.shown(as.tex('misc_outside/fieldstone_wall')); assert.equal(after.w, before.w); assert.notEqual(after.pak, before.pak); assert.match(after.path!, /\.jpg$/); assert.equal(t.read(after.path!)!.readUInt16BE(163), before.w * 4);
    assert.deepEqual(readZip(readFileSync(pak)).map(e => e.name), [bare[0].path + '.jpg']); assert.equal(new Textures(as, join(dir, 'new'), pak).count, 1); t.forget(); assert.equal(existsSync(pak), false); assert.equal(t.shown(before).pak, before.pak);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a picture in a new folder is a new texture', needsGame, () => {
  const dir = mkdtempSync(join(tmpdir(), 'mohedit-tex-')); try {
    const as = new Assets(new Game(GAME)), t = new Textures(as, join(dir, 'new'), join(dir, 'user/new.pk3')), big = encodePng(pic(500, 250)), known = 'textures/misc_outside/fieldstone_wall';
    const r = t.take('x.zip', writeZip([{ name: 'pictures/textures/zz_test/stone.png', data: big }, { name: 'pictures/textures/misc_outside/feildstone.png', data: big }, { name: `pictures/${known}.png`, data: big }]));
    assert.deepEqual(r.done.map(d => [d.path, d.w, d.h, !!d.fresh]), [['textures/zz_test/stone', 512, 256, true], [known, ...sizeFor(as.size(known), [500, 250]), false]]); assert.equal(r.left.length, 1);
    const i = as.tex('zz_test/stone'); assert.deepEqual([i.w, i.h], [512, 256]); assert.ok(t.read(t.shown(i).path!)); assert.ok(as.names().some(n => n[0] === 'zz_test/stone'));
    t.forget(); assert.equal(t.count, 1); assert.ok(as.tex('zz_test/stone').path);
    const again = new Assets(new Game(GAME)); new Textures(again, join(dir, 'new'), join(dir, 'user/new.pk3')); assert.equal(again.tex('zz_test/stone').w, 512);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
