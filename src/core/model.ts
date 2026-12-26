/** Static models: .tik definitions, .skd meshes and the .skc frame that poses them. */
import type { V3 } from './vec.ts';
import { add, dot } from './vec.ts';
export interface ModelMesh { scale: number; surfaces: { shader: string; pos: number[]; nrm: number[]; uv: number[]; idx: number[] }[]; min: V3; max: V3; /** It can drive, so the game sets it on its wheels. */ drives?: boolean }
/** `parts` are the meshes that make up the model: a soldier is a uniform, a head, hands and gear on one skeleton. */
export interface Tik { scale: number; parts: string[]; anim?: string; shaders: Map<string, string>; quaked?: string; /** The weapon asked for, or else the one the definition arms it with. */ weapon?: string }
/** What an entity asks of its model. `anim` is the name of a pose, `weapon`, `headmodel` and `headskin` choose among the parts. */
export type Looks = Partial<Record<'anim' | 'weapon' | 'headmodel' | 'headskin', string>>;
type Q = [number, number, number, number];
/** Whichever comment starts first counts: EA writes lines like //*** which open no block. */
const strip = (s: string) => s.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m[1] === '*' ? ' ' : '');
/** Puts the files a definition includes in their place. */
export function expandTik(s: string, read: (name: string) => string | null, depth = 0): string {
  return depth > 6 ? s : (depth ? s : strip(s)).replace(/^[ \t]*\$include[ \t]+"?([^\s"]+)"?.*$/gim, (_, f) => { const t = read(f); return t === null ? '' : '\n' + expandTik(strip(t), read, depth + 1) + '\n'; });
}
export function parseTik(src: string, looks: Looks = {}): Tik {
  const quaked = /\/\*QUAKED\s+(\S+)/.exec(src)?.[1], t: Tik = { scale: 1, parts: [], shaders: new Map(), quaked }, s = strip(src), want = (looks.anim || 'idle').toLowerCase(); let path = '', anims = false, first = '', idle = '', named = '';
  const chosen = new Map<string, string>(); for (const k of ['weapon', 'headmodel', 'headskin'] as const) if (looks[k]) chosen.set(k, looks[k]!.toLowerCase());
  if (!chosen.has('weapon')) { const w = /^\s*weapon\s+(?:"([^"]+)"|(\S+))/im.exec(s); if (w) chosen.set('weapon', (w[1] || w[2]).toLowerCase()); }
  /** One entry per open bracket: does what is inside count? */
  const open: boolean[] = []; let next = true;
  for (const l of s.split('\n')) for (const part of l.split(/([{}])/)) {
    if (part === '{') { open.push(next && open.every(Boolean)); next = true; continue; } if (part === '}') { open.pop(); next = true; continue; }
    const w = [...part.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]), k = (w[0] || '').toLowerCase(); if (!k) continue;
    if (k === 'case') { const key = (w[1] || '').toLowerCase(), v = w.slice(2).map(x => x.toLowerCase()); if (!open.every(Boolean)) continue; if (!chosen.has(key) && v.length) chosen.set(key, v[0]); next = v.includes(chosen.get(key) || ''); continue; }
    if (!open.every(Boolean)) continue; if (k === 'animations') anims = true;
    if (k === 'path' || k === '$path') path = w[1] || ''; else if (!anims && k === 'scale') t.scale = Number(w[1]) || 1;
    else if (k === 'skelmodel' && w[1]) { const f = join(path, w[1]); if (!t.parts.some(x => x.toLowerCase() === f.toLowerCase())) t.parts.push(f); }
    else if (k === 'surface' && w[2]?.toLowerCase() === 'shader' && w[3]) t.shaders.set(w[1].toLowerCase(), w[3]);
    else if (anims && /\.skc$/i.test(w[1] || '')) { const f = join(path, w[1]); first ||= f; if (k === 'idle') idle ||= f; if (k === want) named ||= f; }
  }
  t.anim = named || idle || first || undefined; t.weapon = chosen.get('weapon'); return t;
}
const join = (p: string, f: string) => (/^models\//i.test(f) || !p ? f : `${p}/${f}`).replace(/\/+/g, '/');
const conj = (q: Q, v: V3): V3 => { const [x, y, z, w] = q, u: V3 = [x, y, z], uv = dot(u, v), uu = dot(u, u), c: V3 = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]]; return [0, 1, 2].map(i => 2 * uv * u[i] + (w * w - uu) * v[i] + 2 * w * c[i]) as V3; };
const qmul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const FLIP: Q = [0, 1, 0, 0];
const inv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const slerp = (a: Q, b: Q, t: number): Q => { let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = c < 0 ? -1 : 1; c *= s; const h = Math.acos(Math.min(1, c)), k = Math.sin(h), x = k < 1e-4 ? 1 - t : Math.sin((1 - t) * h) / k, y = (k < 1e-4 ? t : Math.sin(t * h) / k) * s; return a.map((v, i) => v * x + b[i] * y) as Q; };
/** Turns `bend` of the way (at most `most` degrees) towards another bone, and `spin` of its turn about its own length. */
const follow = (from: Q, to: Q, bend: number, most: number, spin: number): Q => { const r = qmul(inv(from), to), l = Math.hypot(r[0], r[3]), one: Q = [0, 0, 0, 1], turn: Q = l < 1e-6 ? one : [r[0] / l, 0, 0, r[3] / l], lean = qmul(r, inv(turn)), a = 2 * Math.acos(Math.min(1, Math.abs(lean[3]))) * 180 / Math.PI; return qmul(from, qmul(slerp(one, lean, a > 1e-3 ? Math.min(bend, most / a) : bend), slerp(one, turn, spin))); };
export interface Bone { q: Q; p: V3 }
/** Definitions may name several surfaces at once: gun*. */
const shaderFor = (t: Tik, name: string) => t.shaders.get(name) || [...t.shaders].find(([k]) => k.endsWith('*') && name.startsWith(k.slice(0, -1)))?.[1] || t.shaders.get('all') || name;
/** Puts a model where a bone of another one is, in that one's scale. */
export function hang(m: ModelMesh, at: Bone, scale: number): ModelMesh {
  const k = m.scale / scale, min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity], surfaces = m.surfaces.map(s => { const pos: number[] = [], nrm: number[] = []; for (let i = 0; i < s.pos.length; i += 3) { const p = add(at.p, conj(at.q, [s.pos[i] * k, s.pos[i + 1] * k, s.pos[i + 2] * k])); pos.push(...p); nrm.push(...conj(at.q, [s.nrm[i], s.nrm[i + 1], s.nrm[i + 2]])); for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], p[j]); max[j] = Math.max(max[j], p[j]); } } return { ...s, pos, nrm }; });
  return { scale, surfaces, min, max };
}
/** `seen` is told every bone's name and place, for tests. */
export function readSkd(b: Uint8Array, skc: Uint8Array | null, tik: Tik, seen?: (name: string, b: Bone) => void): ModelMesh {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), i32 = (o: number) => d.getInt32(o, true), f32 = (o: number) => d.getFloat32(o, true), str = (o: number, n = 64) => { let s = ''; for (let i = 0; i < n && b[o + i]; i++) s += String.fromCharCode(b[o + i]); return s; };
  if (str(0, 4) !== 'SKMD') throw new Error('not a .skd model'); const ns = i32(72), nb = i32(76), ob = i32(80), chan = new Map<string, number[]>();
  if (skc) { const c = new DataView(skc.buffer, skc.byteOffset, skc.byteLength), n = c.getInt32(36, true), names = c.getInt32(40, true), of = c.getInt32(92, true); for (let i = 0; i < n; i++) { let s = ''; for (let k = 0; k < 32 && skc[names + i * 32 + k]; k++) s += String.fromCharCode(skc[names + i * 32 + k]); chan.set(s.toLowerCase(), [0, 4, 8, 12].map(k => c.getFloat32(of + i * 16 + k, true))); } }
  const bones: Bone[] = [], names = new Map<string, number>(); let o = ob;
  for (let i = 0; i < nb; i++) {
    const name = str(o, 32).toLowerCase(), parent = names.get(str(o + 32, 32).toLowerCase()), type = i32(o + 64), base = o + i32(o + 68), at = (k: number): V3 => [f32(base + k * 4), f32(base + k * 4 + 4), f32(base + k * 4 + 8)];
    // legs (2 to 4) are bent by where the foot stands, but the file also states the turn of each joint
    const leg = type >= 2 && type <= 4, rot = (leg && chan.get(name + ' rotfk')) || chan.get(name + ' rot'), pos = leg ? undefined : chan.get(name + ' pos'), up = parent === undefined ? null : bones[parent];
    let q: Q = rot ? [-rot[0], -rot[1], -rot[2], rot[3]] : [0, 0, 0, 1], p: V3 = pos ? [pos[0], pos[1], pos[2]] : type === 1 ? [0, 0, 0] : at(type === 2 ? 4 : type === 5 ? 3 : type === 6 ? 1 : 0);
    if (up) { p = add(up.p, conj(up.q, p)); q = qmul(up.q, q); }
    if (type >= 5) { // helpers that keep sleeves and knees round: they follow part of the way
      const refs: Bone[] = []; for (let r = o + i32(o + 76), e = o + i32(o + 80); r < e;) { const n = str(r, e - r); r += n.length + 1; const x = names.get(n.toLowerCase()); if (x !== undefined) refs.push(bones[x]); }
      const kind = type === 5 ? i32(base + 36) : 0; // 0 shoulder, 1 hip, 2 ankle: the last two point the other way
      if (type === 5 && refs[0] && up) q = follow(kind ? qmul(up.q, FLIP) : up.q, kind === 2 ? qmul(refs[0].q, FLIP) : refs[0].q, f32(base), f32(base + 4), f32(base + 8)); else if (type === 6 && refs[1]) q = slerp(refs[0].q, refs[1].q, f32(base));
    }
    names.set(name, i); bones.push({ q, p }); o += i32(o + 80);
  }
  if (seen) for (const [n, i] of names) seen(n, bones[i]);
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity], surfaces: ModelMesh['surfaces'] = []; o = i32(84);
  for (let s = 0; s < ns; s++) {
    const name = str(o + 4).toLowerCase(), nt = i32(o + 68), nv = i32(o + 72), ot = o + i32(o + 80), S = { shader: shaderFor(tik, name), pos: [] as number[], nrm: [] as number[], uv: [] as number[], idx: [] as number[] }; let v = o + i32(o + 84);
    for (let i = 0; i < nt * 3; i++) S.idx.push(i32(ot + i * 4));
    for (let i = 0; i < nv; i++) {
      const nw = i32(v + 20), nm = i32(v + 24), n: V3 = [f32(v), f32(v + 4), f32(v + 8)]; S.uv.push(f32(v + 12), f32(v + 16)); let p: V3 = [0, 0, 0], w = v + 28 + nm * 16, first = -1;
      for (let k = 0; k < nw; k++, w += 20) { const B = bones[i32(w)] || { q: [0, 0, 0, 1], p: [0, 0, 0] }, wt = f32(w + 4), q = add(B.p, conj(B.q, [f32(w + 8), f32(w + 12), f32(w + 16)])); if (first < 0) first = i32(w); p = [p[0] + q[0] * wt, p[1] + q[1] * wt, p[2] + q[2] * wt]; }
      const N = bones[first] ? conj(bones[first].q, n) : n; S.pos.push(...p); S.nrm.push(...N); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); } v = w;
    }
    surfaces.push(S); const next = i32(o + 92); if (next <= 0) break; o += next;
  }
  return { scale: tik.scale, surfaces, min, max };
}
/** Leaves that show both sides are lit as if they pointed away from the middle of what they hang on. These are the directions MOHlight uses then. */
export const isLeafy = (model: string, two: boolean) => two && /tree_|bush_/i.test(model);
export function leafDirections(s: { pos: number[]; nrm: number[]; idx: number[] }): number[] {
  const n = s.pos.length / 3, sum = new Float64Array(n * 3), k = new Uint32Array(n), out = [...s.nrm]; for (let t = 0; t < s.idx.length; t += 3) { const c = [0, 1, 2].map(q => s.pos[s.idx[t] * 3 + q] + s.pos[s.idx[t + 1] * 3 + q] + s.pos[s.idx[t + 2] * 3 + q]); for (let j = 0; j < 3; j++) { const v = s.idx[t + j]; k[v] += 3; for (let q = 0; q < 3; q++) sum[v * 3 + q] += c[q]; } }
  for (let v = 0; v < n; v++) if (k[v]) { const d = [0, 1, 2].map(q => s.pos[v * 3 + q] - sum[v * 3 + q] / k[v]), l = Math.hypot(...d); if (l > 1e-6) for (let q = 0; q < 3; q++) out[v * 3 + q] = d[q] / l; } return out;
}
/** Several meshes on one skeleton as one model. */
export function joinModels(l: ModelMesh[]): ModelMesh { const ends = (k: 'min' | 'max', f: (...n: number[]) => number) => [0, 1, 2].map(i => f(...l.map(m => m[k][i]))) as V3; return { scale: l[0].scale, surfaces: l.flatMap(m => m.surfaces), min: ends('min', Math.min), max: ends('max', Math.max) }; }
/** A model's name with what its entity asks of it, as one key: `human/x.tik?weapon=MP40`. */
export const withLooks = (name: string, l: Looks) => { const q = Object.entries(l).filter(e => e[1]).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&'); return q ? `${name}?${q}` : name; };
export const looksOf = (key: string): [string, Looks] => { const i = key.indexOf('?'); return i < 0 ? [key, {}] : [key.slice(0, i), Object.fromEntries(key.slice(i + 1).split('&').map(x => { const j = x.indexOf('='); return [x.slice(0, j), decodeURIComponent(x.slice(j + 1))]; }))]; };
