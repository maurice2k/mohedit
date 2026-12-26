/** Objects made of blocks, seen from the map: what of a selection goes into one, its text, and the way back into blocks. */
import { Doc, originOf, type Tx } from './doc.ts';
import type { Build } from './build-tools.ts';
import { keyOf, modelKey, type Cls } from './catalog.ts';
import { geo, modelOf, pose } from './space.ts';
import { get, isTool, parseMap, withKey, writeMap, type Brush, type Entity, type Item, type Obj, type Patch } from './map.ts';
import { apply, emptyBox, join, mul, sub, type Box, type M3, type V3 } from './vec.ts';
/** What the game takes at most: more surfaces crash it, and a surface with more points is split. */
export const SURFACES = 24, POINTS = 990;
/** A group for the compiler only, which does nothing in the game. */
const loose = (d: Doc, o: Item) => o.ent === d.world || get(d.objs.get(o.ent) as Entity, 'classname') === 'func_group';
const hidden = (o: Brush | Patch) => o.t === 'patch' ? isTool(o.tex) : o.faces.every(f => isTool(f.tex));
export interface Parts { /** These become the object. */ blocks: (Brush | Patch)[]; /** Buildings and garden walls, which have to be turned into blocks first. */ whole: Obj[]; /** All else, in words: it stays where it is. */ beside: string[]; besideIds: number[] }
export function sortOut(d: Doc, ids: Iterable<number>): Parts {
  const r: Parts = { blocks: [], whole: [], beside: [], besideIds: [] }, n = new Map<string, number>(), ents = new Set<number>(), stay = (o: Obj, one: string) => { r.besideIds.push(o.id); n.set(one, (n.get(one) || 0) + 1); };
  for (const id of ids) {
    const o = d.objs.get(id); if (!o || id === d.world) continue; if (o.t === 'ent') { const c = get(o, 'classname') || ''; stay(o, /^light/i.test(c) ? 'lamp light' : modelOf(o) ? 'object' : 'marker'); continue; }
    if (!loose(d, o)) { if (ents.has(o.ent)) r.besideIds.push(o.id); else { ents.add(o.ent); stay(o, /door/i.test(get(d.objs.get(o.ent) as Entity, 'classname') || '') ? 'door' : 'thing with a task of its own'); } continue; }
    if (o.t === 'smart' || o.t === 'stones') r.whole.push(o); else if (o.t === 'terrain') stay(o, 'piece of terrain'); else if (o.t === 'unknown') stay(o, 'unknown thing'); else if (hidden(o)) stay(o, 'invisible block'); else r.blocks.push(o);
  }
  const more: Record<string, string> = { 'piece of terrain': 'pieces of terrain', 'thing with a task of its own': 'things with a task of their own' }; r.beside = [...n].map(([k, c]) => c === 1 ? `1 ${k}` : `${c} ${more[k] || k + 's'}`); return r;
}
export const boxOfAll = (l: Obj[]): Box => l.map(o => geo(o).box).reduce(join, emptyBox());
/** The point an object stands on: the middle of its underside, on whole units so that its blocks keep theirs. */
export const footOf = (l: Obj[]): V3 => { const b = boxOfAll(l); return [Math.round((b.min[0] + b.max[0]) / 2), Math.round((b.min[1] + b.max[1]) / 2), Math.round(b.min[2])]; };
/** The blocks as the text of a small map, about `at`. Cut walls become plain blocks, and one group around everything means nothing any more. */
export function blocksText(b: Build, l: (Brush | Patch)[], at: V3): string {
  const one = l.every(o => o.g && o.g.id === l[0].g?.id), move = at.some(v => v), out: Obj[] = l.map((o, i) => { const n = { ...(move ? b.moved(o, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], mul(at, -1)) : o), id: i + 2, ord: i + 2, ent: 1, raw: undefined } as Item; delete n.cut; if (one) delete n.g; return n; });
  return writeMap({ objs: [{ t: 'ent', id: 1, ord: 1, kv: [['classname', 'worldspawn']] }, ...out], tail: '\n', eol: '\n' }, () => []);
}
/** Reads that text. Only blocks and curves are taken. */
export function readBlocks(text: string): (Brush | Patch)[] { return parseMap(text).objs.filter((o): o is Brush | Patch => o.t === 'brush' || o.t === 'patch'); }
/** Too much for the game, in words, or ''. Every texture is a surface, and one with many corners takes several. */
export function tooMuch(l: (Brush | Patch)[], drawn: (tex: string) => boolean = t => !isTool(t) && !/^common\/caulk$/i.test(t)): string {
  const n = new Map<string, number>(); for (const o of l) for (const c of geo(o).chunks) if (drawn(c.tex)) n.set(c.tex, (n.get(c.tex) || 0) + c.pos.length / 3); if (!n.size) return 'Nothing of it can be seen: all its sides have textures that the game does not show.';
  if (n.size > SURFACES) return `These blocks have ${n.size} different textures, and the game takes at most ${SURFACES} in one object. Save them as two or more objects, or use fewer textures.`; const s = [...n.values()].reduce((a, p) => a + Math.ceil(p / POINTS), 0); return s > SURFACES ? `These blocks are too detailed for one object: they would need ${s} surfaces, and the game takes at most ${SURFACES}. Save them as two or more objects.` : '';
}
/** An object that was put into the map with its blocks at `at`. */
export const placed = (cls: string, model: string, at: V3): Omit<Entity, 'id' | 'ord'> => ({ t: 'ent', kv: [['classname', cls], ['model', model], ['origin', at.join(' ')], ['angle', '0']] });
/** From the map to the object's own measure, and back: turned, scaled and moved as it stands there. */
export function frameOf(e: Entity | null) { const p = e ? pose(e) : { at: [0, 0, 0] as V3, r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as M3, k: 1 }, m = p.r.map(r => r.map(v => v * p.k)) as M3, t = [0, 1, 2].map(i => [0, 1, 2].map(j => p.r[j][i] / p.k)) as M3; return { ...p, m, out: (v: V3): V3 => { const q = apply(m, v); return [q[0] + p.at[0], q[1] + p.at[1], q[2] + p.at[2]]; }, into: (v: V3): V3 => apply(t, sub(v, p.at)) }; }
/** Puts blocks in the place of an object, as it is turned and scaled there. They come as a group, so they still move as one. */
export function toBlocks(b: Build, t: Tx, e: Entity, l: (Brush | Patch)[], name: string): number[] {
  const f = frameOf(e), plain = f.k === 1 && f.r.every((r, i) => r.every((v, j) => v === (i === j ? 1 : 0))), m: M3 = plain ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : f.m, g = e.g || (l.length > 1 ? b.freshGroup(name) : undefined), ids: number[] = [];
  for (const o of l) { const { id: _i, ord: _o, raw: _r, g: _g, cut: _c, ...rest } = b.moved(o, m, f.at) as Brush; ids.push(t.add({ ...rest, ent: b.doc.world, ...(g ? { g } : {}) } as Omit<Brush, 'id' | 'ord'>).id); } t.del(e.id); return ids;
}
/** Every place of an object: things with its model, which they may only have from their class, or with its class if it has none. */
export function placesOf(d: Doc, cls: string, model?: string, classes: Map<string, Cls> = new Map()): number[] { const m = model ? modelKey(model) : '', r: number[] = []; for (const o of d.objs.values()) if (o.t === 'ent' && o.id !== d.world && (m ? keyOf(o, classes) === m : (get(o, 'classname') || '').toLowerCase() === cls.toLowerCase())) r.push(o.id); return r; }
/** The same thing with another model. A class named static_ belongs to its model and changes along; others keep theirs. */
export const withModel = (e: Entity, cls: string, model: string): Entity => { const n = withKey(e, 'model', model); return /^static_/i.test(get(e, 'classname') || '') ? withKey(n, 'classname', cls) : n; };
export const sameModel = (a: string, b: string) => modelKey(a) === modelKey(b);
/** Things with a place, which is what an object is. */
export const isThing = (o: Obj | null | undefined): o is Entity => o?.t === 'ent' && !!originOf(o);
/** An object made of blocks often fits into a wall, so its corners lie in the blocks around it, where no light is. They are looked at a little inside their own surface instead. */
export function inwards(pos: Float32Array, idx: ArrayLike<number>, by = 1.5): Float32Array {
  const n = pos.length / 3, sum = new Float64Array(n * 3), hits = new Uint16Array(n), out = pos.slice(); for (let t = 0; t < idx.length; t += 3) for (let c = 0; c < 3; c++) { hits[idx[t + c]]++; for (let k = 0; k < 3; k++) sum[idx[t + c] * 3 + k] += (pos[idx[t] * 3 + k] + pos[idx[t + 1] * 3 + k] + pos[idx[t + 2] * 3 + k]) / 3; }
  for (let i = 0; i < n; i++) { if (!hits[i]) continue; const d = [0, 1, 2].map(k => sum[i * 3 + k] / hits[i] - pos[i * 3 + k]), l = Math.hypot(...d); if (l < 1e-6) continue; const f = Math.min(by / l, 0.5); for (let k = 0; k < 3; k++) out[i * 3 + k] += d[k] * f; } return out;
}
