import { MAPS, needsMaps } from './game.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMap, writeMap, latin1, toLatin1, touched, type Obj } from '../src/core/map.ts';
import { brushesOf, newBuilding, stairRun } from '../src/core/building.ts';
import { solid, isValid, planeOf, texel, fitTexture, cutBrush, subtract, boxFaces, solidOf } from '../src/core/geom.ts';
import { listDir } from '../server/paks.ts';
const dir = MAPS, maps = listDir(dir, /\.map$/);
const strip = (o: Obj) => JSON.stringify(o, (k, v) => ['raw', 'kvRaw', 'head', 'tail', 'id', 'ord', 'ent'].includes(k) ? undefined : v);
if (!needsMaps.skip) assert.equal(maps.length, 11);
for (const m of maps) test(`${m.path}: untouched save is byte-identical, full rewrite means the same`, () => {
  const bytes = readFileSync(join(dir, m.path)), a = parseMap(latin1(bytes)); assert.ok(Buffer.from(toLatin1(writeMap(a, brushesOf))).equals(bytes));
  const b = parseMap(writeMap({ ...a, objs: a.objs.map(touched) }, brushesOf)); assert.equal(b.objs.length, a.objs.length);
  a.objs.forEach((o, i) => { if (strip(o) !== strip(b.objs[i])) assert.equal(strip(b.objs[i]), strip(o)); }); assert.ok(!a.objs.some(o => o.t === 'unknown'));
});
test('fitTexture gives back every texture alignment in EA\'s maps', needsMaps, () => {
  let n = 0, bad = 0, invalid = 0, brushes = 0; for (const m of maps) for (const o of parseMap(latin1(readFileSync(join(dir, m.path)))).objs) if (o.t === 'brush') { const s = solid(o); brushes++; if (!isValid(s)) { invalid++; continue; } for (const p of s.polys) { const f = o.faces[p.face], at = texel(f, p.n), t = [p.v[0], p.v[1], p.v[p.v.length - 1]], r = fitTexture(p.n, t, t.map(at)); if (!r) continue; n++; const bt = texel({ ...f, ...r }, p.n); if (p.v.some(v => Math.hypot(at(v)[0] - bt(v)[0], at(v)[1] - bt(v)[1]) > 1.5)) bad++; } }
  console.log(`${brushes} brushes, ${invalid} degenerate; ${n} faces, ${bad} off by more than 1.5 texels`); assert.ok(bad / n < 0.002); assert.ok(invalid / brushes < 0.005);
});
test('cut and subtract keep the volume', () => {
  const vol = (f: ReturnType<typeof boxFaces>) => { const s = solidOf(f.map(planeOf)); return s.polys.reduce((t, p) => { for (let i = 1; i < p.v.length - 1; i++) { const [a, b, c] = [p.v[0], p.v[i], p.v[i + 1]]; t += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return t; }, 0); };
  const a = boxFaces([0, 0, 0], [64, 64, 64], 'x'), b = boxFaces([16, 16, -8], [32, 32, 80], 'x'), r = subtract(a, b)!; assert.equal(Math.round(vol(a)), 262144); assert.equal(Math.round(r.reduce((s, f) => s + vol(f), 0)), 262144 - 16 * 16 * 64); assert.equal(subtract(a, boxFaces([100, 0, 0], [120, 9, 9], 'x')), null);
  const c = Math.SQRT1_2, k = cutBrush(a, { n: [c, c, 0], d: 64 * c }, 'x')!; assert.equal(Math.round(vol(k)), 131072);
});
test('a building survives save and load, and falls back to brushes when edited elsewhere', () => {
  const d = newBuilding([[0, 0], [512, 0], [512, 256], [256, 256], [256, 512], [0, 512]], 128, 0); d.st = 2; d.open.push({ id: 1, k: 'e0:0', kind: 'window', u: 128, w: 64, h: 64, sill: 40 }); d.inner.push({ id: 2, s: 0, a: [16, 256], b: [240, 256] }); d.stairs.push({ id: 3, s: 0, at: [32, 32], dir: 0, w: 48 });
  assert.ok(stairRun(d) > 0); const g = brushesOf(d); assert.ok(g.length > 20); for (const b of g) { const s = solidOf(b.faces.map(planeOf)); assert.ok(isValid(s)); assert.equal(s.polys.length, b.faces.length); }
  const w = parseMap('{\n"classname" "worldspawn"\n}\n'); w.objs.push({ t: 'smart', id: 9, ord: 9, ent: 1, data: d }); const s = writeMap(w, brushesOf), r = parseMap(s), o = r.objs[1]; assert.equal(r.objs.length, 2); assert.ok(o.t === 'smart'); assert.deepEqual(o.data, JSON.parse(JSON.stringify(d))); assert.equal(writeMap(r, brushesOf), s);
  const e = parseMap(s.replace(') general_structure/plasterwall2sml', ') general_structure/plaster_wall2a')); assert.equal(e.objs.length, 1 + g.length); assert.ok(e.objs.slice(1).every(o => o.t === 'brush'));
});
