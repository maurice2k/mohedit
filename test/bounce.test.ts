import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Builder, trace, hit, type Lights } from '../src/core/light.ts';
import { PatchMaker, survey, solve, gather, blend, type Grid } from '../src/core/bounce.ts';
import { sheetOf, type Sheet } from '../src/core/sheets.ts';
import { boxFaces, solidOf, planeOf } from '../src/core/geom.ts';
import type { V3 } from '../src/core/vec.ts';
/** A closed room of 512 x 512 x 256 with one lamp in the middle. */
function room(light: number, tint: V3, lamp: V3 = [1, 1, 1]) {
  const B = new Builder(), M = new PatchMaker(), all: { s: Sheet; g: Grid }[] = [], W = 256, T = 16; for (const [a, b] of [[[-W, -W, -T], [W, W, 0]], [[-W, -W, 256], [W, W, 272]], [[-W - T, -W, -T], [-W, W, 272]], [[W, -W, -T], [W + T, W, 272]], [[-W - T, -W - T, -T], [W + T, -W, 272]], [[-W - T, W, -T], [W + T, W + T, 272]]] as [V3, V3][]) { const s = solidOf(boxFaces(a, b, 'x').map(planeOf)), tag = M.solid(s.planes.length); B.solid(s.planes, s.box, undefined, tag); for (const p of s.polys) { const h = sheetOf(p.v, p.n); all.push({ s: h, g: M.sheet(h, tint, tag, p.face) }); } }
  const T0 = B.done(), P = M.done(), L: Lights = { lamps: [{ p: [0, 0, 128], c: lamp, k: light * 7500, linear: 0, range: 1, spot: null, reach: 1e5 }], ambient: [50, 50, 50], sun: null, sky: null }, half = P.n >> 1, seen = [survey(L, T0, P, 0, half, false), survey(L, T0, P, half, P.n - half, false)]; for (const s of seen) P.ok.set(s.ok, s.from); return { T0, P, all, ...solve(P, seen) };
}
const floor = (r: ReturnType<typeof room>, x: number, y: number) => { const f = r.all.find(a => a.s.n[2] > 0.9 && Math.abs(a.s.p[0][2]) < 0.1)!, o: number[] = []; blend(f.g, r.got, r.P.ok, (x - f.s.o[0]) / 16, (y - f.s.o[1]) / 16, o); return o; };
const plaster: V3 = [0.713, 0.631, 0.52];
test('bounced light on the floor, as MOHlight calculates it', () => { const r = room(800, plaster), near = floor(r, 0, 0), far = floor(r, -250, -250); assert.ok(Math.abs(near[1] - 15.5) < 2.5, String(near)); assert.ok(far[1] > 4 && far[1] < near[1], String(far)); assert.ok(near[0] > near[1] && near[1] > near[2]); });
test('twice the lamp, twice the bounce; the lamp colour stays; ambient light is not passed on', () => { const a = floor(room(200, plaster), 40, 40), b = floor(room(400, plaster), 40, 40), c = floor(room(200, plaster, [1, 0.5, 0]), 40, 40), dark = floor(room(1e-9, plaster), 0, 0); assert.ok(Math.abs(b[1] / a[1] - 2) < 0.02); assert.ok(Math.abs(c[1] / a[1] - 0.5) < 0.02 && c[2] === 0); assert.ok(dark.every(v => v < 0.01)); });
test('loose points get what a surface there would get, and rays find the right side', () => { const r = room(800, plaster), g = gather(r.T0, r.P, r.gives, [0, 0, 0.5], [0, 0, 1]), f = floor(r, 0, 0); assert.ok(Math.abs(g[1] - f[1]) < 1, `${g} ${f}`); assert.ok(trace(r.T0, 0, 0, 100, 0, 0, -1, 1000)); assert.ok(Math.abs(hit.t - 100) < 1e-6 && hit.tag >= 0); assert.ok(!trace(r.T0, 0, 0, 100, 0, 0, -1, 50)); });
