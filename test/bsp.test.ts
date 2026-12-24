import { fileURLToPath } from 'node:url';
import { GAME, MAPS, needsGame, needsMaps } from './game.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { Game, readEntry } from '../server/paks.ts';
import { Assets } from '../server/assets.ts';
import { readBsp } from '../src/core/bsp.ts';
import { parseMap, latin1, type Brush, type Terrain } from '../src/core/map.ts';
import { parseTik } from '../src/core/model.ts';
import { solid, isValid, texel } from '../src/core/geom.ts';
const built = fileURLToPath(new URL('../work/game/main/maps/', import.meta.url)), game = needsGame.skip ? { paks: [] } as unknown as Game : new Game(GAME), as = new Assets(game), opts = (pak = '') => ({ size: (n: string) => { const t = as.tex(n, pak); return [t.w, t.h] as [number, number]; }, props: (m: string) => as.props(m, pak), className: (m: string) => as.model(m) ? undefined : undefined });
test('a map compiled by EA\'s compiler comes back as its source', { skip: !existsSync(built + 'mohdm1.bsp') }, () => {
  const src = parseMap(latin1(readFileSync(built + 'mohdm1.map'))), r = readBsp(readFileSync(built + 'mohdm1.bsp'), opts()), B = (l: typeof src.objs) => l.filter(o => o.t === 'brush') as Brush[], key = (b: Brush) => { const x = solid(b).box; return [...x.min, ...x.max].map(Math.round).join(); };
  const by = new Map<string, Brush[]>(); for (const b of B(r.map.objs)) { const k = key(b); by.set(k, [...(by.get(k) || []), b]); } let hit = 0, miss = 0, uv = 0, uvn = 0; const lost = new Map<string, number>(), off = new Map<string, number>();
  for (const b of B(src.objs)) { if (!isValid(solid(b))) continue; const c = by.get(key(b)); if (!c) { miss++; const t = b.faces[0].tex; lost.set(t, (lost.get(t) || 0) + 1); continue; } hit++;
    for (const p of solid(b).polys) { const f = b.faces[p.face], T = as.tex(f.tex); if (/^common|^sky/i.test(f.tex)) continue; for (const x of c) { const q = solid(x).polys.find(q => q.n.every((v, i) => Math.abs(v - p.n[i]) < 0.01)); if (!q || x.faces[q.face].tex.toLowerCase() !== f.tex.toLowerCase()) continue; const a = texel(f, p.n)(p.v[0]), e = texel(x.faces[q.face], q.n)(p.v[0]), m = (v: number, w: number) => Math.abs(v - Math.round(v / w) * w); const ok = m(a[0] - e[0], T.w) < 1 && m(a[1] - e[1], T.h) < 1; if (x.faces[q.face].shift.every(v => v === 0) && !ok) { off.set('no surface', (off.get('no surface') || 0) + 1); break; } uvn++; if (ok) uv++; else off.set(f.tex, (off.get(f.tex) || 0) + 1); break; } } }
  console.log(r.stats, { hit, miss, uv, uvn }, [...lost].sort((a, b) => b[1] - a[1]).slice(0, 8), [...off].sort((a, b) => b[1] - a[1]).slice(0, 8)); assert.ok(miss / (hit + miss) < 0.1); assert.ok(uv / uvn > 0.95);
});
const part = Number(process.env.PART ?? -1), all = game.paks.flatMap(p => [...p.files].filter(([k]) => k.endsWith('.bsp')).map(([k, e]) => ({ p, k, e })));
test(`compiled maps in the paks open (${all.length})`, needsGame, () => {
  let ok = 0; const bad: string[] = []; all.forEach(({ p, k, e }, i) => { if (part >= 0 && i % 4 !== part) return; try { const r = readBsp(readEntry(e), opts(p.stock ? '' : p.name)); ok++; if (r.stats.faces > 500 && r.stats.brushes === 0) bad.push(`${p.name} ${k}: empty`); } catch (x) { bad.push(`${p.name} ${k}: ${(x as Error).message}`); } }); console.log(ok, 'opened', bad); assert.ok(ok > 0); assert.ok(bad.length <= 2, bad.join('\n'));
});
test('static models fit the bounds their animation states', { skip: part > 0 || needsGame.skip }, () => {
  let n = 0, ok = 0; const off: string[] = []; for (const p of game.paks) if (p.stock) for (const [k, e] of p.files) if (/^models\/(static|furniture|natural|lights)\/.*\.tik$/.test(k)) { const t = parseTik(readEntry(e).toString('latin1')), a = t.anim && game.read(t.anim), m = as.model(k); if (!m || !a) continue; n++; const b = [0, 4, 8, 12, 16, 20].map(i => a.readFloatLE(48 + i)); const tol = 0.03 * Math.max(10, ...b.map(Math.abs)), v = [...m.min, ...m.max]; /* the stated bounds also hold helper bones, so the mesh may be smaller */ if (v.every((x, i) => i < 3 ? x > b[i] - tol : x < b[i] + tol) && v.filter((x, i) => Math.abs(x - b[i]) < tol).length >= 3) ok++; else off.push(k + ' ' + [...m.min, ...m.max].map(Math.round) + ' vs ' + b.map(Math.round)); }
  console.log(`${ok} of ${n} models match`, off.slice(0, 6)); assert.ok(ok / n > 0.9);
});
test('terrain comes back with the heights and holes of EA\'s source', { skip: part > 0 || needsGame.skip || needsMaps.skip }, () => {
  const e = game.find('maps/obj/obj_team4.bsp')!, r = readBsp(readEntry(e), opts()), src = parseMap(latin1(readFileSync(MAPS + 'MP/obj_team4.map'))), at = new Map<string, Terrain>(); for (const o of r.map.objs) if (o.t === 'terrain') at.set(o.origin[0] + ',' + o.origin[1], o);
  let patches = 0, same = 0, cells = 0, wrong = 0, cut = 0; const hole = (s: string) => s.split(')').slice(0, 2).map(x => /nodraw|invisible/.test(x)).join();
  for (const t of src.objs) if (t.t === 'terrain') for (let y = 0; y < t.h - 1; y += 8) for (let x = 0; x < t.w - 1; x += 8) { const b = at.get(t.origin[0] + x * 64 + ',' + (t.origin[1] + y * 64)); if (!b) continue; patches++; let ok = true; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) if (Math.abs(t.heights[(y + j) * t.w + x + i] + t.origin[2] - b.heights[j * 9 + i] - b.origin[2]) > 2) ok = false; if (!ok) continue; same++; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const a = hole(t.marks[(y + j) * t.w + x + i]); cells++; if (a.includes('true')) cut++; if (a !== hole(b.marks[j * 9 + i])) wrong++; } }
  console.log({ patches, same, cells, cut, wrong }); assert.ok(same / patches > 0.9); assert.ok(cut > 500); assert.equal(wrong, 0);
});
test('detail brushes can be told from the compiled tree', { skip: part > 0 || needsGame.skip }, () => {
  for (const n of ['maps/dm/mohdm1.bsp', 'maps/dm/mohdm7.bsp', 'maps/m1l1.bsp']) { const b = readEntry(game.find(n)!), a = readBsp(b, opts()).map.objs, g = readBsp(b, { ...opts(), guessDetail: true }).map.objs, D = (o: (typeof a)[0]) => o.t === 'brush' && o.faces[0].ext.includes('+surfaceparm detail'); let detail = 0, found = 0, wrong = 0; a.forEach((o, i) => { if (o.t !== 'brush') return; if (D(o)) { detail++; if (D(g[i])) found++; } else if (D(g[i]) && !o.faces.every(f => /^common/i.test(f.tex))) wrong++; }); console.log(n, { detail, found, wrong }); assert.equal(wrong, 0); assert.ok(found / detail > 0.6); }
});
