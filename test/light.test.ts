import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLights, strength, lightAt, toByte, Builder, DOME } from '../src/core/light.ts';
import { boxFaces, solidOf, planeOf } from '../src/core/geom.ts';
import { sheetOf, lightSheet, lightPoints } from '../src/core/sheets.ts';
import { TABLE as DOME_ALL } from '../src/core/dome.ts';
import { castBrush, castGround, groundAt } from '../src/core/cast.ts';
import { fromSky, passes, buried } from '../src/core/light.ts';
import type { Terrain } from '../src/core/map.ts';
import type { Entity } from '../src/core/map.ts';
import type { V3 } from '../src/core/vec.ts';
const ent = (kv: Record<string, string>): Entity => ({ t: 'ent', id: 1, ord: 1, kv: Object.entries(kv) }), none = new Builder().done(), up: V3 = [0, 0, 1];
/** Floor values along a line, as EA's MOHlight 1.48 compiled them. */
const EA: [string, Record<string, string>, number[]][] = [
  ['plain', { light: '300', origin: '0 0 128' }, [127, 127, 99, 70, 48, 33, 23, 16, 12, 9, 7, 5, 4, 3, 2, 2, 1]],
  ['range 0.45', { light: '300', origin: '0 0 128', overbright_range: '0.45' }, [92, 86, 71, 55, 41, 30, 23, 17, 13, 10, 8, 6, 5, 4, 3, 3, 2]],
  ['range 2', { light: '300', origin: '0 0 128', overbright_range: '2' }, [127, 127, 127, 127, 127, 69, 26, 12, 6, 4, 2, 1, 1, 0, 0, 0, 0]],
  ['linear', { light: '300', origin: '0 0 128', spawnflags: '1', falloff: '2' }, [127, 127, 127, 127, 107, 72, 40, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['spot by radius', { light: '300', origin: '0 0 400', angles: '90 0 0', radius: '60' }, [14, 13, 13, 12, 12, 11, 10, 9, 8, 7, 6, 5, 5, 4, 3, 0, 0]],
  ['spot by angle', { light: '300', origin: '0 0 400', angles: '90 0 0', spot_angle: '30' }, [14, 13, 13, 12, 12, 11, 10, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]]];
for (const [n, kv, want] of EA) test(`lamp: ${n}, as MOHlight calculates it`, () => { const L = readLights([ent({ classname: 'light', ...kv })]), got = want.map((_, i) => toByte(lightAt(L, none, [i * 32, 0, 1], up, 0, false))[0]); got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 1, `${i * 32}: ${v} instead of ${want[i]}`)); });
test('ambient counts only together with _color, as in EA\'s tool', () => { const amb = (o: Record<string, string>) => readLights([ent({ classname: 'worldspawn', ...o })]).ambient, both = amb({ ambient: '35', ambientlight: '6 5 4', _color: '1 0.9 0.8' });
  assert.ok([35, 31.5, 28].every((v, i) => Math.abs(both[i] - v) < 1e-6)); assert.deepEqual(amb({ ambient: '35', ambientlight: '6 5 4' }), [6, 5, 4]); assert.deepEqual(amb({ ambient: '35' }), [0, 0, 0]); assert.deepEqual(amb({ ambientlight: '6 5 4', _color: '1 0.9 0.8' }), [6, 5, 4]); });
test('sun, sky, ambient and colour', () => {
  const L = readLights([ent({ classname: 'worldspawn', suncolor: '100 95 80', sundirection: '-50 215 0', ambientlight: '20 19 18' })]); assert.deepEqual(toByte(lightAt({ ...L, ambient: [0, 0, 0] }, none, [0, 0, 1], up, 0, false)), [76, 72, 61]); /* Without soft light from the sky the sun is stronger. */ const S = readLights([ent({ classname: 'worldspawn', suncolor: '100 95 80', sundirection: '-50 215 0', sundiffuse: '0.0' })]); assert.equal(S.sky, null); assert.deepEqual(toByte(lightAt(S, none, [0, 0, 1], up, 0, false)), [99, 94, 79]); assert.deepEqual([DOME.filter(d => d.q === 0).length, DOME.filter(d => d.q < 2).length], [DOME_ALL.filter((d, i) => d[2] >= -0.3 && i % 4 === 0).length, DOME_ALL.filter((d, i) => d[2] >= -0.3 && i % 2 === 0).length]); assert.equal(strength(300 * 7500, 1, 100), 225);
  const B = new Builder(), s = solidOf(boxFaces([-50, -50, 100], [50, 50, 110], 'x').map(planeOf)); B.solid(s.planes, s.box); const R = readLights([ent({ classname: 'light', light: '300', origin: '0 0 200', _color: '10 5 0' })]); assert.deepEqual(toByte(lightAt(R, B.done(), [0, 0, 1], up, 0, false)), [0, 0, 0]); const c = toByte(lightAt(R, none, [0, 0, 1], up, 0, false)); assert.ok(c[0] === 56 && c[1] === 28 && c[2] === 0);
  const f = sheetOf([[0, 0, 0], [100, 0, 0], [100, 64, 0], [0, 64, 0]], up); assert.deepEqual([f.w, f.h], [8, 5]); assert.equal(lightSheet(R, none, f, 0, false, 1)!.length, 8 * 5 * 4); assert.equal(lightPoints(R, none, Float32Array.from([0, 0, 0]), Float32Array.from(up), true, 0, false)[0], 112.5 * 16);
});

const parms: Record<string, string[]> = { 'common/caulk': ['nodraw'], 'sky/a': ['sky'], glass: ['trans'], grate: ['fence', 'alphashadow'] }, stuff = { parms: (t: string) => parms[t] || [], veil: () => 0 };
/** One box, from below it is looked at straight up. */
const cast = (tex: string, detail: boolean, more?: (B: Builder) => void) => { const B = new Builder(), f = boxFaces([-50, -50, 100], [50, 50, 110], tex); B.veils.push({ w: 1, h: 1, a: Uint8Array.of(155) }); castBrush(B, solidOf(f.map(planeOf)), f, detail, stuff, (_, __, v) => v.map(() => [0, 0])); more?.(B); return B.done(); };
test('what stops light: rooms are solid, details only where they are drawn', () => {
  const up1 = (T: ReturnType<typeof cast>, bare = false) => passes(T, 3, 4, 0, 0, 0, 1, 500, 500, bare); assert.equal(up1(cast('common/caulk', false)), 0); assert.equal(up1(cast('common/caulk', true)), 1); assert.equal(up1(cast('brick', true)), 0); assert.equal(up1(cast('glass', false)), 1);
  /* A grate dims light twice, once for each side; for the sky it is not there. */ assert.ok(Math.abs(up1(cast('grate', false)) - (100 / 255) ** 2) < 1e-6); assert.equal(up1(cast('grate', false), true), 1);
  /* A face within 1 unit of an end does not count, exactly 1 unit does. */ const T = cast('brick', true); assert.equal(passes(T, 0, 0, 0, 0, 0, 1, 99.5), 1); assert.equal(passes(T, 0, 0, 0, 0, 0, 1, 100.5), 1); assert.equal(passes(T, 0, 0, 0, 0, 0, 1, 101), 0);
  assert.ok(buried(cast('brick', false), [0, 0, 100]) && !buried(T, [0, 0, 100.05]) && buried(T, [0, 0, 100.2])); });
test('sun and sky need a face of the sky in view', () => { const sky = (T: ReturnType<typeof cast>) => fromSky(T, [0, 0, 0], up, false), roof = (B: Builder) => { const f = boxFaces([-90, -90, 200], [90, 90, 216], 'sky/a'); castBrush(B, solidOf(f.map(planeOf)), f, false, stuff, () => []); }; assert.equal(sky(cast('glass', false, roof)), 1); assert.equal(sky(cast('brick', false, roof)), 0); assert.equal(fromSky(cast('glass', false, roof), [0, 0, 0], [1, 0, 0], false), 0); /* A map without any sky counts as open. */ assert.equal(sky(cast('glass', false)), 1); });
test('light points beyond an edge stay unless something stands in between', () => { const s = sheetOf([[0, 0, 0], [100, 0, 0], [100, 64, 0], [0, 64, 0]], up), L = readLights([ent({ classname: 'light', light: '300', origin: '180 32 100' })]), wall = new Builder(), w = solidOf(boxFaces([100, -50, 0], [120, 200, 50], 'x').map(planeOf)); wall.wall(w.planes, w.box); const at = 2 * s.w + 7, a = lightSheet(L, none, s, 0, false, 1)!, b = lightSheet(L, wall.done(), s, 0, false, 1)!; /* x = 112: in the open its own light, under the wall that of 99.5, where the wall hides the lamp */ assert.equal(a[at * 4 + 3], 255); assert.ok(a[at * 4] > a[at * 4 - 4]); assert.equal(b[at * 4 + 3], 255); assert.equal(b[at * 4], 0); });
test('terrain lets light out from below and stops it from above', () => { const heights = Array.from({ length: 81 }, (_, i) => i ? 0 : -20), t = { t: 'terrain', id: 1, ord: 1, ent: 1, w: 9, h: 9, flags: 0, origin: [0, 0, 50], cells: [{ flags: [0, 0], tex: 'grass', ext: '' }], heights, marks: [] } as unknown as Terrain, B = new Builder(); castGround(B, t, stuff); const T = B.done(); assert.equal(passes(T, 100, 100, 90, 0, 0, -1, 80), 0); assert.equal(passes(T, 100, 100, 10, 0, 0, 1, 80), 1); assert.equal(passes(T, 100, 100, 49, 1, 0, 0, 60), 0); assert.deepEqual(groundAt(t)(1.5, 2), { p: [96, 128, 50], n: [0, 0, 1] }); });
