/** Reads a compiled MOHAA .bsp and turns it back into editable map objects. */
import type { V2, V3, Box } from './vec.ts';
import { add, sub, dot, cross, len, boxOf, grow, emptyBox, anglesToMatrix, apply } from './vec.ts';
import { solidOf, faceFrom, fitTexture, boxFaces, planeOf, type Poly } from './geom.ts';
import { DETAIL, latin1, vecOf, withDensity, type Entity, type Face, type MapFile, type Obj, type Terrain, type TerrainCell } from './map.ts';

export interface BspOptions { size: (shader: string) => V2; props?: (model: string) => { faces: Face[] }[] | null; className?: (model: string) => string | undefined; guessDetail?: boolean }
export interface BspResult { map: MapFile; notes: string[]; stats: { brushes: number; detail: number; faces: number; aligned: number; patches: number; terrain: number; models: number; props: number } }
const REC = { shaders: 140, planes: 16, surfaces: 108, verts: 44, indexes: 4, sides: 12, brushes: 12, models: 40, terrain: 388, statics: 164 };

export function readBsp(buf: Uint8Array, opt: BspOptions): BspResult {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), ident = latin1(buf.subarray(0, 4)), version = d.getInt32(4, true), notes: string[] = [];
  if (ident !== '2015' && ident !== 'EALA') throw new Error('This is not a MOHAA .bsp file.');
  if (version < 17 || version > 21) throw new Error(`.bsp version ${version} is not supported.`);
  const old = version <= 18 ? 1 : 0, lump = (i: number, size: number) => { const k = i > 12 ? i + old : i, o = d.getInt32(12 + k * 8, true), l = d.getInt32(16 + k * 8, true); if (o < 0 || l < 0 || o + l > buf.length) throw new Error('The file is damaged: a section points outside it.'); return { o, n: Math.floor(l / size), l }; };
  const i32 = (o: number) => d.getInt32(o, true), f32 = (o: number) => d.getFloat32(o, true), v3 = (o: number): V3 => [f32(o), f32(o + 4), f32(o + 8)], str = (o: number, n: number) => { const s = latin1(buf.subarray(o, o + n)), z = s.indexOf('\0'); return z < 0 ? s : s.slice(0, z); };
  const Lsh = lump(0, REC.shaders), Lpl = lump(1, REC.planes), Lsu = lump(3, REC.surfaces), Lve = lump(4, REC.verts), Lsi = lump(11, REC.sides), Lbr = lump(12, REC.brushes), Lmo = lump(13, REC.models), Len = lump(14, 1), Lte = lump(22, REC.terrain), Lst = lump(25, REC.statics);
  const shaders = Array.from({ length: Lsh.n }, (_, i) => { const o = Lsh.o + i * REC.shaders; return { name: str(o, 64).replace(/^textures\//i, ''), flags: i32(o + 64), contents: i32(o + 68) }; });
  /* q3map2 does not write the detail flag. Structural brushes make the tree's solid leaves, so they show up there; detail brushes never do. */
  const Lle = lump(8, version <= 17 ? 56 : 64), Llb = lump(6, 4), step = version <= 17 ? 56 : 64, solidBrush = new Set<number>(); for (let i = 0; i < Lle.n; i++) if (i32(Lle.o + i * step) === -1) for (let k = 0, f = i32(Lle.o + i * step + 40), n = i32(Lle.o + i * step + 44); k < n; k++) if (f + k < Llb.n) solidBrush.add(i32(Llb.o + (f + k) * 4));
  const guess = opt.guessDetail || !shaders.some(s => s.contents & DETAIL);
  const none = { name: 'common/caulk', flags: 0, contents: 0 }, planeAt = (i: number) => ({ n: v3(Lpl.o + i * 16), d: f32(Lpl.o + i * 16 + 12) });
  const vert = (i: number) => { const o = Lve.o + i * REC.verts; return { p: v3(o), uv: [f32(o + 12), f32(o + 16)] as V2 }; };
  const stats = { brushes: 0, detail: 0, faces: 0, aligned: 0, patches: 0, terrain: 0, models: 0, props: 0 }, objs: Obj[] = []; let id = 1, ord = 0;

  const ents: Entity[] = []; const text = latin1(buf.subarray(Len.o, Len.o + Len.l)).replace(/\0[\s\S]*$/, ''), re = /\{|\}|"([^"]*)"\s*"([^"]*)"/g; let cur: Entity | null = null, m: RegExpExecArray | null;
  while ((m = re.exec(text))) { if (m[0] === '{') cur = { t: 'ent', id: id++, ord: ord++, kv: [] }; else if (m[0] === '}') { if (cur) ents.push(cur); cur = null; } else cur?.kv.push([m[1], m[2]]); }
  if (!ents.length) ents.push({ t: 'ent', id: id++, ord: ord++, kv: [['classname', 'worldspawn']] });

  const props: Box[] = [];
  if (opt.props) for (let i = 0; i < Lst.n; i++) { const o = Lst.o + i * REC.statics, list = opt.props(str(o, 128)); if (!list) continue; const at = v3(o + 128), R = anglesToMatrix(v3(o + 140)), k = f32(o + 152); for (const b of list) props.push(boxOf(solidOf(b.faces.map(planeOf)).polys.flatMap(p => p.v.map(q => add(at, apply(R, [q[0] * k, q[1] * k, q[2] * k])))))); }
  const grid = new Map<string, Box[]>(), cell = (p: V3) => p.map(v => Math.floor(v / 256)).join(); for (const b of props) { const c = b.min.map((v, i) => (v + b.max[i]) / 2) as V3; for (const dx of [-8, 8]) for (const dy of [-8, 8]) for (const dz of [-8, 8]) { const k = cell(add(c, [dx, dy, dz])), l = grid.get(k); if (!l) grid.set(k, [b]); else if (l[l.length - 1] !== b) l.push(b); } }
  const isProp = (b: Box) => (grid.get(cell(b.min.map((v, i) => (v + b.max[i]) / 2) as V3)) || []).some(q => q.min.every((v, i) => Math.abs(v - b.min[i]) < 1.5 && Math.abs(q.max[i] - b.max[i]) < 1.5));

  /** The compiler divides a surface into steps of its density, rounded up, but at most 127. The largest density that gives this count was the one asked for. */
  const density = (q: number, v: V3[], n: V3): number | null => { if (i32(q + 28) < 0) return null; const a = n.map(Math.abs), z = a[2] >= a[0] && a[2] >= a[1] ? 2 : a[0] >= a[1] ? 0 : 1, e = [0, 1, 2].filter(k => k !== z).map(k => Math.max(...v.map(p => p[k])) - Math.min(...v.map(p => p[k]))), c = [i32(q + 40) - 1, i32(q + 44) - 1], fits = (d: number, x: number, k: number) => Math.min(127, Math.max(1, Math.ceil(x / d - 0.01))) === k; for (const d of [64, 32, 16, 8, 4, 2, 1]) if ((fits(d, e[0], c[0]) && fits(d, e[1], c[1])) || (fits(d, e[0], c[1]) && fits(d, e[1], c[0]))) return d < 16 ? d : null; return null; };
  const model = (mi: number, ent: Entity, origin: V3) => {
    const o = Lmo.o + mi * REC.models, fs = i32(o + 24), ns = i32(o + 28), fb = i32(o + 32), nb = i32(o + 36);
    /* What is drawn, by where it is. */ interface Drawn { sh: number; v: { p: V3; uv: V2 }[]; n: V3; c: V3; d: number | null; edge: V3[] | null }
    const flat = new Map<string, Drawn[]>(), CELL = 256, reach = (l: V3[]) => { const r: string[] = [], b = boxOf(l), [a, z] = [b.min, b.max].map((v, i) => v.map(x => Math.floor((x + (i ? 1 : -1)) / CELL))); for (let x = a[0]; x <= z[0]; x++) for (let y = a[1]; y <= z[1]; y++) for (let k = a[2]; k <= z[2]; k++) r.push(`${x},${y},${k}`); return r; };
    for (let s = fs; s < fs + ns && s < Lsu.n; s++) {
      const q = Lsu.o + s * REC.surfaces, sh = i32(q), type = i32(q + 8), fv = i32(q + 12), nv = i32(q + 16);
      if (type === 1) { const v = Array.from({ length: nv }, (_, i) => vert(fv + i)), n = v3(Lve.o + fv * REC.verts + 28); if (nv < 3) continue; const c: V3 = [0, 0, 0]; for (const x of v) for (let i = 0; i < 3; i++) c[i] += x.p[i] / nv; const nn = planeNormal(v.map(x => x.p), n), r: Drawn = { sh, v, n: nn, c, d: density(q, v.map(x => x.p), nn), edge: null }; for (const k of reach(v.map(x => x.p))) { const l = flat.get(k); if (l) l.push(r); else flat.set(k, [r]); } }
      else if (type === 2) { const w = i32(q + 96), h = i32(q + 100), S = shaders[sh] || none; if (w * h !== nv || w < 3 || h < 3) continue; const pts = []; for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { const x = vert(fv + j * w + i); pts.push({ p: add(x.p, origin), uv: x.uv }); } objs.push({ t: 'patch', id: id++, ord: ord++, ent: ent.id, tex: S.name, w, h, c: S.contents, f: S.flags, v: 0, ext: '', pts }); stats.patches++; }
    }
    const lo = emptyBox();
    for (let b = fb; b < fb + nb && b < Lbr.n; b++) {
      const q = Lbr.o + b * REC.brushes, first = i32(q), n = i32(q + 4), sides = Array.from({ length: n }, (_, i) => ({ pl: planeAt(i32(Lsi.o + (first + i) * REC.sides)), sh: i32(Lsi.o + (first + i) * REC.sides + 4) })), s = solidOf(sides.map(x => x.pl)); if (s.polys.length < 4) continue;
      if (!mi && s.polys.every(p => /^common\/.*clip/i.test(shaders[sides[p.face].sh]?.name || '')) && isProp(s.box)) { stats.props++; continue; }
      grow(grow(lo, s.box.min), s.box.max); const det = guess ? !mi && !solidBrush.has(b) : !!((shaders[i32(q + 8)] || none).contents & DETAIL); if (det) stats.detail++;
      const faces = s.polys.map(p => { const S = shaders[sides[p.face].sh] || none, f = faceFrom(p.v.map(v => add(v, origin)), S.name, { c: det ? S.contents | DETAIL : S.contents, f: S.flags, ext: det ? '+surfaceparm detail' : '' }); stats.faces++; const a = align(p, sides[p.face].sh, S.name); if (a) { Object.assign(f, a.fit); if (a.d) f.ext = withDensity(f.ext, a.d); stats.aligned++; } return f; });
      objs.push({ t: 'brush', id: id++, ord: ord++, ent: ent.id, faces }); stats.brushes++;
    }
    /** The picture of a side lies as on the surface that covers most of it. The compiler cuts off what is hidden and joins what fits, so neither has the outline of the other. */
    function align(p: Poly, sh: number, name: string) {
      const dd = dot(p.n, p.v[0]), near = new Set<Drawn>(); let best: Drawn | null = null, most = 0.5; for (const k of reach(p.v)) for (const r of flat.get(k) || []) near.add(r);
      for (const r of near) { if ((shaders[r.sh] || none).name !== name || dot(p.n, r.n) < 0.995 || r.v.every(x => Math.abs(dot(p.n, x.p) - dd) > 0.6)) continue; const a = covered(p, r.edge ||= hull(r.v.map(x => x.p), r.n)) * (r.sh === sh ? 1.001 : 1); if (a > most) { most = a; best = r; } }
      if (!best) return null; const V = best.v, W = opt.size(name); let a = 0, tri: [number, number, number] | null = null;
      for (let j = 1; j < V.length; j++) for (let k = j + 1; k < V.length; k++) { const s = len(cross(sub(V[j].p, V[0].p), sub(V[k].p, V[0].p))); if (s > a) { a = s; tri = [0, j, k]; } }
      const fit = tri && fitTexture(p.n, tri.map(i => add(V[i].p, origin)), tri.map(i => [V[i].uv[0] * W[0], V[i].uv[1] * W[1]])); return fit && { fit, d: best.d };
    }
    return lo;
  };
  for (const e of ents) {
    objs.push(e); const cls = (e.kv.find(k => k[0] === 'classname') || ['', ''])[1], mk = e.kv.find(k => k[0] === 'model' && /^\*\d+$/.test(k[1]));
    if (cls === 'worldspawn') model(0, e, [0, 0, 0]);
    else if (mk) { const mi = Number(mk[1].slice(1)), org = vecOf(e.kv.find(k => k[0] === 'origin')?.[1]) || [0, 0, 0]; if (mi >= Lmo.n) continue; const b = model(mi, e, org); e.kv = e.kv.filter(k => k !== mk && k[0] !== 'origin'); if (b.min.some((v, i) => Number.isFinite(v) && Math.abs(v + b.max[i]) > 1) && org.some(v => v)) objs.push({ t: 'brush', id: id++, ord: ord++, ent: e.id, faces: boxFaces(sub(org, [8, 8, 8]), add(org, [8, 8, 8]), 'common/origin') }); }
  }
  const world = ents.find(e => e.kv.some(k => k[0] === 'classname' && k[1] === 'worldspawn')) || ents[0];
  for (let i = 0; i < Lte.n; i++) {
    const o = Lte.o + i * REC.terrain, x = d.getInt8(o + 36) * 64, y = d.getInt8(o + 37) * 64, z = d.getInt16(o + 38, true), S = shaders[d.getUint16(o + 40, true)] || none, uv = Array.from({ length: 8 }, (_, k) => f32(o + 4 + k * 4)), heights = Array.from({ length: 81 }, (_, k) => buf[o + 304 + k] * 2);
    const a = [uv[4] - uv[0], uv[5] - uv[1]], l = Math.hypot(a[0], a[1]) || 1, size = 512 / l;
    /* A picture that was mirrored turns the other way from east to north. */ const back = a[0] * (uv[3] - uv[1]) - a[1] * (uv[2] - uv[0]) > 1e-6;
    const cell: TerrainCell = { flags: [0, 0], tex: S.name, shift: [uv[0] * size, uv[1] * size], rot: Math.round(Math.atan2(a[1], back ? -a[0] : a[0]) * 18000 / Math.PI) / 100, size, scale: [back ? -1 : 1, 1], c: 0, f: S.flags, v: 0, ext: '' };
    objs.push({ t: 'terrain', id: id++, ord: ord++, ent: world.id, w: 9, h: 9, flags: 0, origin: [x, y, z], cells: [0, 1, 2, 3].map(() => ({ ...cell })), heights, marks: holes((r, n) => d.getUint16(o + 52 + r * 126 + (n - 1) * 2, true), !!(buf[o] & 0x80)) } as Terrain); stats.terrain++;
  }
  for (let i = 0; i < Lst.n; i++) { const o = Lst.o + i * REC.statics, mo = str(o, 128), a = v3(o + 140), r = (v: number) => String(Math.round(v * 100) / 100), cn = opt.className?.(mo) || 'static_' + mo.replace(/^.*\//, '').replace(/\.tik$/i, ''); objs.push({ t: 'ent', id: id++, ord: ord++, kv: [['classname', cn], ['model', mo], ['origin', v3(o + 128).map(r).join(' ')], ...(a[0] || a[2] ? [['angles', a.map(r).join(' ')] as [string, string]] : a[1] ? [['angle', r(a[1])] as [string, string]] : []), ['scale', r(f32(o + 152))]] }); stats.models++; }
  if (stats.terrain) notes.push('Terrain comes back as separate 512-unit patches.');
  if (guess && stats.brushes > 100) notes.push('Detail flags were worked out from the compiled tree.');
  notes.push('Groups, hint brushes and manual vis blocks are not stored in a .bsp and cannot come back.');
  return { map: { objs, tail: '\n', eol: '\n' }, notes, stats };
}
/** A patch is two big triangles, halved six times. The 32 nodes of the last level carry a bit for each of their
 *  two triangles when it is cut out. Checked against EA's sources: all 48,484 comparable triangles agree. */
function holes(node: (root: number, n: number) => number, alt: boolean) {
  const cut = Array.from({ length: 81 }, () => [false, false]), C: V2[] = [[0, 0], [8, 0], [8, 8], [0, 8]];
  const go = (r: number, n: number, a: V2, b: V2, c: V2) => { const m: V2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], kids: [V2, V2, V2][] = [[m, a, b], [m, c, a]]; kids.forEach((k, i) => { if (n < 32) return go(r, n * 2 + i, ...k); if (!(node(r, n) & (i ? 0x1000 : 0x2000))) return; const x = (k[0][0] + k[1][0] + k[2][0]) / 3, y = (k[0][1] + k[1][1] + k[2][1]) / 3, X = Math.floor(x), Y = Math.floor(y); cut[Y * 9 + X][(X + Y) & 1 ? (y - Y > 0.5 ? 0 : 1) : (y - Y > 0.5 ? 1 : 0)] = true; }); };
  for (const r of [0, 1]) { const a = ((alt ? 0 : 1) + 2 * (r ^ 1)) % 4; go(r, 1, C[a], C[(a + 1) % 4], C[(a + 3) % 4]); }
  return cut.map(([a, b]) => `( ${a ? 'nodraw ' : ''}) ( ${b ? 'nodraw ' : ''})`);
}
function planeNormal(p: V3[], like: V3): V3 { let b: V3 = [0, 0, 0]; for (let i = 1; i < p.length - 1; i++) { let c = cross(sub(p[i], p[0]), sub(p[i + 1], p[0])); if (dot(c, like) < 0) c = [-c[0], -c[1], -c[2]]; b = add(b, c); } const l = len(b); return l > 1e-6 ? [b[0] / l, b[1] / l, b[2] / l] : like; }
/** Corner points around their centre: enough for the convex pieces the compiler writes. */
/** How much of a side an outline in the same plane covers. */
function covered(p: Poly, l: V3[]): number {
  for (let i = 0; i < p.v.length && l.length > 2; i++) { const a = p.v[i], e = cross(p.n, sub(p.v[(i + 1) % p.v.length], a)), at = l.map(q => dot(e, sub(q, a))), r: V3[] = []; for (let k = 0; k < l.length; k++) { const m = (k + 1) % l.length; if (at[k] >= 0) r.push(l[k]); if ((at[k] >= 0) !== (at[m] >= 0)) { const t = at[k] / (at[k] - at[m]); r.push(add(l[k], sub(l[m], l[k]).map(x => x * t) as V3)); } } l = r; }
  let s: V3 = [0, 0, 0]; for (let k = 2; k < l.length; k++) s = add(s, cross(sub(l[k - 1], l[0]), sub(l[k], l[0]))); return Math.abs(dot(s, p.n)) / 2;
}
function hull(p: V3[], n: V3) { const c = p.reduce<V3>((s, v) => [s[0] + v[0] / p.length, s[1] + v[1] / p.length, s[2] + v[2] / p.length], [0, 0, 0]), u = sub(p[0], c), l = len(u) || 1, U: V3 = [u[0] / l, u[1] / l, u[2] / l], W = cross(n, U), an = (q: V3) => Math.atan2(dot(sub(q, c), W), dot(sub(q, c), U)); return [...p].sort((a, b) => an(a) - an(b)); }
