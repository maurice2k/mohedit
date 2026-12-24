/**
 * Walls with openings. A cut wall remembers its brushes as they were, and every door and window in it.
 * The pieces, frames and doors in the map are made from that, so an opening can be moved, resized or taken
 * out again, and the wall closes as it used to be.
 */
import type { V3, M3 } from './vec.ts';
import { add, apply, dot, mad, mul } from './vec.ts';
import { solid, subtract, rayPlanes, transformFace, planeOf } from './geom.ts';
import { doorEnts, type DoorEnt, type Leaf } from './building.ts';
import { planHole, cutHole, boxAt, inward, capTex, type Hole } from './walls.ts';
import type { Brush, Face, Group } from './map.ts';

/** A brush as it was before anything was cut out of it. */
export interface Orig { i: number; faces: Face[]; ent: number; g?: Group }
/** One opening: `p` is a point on the wall in its middle, `n` the way the wall faces there, `z` its lower edge. */
export interface Gap { i: number; kind: 'door' | 'window'; p: V3; n: V3; z: number; w: number; h: number; frame: boolean; tex: string; leaf?: Leaf }
export interface CutWall { id: number; next: number; orig: Orig[]; open: Gap[] }
/** What an object is to its wall: a piece of original i ('w3') or a thing in opening i ('o3'). */
export interface CutRef { w: CutWall; part: string }
export interface Built { why: string; note: string; w: CutWall; pieces: { i: number; faces: Face[]; o: Orig }[]; things: { i: number; faces: Face[]; g?: Group }[]; doors: { i: number; door: DoorEnt; g?: Group }[]; taken: { id: number; i: number }[]; free: Orig[]; holes: Map<number, Hole> }

const whole = new WeakMap<Orig, Brush>();
/** An original as a brush. Its number is negative, so it cannot be mistaken for one in the map. */
export const origBrush = (w: CutWall, o: Orig): Brush => { let b = whole.get(o); if (!b) whole.set(o, b = { t: 'brush', id: -(w.id * 10000 + o.i), ord: 0, ent: o.ent, faces: o.faces }); return b; };
/** The brush whose surface lies at a point of the wall. */
function surface(all: Brush[], p: V3, n: V3): Brush | null { let best: Brush | null = null, t = 14; const from = mad(p, n, 6), d = mul(n, -1); for (const b of all) { const s = solid(b); if (from.some((v, i) => v < s.box.min[i] - 16 || v > s.box.max[i] + 16)) continue; const h = rayPlanes(from, d, s.planes); if (h && h.t < t && dot(s.planes[h.face].n, n) > 0.999) { t = h.t; best = b; } } return best; }

/** Makes everything anew. `others` are the uncut brushes around; those an opening reaches become part of the wall. */
export function buildWall(w0: CutWall, others: Brush[], floorAt: (p: V3) => number | null): Built {
  const w: CutWall = { ...w0, orig: [...w0.orig], open: [] }, mine = new Map(w.orig.map(o => [origBrush(w, o), o])), out: Built = { why: '', note: '', w, pieces: [], things: [], doors: [], taken: [], free: [], holes: new Map() }, cuts = new Map<Orig, Hole[]>(), all = [...mine.keys(), ...others];
  for (const g of w0.open) {
    const hit = surface(all, g.p, g.n); if (!hit) { out.why = 'There is no wall here'; return out; }
    const want = { kind: g.kind, w: g.w, h: g.h, sill: 0, frame: g.frame, tex: g.tex }, r = planHole(g.p, g.n, hit, all, want, 0.125, floorAt, g.z); if (r.why) { out.why = r.why; return out; }
    for (const [i, q] of out.holes) { const o = w.open.find(x => x.i === i)!; if (Math.abs(dot(o.n, g.n)) < 0.99) continue; const D: V3 = [-g.n[1], g.n[0], 0], off = Math.abs(dot(o.p, g.n) - dot(g.p, g.n)); if (off < Math.max(q.depth, r.depth) + 16 && Math.abs(dot(o.p, D) - dot(g.p, D)) < (q.w + r.w) / 2 + 4 && r.z < q.z + q.h + 4 && q.z < r.z + r.h + 4) { out.why = 'Another opening is in the way'; return out; } }
    for (const b of r.cut) { let o = mine.get(b); if (!o) { o = { i: w.next++, faces: b.faces, ent: b.ent, ...(b.g ? { g: b.g } : {}) }; w.orig.push(o); mine.set(b, o); out.taken.push({ id: b.id, i: o.i }); } const l = cuts.get(o); if (l) l.push(r); else cuts.set(o, [r]); }
    const gap = { ...g, h: r.h, w: r.w }, grp = mine.get(hit)?.g; w.open.push(gap); out.holes.set(g.i, r); out.note ||= r.note; for (const faces of cutHole(r, want, floorAt).add) out.things.push({ i: g.i, faces, g: grp });
    if (g.kind === 'door' && g.leaf) for (const door of doorEnts(r.at, r.u - r.w / 2, r.u + r.w / 2, r.z, r.z + r.h, r.depth, g.frame ? 3 : 0, g.leaf)) out.doors.push({ i: g.i, door, g: grp });
  }
  for (const o of [...w.orig]) { const l = cuts.get(o); if (!l) { out.free.push(o); w.orig = w.orig.filter(x => x !== o); continue; } let parts = [o.faces]; for (const r of l) { const box = boxAt(r), tex = capTex(origBrush(w, o), inward(r)); parts = parts.flatMap(p => subtract(p, box, tex) || [p]); } for (const faces of parts) out.pieces.push({ i: o.i, faces, o }); }
  return out;
}
/** Two walls that meet in one opening become one. */
export function mergeWalls(a: CutWall, b: CutWall): CutWall { let next = a.next; const orig = b.orig.map(o => ({ ...o, i: next++ })), open = b.open.map(g => ({ ...g, i: next++ })); return { id: a.id, next, orig: [...a.orig, ...orig], open: [...a.open, ...open] }; }
export function moveWall(w: CutWall, m: M3, d: V3): CutWall { const go = (p: V3) => add(apply(m, p), d); return { ...w, orig: w.orig.map(o => ({ ...o, faces: o.faces.map(f => transformFace(f, m, d)) })), open: w.open.map(g => ({ ...g, p: go(g.p), n: apply(m, g.n), z: g.z + d[2] })) }; }
/** Textures changed on the pieces go back into the originals, as long as all pieces of a side agree. */
export function absorb(w: CutWall, pieces: Map<number, Brush[]>): CutWall {
  return { ...w, orig: w.orig.map(o => { const l = pieces.get(o.i) || []; if (!l.length) return o; let any = false; const faces = o.faces.map(f => { const a = planeOf(f); let like: Face | null = null; for (const b of l) for (const x of b.faces) { const q = planeOf(x); if (dot(a.n, q.n) < 0.9999 || Math.abs(a.d - q.d) > 0.03) continue; if (!like) like = x; else if (like.tex !== x.tex || like.rot !== x.rot || like.scale.some((v, i) => v !== x.scale[i]) || like.shift.some((v, i) => v !== x.shift[i])) return f; } if (!like || (like.tex === f.tex && like.rot === f.rot && like.scale.every((v, i) => v === f.scale[i]) && like.shift.every((v, i) => v === f.shift[i]))) return f; any = true; return { ...f, tex: like.tex, shift: like.shift, rot: like.rot, scale: like.scale }; }), b = l[0]; return any || b.ent !== o.ent || b.g !== o.g ? { i: o.i, faces, ent: b.ent, ...(b.g ? { g: b.g } : {}) } : o; }) };
}
