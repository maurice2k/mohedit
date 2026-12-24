/** What the Terrain tool and Claude do to a map. The rules of terrain itself are in terrain.ts. */
import type { Doc, Tx } from './doc.ts';
import type { Brush, Obj, Terrain } from './map.ts';
import type { V2, V3 } from './vec.ts';
import { geo } from './space.ts';
import { isValid, planeOf, solid, solidOf, transformFace } from './geom.ts';
import { joinOn, newField, Land, type Skin } from './terrain.ts';

export const terrains = (doc: Doc) => { const r: Terrain[] = []; for (const o of doc.objs.values()) if (o.t === 'terrain') r.push(o); return r; };
/** Is this still the ground of the map? */
export const current = (l: Land, doc: Doc) => { let i = 0; for (const o of doc.objs.values()) if (o.t === 'terrain' && l.list[i++] !== o) return false; return i === l.list.length; };
/** Adds a flat field. Where it meets other ground it takes over the heights there. */
export function addField(t: Tx, doc: Doc, from: V2, wide: number, deep: number, z: number, skin: Skin): Terrain[] { return joinOn(terrains(doc), newField(from, wide, deep, z, skin)).map(s => t.add<Terrain>({ ...s, ent: doc.world })); }
/** Puts changed fields into the map. The ground goes on from there, without being gathered again if only heights changed. */
export function commit(t: Tx, land: Land, out: Map<number, Terrain>): number[] { return [...out].map(([k, o]) => { t.set(o); land.list[k] = t.doc.objs.get(o.id) as Terrain; return o.id; }); }

/** Brushes that must reach further down if this one goes down, so that the map stays closed: those that stand beside it. */
export function lowerGround(t: Tx, doc: Doc, g: Brush, by: number): number[] {
  const down: V3 = [0, 0, -by], I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as [V3, V3, V3], b = geo(g).box, ids = [g.id]; t.set({ ...g, faces: g.faces.map(f => transformFace(f, I, down)) });
  for (const o of [...doc.objs.values()]) { if (o.t !== 'brush' || o.id === g.id || o.ent !== doc.world) continue; const q = geo(o).box; if (q.min[2] > b.max[2] || q.max[2] <= b.max[2] || [0, 1].some(k => q.min[k] > b.max[k] + 1 || q.max[k] < b.min[k] - 1) || [0, 1].every(k => q.max[k] > b.min[k] + 1 && q.min[k] < b.max[k] - 1)) continue; const under = new Set(solid(o).polys.filter(p => p.n[2] < -0.99).map(p => p.face)), faces = o.faces.map((f, i) => under.has(i) ? transformFace(f, I, down) : f); if (!under.size || !isValid(solidOf(faces.map(planeOf)))) continue; t.set({ ...o, faces }); ids.push(o.id); }
  return ids;
}
/** The brush whose top is the ground here, or null: large, flat and part of the world. */
export const groundUnder = (doc: Doc, o: Obj | undefined, p: V3): Brush | null => o?.t === 'brush' && o.ent === doc.world && !o.cut && Math.abs(geo(o).box.max[2] - p[2]) < 1 && solid(o).polys.some(q => q.n[2] > 0.999) ? o : null;
