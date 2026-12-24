import test from 'node:test'; import assert from 'node:assert/strict';
import { ENTITIES } from '../server/entities.ts'; import { Assets } from '../server/assets.ts'; import { CHAPTERS } from '../src/core/chapters.ts';
const at = (n: string) => ENTITIES.find(c => c.name === n)!;
test('the built-in entities are complete and each is there once', () => {
  assert.equal(new Set(ENTITIES.map(c => c.name)).size, ENTITIES.length); assert.equal(ENTITIES.length, 55);
  for (const c of ENTITIES) { assert.ok(c.doc.length > 10, c.name); assert.ok(!c.min === !c.max); assert.ok(c.color.every(v => v >= 0 && v <= 1)); assert.ok(c.flags.length <= 24); }
  for (const n of ['light', 'info_player_start', 'info_player_deathmatch', 'info_player_allied', 'info_player_axis', 'sound_speaker']) assert.ok(at(n).min, n + ' can be placed');
  for (const n of ['func_door', 'trigger_multiple', 'func_ladder', 'script_object']) assert.ok(!at(n).min, n + ' is made of blocks');
});
test('without the mapping tools they are all in the list', () => {
  const list = (paks: object[]) => new Assets({ paks, read: () => null, find: () => null, list: () => [] } as never).classes();
  const plain = list([]); assert.equal(plain.length, ENTITIES.length); assert.equal(CHAPTERS.find(x => x[1].test('info_player_axis'))![0], 'Player starts');
});
test('sounds can be picked for a speaker', () => assert.match(at('sound_speaker').doc, /^"noise"/m));
