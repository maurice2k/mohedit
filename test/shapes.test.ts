import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeBrushes, SHAPES } from '../src/core/shapes.ts';
import { solidOf, planeOf, isValid } from '../src/core/geom.ts';
import type { V2 } from '../src/core/vec.ts';
import type { Face } from '../src/core/map.ts';
const rect: V2[] = [[0, 0], [128, 0], [128, 64], [0, 64]], L: V2[] = [[0, 0], [128, 0], [128, 64], [64, 64], [64, 128], [0, 128]];
const vol = (f: Face[]) => { const s = solidOf(f.map(planeOf)); assert.ok(isValid(s)); assert.equal(s.polys.length, f.length); return s.polys.reduce((t, p) => { for (let i = 1; i < p.v.length - 1; i++) { const [a, b, c] = [p.v[0], p.v[i], p.v[i + 1]]; t += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return t; }, 0); };
const all = 128 * 64 * 80, want: Record<string, number> = { box: all, free: (128 * 64 + 64 * 64) * 80, ramp: all / 2, round: all * Math.PI / 4, cone: all * Math.PI / 12, pyramid: all / 3, arch: all - Math.PI / 2 * 64 * 64 * 64 };
for (const [k, n] of SHAPES) test(`${n}: closed, convex and the right size`, () => {
  for (const z of [0, -40]) {
    const b = shapeBrushes(k, k === 'free' ? L : rect, z, 80, 'x', 24, 1), v = b.reduce((t, f) => t + vol(f), 0); assert.ok(Math.abs(v / want[k] - 1) < 0.035, `${v} instead of ${want[k]}`);
    const x = b.map(f => solidOf(f.map(planeOf)).box); assert.ok(Math.abs(Math.min(...x.map(q => q.min[2])) - z) < 0.01); assert.ok(Math.abs(Math.max(...x.map(q => q.max[2])) - z - 80) < 0.01); assert.ok(Math.min(...x.map(q => q.min[0])) > -1 && Math.max(...x.map(q => q.max[0])) < 129);
  }
});
test('a ramp rises to each side', () => { for (let d = 0; d < 4; d++) { const s = solidOf(shapeBrushes('ramp', rect, 0, 32, 'x', 12, d)[0].map(planeOf)), top = s.polys.flatMap(p => p.v).filter(p => p[2] > 31), k = d & 1; assert.ok(top.length && top.every(p => Math.abs(p[k] - (d < 2 ? [128, 64][k] : 0)) < 0.01)); } });
