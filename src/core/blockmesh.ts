/** Blocks as the mesh of an object: one surface per texture, without the sides nobody can see. */
import { isTool, type Brush, type Obj, type Patch } from './map.ts';
import { isBroken, patchMesh, solid, texel, type Solid } from './geom.ts';
import { add, cross, dot, sub, type V3 } from './vec.ts';
import type { Solidity } from './swap.ts';
/** What has to be known about a texture. */
export interface Look { /** Of the picture that sets the size on walls. */ w: number; h: number; /** Parts of it are see-through. */ mask?: boolean; blend?: string; two?: boolean; /** It draws nothing. */ none?: boolean; parms?: string[] }
export interface Skin { tex: string; pos: number[]; nrm: number[]; uv: number[]; idx: number[] }
export interface BlockMesh { skins: Skin[]; min: V3; max: V3; /** Boxes that stop players in its shape, or none if its blocks are no boxes. */ boxes: Solidity[]; /** Sides left out because another block hides them. */ hidden: number }
const unseen = (t: string, l: Look) => isTool(t) || /^common\/\w*caulk/i.test(t) || !!l.none || !!l.parms?.includes('nodraw');
/** Is every corner of a side inside a block or on it? Of two sides in the same place the first one stays. */
function covered(v: V3[], n: V3, s: Solid, first: boolean): boolean {
  for (const p of s.planes) { let on = true; for (const q of v) { const d = dot(q, p.n) - p.d; if (d > 0.01) return false; if (d < -0.01) on = false; } if (on && dot(p.n, n) > 0.999 && !first) return false; }
  return true;
}
/** `texture` gets names as a .map has them. The blocks stay where they are: 0 0 0 becomes the origin of the object. */
export function blockMesh(objs: Iterable<Obj>, texture: (name: string) => Look): BlockMesh {
  const brushes: Brush[] = [], patches: Patch[] = []; let other = ''; for (const o of objs) if (o.t === 'brush') { if (!isBroken(solid(o))) brushes.push(o); } else if (o.t === 'patch') patches.push(o); else if (o.t !== 'ent') other ||= o.t === 'terrain' ? 'Terrain cannot be part of an object.' : 'Turn walls and buildings into blocks first.'; if (other) throw new Error(other);
  const looks = new Map<string, Look>(), look = (t: string) => { let l = looks.get(t); if (!l) looks.set(t, l = texture(t)); return l; }, skins = new Map<string, Skin>(), min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  const skin = (tex: string) => { const k = tex.toLowerCase(); let s = skins.get(k); if (!s) skins.set(k, s = { tex, pos: [], nrm: [], uv: [], idx: [] }); return s; }, sky = (t: string, l: Look) => { if (l.parms?.includes('sky') || /^sky\//i.test(t)) throw new Error(`"${t}" is a sky. An object cannot show the sky.`); };
  /* Triangles go clockwise seen from the front, as the game wants them. */
  const three = (s: Skin, a: number, b: number, c: number) => { const p = (i: number) => s.pos.slice(i * 3, i * 3 + 3) as V3, n = cross(sub(p(b), p(a)), sub(p(c), p(a))), want = [a, b, c].reduce<V3>((r, i) => add(r, s.nrm.slice(i * 3, i * 3 + 3) as V3), [0, 0, 0]); if (Math.hypot(...n) < 1e-4) return; if (dot(n, want) > 0) s.idx.push(a, c, b); else s.idx.push(a, b, c); };
  const reach = (p: V3) => { for (let q = 0; q < 3; q++) { min[q] = Math.min(min[q], p[q]); max[q] = Math.max(max[q], p[q]); } };
  /* Only blocks one cannot look into hide anything. */
  const full = brushes.map(b => solid(b).polys.every(p => { const t = b.faces[p.face].tex, l = look(t); return !unseen(t, l) && !l.mask && !l.blend; })); let hidden = 0;
  brushes.forEach((b, i) => { const s = solid(b); for (const p of s.polys) {
    const f = b.faces[p.face], l = look(f.tex); if (unseen(f.tex, l)) continue; sky(f.tex, l); if (brushes.some((o, j) => { if (j === i || !full[j]) return false; const x = solid(o); for (let q = 0; q < 3; q++) if (x.box.min[q] > s.box.max[q] + 0.01 || x.box.max[q] < s.box.min[q] - 0.01) return false; return covered(p.v, p.n, x, j < i); })) { hidden++; continue; }
    const k = skin(f.tex), at = texel(f, p.n), n = k.pos.length / 3; for (const v of p.v) { const [x, y] = at(v); k.pos.push(...v); k.nrm.push(...p.n); k.uv.push(x / l.w, y / l.h); reach(v); } for (let t = 1; t < p.v.length - 1; t++) three(k, n, n + t, n + t + 1);
  } });
  for (const o of patches) { const l = look(o.tex); if (unseen(o.tex, l)) continue; sky(o.tex, l); const m = patchMesh(o), k = skin(o.tex), n = k.pos.length / 3; k.pos.push(...m.pos); k.nrm.push(...m.nrm); k.uv.push(...m.uv); for (let t = 0; t < m.idx.length; t += 3) three(k, n + m.idx[t], n + m.idx[t + 1], n + m.idx[t + 2]); for (let t = 0; t < m.pos.length; t += 3) reach(m.pos.slice(t, t + 3) as V3); }
  const list = [...skins.values()].filter(s => s.idx.length).map(tidy); if (!list.length) throw new Error('Nothing of these blocks can be seen, so there is no object to make.');
  /* Blocks that are upright boxes, or nearly, stop players just as they stand there. Anything else is worked out from the shape. */
  const boxes: Solidity[] = []; let odd = patches.length > 0; for (const b of brushes) { if (b.faces.every(f => /^common\//i.test(f.tex) && !/^common\/(\w*clip(all)?|caulk)$/i.test(f.tex))) continue; const { box, polys } = solid(b), e = box.max.map((v, q) => v - box.min[q]); let vol = 0; for (const p of polys) for (let t = 1; t < p.v.length - 1; t++) vol += Math.abs(dot(sub(p.v[0], polys[0].v[0]), cross(sub(p.v[t], polys[0].v[0]), sub(p.v[t + 1], polys[0].v[0])))) / 6; if (vol < e[0] * e[1] * e[2] * 0.85) odd = true; else boxes.push({ min: [...box.min] as V3, max: [...box.max] as V3 }); }
  return { skins: list, min, max, boxes: odd || boxes.length > 32 ? [] : boxes, hidden };
}
/** Points that are the same in every way count once. */
function tidy(s: Skin): Skin {
  const at = new Map<string, number>(), o: Skin = { tex: s.tex, pos: [], nrm: [], uv: [], idx: [] };
  for (const i of s.idx) { const p = s.pos.slice(i * 3, i * 3 + 3), n = s.nrm.slice(i * 3, i * 3 + 3), u = s.uv.slice(i * 2, i * 2 + 2), k = [...p.map(v => Math.round(v * 1000)), ...n.map(v => Math.round(v * 1000)), ...u.map(v => Math.round(v * 1e5))].join(); let j = at.get(k); if (j === undefined) { at.set(k, j = at.size); o.pos.push(...p); o.nrm.push(...n); o.uv.push(...u); } o.idx.push(j); }
  return o;
}
