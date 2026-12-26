/** Looks for the usual mistakes in a map: things in walls, things that float, brushes in each other. Quick, and no replacement for the compiler. */
import { geo, modelOf, type Space } from './space.ts';
import { get, isTool, type Entity, type Obj, type Terrain } from './map.ts';
import { Land } from './terrain.ts';
import { originOf } from './doc.ts';
import { doubles } from './doubles.ts';
import { backOf, backIn } from './facing.ts';
import { rights, twinOf } from './vehicles.ts';
import { isValid, solidOf, type Solid } from './geom.ts';
import { add, mul, sub, dot, type Box, type V3 } from './vec.ts';
/** What kind of mistake it is, so that many of one kind can be told as one. */
export type Kind = 'outside' | 'darklamp' | 'stuck' | 'high' | 'crowded' | 'tilted' | 'inwall' | 'floats' | 'same' | 'sky' | 'overlap' | 'hangs' | 'corner' | 'doubled' | 'nostart' | 'nomulti' | 'dark';
export interface Trouble { id: number; what: string; kind: Kind; /** All of them, if it is about several. */ ids?: number[] }
interface Body { id: number; s: Solid; o: Obj; sky: boolean; detail: boolean; /** Stops players and nothing else: neither hides things nor keeps light away. */ clear: boolean }
const r1 = (v: number) => Math.round(v * 10) / 10, at = (p: V3) => p.map(r1).join(' '), DOWN: V3 = [0, 0, -1], UP: V3 = [0, 0, 1], SIDES: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
const apart = (a: Box, b: Box, e: number) => [0, 1, 2].some(k => a.min[k] > b.max[k] - e || a.max[k] < b.min[k] + e);
/** The box of what two solids share, or null. */
function shared(a: Solid, b: Solid): Box | null { if (apart(a.box, b.box, 0.5)) return null; const c = solidOf([...a.planes, ...b.planes]); return isValid(c) && c.box.max.every((v, i) => v - c.box.min[i] > 0.5) ? c.box : null; }
const touching = (a: Solid, b: Solid) => !apart(a.box, b.box, -0.6) && isValid(solidOf([...a.planes.map(p => ({ n: p.n, d: p.d + 0.6 })), ...b.planes]));
const contains = (s: Solid, p: V3) => s.planes.every(q => dot(q.n, p) < q.d - 0.1);
const boxSolid = (b: Box): Solid => solidOf([...SIDES, UP, DOWN].map(n => ({ n, d: Math.max(dot(b.min, n), dot(b.max, n)) })));
const volume = (b: Box) => b.max.reduce((v, x, i) => v * Math.max(0, x - b.min[i]), 1);
/** All that is solid in the game. Doors are left out, since they open. */
export function bodies(space: Space): Body[] {
  const doc = space.doc, r: Body[] = []; for (const o of doc.objs.values()) { if (o.t !== 'brush' && o.t !== 'smart') /* the stones of a garden wall may touch each other */ continue; const e = doc.objs.get(o.ent) as Entity | undefined; if (e && e.id !== doc.world && !/^(func_group|detail)$/i.test(get(e, 'classname') || '')) continue;
    for (const { s, faces, gen } of geo(o).solids) if (!gen?.hole && !gen?.door && !faces.every(f => isTool(f.tex) && !/^common\/\w*clip/i.test(f.tex))) r.push({ id: o.id, s, o, clear: faces.every(f => isTool(f.tex)), sky: faces.some(f => /^sky\//i.test(f.tex)), detail: faces.some(f => /surfaceparm detail/.test(f.ext)) || (!!e && e.id !== doc.world && /^detail$/i.test(get(e, 'classname') || '')) }); } return r;
}
/** The bodies that may touch a box, in their own order. Without this, large maps take half a minute. */
function finder(all: Body[]): (b: Box) => Body[] {
  const C = 256, grid = new Map<string, number[]>(), wide: number[] = [], span = (b: Box) => [0, 1, 2].map(k => [Math.floor((b.min[k] - 1) / C), Math.floor((b.max[k] + 1) / C)]), many = (s: number[][]) => s.reduce((v, [a, b]) => v * (b - a + 1), 1);
  const each = (s: number[][], f: (k: string) => void) => { for (let x = s[0][0]; x <= s[0][1]; x++) for (let y = s[1][0]; y <= s[1][1]; y++) for (let z = s[2][0]; z <= s[2][1]; z++) f(`${x},${y},${z}`); };
  all.forEach((b, i) => { const s = span(b.s.box); if (!(many(s) <= 64)) return void wide.push(i); each(s, k => { const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); }); });
  return b => { const s = span(b); if (!(many(s) <= 512)) return all; const r = new Set(wide); each(s, k => { for (const i of grid.get(k) || []) r.add(i); }); return [...r].sort((a, b) => a - b).map(i => all[i]); };
}
const kin = (a: Obj, b: Obj) => a.id === b.id || (!!a.g && a.g.id === b.g?.id) || (!!a.cut && a.cut.w.id === b.cut?.w.id);
/** Is there something all around, as in a closed map? */
export const enclosed = (space: Space, p: V3) => [...SIDES, UP, DOWN].every(d => !!space.pick(p, d, { real: true }));
/** Things whose box says little about where they are: a lamp may well stand under a tree. */
const LOOSE = /natural|bush|tree|vehicle|corona|^fx_/i;
const SPAWN = /^info_player_(start|deathmatch|allied|axis)$/i;
/** `ids`: only what these do wrong, otherwise the whole map. */
export function troubles(space: Space, ids?: Iterable<number>, most = 40, overlaps = true): Trouble[] {
  const doc = space.doc, out: Trouble[] = [], all = bodies(space), want = ids ? new Set(ids) : null, say = (kind: Kind, id: number, what: string) => { if (out.length < most) out.push({ id, what, kind }); }, name = (o: Obj) => o.t === 'smart' ? `building ${o.id}` : o.cut ? `wall:${o.cut.w.id}` : `block ${o.id}`, told = new Set<string>();
  const near = finder(all), mine = new Map<number, Body[]>(); for (const b of all) if (!want || want.has(b.id)) { const l = mine.get(b.id); if (l) l.push(b); else mine.set(b.id, [b]); }
  const things = [...space.placed()], boxes = new Map(things.map(e => [e.id, space.pointBox(e)!]));
  for (const e of things) {
    if (out.length >= most) break; if (want && !want.has(e.id)) continue; const c = get(e, 'classname') || '', p = originOf(e)!, m = modelOf(e), mm = m ? space.kit.model(m) : null; if (/^(info_(pathnode|splinepath)|script_|info_player_intermission)/i.test(c)) continue; const label = `${c} ${e.id}`;
    /* Models that never move are part of the map and may stand anywhere. */ if (!/^static_/i.test(c) && !enclosed(space, add(p, [0, 0, 4]))) say('outside', e.id, `${label} is outside of the closed map, which makes it leak.`);
    if (/^light$/i.test(c)) { const b = near({ min: p, max: p }).find(b => !b.sky && !b.clear && contains(b.s, p)); if (b) say('darklamp', e.id, `${label} is inside ${name(b.o)}, so it gives no light.`); continue; }
    if (SPAWN.test(c)) {
      const box = boxSolid({ min: add(p, [-16, -16, 0.5]), max: add(p, [16, 16, 96]) }), b = near(box.box).find(b => shared(box, b.s)); if (b) say('stuck', e.id, `${label} is stuck in ${name(b.o)}. A player needs 32 x 32 x 96 units of free space.`);
      const h = space.pick(add(p, [0, 0, 1]), DOWN, { real: true }); if (h && h.t > 65) say('high', e.id, `${label} is ${r1(h.t - 1)} above the floor, so players fall.`);
      for (const x of things) if (x.id < e.id && get(x, 'classname') === c) { const d = sub(originOf(x)!, p).map(Math.abs); if (d[0] < 32 && d[1] < 32 && d[2] < 96) say('crowded', e.id, `${label} and ${c} ${x.id} are in the same place.`); } continue;
    }
    if (rights(e, mm)) { const t = twinOf(e, n => space.kit.cls(n)); say('tilted', e.id, `${label} is tilted, but the game puts vehicles that can drive upright.${t ? ` Set classname to ${t.name} and model to ${t.model} to keep the tilt; it does not drive then.` : ''}`); }
    if (!mm) continue; const b = boxes.get(e.id)!, [zl, zh] = space.reach(e), mid = mul(add(b.min, b.max), 0.5), half = mul(sub(b.max, b.min), 0.5), in2 = half.map(v => Math.min(2, v * 0.3)), foliage = LOOSE.test(c);
    if (!foliage) { const core: Box = { min: [b.min[0] + in2[0], b.min[1] + in2[1], zl + in2[2]], max: [b.max[0] - in2[0], b.max[1] - in2[1], zh - in2[2]] }, s = boxSolid(core); let v = 0, who: Body | null = null; for (const x of near(s.box)) { /* invisible blocks around a model belong there */ if (x.clear) continue; const q = shared(s, x.s); if (q) { v += volume(q); who ||= x; } } const share = v / (volume(core) || 1); if (who && share > 0.12) say('inwall', e.id, `${label} is about ${Math.min(100, Math.round(share * 100))}% inside ${name(who.o)}.`); }
    const probe = (d: V3, reach: number, from = mid) => { const h = space.pick(from, d, { real: true, things: true, skip: e.id }); return h ? h.t - reach : Infinity; }, spots: V3[] = [[0, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]].map(([x, y]) => [mid[0] + half[0] * x, mid[1] + half[1] * y, zl + 4]);
    const below = Math.min(...spots.map(q => probe(DOWN, 4, q))), above = Math.min(...spots.map(q => probe(UP, 4, [q[0], q[1], zh - 4]))), back = backOf(m!.replace(/\?.*/, ''), mul(mm.min, mm.scale), mul(mm.max, mm.scale)), way = back && backIn(e, back), far = (d: V3) => Math.abs(half[0] * d[0]) + Math.abs(half[1] * d[1]) + Math.abs(half[2] * d[2]), side = way ? probe(way, far(way)) : Math.min(...SIDES.map(d => probe(d, far(d))));
    if (below > 3 && above > 3 && side > 3 && !/^fx_/i.test(c)) say('floats', e.id, back ? `${label} belongs on a wall, but none is behind it.` : below === Infinity ? `${label} has nothing below it.` : `${label} floats ${r1(below)} above what is below it.`);
    if (!foliage) for (const x of things) { const q = boxes.get(x.id); if (x === e || !q || !modelOf(x) || LOOSE.test(get(x, 'classname') || '') || (x.id > e.id && (!want || want.has(x.id)))) continue; const s: Box = { min: b.min.map((v, i) => Math.max(v, q.min[i])) as V3, max: b.max.map((v, i) => Math.min(v, q.max[i])) as V3 }; if (volume(s) > 0.4 * Math.min(volume(b), volume(q))) say('same', e.id, `${label} and ${get(x, 'classname')} ${x.id} are largely in the same place.`); }
  }
  const land = [...doc.objs.values()].filter((o): o is Terrain => o.t === 'terrain'), ground = land.length ? new Land(land) : null, onLand = (b: Box) => !!ground && [0, 0.5, 1].some(u => [0, 0.5, 1].some(v => { const h = ground.ray([b.min[0] + (b.max[0] - b.min[0]) * u, b.min[1] + (b.max[1] - b.min[1]) * v, b.max[2] + 1], [0, 0, -1]); return !!h && h.p[2] >= b.min[2] - 1; }));
  /* Overlaps are often meant, so they come last. */
  for (const [id, l] of mine) {
    if (out.length >= most) break; const o = l[0].o, by = new Map<number, { box: Box; sky: boolean }>(); let held = l[0].sky;
    for (const a of l) for (const b of near(a.s.box)) { if (b.id === id) continue; if (!held && !b.sky && touching(a.s, b.s)) held = true; if (!overlaps) { if (held) break; continue; } if (kin(o, b.o) || a.sky || (!want && (a.detail || b.detail)) || (!want && !b.sky && b.id < id)) continue; const s = shared(a.s, b.s), was = by.get(b.id); if (s && (!was || volume(s) > volume(was.box))) by.set(b.id, { box: s, sky: b.sky }); }
    for (const [other, { box: s, sky }] of by) { const x = doc.objs.get(other)!, k = [name(o), name(x)].sort().join(), mid = at(mul(add(s.min, s.max), 0.5)); if (told.has(k)) continue; told.add(k); say(sky ? 'sky' : 'overlap', id, sky ? `${name(o)} sticks into the sky brush ${other} near ${mid}.` : `${name(o)} overlaps ${name(x)} by ${s.max.map((v, i) => r1(v - s.min[i])).join(' x ')} near ${mid}.`); }
    if (!held && onLand(l[0].s.box)) held = true;
    if (!held && !o.g) say('hangs', id, `${name(o)} touches nothing, so it hangs in the air.`);
    if (o.t === 'smart') { const far = Math.max(...o.data.pts.map(p => { const h = space.pick([p[0], p[1], o.data.z + 1], DOWN, { real: true, skip: id }); return h ? h.t - 1 : Infinity; })); if (far > 2) say('corner', id, far === Infinity ? `There is no ground below a corner of building ${id}.` : `A corner of building ${id} hangs ${r1(far)} above the ground.`); }
  }
  if (!want) { const l = doubles(doc.objs, doc.world); if (l.length) out.unshift({ id: l[0], kind: 'doubled', ids: l, what: `${l.length === 1 ? 'Object' : 'Objects'} ${l.slice(0, 60).join(', ')}${l.length > 60 ? ` and ${l.length - 60} more` : ''} ${l.length === 1 ? 'lies' : 'lie'} exactly on others and flicker${l.length === 1 ? 's' : ''} in the game. delete_objects with ${l.length === 1 ? 'this id' : 'these ids'} keeps one of each.` }); }
  if (!want) { const out2 = out.splice(0), have = (r: RegExp) => [...doc.objs.values()].some(o => o.t === 'ent' && r.test(get(o, 'classname') || '')); if (!have(SPAWN)) say('nostart', 0, 'The map has no player starts.'); else if (!have(/^info_player_start$/)) say('nomulti', 0, 'There is no info_player_start, so it works in multiplayer only.'); if (!have(/^light$/) && !get(doc.objs.get(doc.world) as Entity, 'suncolor')) say('dark', 0, 'There are no lights and no sun, so the map will be dark.'); out.push(...out2); }
  return out;
}
