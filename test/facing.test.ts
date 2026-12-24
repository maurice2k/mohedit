import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anglesOf, matrixToAngles, withFacing, backOf, backTo, backIn, facingOf, times } from '../src/core/facing.ts';
import { anglesToMatrix, apply, type V3 } from '../src/core/vec.ts';
import { get, type Entity } from '../src/core/map.ts';
const ent = (...kv: [string, string][]): Entity => ({ t: 'ent', id: 1, ord: 0, kv }), near = (a: number[], b: number[], m = '') => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-3), `${m} ${a} / ${b}`);
test('angle and angles read as EA\'s compiler does', () => { assert.deepEqual(anglesOf(ent(['angle', '-2'])), [90, 0, 0]); assert.deepEqual(anglesOf(ent(['angles', '2 0 0'], ['angle', '315'])), [2, 315, 0]); assert.deepEqual(anglesOf(ent(['angles', '2 40 7'])), [2, 40, 7]); assert.deepEqual(anglesOf(ent()), [0, 0, 0]); });
test('directions survive being written and read', () => { for (const p of [-90, -40, 0, 30, 90]) for (const y of [0, 45, 90, 200, 270]) for (const r of [0, 90, 180, -30]) { const m = anglesToMatrix([p, y, r]), e = withFacing(ent(['angle', '-2']), m), n = facingOf(e); m.forEach((row, i) => near(row, n[i], [p, y, r].join())); near(matrixToAngles(m).slice(0, 1), [p]); } });
test('plain directions stay a single angle', () => { assert.deepEqual(withFacing(ent(['angles', '1 2 3']), anglesToMatrix([0, 90, 0])).kv, [['angle', '90']]); assert.equal(get(withFacing(ent(), anglesToMatrix([90, 0, 0])), 'angle'), '-2'); assert.equal(get(withFacing(ent(), anglesToMatrix([-90, 0, 0])), 'angle'), '-1'); });
test('backs lie on the surface and tops point up', () => {
  for (const b of [[-1, 0, 0], [0, -1, 0]] as V3[]) for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0.6, 0.8, 0], [0, 0, 1], [0, 0, -1]] as V3[]) { const m = backTo(b, n), e = withFacing(ent(), m); near(backIn(e, b), n.map(v => -v), 'back'); if (!n[2]) near(apply(m, [0, 0, 1]), [0, 0, 1], 'top'); const d = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]); assert.ok(Math.abs(d - 1) < 1e-6, 'not mirrored'); }
  assert.equal(get(withFacing(ent(), backTo([-1, 0, 0], [0, 0, -1])), 'angle'), '-2'); assert.equal(get(withFacing(ent(), backTo([-1, 0, 0], [0, 1, 0])), 'angle'), '90');
});
test('four turns make a full circle', () => { const q = anglesToMatrix([0, 90, 0]); let m = anglesToMatrix([90, 0, 0]); for (let i = 0; i < 4; i++) m = times(q, m); near(m.flat(), anglesToMatrix([90, 0, 0]).flat()); });
test('lamps have backs, tables do not', () => { assert.deepEqual(backOf('static/lightbulb_caged.tik', [-9, -7, 1], [12, 8, 16]), [-1, 0, 0]); assert.equal(backOf('lights/tablelamp.tik', [-12, -14, 0], [12, 14, 42]), null); assert.equal(backOf('static/crate.tik', [0, -16, 0], [32, 16, 32]), null); assert.deepEqual(backOf('x/thing.tik', [0, -5, -5], [4, 5, 5]), [-1, 0, 0]); });
