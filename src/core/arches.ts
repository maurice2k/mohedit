/**
 * Round openings whose corners are filled: an arch with flat pieces beside it, or anything else closed "to the outer corner". Such a thing
 * has no even thickness, since the corners reach the top of the arch itself. Thick, it is a solid piece of wall: the opening, flat pieces in front
 * and behind up to the straight outline, that outline all around, and its ends.
 */
import { cells, crossing, edges, insideOut, inwards, isPoint, line, makeNet, meet, natural, offsetNets, openEdges, straight, thickNets, towards, turnNet, type Net } from './curves.ts';
import type { Patch } from './map.ts';
import { add, cross, dot, len, mul, norm, sub, type V2, type V3 } from './vec.ts';

/** For each point of a net the number of the point in the other one. */
export type Fit = number[];
interface Arc { from: number; to: number }
/** A round side. `n` runs around the opening from column to column and faces into it, `at` says where its points are in `o`. */
export interface Round { o: Patch; n: Net; at: Fit; /** It really faces the corners. */ turned: boolean; arcs: Arc[] }
/** A flat piece in a corner: of which side and which of its round parts, and whether at the first or last row. */
export interface Corner { o: Patch; of: number; arc: number; far: boolean }
export interface Arch { sides: Round[]; caps: Corner[] }

const half = (a: V3, b: V3): V3 => mul(add(a, b), 0.5), ONE = (l: unknown[]) => l.map((): V2 => [64, 64]);
/** Changes a net and keeps count of where its points went. */
function moved(n: Net, at: Fit, fn: (n: Net) => Net): { n: Net; at: Fit } { const m = fn(n), k = fn({ ...n, pts: at.map(i => ({ p: [i, 0, 0] as V3, uv: [0, 0] as V2 })) }); return { n: m, at: k.pts.map(q => q.p[0]) }; }
/** The corner a rounded line would have without being round. */
const corner = (l: V3[]) => { const n = l.length; return crossing(l[0], sub(l[1], l[0]), l[n - 1], sub(l[n - 1], l[n - 2])); };
/** The round edge of a flat piece that fills the corner outside of it. */
export function capLine(o: Net): V3[] | null { const e = edges(o); for (const x of e) { if (o[x.way] !== 3 || !isPoint(line(o, x))) continue; const l = line(o, e.find(y => y.way === x.way && y.far !== x.far)!), top = pointOf(o, x.on[0]); if (isPoint(l) || straight(l)) continue; const c = corner(l); if (c && len(sub(c, top)) < 0.1) return l; } return null; }
const pointOf = (n: Net, k: number) => n.pts[k].p;
const lineAt = (n: Net, i: number) => n.pts.slice(i * n.h, i * n.h + n.h).map(q => q.p);
/** The way a net faces next to a point in column `i`. */
const faceAt = (n: Net, i: number): V3 => { const c = cells(n).filter(x => x.i === i || x.i === i - 1); return c.length ? norm(c.reduce<V3>((s, x) => add(s, x.n), [0, 0, 0])) : [0, 0, 0]; };

/** All round openings with filled corners among these curves. Where several lie in the same place, the first one counts. `legs`: with other curves that go straight on from them. */
export function archesIn(list: Patch[], legs = true): Arch[] { return [...new Set(list.map(o => o.ent))].flatMap(e => within(list.filter(o => o.ent === e), legs)); }
function within(list: Patch[], legs: boolean): Arch[] {
  const l = [...list].sort((a, b) => a.id - b.id), caps = l.flatMap(o => { const c = capLine(o); return c ? [{ o, l: c }] : []; }); if (!caps.length) return [];
  const flat = new Set(caps.map(c => c.o)), hosts = l.filter(o => !flat.has(o) && edges(o).every(e => !isPoint(line(o, e)))), found = new Map<Patch, { round: Round; way: 'w' | 'h'; caps: Set<Patch> }>(), taken = new Set<string>();
  type Hit = { o: Patch; way: 'w' | 'h'; from: number; key: string; fits: number };
  for (const c of caps) { const hits: Hit[] = []; for (const o of hosts) {
    let hit: Hit | null = null; for (const e of edges(o)) { const q = line(o, e), m = c.l.length; for (let a = 0; a + m <= q.length && !hit; a += 2) if (meet(q.slice(a, a + m), c.l)) { /* It goes on square to the piece, or it is one more flat thing. */ const N = norm(cross(sub(c.l[(m - 1) / 2], c.l[0]), sub(c.l[m - 1], c.l[0]))); if (e.on.slice(a, a + m).every((k, i) => Math.abs(dot(norm(sub(inwards(o, e, a + i), o.pts[k].p)), N)) > 0.3)) hit = { o, way: e.way === 'h' ? 'w' : 'h', from: a, key: `${e.far}${a}`, /* Where two of them meet, a piece belongs to the one it closes. */ fits: (o.g?.id === c.o.g?.id ? 2 : 0) + (dot(sub(inwards(o, e, a), c.l[0]), cells(c.o)[0]?.n || [0, 0, 0]) < 0 ? 1 : 0) }; } if (hit) break; }
    if (hit) hits.push(hit); }
    for (const hit of hits.sort((a, b) => b.fits - a.fits)) { const o = hit.o; let f = found.get(o); if (!f) { const id = o.pts.map((_, i) => i), r = hit.way === 'w' ? { n: { w: o.w, h: o.h, pts: o.pts }, at: id } : moved(o, id, turnNet); found.set(o, f = { round: { o, ...r, turned: false, arcs: [] }, way: hit.way, caps: new Set() }); } if (f.way !== hit.way) continue;
    const R = f.round, from = hit.way === 'w' ? hit.from : R.n.w - hit.from - c.l.length, to = from + c.l.length - 1; if (!R.arcs.some(a => a.from === from && a.to === to)) { if (R.arcs.some(a => a.from < to && from < a.to)) continue; R.arcs.push({ from, to }); R.arcs.sort((a, b) => a.from - b.from); }
    const side = `${o.id} ${hit.way} ${hit.key}`; if (!taken.has(side)) { taken.add(side); f.caps.add(c.o); } break;
  } }
  /* Which way is the opening? */ const rounds = [...found.values()].map(f => { const R = f.round, a = R.arcs[0], m = (a.from + a.to) / 2, L = arcLine(R.n, a, 0), top = corner(L); if (top && dot(faceAt(R.n, m), sub(half(L[0], L[L.length - 1]), top)) < 0) flip(R); return f; }), out: Arch[] = [], left = new Set(rounds), more = new Set(hosts.filter(o => !found.has(o)));
  for (const f of rounds) { if (!left.delete(f)) continue; const g = [f]; for (const a of g) for (const i of [0, a.round.n.w - 1]) { const e = lineAt(a.round.n, i); for (const b of left) if ([0, b.round.n.w - 1].some(j => meet(lineAt(b.round.n, j), e))) { left.delete(b); g.push(b); }
    if (legs) for (const o of more) { /* The other side of the same surface is no leg. */ if (o.pts.every(q => a.round.n.pts.some(p => len(sub(p.p, q.p)) < 0.02))) continue; const id = o.pts.map((_, k) => k); for (const r of [{ n: { w: o.w, h: o.h, pts: o.pts } as Net, at: id }, moved(o, id, turnNet)]) { const j = [0, r.n.w - 1].find(j => meet(lineAt(r.n, j), e)); if (j === undefined) continue; const on = norm(sub(lineAt(r.n, j ? j - 1 : 1)[0], e[0])), was = norm(sub(e[0], lineAt(a.round.n, i ? i - 1 : 1)[0])); if (dot(on, was) < 0.7) continue; const R: Round = { o, ...r, turned: false, arcs: [] }; if (dot(faceAt(R.n, j), faceAt(a.round.n, i)) < 0) flip(R); more.delete(o); g.push({ round: R, way: 'w', caps: new Set() }); break; } } }
    const sides = g.map(x => x.round).sort((x, y) => x.o.id - y.o.id); out.push({ sides, caps: g.flatMap(x => [...x.caps].flatMap(o => { const l = capLine(o)!, of = sides.indexOf(x.round), n = x.round.n; for (const [arc, a] of x.round.arcs.entries()) for (const far of [false, true]) if (meet(arcLine(n, a, far ? n.h - 1 : 0), l)) return [{ o, of, arc, far }]; return []; })) }); }
  return out;
}
function flip(R: Round): void { const w = R.n.w - 1; Object.assign(R, moved(R.n, R.at, insideOut), { turned: true, arcs: R.arcs.map(a => ({ from: w - a.to, to: w - a.from })).reverse() }); }
const arcLine = (n: Net, a: Arc, j: number) => Array.from({ length: a.to - a.from + 1 }, (_, i) => n.pts[(a.from + i) * n.h + j].p);

/** The straight outline around a round side: where it is round, the corner. In parts of at most 15 columns. */
function outline(n: Net, arcs: Arc[], pic: boolean): Net[] {
  const cols: V3[][] = [lineAt(n, 0)], rows = [...Array(n.h).keys()]; for (let i = 0; i < n.w - 1;) { const a = arcs.find(a => a.from === i); if (!a) { const b = lineAt(n, i + 2); /* EA's nets often end in columns without any length. */ if (b.some((q, j) => len(sub(q, cols[cols.length - 1][j])) > 0.02)) cols.push(lineAt(n, i + 1), b); i += 2; continue; } const p = lineAt(n, a.from), q = lineAt(n, a.to), top = rows.map(j => corner(Array.from({ length: a.to - a.from + 1 }, (_, k) => n.pts[(a.from + k) * n.h + j].p)) || half(p[j], q[j])); cols.push(p.map((v, j) => half(v, top[j])), top, q.map((v, j) => half(top[j], v)), q); i = a.to; }
  const pieces = (cols.length - 1) / 2, parts = Math.ceil(pieces / 7), out: Net[] = []; for (let k = 0; k < parts; k++) { const a = Math.round(pieces * k / parts) * 2, b = Math.round(pieces * (k + 1) / parts) * 2; const m = makeNet(b - a + 1, n.h, (i, j) => cols[a + i][j]); out.push(pic ? natural(m, [64, 64]) : m); } return out;
}
export interface Wall { /** The round sides, facing into the opening. */ inner: Net[]; /** The straight outside, facing out; `of` is the side each belongs to. */ outer: Net[]; of: number[]; /** Corners beside each arc. */ caps: { n: Net; of: number; arc: number; far: boolean }[]; /** Flat pieces between the corners and the outline, and the ends. */ rims: { n: Net; of: number }[]; /** The outline without thickness, as `outer` runs. */ line: Net[] }
/** A piece of wall around round sides, `d` thick where it is thinnest. `pic`: with pictures at normal size. */
export function wallNets(inner: Net[], arcs: Arc[][], d: number, pic = false): Wall {
  const line = inner.map((n, i) => outline(n, arcs[i], pic)), of = line.flatMap((l, i) => l.map(() => i)), all = line.flat(), t = thickNets(all, d, pic ? ONE(all) : undefined), open = openEdges(inner).filter(x => x.e.way === 'h');
  const caps = inner.flatMap((n, k) => { const ends = edges(n).filter(e => e.way === 'h'); return arcs[k].flatMap((a, arc) => [0, n.h - 1].flatMap(j => { const at = Array.from({ length: a.to - a.from + 1 }, (_, i) => (a.from + i) * n.h + j); if (!at.every(i => open.some(x => x.k === k && x.e.on.includes(i)))) return []; const p = at.map(i => n.pts[i].p), top = corner(p) || p[0], out = p.reduce<V3>((s, q, i) => add(s, sub(q, inwards(n, ends[j ? 1 : 0], a.from + i))), [0, 0, 0]); return [{ n: towards(makeNet(p.length, 3, (i, r) => r === 0 ? p[i] : r === 1 ? half(p[i], top) : top), out), of: k, arc, far: j > 0 }]; })); });
  return { inner, outer: t.back, of, caps, rims: t.rims.map(r => ({ n: r.n, of: of[r.k] })), line: all };
}
export const arcsOf = (a: Arch) => a.sides.map(s => s.arcs);
/** The round sides with an opening that is `d` smaller all around. */
export const narrower = (l: Net[], d: number): Net[] => offsetNets(l, d);
/** Does something turn over, because there is no room for it? */
export const turnsOver = (a: Net[], b: Net[]) => a.some((n, i) => { const m = cells(b[i]); return cells(n).some(x => !m.some(y => y.i === x.i && y.j === x.j && dot(x.n, y.n) > 0)); });
/** The picture of a flat piece, carried on over its plane. */
export function sameFlat(n: Net): ((p: V3) => V2) | null {
  const a = n.pts[0], far = (fn: (p: V3) => number) => n.pts.reduce((s, q) => fn(q.p) > fn(s.p) ? q : s), b = far(p => len(sub(p, a.p))), u = sub(b.p, a.p), c = far(p => len(cross(sub(p, a.p), u))), v = sub(c.p, a.p), N = cross(u, v), k = dot(N, N); if (k < 1) return null;
  return p => { const w = sub(p, a.p), s = dot(cross(w, v), N) / k, t = dot(cross(u, w), N) / k; return [0, 1].map(i => a.uv[i] + (b.uv[i] - a.uv[i]) * s + (c.uv[i] - a.uv[i]) * t) as V2; };
}
/** Do these lie in one plane, facing the same or the other side? */
export const inPlane = (a: Net, b: Net) => { const c = cells(a)[0]; return !!c && b.pts.every(q => Math.abs(dot(sub(q.p, a.pts[0].p), c.n)) < 0.1); };
