import { MAPS } from './game.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMap, latin1, isTool, type Brush, type Face } from '../src/core/map.ts';
import { newBuilding, wallEnd, trimPiece, trimWall, brushesOf } from '../src/core/building.ts';
import { solid, solidOf, planeOf, isValid, boxFaces, rayPlanes } from '../src/core/geom.ts';
import { planHole, cutHole, planTrim, isVolume, type Want } from '../src/core/walls.ts';
import { parseShaders } from '../src/core/shader.ts';
import { listDir } from '../server/paks.ts';
import type { V2, V3 } from '../src/core/vec.ts';
const vol = (f: Face[]) => solidOf(f.map(planeOf)).polys.reduce((t, p) => { for (let i = 1; i < p.v.length - 1; i++) { const [a, b, c] = [p.v[0], p.v[i], p.v[i + 1]]; t += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return t; }, 0);
const brush = (a: V3, b: V3, id: number, tex = 'x/wall'): Brush => ({ t: 'brush', id, ord: id, ent: 1, faces: boxFaces(a, b, tex) }), inIt = (p: V3, f: Face[]) => f.map(planeOf).every(q => q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] < q.d - 0.01);
const door: Want = { kind: 'door', w: 56, h: 104, sill: 0, frame: true, tex: 'x/frame' };

test('a reflection layer is not the picture', () => {
  const s = parseShaders('a\n{\n{\nmap textures/poster.tga\ntcGen environment\n}\n{\nmap textures/floor.tga\nrgbGen identity\n}\n{\nmap $lightmap\nblendFunc GL_DST_COLOR GL_ZERO\n}\n}\nb\n{\n{\nmap textures/only.tga\ntcGen environment\n}\n}\nc\n{\n{\nmap textures/leaf.tga\nalphaFunc GE128\n}\n}')
  assert.deepEqual(s.map(x => [x.img, x.blend, x.mask]), [['textures/floor', '', false], ['textures/only', '', false], ['textures/leaf', '', true]]);
});
test('glass that only shines a little says how much', () => {
  const s = parseShaders('a\n{\n{\nmap textures/glass.jpg\nblendFunc GL_ONE GL_ONE\nrgbGen constant 0.16 0.18 0.2\n}\n}\nb\n{\n{\nmap textures/glass.jpg\nblendFunc add\nrgbGen const ( 0.5 0.5 1 )\n}\n}\nc\n{\n{\nmap textures/glass.jpg\nblendFunc add\nrgbGen identity\n}\n}\nd\n{\n{\nmap textures/wall.jpg\nrgbGen constant 0.1 0.1 0.1\n}\n}');
  assert.deepEqual(s.map(x => x.tint), [[0.16, 0.18, 0.2], [0.5, 0.5, 1], undefined, undefined]);
});
test('inner walls snap to walls and never leave the building', () => {
  const b = newBuilding([[0, 0], [512, 0], [512, 256], [256, 256], [256, 512], [0, 512]], 128, 0);
  assert.deepEqual(wallEnd(b, 0, [16, 128], [900, 130], 18), [496, 128]); assert.deepEqual(wallEnd(b, 0, [16, 400], [480, 400], 18), [240, 400]); assert.deepEqual(wallEnd(b, 0, [16, 128], [482, 128], 18), [496, 128]); assert.deepEqual(wallEnd(b, 0, [16, 128], [200, 128], 18), [200, 128]);
  b.inner.push({ id: 9, s: 0, a: [128, 16], b: [128, 240] }); assert.deepEqual(wallEnd(b, 0, [16, 128], [140, 128], 18), [128, 128]); assert.equal(wallEnd(b, 0, [16, 128], [-300, 128], 18), null);
});
test('trimming an inner wall keeps its doors in place', () => {
  const b = newBuilding([[0, 0], [512, 0], [512, 512], [0, 512]], 128, 0); b.n = 10; b.inner.push({ id: 1, s: 0, a: [16, 256], b: [496, 256] }, { id: 2, s: 0, a: [160, 16], b: [160, 496] }, { id: 3, s: 0, a: [320, 16], b: [320, 496] }); b.open.push({ id: 4, k: 'i1', kind: 'door', u: 400, w: 56, h: 104, sill: 0 });
  const r = trimPiece(b, 1, 220)!; assert.deepEqual(r, [144, 304]); trimWall(b, 1, ...r); assert.deepEqual(b.inner.filter(w => w.a[1] === 256).map(w => [w.a[0], w.b[0]]), [[16, 160], [320, 496]]); assert.deepEqual([b.open[0].k, b.open[0].u], ['i10', 96]);
  b.inner.push({ id: 20, s: 0, a: [100, 100], b: [160, 100] }); assert.equal(trimPiece(b, 20, 30), null); assert.ok(brushesOf(b).every(g => isValid(solidOf(g.faces.map(planeOf)))));
});
test('a door goes through plaster, brick and skirting, keeps the volume right and leaves a side wall alone', () => {
  const all = [brush([0, 0, 0], [256, 16, 160], 1), brush([256, 0, 0], [512, 16, 160], 2), brush([0, 16, 0], [512, 20, 160], 3), brush([0, -2, 0], [512, 0, 8], 4), brush([0, 20, -16], [512, 400, 0], 5), brush([0, -400, -16], [512, 0, 0], 6)], r = planHole([256, 0, 60], [0, -1, 0], all[0], all, door, 16, p => p[2] > 0 ? 0 : null);
  assert.equal(r.why, ''); assert.deepEqual(r.cut.map(b => b.id), [1, 2, 3, 4]); assert.equal(r.depth, 20); const c = cutHole(r, door, () => 0), was = r.cut.reduce((t, b) => t + vol(b.faces), 0), now = c.left.reduce((t, l) => t + l.parts.reduce((s, f) => s + vol(f), 0), 0); assert.equal(Math.round(was - now), 56 * 104 * 20 + 56 * 8 * 2);
  assert.equal(c.add.length, 3); assert.ok(c.left.every(l => l.parts.every(f => !inIt([r.u, 8, 50], f)))); all.push(brush([250, 20, 0], [262, 300, 160], 7)); assert.equal(planHole([256, 0, 60], [0, -1, 0], all[0], all, door, 16, () => 0).why, 'Something is in the way');
  const thick = brush([0, 0, 0], [256, 256, 160], 8); assert.match(planHole([128, 0, 60], [0, -1, 0], thick, [thick], door, 16, () => 0).why, /Too thick/); const low = brush([0, 0, 0], [256, 16, 64], 9); assert.match(planHole([128, 0, 60], [0, -1, 0], low, [low], door, 16, () => 0).why, /too small/);
});
test('a door gets a doorstep when nothing lies under the wall', () => { const w = brush([0, 0, 0], [256, 16, 160], 1), r = planHole([128, 0, 60], [0, -1, 0], w, [w], door, 16, () => 0); assert.equal(cutHole(r, door, () => null).add.length, 4); assert.equal(cutHole(r, door, p => p[2] - 4).add.length, 3); });
test('trimming a brush removes only the overhang', () => {
  const a = brush([-100, 0, 0], [400, 8, 128], 1), house = [brush([0, -200, 0], [16, 200, 128], 2), brush([300, -200, 0], [316, 200, 128], 3)].map(b => solid(b)), r = planTrim(a, [-60, 0, 60], house); assert.equal(r.why, ''); assert.equal(r.keep.length, 1); assert.equal(Math.round(vol(r.keep[0])), 384 * 8 * 128);
  assert.deepEqual(planTrim(a, [150, 0, 60], house).keep.map(f => Math.round(vol(f) / 1024)), [100, 84]); assert.match(planTrim(a, [150, 0, 60], []).why, /Nothing/);
});
const inBox = (p: V3, b: { min: V3; max: V3 }) => p.every((v, i) => v > b.min[i] && v < b.max[i]);

for (const m of listDir(MAPS, /mohdm[1-7]\.map$/)) test(`${m.path}: doors in EA's walls are clean`, () => {
  const all = parseMap(latin1(readFileSync(join(MAPS, m.path)))).objs.filter((o): o is Brush => o.t === 'brush' && isValid(solid(o))), why: Record<string, number> = {}; let ok = 0, tried = 0, layers = 0;
  const floorAt = (p: V3) => { let z: number | null = null; for (const o of all) { if (isVolume(o)) continue; const x = solid(o); if (p[0] < x.box.min[0] || p[0] > x.box.max[0] || p[1] < x.box.min[1] || p[1] > x.box.max[1] || x.box.min[2] > p[2]) continue; const h = rayPlanes(p, [0, 0, -1], x.planes); if (h && !isTool(o.faces[h.face].tex) && (z === null || p[2] - h.t > z)) z = p[2] - h.t; } return z; };
  for (const b of all) { if (isVolume(b)) continue; const s = solid(b); for (const p of s.polys) { if (Math.abs(p.n[2]) > 0.05 || isTool(b.faces[p.face].tex) || /^(common\/caulk|sky\/)/.test(b.faces[p.face].tex)) continue; const z = p.v.map(v => v[2]), h = Math.max(...z) - Math.min(...z), c = p.v.reduce<V3>((t, v) => [t[0] + v[0] / p.v.length, t[1] + v[1] / p.v.length, t[2] + v[2] / p.v.length], [0, 0, 0]), w = Math.max(...p.v.map(v => Math.hypot(v[0] - c[0], v[1] - c[1]))) * 2; if (h < 112 || w < 96) continue; const seen: V3 = [c[0] + p.n[0] * 10, c[1] + p.n[1] * 10, c[2]]; if (all.some(o => !isVolume(o) && inBox(seen, solid(o).box) && inIt(seen, o.faces))) continue; tried++; const r = planHole(c, p.n, b, all, door, 16, floorAt), k = r.why.replace(/\d+/g, 'N'); why[k] = (why[k] || 0) + 1; if (process.env.SHOW && /Another|Something|small/.test(k) && why[k] < 4) console.log(k, b.id, c.map(Math.round).join(' '), p.n.map(v => +v.toFixed(2)).join(' '), 'own', s.box.min.join(' '), '|', s.box.max.join(' ')); if (r.why) continue; ok++; layers += r.cut.length; const x = cutHole(r, door, () => null); for (const l of x.left) { for (const q of l.parts) { assert.ok(isValid(solidOf(q.map(planeOf)))); const mid = r.at(r.u, r.u, r.depth / 2, r.depth / 2)[0] as V2; assert.ok(!inIt([...mid, r.z + r.h / 2], q)); } assert.ok(l.parts.reduce((t, q) => t + vol(q), 0) < vol(l.from.faces)); } } }
  console.log(m.path, { tried, ok, layers: +(layers / ok).toFixed(1) }, JSON.stringify(why)); assert.ok(ok > 5);
});
