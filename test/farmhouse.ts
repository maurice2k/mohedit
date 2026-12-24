/** Builds a small farmhouse through the MCP server, as Claude would: node test/farmhouse.ts PORT FOLDER. Pictures go into FOLDER. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client, type Result } from './mcp-client.ts';
export const HOUSE = [
  ['add_building', { from: [-256, 0], to: [256, 320], room_height: 136, roof: 'gable', roof_height: 128, name: 'house', textures: { floor: 'central_europe/flrwood2' } }],
  ['add_inner_wall', { building: '$house', from: [32, 0], to: [32, 320], name: 'middle' }],
  ['add_opening', { building: '$house', kind: 'door', at: [-112, 0], name: 'front' }], ['add_opening', { building: '$house', kind: 'door', at: [32, 224], door_texture: 'general_structure/interior_door1' }],
  ...[[-208, 0], [160, 0], [-112, 320], [144, 320], [256, 160]].map(at => ['add_opening', { building: '$house', kind: 'window', at }]),
  ['add_block', { shape: 'box', from: [-184, 136, 232], to: [-136, 184, 312], texture: 'general_structure/brickwall_set3', detail: true, name: 'chimney' }],
  ['add_block', { shape: 'box', from: [-160, -40, 0], to: [-64, 0, 8], texture: 'general_structure/brickwall_set3' }],
  ['add_block', { shape: 'wall', from: [0, 0, 0], to: [0, 0, 128], path: [[-480, -320], [480, -320], [480, 480], [-480, 480]], closed: true, thickness: 16, texture: 'general_structure/brickwall_set3', name: 'yard' }],
] as [string, object][];
export const THINGS = [
  ['add_entity', { class: 'static_furniture_table', at: [-112, 180, 20], name: 'table' }], ['add_entity', { class: 'static_furniture_simplechair', at: [-112, 132, 20], facing: 'north' }], ['add_entity', { class: 'static_furniture_simplechair', at: [-112, 228, 20], facing: 'south' }],
  ['add_entity', { class: 'static_lamp_hanglamp', at: [-112, 180, 100], light: 260 }], ['add_entity', { class: 'static_furniture_cabinet-large', at: [-226, 170, 20], on: 'against_wall' }], ['add_entity', { class: 'static_furniture_bookcase', at: [-20, 100, 20], on: 'against_wall' }],
  ['add_entity', { class: 'static_furniture_singlebed', at: [210, 250, 20], on: 'against_wall', facing: 'west' }], ['add_entity', { class: 'static_furniture_wardrobe', at: [60, 80, 20], on: 'against_wall' }], ['add_entity', { class: 'static_furniture_night-stand', at: [226, 200, 20], on: 'against_wall', facing: 'west', name: 'stand' }], ['add_entity', { class: 'static_lamp_wallsconce-frosted', at: [240, 80, 96], light: 220 }], ['add_entity', { class: 'static_lamp_wallsconce-frosted', at: [-164, -20, 96], light: 200 }],
] as [string, object][];
export async function farmhouse(c: Client, see: (name: string, r: Result) => void = () => {}, say: (s: string) => void = () => {}) {
  const did = async (n: string, a: object) => { const r = await c.must(n, a); say(`${n}: ${r.ms} ms\n${r.text}\n`); return r; }, look = async (name: string, a: object) => { const r = await did('take_picture', a); see(name, r); return r; }, batch = (label: string, steps: [string, object][]) => did('batch', { label, steps: steps.map(([tool, args]) => ({ tool, args })) });
  await did('new_map', { name: 'farmhouse', width: 2048, depth: 2048 }); await batch('Farmhouse', HOUSE); await did('add_opening', { kind: 'door', at: [-112, -328, 40], width: 96, leaf: false }); await batch('Furniture and lamps', THINGS);
  await batch('Player starts', [['delete_objects', { ids: ((await c.must('find_objects', { class: 'info_player' })).text.match(/"id":\d+/g) || []).map(s => Number(s.slice(5))) }], ...[['start', -112, 60, 14, 90], ['deathmatch', 140, 150, 14, 180], ['allied', -300, -200, 4, 45], ['axis', 360, 400, 4, 225]].map(([k, x, y, z, f]) => ['add_entity', { class: 'info_player_' + k, at: [x, y, z], facing: f }] as [string, object])]);
  await look('outside', { from: [-560, -620, 330], to: [-20, 100, 90] }); await look('back', { from: [620, 720, 300], to: [0, 160, 90] }); await look('kitchen', { from: [-226, 30, 90], to: [0, 260, 50], light: 'live' }); await look('bedroom', { from: [56, 290, 90], to: [230, 130, 40], light: 'live' }); await look('plan', { view: 'top', cut: 90, object: '$house' }); await look('above', { view: 'top' }); await look('front', { view: 'front', object: '$house' }); await look('door', { from: [-250, -190, 82], to: [-110, 0, 60], light: 'live' });
  const check = await did('check_map', {}), leaks = await did('compile_map', {}), light = await did('compile_map', { quality: 'bounce' }); await look('compiled', { from: [-226, 30, 90], to: [0, 260, 50], light: 'compiled' }); await look('compiled_out', { from: [-560, -620, 330], to: [-20, 100, 90], light: 'compiled' }); return { check: check.text, leaks: leaks.text, light: light.text };
}
if (import.meta.main) { const [port = '5180', dir = '.'] = process.argv.slice(2), c = new Client(Number(port)); mkdirSync(dir, { recursive: true }); await c.open(); try { await farmhouse(c, (n, r) => writeFileSync(join(dir, `${n}.${r.mime!.slice(6).replace('jpeg', 'jpg')}`), r.image!), console.log); } finally { await c.close(); } }
