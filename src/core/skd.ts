/** Writes the game's own model files: an .skd mesh on a single bone, the .skc frame that poses it and the .tik that names both. The layout follows from EA's files, which model.ts reads. */
import type { V3 } from './vec.ts';
/** `pos` in the units of the file. */
export interface SkdSurface { name: string; shader: string; pos: number[]; nrm: number[]; uv: number[]; idx: number[] }
/** EA's largest surface has 990 points and 1312 triangles. */
export const POINTS = 990, SIDES = 1300, SCALE = 0.52;
/** EA's largest model has 24 surfaces. With 27 the game writes past the end of a list and crashes. */
export const SURFACES = 24;
/** Cuts a surface into pieces the game can hold. */
export function pieces(s: SkdSurface): SkdSurface[] {
  const out: SkdSurface[] = []; let map = new Map<number, number>(), c: SkdSurface | null = null;
  for (let t = 0; t < s.idx.length; t += 3) { const v = s.idx.slice(t, t + 3), extra = new Set(v.filter(i => !map.has(i))).size; if (!c || map.size + extra > POINTS || c.idx.length / 3 >= SIDES) { map = new Map(); c = { name: `${s.name}_${out.length}`, shader: s.shader, pos: [], nrm: [], uv: [], idx: [] }; out.push(c); } for (const i of v) { let n = map.get(i); if (n === undefined) { map.set(i, n = map.size); c.pos.push(...s.pos.slice(i * 3, i * 3 + 3)); c.nrm.push(...s.nrm.slice(i * 3, i * 3 + 3)); c.uv.push(...s.uv.slice(i * 2, i * 2 + 2)); } c.idx.push(n); } }
  if (out.length === 1) out[0].name = s.name; return out;
}
class Out { b = new Uint8Array(1 << 16); d = new DataView(this.b.buffer); n = 0;
  private room(k: number) { if (this.n + k > this.b.length) { const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b); this.b = b; this.d = new DataView(b.buffer); } }
  i(...v: number[]) { this.room(v.length * 4); for (const x of v) { this.d.setInt32(this.n, x, true); this.n += 4; } } f(...v: number[]) { this.room(v.length * 4); for (const x of v) { this.d.setFloat32(this.n, x, true); this.n += 4; } }
  s(t: string, k: number) { this.room(k); for (let i = 0; i < Math.min(t.length, k - 1); i++) this.b[this.n + i] = t.charCodeAt(i); this.n += k; } set(at: number, v: number) { this.d.setInt32(at, v, true); } get done() { return this.b.slice(0, this.n); } }
export function writeSkd(name: string, l: SkdSurface[]): Uint8Array {
  const o = new Out(); o.s('SKMD', 5); o.n = 4; o.i(5); o.s(name + '.skd', 64); o.i(l.length, 1, 148, 264, 0); o.i(...new Array(10).fill(1)); o.i(0, 0, 0, 0);
  o.s('root', 32); o.s('worldbone', 32); o.i(1, 84, 96, 116, 116); o.f(1, 1, 1); o.s('root rot', 9); o.s('root pos', 9); o.n = 264;
  for (const s of l) {
    const at = o.n, nt = s.idx.length / 3, nv = s.pos.length / 3; o.s('SKL ', 5); o.n = at + 4; o.s(s.name, 64); o.i(nt, nv, 0, 100, 100 + nt * 12); const c = 100 + nt * 12 + nv * 48; o.i(c, c + nv * 8, c + nv * 4); o.i(...s.idx);
    for (let v = 0; v < nv; v++) { o.f(s.nrm[v * 3], s.nrm[v * 3 + 1], s.nrm[v * 3 + 2], s.uv[v * 2], s.uv[v * 2 + 1]); o.i(1, 0, 0); o.f(1, s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]); }
    /* Which point to fall back to from afar, and from which step on. All stay at every distance. */ o.i(...new Array(nv).fill(0), ...new Array(nv).fill(1));
  }
  for (const k of [88, 136, 144]) o.set(k, o.n); return o.done;
}
export function writeSkc(min: V3, max: V3): Uint8Array {
  const o = new Out(); o.s('SKAN', 5); o.n = 4; o.i(13, 0, 192); o.f(1 / 30, 0, 0, 0, 0); o.i(2, 128, 1); o.f(...min, ...max, Math.hypot(...min.map((v, i) => Math.max(Math.abs(v), Math.abs(max[i])))), 0, 0, 0, 0); o.i(96); o.f(0, 0, 0, 0, 0, 0, 0, 1); o.s('root pos', 32); o.s('root rot', 32); return o.done;
}
export const tikOf = (name: string, l: SkdSurface[], min: V3, max: V3, doc: string) => `TIKI
setup
{
	scale ${SCALE}
	path models/static/${name}
	skelmodel ${name}.skd
${l.map(s => `	surface ${s.name} shader ${s.shader}`).join('\n')}
}

animations
{
	idle     ${name}.skc
}

/*QUAKED static_${name} (0.5 0.0 0.5) (${min.map(Math.round).join(' ')}) (${max.map(Math.round).join(' ')})
${doc}
*/
`;
