import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches, solidOf, planeOf, boxFaces } from '../src/core/geom.ts';
import type { V3 } from '../src/core/vec.ts';
const box = (a: V3, b: V3) => solidOf(boxFaces(a, b, 'x').map(planeOf)), span = (v: V3[]) => [0, 1, 2].map(k => Math.round(Math.max(...v.map(p => p[k])) - Math.min(...v.map(p => p[k])))).join('x');
const pillar = box([0, 0, 0], [16, 16, 128]);
test('touching sides show their shared part', () => { assert.deepEqual(matches(box([16, 4, 32], [80, 40, 64]), pillar).map(span), ['0x12x32']); });
test('flush sides show both', () => { const m = matches(box([16, 0, 0], [80, 40, 32]), pillar).map(span); assert.ok(m.includes('0x16x32')); assert.ok(m.includes('64x0x32') && m.includes('16x0x128')); assert.ok(m.includes('64x40x0') && m.includes('16x16x0')); assert.equal(m.length, 5); });
test('near misses and mere edges do not count', () => { for (const x of [17, 16.5]) assert.equal(matches(box([x, 0, 0], [80, 16, 128]), pillar).length, 0); assert.equal(matches(box([16, 16, 0], [80, 40, 32]), pillar).filter(v => span(v).startsWith('0x')).length, 0); assert.equal(matches(box([40, 0, 0], [80, 16, 128]), pillar).length, 0); });
