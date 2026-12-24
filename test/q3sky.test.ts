import test from 'node:test'; import assert from 'node:assert/strict';
import { readLights, stored, rings, lightAt, Builder } from '../src/core/light.ts';
import { parseShaders } from '../src/core/shader.ts'; import { rulesOf, RULES } from '../src/core/bounce.ts'; import type { Entity } from '../src/core/map.ts';
const world = (kv: Record<string, string>): Entity => ({ t: 'ent', id: 1, ord: 0, kv: [['classname', 'worldspawn'], ...Object.entries(kv)] });
const Q = { _ambient: '22', ambientlight: '30 30 30', suncolor: '1 0.95 0.85', sundirection: '-50 225 0', _q3map2_cmdline: '-bsp -meta; -vis; -light -fast -samples 2 -bounce 3 -gamma 1.3 -compensate 1.0' };
const sky = parseShaders('textures/a/sky\n{\n surfaceparm sky\n q3map_sun 1 0.95 0.85 230 100 48\n q3map_skylight 110 3\n}\n')[0];
test('a sky shader states sun and skylight', () => { assert.deepEqual(sky.sun, [1, 0.95, 0.85, 230, 100, 48]); assert.deepEqual(sky.glow, [110, 3]); });
test('q3map2 maps take the sun from the sky, not from worldspawn', () => {
  const L = readLights([world(Q)], [{ sun: sky.sun, glow: sky.glow, color: [0.8, 0.8, 0.4] }]); assert.deepEqual(L.ambient, [22, 22, 22]); assert.ok(Math.abs(L.sun!.c[0] - 230) < 1e-9 && Math.abs(L.sun!.d[2] - Math.sin(48 * Math.PI / 180)) < 1e-9 && L.sun!.d[1] > 0.6);
  assert.deepEqual(L.sky, [110, 110, 55]); assert.equal(L.q3!.sky.length, 17); assert.equal(L.q3!.bounces, 3); assert.equal(rulesOf(L.q3).bounces, 3);
  assert.equal(Math.round(stored(L, 22)), 39); assert.equal(Math.round(stored(L, 255)), 255);
  const open = new Builder().done(), up = lightAt(L, open, [0, 0, 0], [0, 0, 1], 2, true), want = 22 + 230 * L.sun!.d[2] + 110 * rings(3).reduce((a, d) => a + d[2], 0) / 17; assert.ok(Math.abs(up[0] - want) < 1e-6);
});
test('maps for EA\'s tools ignore those shader lines', () => {
  const kv = { ambientlight: '10 10 10', suncolor: '70 70 70', sundirection: '-50 225 0' }, a = readLights([world(kv)]), b = readLights([world(kv)], [{ sun: sky.sun, glow: sky.glow }]); assert.deepEqual(a, b); assert.equal(a.q3, undefined); assert.equal(stored(a, 40), 40); assert.equal(rulesOf(undefined), RULES); assert.equal(Math.round(a.sun!.c[0]), 70);
});
test('without a sun in the sky there is none', () => { const L = readLights([world(Q)]); assert.equal(L.sun, null); assert.equal(L.sky, null); assert.equal(L.q3!.sky.length, 0); });
