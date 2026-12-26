/** The check before a map is given to others: its hints, and what is visible from where. */
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { fileURLToPath } from 'node:url';
import { GAME, MAPS, needsGame, needsMaps } from './game.ts'; import { Game } from '../server/paks.ts'; import { Assets } from '../server/assets.ts'; import { Check, CHECK } from '../server/check.ts'; import { findMohmap } from '../server/mohmap.ts';
import { Doc } from '../src/core/doc.ts'; import { Space } from '../src/core/space.ts'; import { parseMap, latin1, toLatin1, type Patch } from '../src/core/map.ts'; import { coarser, mapHints, shown, signOf, viewHints, type Hint } from '../src/core/hints.ts'; import { curveTriangles } from '../src/core/views.ts'; import { smoothOf } from '../src/core/curves.ts'; import { boxFaces } from '../src/core/geom.ts';
const plain = { model: () => null, flat: () => false, cls: () => undefined, size: () => [128, 128] as [number, number] }, here = fileURLToPath(new URL('..', import.meta.url));
const box = (d: Doc, min: number[], max: number[]) => d.edit('b', t => { t.add({ t: 'brush', ent: d.world, faces: boxFaces(min as never, max as never, 'test/wall') } as never); });
const thing = (d: Doc, kv: Record<string, string>) => d.edit('e', t => { t.add({ t: 'ent', kv: Object.entries(kv) } as never); });
/** A closed room of 512 units. */
function room(open = false) { const d = new Doc(); d.load(parseMap('{\n"classname" "worldspawn"\n}\n')); for (const [a, b] of [[[-272, -272, -16], [272, 272, 0]], ...(open ? [] : [[[-272, -272, 256], [272, 272, 272]]]), [[-272, -272, 0], [-256, 272, 256]], [[256, -272, 0], [272, 272, 256]], [[-256, -272, 0], [256, -256, 256]], [[-256, 256, 0], [256, 272, 256]]]) box(d, a, b); return d; }
const keys = (l: Hint[]) => l.map(h => h.key);
test('an empty map has no starts and no light, a good one nothing', () => {
  const d = room(); assert.deepEqual(keys(mapHints(new Space(d, plain))), ['nostart', 'dark']); thing(d, { classname: 'info_player_start', origin: '0 0 1' }); thing(d, { classname: 'light', origin: '0 0 200', light: '300' }); assert.deepEqual(keys(mapHints(new Space(d, plain))), []);
  thing(d, { classname: 'info_player_deathmatch', origin: '-262 0 1' }); thing(d, { classname: 'light', origin: '264 0 100' }); const l = mapHints(new Space(d, plain)); assert.deepEqual(keys(l).sort(), ['darklamp', 'stuck']); assert.equal(l.find(h => h.key === 'stuck')!.level, 'must');
});
test('ignored places stay away, new ones do not', () => {
  const h: Hint = { key: 'floats', level: 'wrong', title: '', why: '', places: [{ ids: [3] }, { ids: [4] }] }, leak: Hint = { key: 'leak', level: 'must', title: '', why: '', places: [{ ids: [] }] }, no = new Set([signOf(h, h.places[0]), 'leak']), s = shown([h, leak], no); assert.equal(s.hidden, 1); assert.deepEqual(s.hints.map(x => [x.key, x.places.length]), [['leak', 1], ['floats', 1]]); assert.equal(shown([h], new Set(['floats:3', 'floats:4'])).hints.length, 0);
});
test('a flat curve costs two triangles, a bent one more the finer it is', () => {
  const at = (z: number) => (i: number, j: number): [number, number, number] => [i * 512, j * 512, i === 1 ? z : 0]; assert.equal(curveTriangles(3, 3, at(0), 4), 2); const f = curveTriangles(3, 3, at(400), 4), c = curveTriangles(3, 3, at(400), 20); assert.ok(f > c && c > 2, `${f} ${c}`);
});
test('coarser changes only the wide and fine ones, once', () => {
  const bent = (id: number, w: number, ext = ''): Patch => ({ t: 'patch', id, ord: id, ent: 1, w: 9, h: 9, tex: 'a/b', ext, pts: Array.from({ length: 81 }, (_, k) => ({ p: [Math.floor(k / 9) * w, k % 9 * w, (Math.floor(k / 9) % 2) * 200], uv: [0, 0] })) }) as never, l = coarser([bent(1, 200), bent(2, 10), bent(3, 200, 'subdivisions 16')]); assert.deepEqual(l.map(o => [o.id, smoothOf(o)]), [[1, 10]]); assert.deepEqual(coarser(l), []);
});
test('only what is far above the game\'s own maps is heavy', () => {
  const s = (triangles: number) => ({ at: [0, 0, 0] as [number, number, number], yaw: 0, triangles, surfaces: 1, flat: triangles, curves: 0, terrain: 0, things: 0 }), v = (n: number, farplane: number, open: number) => keys(viewHints({ spots: [s(n)], median: 1, open, areas: 9, farplane })); assert.deepEqual(v(89000, 5000, 0.83), []); assert.deepEqual(v(220000, 0, 0.99), ['heavy', 'open']); assert.deepEqual(v(9000, 0, 1), []); assert.deepEqual(viewHints(null), []);
});
test('EA\'s maps have next to nothing', needsMaps, () => { for (const n of ['mohdm1', 'mohdm6']) { const d = new Doc(); d.load(parseMap(latin1(readFileSync(MAPS + `MP/${n}.map`)))); assert.ok(!mapHints(new Space(d, plain)).some(h => h.level === 'must' || h.level === 'slow'), n); } });

const exe = findMohmap(here).path;
test('the whole check: leaks, missing files, and nothing is left behind', { skip: needsGame.skip || !exe }, async () => {
  const build = mkdtempSync(join(tmpdir(), 'check-')), game = new Game(GAME), assets = new Assets(game); mkdirSync(join(build, 'main/maps'), { recursive: true });
  const run = async (d: Doc, name = 'x', compile = true, stop = 0) => { const lines: string[] = [], c = new Check({ objs: [...d.objs.values()], text: d.text(), look: '', name, world: d.world }, { assets, classes: () => assets.classes(''), here, root: GAME, build, missing: () => name === 'gone' ? ['textures/a/b'] : [], taken: n => n === 'mohdm6', put: t => writeFileSync(join(build, 'main/maps', CHECK + '.map'), toLatin1(t)) }, l => lines.push(l), compile); if (stop) setTimeout(() => c.stop(), stop); await c.over; return { lines, keys: lines.filter(l => l.startsWith('@hints ')).flatMap(l => keys(JSON.parse(l.slice(7)))) }; };
  const start = { classname: 'info_player_start', origin: '0 0 1' }, lamp = { classname: 'light', origin: '0 0 200', light: '300' };
  try {
    const good = room(); thing(good, start); thing(good, lamp); const a = await run(good); assert.deepEqual(a.keys, []); assert.equal(a.lines.at(-1), '@done'); assert.ok(!a.lines.some(l => l.startsWith('@skip')), a.lines.join('\n'));
    const open = room(true); thing(open, start); thing(open, lamp); const b = await run(open, 'gone'); assert.ok(b.keys.includes('leak') && b.keys.includes('missing'), b.keys.join()); assert.ok(b.lines.some(l => l.startsWith('@leak ')));
    assert.deepEqual((await run(good, 'mohdm6')).keys, ['name']); assert.ok((await run(good, 'x', false)).lines.some(l => l.startsWith('@skip'))); assert.ok(!(await run(good, 'x', true, 5)).lines.includes('@done')); for (const e of ['map', 'bsp', 'vis', 'prt', 'lin']) assert.ok(!existsSync(join(build, 'main/maps', `${CHECK}.${e}`)), e);
  } finally { rmSync(build, { recursive: true, force: true }); }
});
