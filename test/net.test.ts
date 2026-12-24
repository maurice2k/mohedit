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
