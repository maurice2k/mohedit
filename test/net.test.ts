import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Builder } from '../src/core/light.ts';
import { NetMaker, cutUp, link, settle, spread, onModel, NET } from '../src/core/net.ts';
import { sheetOf, FINE, type Sheet } from '../src/core/sheets.ts';
import { boxFaces, solidOf, planeOf } from '../src/core/geom.ts';
import type { V3 } from '../src/core/vec.ts';
const square = (n: number): V3[] => [[0, 0, 0], [n, 0, 0], [n, n, 0], [0, n, 0]], size = (v: V3[]) => Math.max(...v.map(p => p[0])) - Math.min(...v.map(p => p[0]));
test('faces are cut finely at the border and coarsely inside', () => { assert.equal(cutUp(square(64)).length, 1); assert.equal(cutUp(square(80)).length, 4); assert.equal(cutUp(square(256)).length, 16); const l = cutUp(square(768)).map(size); assert.ok(l.includes(96) && l.includes(48)); });
/** A closed room of 512 x 512 x 256. Each side carries the red light that `lit` says, on top of ambient light. */
function room(lit: (n: V3) => number) {
  const B = new Builder(), M = new NetMaker([5, 5, 5], 1), all: Sheet[] = [], W = 256, T = 16; for (const [a, b] of [[[-W, -W, -T], [W, W, 0]], [[-W, -W, 256], [W, W, 272]], [[-W - T, -W, -T], [-W, W, 272]], [[W, -W, -T], [W + T, W, 272]], [[-W - T, -W - T, -T], [W + T, -W, 272]], [[-W - T, W, -T], [W + T, W + T, 272]]] as [V3, V3][]) { const s = solidOf(boxFaces(a, b, 'x').map(planeOf)); B.wall(s.planes, s.box); }
  for (const p of solidOf(boxFaces([-W, -W, 0], [W, W, 256], 'x').map(planeOf)).polys) { const n = p.n.map(v => -v) as V3, h = sheetOf([...p.v].reverse(), n), raw = new Uint16Array(h.w * h.h * 4); for (let i = 0; i < raw.length; i += 4) raw.set([(lit(n) + 5) * FINE, 5 * FINE, 5 * FINE, 255], i); all.push(h); M.sheet(h, raw, [1, 1, 1]); }
  const T0 = B.done(), groups = M.groups(), N = M.done(); return { T0, N, groups, all, r: settle(N, [link(T0, N, 0, 70), link(T0, N, 70, N.n - 70)]) };
}
const floor = room(n => n[2] > 0.9 ? 100 : 0);
test('no patch gives more than it has, and it does not matter how the work is divided', () => { const { T0, N, r } = floor, L = link(T0, N, 0, N.n), out = new Float64Array(N.n); for (let k = 0; k < N.n; k++) for (let i = L.start[k]; i < L.start[k + 1]; i++) out[L.to[i]] += L.w[i] * N.area[k] / L.share[L.to[i]]; assert.ok(L.to.length > N.n); out.forEach((v, j) => assert.ok(v <= N.area[j] * 1.0001, `${j}: ${v} of ${N.area[j]}`)); assert.deepEqual(settle(N, [L]).got, r.got); });
test('light goes round a closed room and reaches models', () => { const { T0, N, groups, all, r } = floor, [f, c] = groups[all.findIndex(s => s.n[2] < -0.9)], o = new Float32Array(3); spread(N, r.got, f, c, 10, 10, 255, o, 0); assert.ok(o[0] > 5 && o[0] < 100 * NET.scale && o[1] === 0, String(o)); const m = onModel(T0, N, r.gives, [0, 0, 128], [0, 0, -1]); assert.ok(m[0] > 5 && m[0] < 100, String(m)); assert.equal(onModel(T0, N, r.gives, [0, 0, 260], [0, 0, -1])[0], 0); });
test('bounced light carries on across blocks of different height, but not under a wall', () => {
  /* Two pieces of one wall that share a part of an edge, a third that only meets them at a corner, and one that faces the other way. */
  const n: V3 = [0, -1, 0], side = (x0: number, x1: number, z0: number, z1: number, y = 0, m = n) => sheetOf([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], m), list = [side(0, 64, 0, 128), side(64, 128, 0, 200), side(128, 192, 200, 264), side(-64, 0, 0, 128, 0, [0, 1, 0]), side(-64, 0, 16, 90, 5)], lit = (s: Sheet) => { const r = new Uint16Array(s.w * s.h * 4); for (let i = 0; i < r.length; i += 4) r.set([50 * FINE, 50 * FINE, 50 * FINE, 255], i); return r; };
  const count = (open?: (p: V3) => boolean) => { const M = new NetMaker([0, 0, 0], 2); list.forEach(s => M.sheet(s, lit(s), [1, 1, 1])); return M.groups(open).map(g => g[1]); }, own = count(), both = count(() => true);
  assert.equal(both[0], own[0] + own[1]); assert.equal(both[1], own[0] + own[1]); assert.deepEqual(both.slice(2), own.slice(2)); assert.deepEqual(count(p => Math.abs(p[0] - 64) > 4), own); assert.equal(count(p => Math.abs(p[0] - 64) > 4 || p[2] > 100)[0], both[0]);
});
test('the slivers of a wall share their patches, and no light is lost', () => {
  /* A wall of 64 x 128 units: once as a single face, once as 16 strips of 4 units. */
  const n: V3 = [0, -1, 0], strip = (a: number, b: number) => sheetOf([[a, 0, 0], [b, 0, 0], [b, 0, 128], [a, 0, 128]], n), lit = (s: Sheet) => { const r = new Uint16Array(s.w * s.h * 4); for (let i = 0; i < r.length; i += 4) r.set([50 * FINE, 50 * FINE, 50 * FINE, 255], i); return r; };
  const build = (l: Sheet[], open?: (p: V3) => boolean) => { const M = new NetMaker([0, 0, 0], 2); l.forEach(s => M.sheet(s, lit(s), [1, 1, 1])); const g = M.groups(open); return { g, N: M.done() }; }, sum = (a: Float32Array) => a.reduce((x, y) => x + y, 0), one = build([strip(0, 64)], () => true), strips = Array.from({ length: 16 }, (_, i) => strip(i * 4, i * 4 + 4)), loose = build(strips), many = build(strips, () => true);
  assert.ok(loose.N.n >= 32); assert.equal(many.N.n, one.N.n); assert.ok(Math.abs(sum(many.N.area) - 64 * 128) < 1); assert.deepEqual([...many.N.first].map(Math.round), [...one.N.first].map(Math.round)); for (const [from, count] of many.g) assert.deepEqual([...many.N.lists.slice(from, from + count)].sort(), [...many.N.lists.slice(many.g[0][0], many.g[0][0] + many.g[0][1])].sort());
});
