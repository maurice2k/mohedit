import { MAPS, needsMaps } from './game.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMap, writeMap, latin1, touched, type Obj } from '../src/core/map.ts';
import { brushesOf, newBuilding } from '../src/core/building.ts';
const file = MAPS + 'MP/mohdm6.map';
test('groups survive saving and leave every other byte alone', needsMaps, () => {
  const s = latin1(readFileSync(file)), m = parseMap(s), g = { id: 3, name: 'Stairs "north" {1}'.replace(/[{}]/g, '') }, pick = m.objs.filter((o, i) => i % 97 === 5 && !(o.t === 'ent' && o.kv.some(k => k[1] === 'worldspawn'))); assert.ok(pick.length > 20 && pick.some(o => o.t === 'ent')); for (const o of pick) o.g = g;
  const out = writeMap(m, brushesOf), back = parseMap(out); assert.equal((out.match(/\/\/ @group/g) || []).length, pick.length); assert.deepEqual(back.objs.filter(o => o.g).map(o => o.id), pick.map(o => o.id)); assert.ok(back.objs.filter(o => o.g).every(o => o.g!.name === g.name)); assert.equal(writeMap(back, brushesOf), out); for (const o of back.objs) delete o.g; assert.equal(writeMap(back, brushesOf), s); assert.equal(out.replace(/\r?\n\/\/ @group [^\r\n]*(?=\r?\n)/g, ''), s);
});
test('a building and an edited brush keep their group', () => {
  const m = parseMap('{\n"classname" "worldspawn"\n}\n'), g = { id: 1, name: 'House' }, d = newBuilding([[0, 0], [256, 0], [256, 256], [0, 256]], 128, 0); m.objs.push({ t: 'smart', id: 5, ord: 5, ent: 1, data: d, g } as Obj, { t: 'brush', id: 6, ord: 6, ent: 1, faces: brushesOf(d)[0].faces, g } as Obj, { t: 'ent', id: 7, ord: 7, kv: [['classname', 'light'], ['origin', '0 0 0']], g } as Obj); const s = writeMap(m, brushesOf), r = parseMap(s); assert.deepEqual(r.objs.map(o => [o.t, o.g?.name]), [['ent', undefined], ['smart', 'House'], ['brush', 'House'], ['ent', 'House']]); assert.equal(writeMap(r, brushesOf), s); assert.equal(touched(r.objs[1]).g!.id, 1);
});
