/** Another texture in place of one, in some things or the whole map: brushes, curves, terrain, buildings and walls with openings. */
import type { Build } from './build-tools.ts';
import type { Doc, Tx } from './doc.ts';
import { retexMasonry, stonesOf } from './masonry.ts';
import { generate, HANDLE_LEFT, type Building } from './building.ts';
import type { CutWall } from './cutwall.ts';
import type { Face, Obj } from './map.ts';
import type { V2 } from './vec.ts';
/** What happens to the picture's size and place. keep: the same numbers. area: a picture of another size covers what the old one did. reset: as on a new brush. Curves and terrain say how often a picture repeats, so there it always covers the same. */
export type Fit = 'keep' | 'area' | 'reset';
/** Where: these objects, these faces, or everything. */
export interface Scope { ids?: Set<number>; faces?: { id: number; face: number }[] }
export interface Count { tex: string; sides: number; objects: number }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
function* reach(doc: Doc, s: Scope): Generator<{ o: Obj; on?: Set<number> }> {
  if (s.faces?.length) { const by = new Map<number, Set<number>>(); for (const f of s.faces) { const x = by.get(f.id); if (x) x.add(f.face); else by.set(f.id, new Set([f.face])); } for (const [id, on] of by) { const o = doc.objs.get(id); if (o) yield { o, on }; } return; }
  for (const o of s.ids ? [...s.ids].map(i => doc.objs.get(i)).filter((o): o is Obj => !!o) : [...doc.objs.values()]) if (o.t !== 'ent') yield { o };
}
/** The textures of one object, once for each side that has it. Sides a building hides by itself do not count. */
const sidesOf = (o: Obj, on?: Set<number>): string[] => o.t === 'brush' ? o.faces.filter((_, i) => !on || on.has(i)).map(f => f.tex) : o.t === 'patch' ? [o.tex] : o.t === 'terrain' ? o.cells.map(c => c.tex) : o.t === 'smart' ? generate(o.data).flatMap(g => g.hole ? [] : g.faces.filter((_, i) => g.k[i]?.[1] !== 'hidden').map(f => f.tex)) : o.t === 'stones' ? stonesOf(o.data).flatMap(g => g.faces.map(f => f.tex)) : [];
export function countTextures(doc: Doc, s: Scope = {}): Count[] {
  const r = new Map<string, Count>(); for (const { o, on } of reach(doc, s)) { const seen = new Set<string>(); for (const t of sidesOf(o, on)) { const k = t.toLowerCase(); let c = r.get(k); if (!c) r.set(k, c = { tex: t, sides: 0, objects: 0 }); c.sides++; if (!seen.has(k)) { seen.add(k); c.objects++; } } } return [...r.values()].sort((a, b) => b.sides - a.sides || (a.tex < b.tex ? -1 : 1));
}
/** A building with the other texture wherever it stands in its description. */
export function retexBuilding(d: Building, from: string, to: string): Building {
  const b = structuredClone(d); for (const m of [b.tex, b.paint]) for (const k of Object.keys(m)) if (same(m[k], from)) m[k] = to; for (const o of b.open) if (o.leaf && same(o.leaf.tex, from)) o.leaf.tex = to; return b;
}
export function replaceTextures(b: Build, t: Tx, s: Scope, from: string, to: string, fit: Fit = 'keep'): { sides: number; objects: number } {
  const doc = b.doc, size = b.space.kit.size, [w, h] = size(from), [W, H] = size(to), done = new Set<number>(), walls = new Map<number, { w: CutWall; open: Set<number> }>(); let sides = 0;
  const face = (f: Face): Face => !same(f.tex, from) ? f : fit === 'reset' ? { ...f, tex: to, shift: [0, 0], rot: 0, scale: [0.5, 0.5] } : fit === 'area' ? { ...f, tex: to, shift: [f.shift[0] * W / w, f.shift[1] * H / h] as V2, scale: [f.scale[0] * w / W, f.scale[1] * h / H] as V2 } : { ...f, tex: to };
  for (const { o, on } of [...reach(doc, s)]) {
    const n = sidesOf(o, on).filter(x => same(x, from)).length; if (!n) continue; sides += n; done.add(o.id);
    if (o.t === 'brush') { t.set({ ...o, faces: o.faces.map((f, i) => !on || on.has(i) ? face(f) : f) }); if (o.cut) { let x = walls.get(o.cut.w.id); if (!x) walls.set(o.cut.w.id, x = { w: o.cut.w, open: new Set() }); if (o.cut.part[0] === 'o' && !on) x.open.add(Number(o.cut.part.slice(1))); } }
    else if (o.t === 'patch') t.set({ ...o, tex: to }); else if (o.t === 'terrain') t.set({ ...o, cells: o.cells.map(c => same(c.tex, from) ? { ...c, tex: to } : c) }); else if (o.t === 'smart') t.set({ ...o, data: retexBuilding(o.data, from, to) }); else if (o.t === 'stones') t.set({ ...o, data: retexMasonry(o.data, from, to) });
  }
  /* A wall with openings also remembers what it was made of. It has to change too, or the old picture comes back with the next change of an opening. */
  for (const { w: old, open } of walls.values()) {
    const l = b.wallIds(old.id, '', true), all = !s.faces?.length && l.every(i => !s.ids || s.ids.has(i) || doc.objs.get(i)!.t === 'ent'), now: CutWall = { ...old, orig: all ? old.orig.map(q => q.faces.some(f => same(f.tex, from)) ? { ...q, faces: q.faces.map(face) } : q) : old.orig, open: old.open.map(g => !open.has(g.i) ? g : { ...g, tex: same(g.tex, from) ? to : g.tex, ...(g.leaf ? { leaf: { ...g.leaf, tex: same(g.leaf.tex, from) ? to : g.leaf.tex } } : {}) }) };
    for (const i of l) { const o = doc.objs.get(i)!; t.set({ ...o, cut: { w: now, part: o.cut!.part } }, true); }
    /* On some pictures the handle is on the other side, so such a door is made anew. */
    if (HANDLE_LEFT.test(from) !== HANDLE_LEFT.test(to)) for (const g of old.open) if (open.has(g.i) && g.leaf && same(g.leaf.tex, from)) { const w1 = b.wallOf(old.id), x = w1 && b.gapChange(w1, g.i, q => ({ ...q })); if (x && !x.b.why && !x.own) b.commit(t, x.b); }
  } return { sides, objects: done.size };
}
