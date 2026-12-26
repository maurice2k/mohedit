/** The list of everything that can be placed: each thing once, counted as it stands in the map. */
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { catalog, findIn, keyOf, kindsIn, modelKey, type Cls } from '../src/core/catalog.ts'; import { kindOf, nice } from '../src/core/chapters.ts';
import { parseMap, type Entity } from '../src/core/map.ts'; import type { Own } from '../src/core/objects.ts';
const classes = new Map<string, Cls>([['light', {}], ['static_furniture_chair', { model: 'Furniture/chair.tik' }], ['animate_furniture_chair', { model: 'animate/chair.tik' }], ['func_door', { no: true }], ['trigger_hurt', { no: true }], ['static_mine', { model: 'static/mine.tik', own: true }], ['worldspawn', { no: true }]].map(([n, o]) => { const { no, ...c } = o as { no?: boolean; model?: string; own?: boolean }; return [n as string, { name: n as string, doc: '', ...(no ? {} : { min: [0, 0, 0] }), ...c }]; }));
const own = (name: string): Own => ({ name, class: 'static_' + name, model: `static/${name}.tik`, from: 'blocks', only: true, stop: 'none', blocks: true, size: [1, 1, 1], triangles: 12, surfaces: 1, textures: [], solid: [] });
const ent = (kv: Record<string, string>) => `{\n${Object.entries(kv).map(([k, v]) => `"${k}" "${v}"`).join('\n')}\n}\n`;
const objs = (...l: Record<string, string>[]) => parseMap(ent({ classname: 'worldspawn' }) + l.map(ent).join('')).objs;
test('a thing counts by its model, with or without the key, and doors and the world do not count', () => {
  const m = objs({ classname: 'static_furniture_chair', origin: '0 0 0' }, { classname: 'static_furniture_chair', model: 'models\\furniture//Chair.tik', origin: '1 0 0' }, { classname: 'light', origin: '2 0 0' }, { classname: 'func_door' }, { classname: 'trigger_hurt' }, { classname: 'static_bb21_wagon', model: 'static/bb21_wagon.tik', origin: '3 0 0' }), l = catalog(m, classes, [], ['static/bb21_wagon.tik']), of = (k: string) => l.find(t => t.key === k)!;
  assert.equal(of('furniture/chair.tik').ids.length, 2); assert.equal(of('light').ids.length, 1); assert.equal(of('trigger_hurt').ids.length, 1); assert.equal(of('static/bb21_wagon.tik').from, 'map'); assert.equal(of('static/bb21_wagon.tik').name, 'Wagon'); assert.equal(l.reduce((n, t) => n + t.ids.length, 0), 5); assert.ok(!of('func_door') && !of('worldspawn'));
  assert.equal(keyOf(m.find(o => o.t === 'ent' && o.kv[0][1] === 'func_door') as Entity, classes), '');
});
test('own objects belong to this map only; what the map brought is listed without being placed', () => {
  assert.ok(!catalog([], classes, []).some(t => t.key === 'static/mine.tik'), 'another map\'s object'); const l = catalog(objs({ classname: 'static_mine', model: 'static/mine.tik', origin: '0 0 0' }), classes, [own('mine')], ['static/Extra.tik', 'furniture/chair.tik']), mine = l.find(t => t.own)!;
  assert.deepEqual([mine.name, mine.from, mine.kind, mine.ids.length], ['mine', 'mine', 'Building parts', 1]); assert.equal(l.find(t => t.key === 'static/extra.tik')!.from, 'map'); assert.equal(l.filter(t => t.key === 'furniture/chair.tik').length, 1); assert.equal(l.find(t => t.key === 'furniture/chair.tik')!.from, 'game');
});
test('names, kinds and search', () => {
  const l = catalog([], classes, []); assert.deepEqual(l.filter(t => /chair/.test(t.key)).map(t => t.name).sort(), ['Chair', 'Chair, moves']); assert.equal(findIn(l, 'chair FURNI').length, 2); assert.equal(findIn(l, ' ').length, l.length); assert.deepEqual(kindsIn(l).find(k => k[0] === 'Furniture'), ['Furniture', 2]); assert.equal(modelKey('models/Static//a.tik?x=1'), 'static/a.tik');
  for (const [n, k] of [['static_bb21_hedgehog', 'Weapons and defences'], ['static_natural_tree_winter-thicktrunk', 'Plants and rocks'], ['static_lamp_tablelamp', 'Lamps and lights'], ['static_furniture_toilet-bowl-and-tank', 'Furniture'], ['vehicle_german_tigertank', 'Vehicles'], ['info_player_axis', 'Player starts'], ['ai_german_wehrmact_soldier', 'Soldiers'], ['static_bb21_winecasks', 'Containers and tools']]) assert.equal(kindOf(n), k, n);
  assert.equal(nice('light'), 'Light'); assert.equal(nice('static_bb21_tree_oak'), 'Tree oak'); assert.equal(nice('static_weapon_mg42bipod'), 'Mg42bipod');
});
