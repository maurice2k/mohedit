/** The Curves tool: drawing new ones, dragging their points, and what the panel does to them. The geometry is in core/curves.ts. */
import * as THREE from 'three';
import type { Editor } from './editor.ts';
import { ui, say, fail } from './state.svelte.ts';
import type { Hit, World } from './scene.ts';
import type { Doc } from '../core/doc.ts';
import type { Build } from '../core/build-tools.ts';
import { geo } from '../core/space.ts';
import { gripsOf, keyOf } from '../core/corners.ts';
import { solid } from '../core/geom.ts';
import { num, type Obj, type Patch } from '../core/map.ts';
import { addCurve, addLines, axisFor, bendAxes, bendNets, cap, curveShape, insideOut, isCurve, look, MOST, movePoints, pointAt, removeLines, runOf, setLook, surfaceAt, turnNet, withNet, withSmooth, withSolid, type CapKind, type CurveOptions, type Net, type TexLook, type Way } from '../core/curves.ts';
import { thickenOnce, thickness } from '../core/thick.ts';
import { around, taken } from '../core/doubles.ts';
import { add, clamp, cross, len, mul, norm, snap, sub, type Box, type V2, type V3 } from '../core/vec.ts';

/** What this needs of the editor. */
interface Held { kind: string; x: number; y: number; moved: boolean; button: number; up?: boolean; hit?: Hit | null; pivot?: V3; pts?: Grip }
interface Host {
  doc: Doc; world: World; tools: Build; as: { size(t: string): V2; info: Map<string, unknown>; need(l: string[]): Promise<void> }; pos: V3; drag: Held | null; dots: THREE.Points; band: HTMLElement;
  size(): { w: number; h: number }; point(e: At, h: number, ax?: number): V3 | null; pick(e: PointerEvent): Hit | null; onScreen(p: V3): V2 | null; dir(): V3;
  showTmp(l: number[], bad?: boolean): void; showTag(e: PointerEvent, t: string): void; clearTmp(): void; select(ids: number[]): void; refreshSel(): void; changed(): void; redraw(): void; groupOf(o: Obj, one: boolean): number[]; clickOn(o: Obj): void;
}
type At = { clientX: number; clientY: number };
/** Points being dragged: which ones, the one held, places to catch on, and the last way that worked. */
interface Grip { keys: Set<string>; at: V3[]; p: V3; near: V3[] | null; good: V3; why: string }
interface Draft { a: V2; b: V2; z: number; h: number; base: number; pull: boolean; y0?: number }
const AXIS = { '3d': 2, top: 2, front: 1, side: 0 } as const, REACH = 512;
/** Lines on the surface itself, so that a new shape looks round while it is drawn. */
const wire = (n: Net): number[] => { const r: number[] = [], S = 6, run = (m: number, at: (t: number) => V3) => { let q = at(0); for (let k = 1; k <= m * S; k++) { const p = at(k / S); r.push(...q, ...p); q = p; } }; for (let i = 0; i <= (n.w - 1) / 2; i++) run((n.h - 1) / 2, t => surfaceAt(n, i, t)); for (let j = 0; j <= (n.h - 1) / 2; j++) run((n.w - 1) / 2, t => surfaceAt(n, t, j)); return r; };

export class CurveTool {
  private ed: Host; private picked = new Set<string>(); private hot = new Set<string>(); private draft: Draft | null = null;
  private net = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff9a6b', depthTest: false, transparent: true, opacity: 0.6 })); private mark = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffd933', depthTest: false, transparent: true })); private dots: THREE.Points;
  constructor(ed: Editor) { this.ed = ed as unknown as Host; this.dots = new THREE.Points(new THREE.BufferGeometry(), (this.ed.dots.material as THREE.ShaderMaterial).clone()); for (const o of this.things) { o.frustumCulled = false; o.renderOrder = 11; o.visible = false; } }
  get things(): THREE.Object3D[] { return [this.net, this.mark, this.dots]; }
  /** The chosen curves. */
  list(): Patch[] { return this.ed.doc.selected().filter(isCurve); }
  get points() { return this.picked.size; }
  forget() { this.picked.clear(); this.hot.clear(); }
  /** While the tool is on, the net stands in for the outline of a chosen curve. */
  outlined(ids: Set<number>): Set<number> { return ui.tool === 'curve' ? new Set([...ids].filter(i => !isCurve(this.ed.doc.objs.get(i)))) : ids; }

  /* ---- drawing new ones ---- */
  /** What the panel says, for a box of this size. R turns the shape: what lies then runs the other way, what stands faces another side. */
  private options(b: Box): CurveOptions {
    const c = ui.curve, kind = c.shape || 'pipe', lying = kind === 'half' ? c.run !== 'up' : kind === 'pipe' ? c.run === 'along' : kind === 'arch'; let axis = axisFor(kind, b), turn = c.turn; if (kind === 'pipe' && lying) axis = axisFor('half', b); if (kind === 'half' && !lying) axis = 2; if (lying) { axis = (axis ^ (turn & 1)) as 0 | 1; turn = c.run === 'under' ? 2 : 0; }
    return { round: c.round, axis, turn, inside: c.inside, caps: kind === 'arch' ? c.fill : c.caps, cols: c.cols, rows: c.rows, stand: c.stand };
  }
  private boxOf(d: Draft): Box { return { min: [Math.min(d.a[0], d.b[0]), Math.min(d.a[1], d.b[1]), d.z], max: [Math.max(d.a[0], d.b[0]), Math.max(d.a[1], d.b[1]), d.z + d.h] }; }
  private preview(b: Box) { const s = curveShape(ui.curve.shape || 'pipe', b, this.options(b)); this.ed.showTmp([...s.nets, ...s.caps].flatMap(wire)); }
  private async commit(b: Box) {
    /* How often the picture repeats depends on its size. */ if (!this.ed.as.info.has(ui.tex.toLowerCase())) { const f = this.draft; await this.ed.as.need([ui.tex]).catch(() => {}); if (this.draft !== f) return; }
    const kind = ui.curve.shape; this.draft = null; this.ed.clearTmp(); if (!kind) return; let ids: number[] = []; const o = this.options(b); if (!curveShape(kind, b, o).nets.length) return fail('That is too flat or too narrow for this shape.');
    this.ed.doc.edit('Curve', t => { ids = addCurve(t, this.ed.doc, kind, b, o, ui.tex, x => this.ed.as.size(x), n => this.ed.tools.freshGroup(n)); }); ui.curve.shape = ''; this.ed.select(ids); say('Drag its points to reshape it: orange ones lie on the surface, white ones pull it. Drag a line of the net to move a whole row. Shift moves up and down.');
  }
  private lies() { return ui.curve.shape === 'sheet' && !ui.curve.stand; }

  /* ---- points ---- */
  private handles(): Map<string, { p: V3; on: boolean }> { const r = new Map<string, { p: V3; on: boolean }>(); for (const o of this.list()) { for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) { const p = pointAt(o, i, j).p, k = keyOf(p), on = !(i & 1) && !(j & 1); if (!r.has(k) || on) r.set(k, { p, on }); } if (r.size > 4000) break; } return r; }
  /** What is under the cursor: a point, or a whole row or column of the net. In flat views points behind each other go together. */
  private gripAt(e: At): { p: V3; keys: string[] } | null {
    const flat = ui.view !== '3d', near = (p: V3) => { const s = this.ed.onScreen(p); return s ? Math.hypot(s[0] - e.clientX, s[1] - e.clientY) : Infinity; }, far = (p: V3) => flat ? 0 : len(sub(p, this.ed.pos)) * 0.002; let best: V3 | null = null, d = Infinity; const all = this.handles(); for (const { p } of all.values()) { const x = near(p); if (x <= 10 && x + far(p) < d) { d = x + far(p); best = p; } }
    if (best) { if (!flat) return { p: best, keys: [keyOf(best)] }; const [i, j] = [0, 1, 2].filter(k => k !== AXIS[ui.view]), b = best, keys = [...all].filter(([, { p }]) => Math.abs(p[i] - b[i]) < 0.2 && Math.abs(p[j] - b[j]) < 0.2).map(x => x[0]); return { p: best, keys }; }
    let row: { p: V3; keys: string[] } | null = null; d = 7; for (const o of this.list()) for (const way of ['w', 'h'] as Way[]) for (let k = 0; k < o[way]; k++) { const l = this.line(o, way, k); for (let m = 1; m < l.length; m++) { const a = this.ed.onScreen(l[m - 1]), b = this.ed.onScreen(l[m]); if (!a || !b) continue; const u = [b[0] - a[0], b[1] - a[1]], q = u[0] ** 2 + u[1] ** 2, t = q ? clamp(((e.clientX - a[0]) * u[0] + (e.clientY - a[1]) * u[1]) / q, 0, 1) : 0, x = Math.hypot(a[0] + u[0] * t - e.clientX, a[1] + u[1] * t - e.clientY); if (x < d) { d = x; row = { p: t < 0.5 ? l[m - 1] : l[m], keys: l.map(keyOf) }; } } } return row;
  }
  /** Column k (way w) or row k (way h) of a net. */
  private line(o: Net, way: Way, k: number): V3[] { return way === 'w' ? Array.from({ length: o.h }, (_, j) => pointAt(o, k, j).p) : Array.from({ length: o.w }, (_, i) => pointAt(o, i, k).p); }
  /** Corners of brushes and points of curves around, except what is being dragged. */
  private around(p: V3, own: Set<string>): V3[] { const r = new Map<string, V3>(); for (const o of this.ed.doc.objs.values()) { if ((o.t !== 'brush' && o.t !== 'patch') || this.ed.world.hide.has(o)) continue; const b = geo(o).box; if (b.min.some((v, i) => v > p[i] + REACH) || b.max.some((v, i) => v < p[i] - REACH)) continue; for (const q of o.t === 'brush' ? gripsOf(solid(o)).corners : o.pts.map(x => x.p)) { const k = keyOf(q); if (!own.has(k)) r.set(k, q); } if (r.size > 6000) break; } return [...r.values()]; }

  /* ---- mouse and keys. Each says whether it has dealt with it. ---- */
  down(e: PointerEvent, d: Held): void {
    if (this.draft?.pull) return; if (ui.curve.shape) { const flat = ui.view === 'front' || ui.view === 'side', h = ui.view === '3d' ? this.ed.pick(e) : null, z = h && h.n[2] > 0.9 ? Math.round(h.p[2] * 8) / 8 : 0, p = h && h.n[2] > 0.9 ? h.p : this.ed.point(e, z); if (!p) return; const s = p.map(v => snap(v, ui.grid)) as V3; void this.ed.as.need([ui.tex]).catch(() => {}); this.ed.drag = { ...d, kind: flat ? 'curveflat' : 'curverect', pivot: s }; if (!flat) this.draft = { a: [s[0], s[1]], b: [s[0], s[1]], z, h: 0, base: 0, pull: false }; return; }
    const H = this.gripAt(e); if (H) { const keys = H.keys.every(k => this.picked.has(k)) ? new Set(this.picked) : new Set(H.keys); this.ed.drag = { ...d, kind: 'curve', up: e.shiftKey, pts: { keys, at: [...this.handles()].filter(x => keys.has(x[0])).map(x => x[1].p), p: H.p, near: null, good: [0, 0, 0], why: '' } }; this.ed.doc.begin(); return; }
    const h = this.ed.pick(e), o = h && this.ed.doc.objs.get(h.id); if (e.shiftKey) { this.ed.drag = { ...d, kind: 'band', hit: h }; return; } if (o && isCurve(o) && !this.ed.doc.sel.ids.has(o.id)) { this.ed.select(this.ed.groupOf(o, e.altKey)); this.ed.drag = { ...d, kind: 'none' }; return; }
    this.ed.drag = { ...d, kind: ui.view === '3d' ? 'orbit' : 'pan', button: -2, hit: h, pivot: h?.p || this.ed.point(e, 0) || add(this.ed.pos, this.ed.dir().map(v => v * 600) as V3) };
  }
  move(e: PointerEvent): boolean {
    const D = this.ed.drag, f = this.draft; if (f?.pull) { f.y0 ??= e.clientY; f.h = Math.max(ui.grid, f.base + snap((f.y0 - e.clientY) * 0.7, ui.grid)); this.preview(this.boxOf(f)); this.ed.showTag(e, `Height ${num(f.h)}`); return true; }
    if (!D) { if (ui.curve.shape) return true; const k = new Set(this.gripAt(e)?.keys); ui.grab = k.size > 0; if (k.size !== this.hot.size || [...k].some(x => !this.hot.has(x))) { this.hot = k; this.ed.redraw(); } return true; }
    if (D.kind === 'bend') return true; if (!D.kind.startsWith('curve')) return false; if (!D.moved) return true;
    if (D.kind === 'curverect' && f) { const p = this.ed.point(e, f.z); if (!p) return true; f.b = [snap(p[0], ui.grid), snap(p[1], ui.grid)]; const b = this.boxOf(f); if (this.lies()) this.preview({ min: b.min, max: [b.max[0], b.max[1], b.min[2] + 1] }); else { const [x, y, X, Y] = [b.min[0], b.min[1], b.max[0], b.max[1]], z = f.z + 1; this.ed.showTmp([x, y, z, X, y, z, X, y, z, X, Y, z, X, Y, z, x, Y, z, x, Y, z, x, y, z]); } this.ed.showTag(e, `${num(b.max[0] - b.min[0])} × ${num(b.max[1] - b.min[1])}`); return true; }
    if (D.kind === 'curveflat') { const b = this.flatBox(e, D.pivot!); if (b) { this.preview(b); this.ed.showTag(e, b.max.map((v, i) => num(v - b.min[i])).join(' × ')); } return true; }
    if (D.pts) this.pull(e, D, D.pts); return true;
  }
  private flatBox(e: PointerEvent, a: V3): Box | null { const ax = AXIS[ui.view], p = this.ed.point(e, 0); if (!p) return null; const s = this.ed.world.selBox(this.ed.doc.sel), lo: V3 = [0, 0, 0], hi: V3 = [0, 0, 0]; for (let i = 0; i < 3; i++) if (i === ax) { lo[i] = s ? s.min[i] : -32; hi[i] = s && s.max[i] - s.min[i] >= 1 ? s.max[i] : lo[i] + 64; } else { const v = snap(p[i], ui.grid); lo[i] = Math.min(a[i], v); hi[i] = Math.max(a[i], v); } return { min: lo, max: hi }; }
  private pull(e: PointerEvent, D: Held, G: Grip) {
    const ax = AXIS[ui.view]; let raw: V3 = [0, 0, 0], hit: V3 | null = null; if (ui.view === '3d' && D.up) raw[2] = (D.y - e.clientY) * clamp(len(sub(G.p, this.ed.pos)), 60, 6000) / this.ed.size().h * 1.25; else { const a = this.ed.point({ clientX: D.x, clientY: D.y }, G.p[ax]), p = this.ed.point(e, G.p[ax]); if (!a || !p) return; raw = sub(p, a).map((v, i) => i === ax ? 0 : v) as V3; }
    G.near ??= this.around(G.p, G.keys); if (!e.altKey && !D.up) { let d = 10; for (const q of G.near) { const s = this.ed.onScreen(q); if (!s) continue; const x = Math.hypot(s[0] - e.clientX, s[1] - e.clientY); if (x < d) { d = x; hit = q; } } if (hit && ui.view !== '3d') { hit = [...hit]; hit[ax] = G.p[ax]; } } if (hit && !this.reachable(G, hit)) hit = null;
    const g = e.altKey ? 0.125 : ui.grid, m = hit ? sub(hit, G.p) : raw.map((v, i) => Math.abs(v) < g / 2 ? 0 : snap(G.p[i] + v, g) - G.p[i]) as V3; if (D.up && !e.altKey) { const z = this.level(G, m[2]); if (z !== null) m[2] = z; }
    const go = (d: V3): string => { this.ed.doc.reset(); if (!d.some(v => v)) return ''; const { set, why } = movePoints(this.list(), G.keys, d); for (const o of set) this.ed.doc.open!.set(o); return why; };
    G.why = go(m); if (G.why) go(G.good); else G.good = m; this.ed.doc.touch(); const at = add(G.p, G.good); this.ed.showTmp(hit && !G.why ? cross3(at) : []); this.ed.showTag(e, G.why || (hit ? 'On the corner' : m.map(v => num(Math.round(v * 8) / 8)).join(' ')));
  }
  /** A corner that lies far behind the held point would pull it away through the room. */
  private reachable(G: Grip, q: V3) { return len(sub(q, G.p)) < REACH; }
  /** Up and down it catches on the height of points close by, if that is nearer than the next line of the grid. */
  private level(G: Grip, z: number): number | null { let best: number | null = null, d = Math.min(4, ui.grid / 2); for (const q of G.near!) { if (Math.hypot(q[0] - G.p[0], q[1] - G.p[1]) > 128) continue; const k = q[2] - G.p[2], x = Math.abs(k - z); if (x > 0 && x < d) { d = x; best = k; } } return best; }
  up(e: PointerEvent, D: Held | null): boolean {
    const f = this.draft; if (!D) { if (!f?.pull) return false; if (e.button === (ui.swap && e.pointerType === 'mouse' ? 2 : 0)) void this.commit(this.boxOf(f)); return true; }
    if (D.kind === 'curverect' && f) { if (!D.moved) { this.draft = null; this.ed.clearTmp(); say('Hold the button and drag to draw a curve.'); return true; } const b = this.boxOf(f), [x, y] = [b.max[0] - b.min[0], b.max[1] - b.min[1]]; if (this.lies()) { /* A little above, or it would flicker with the ground. */ b.max[2] = b.min[2] + 1; void this.commit(b); return true; } if (!x || (!y && !(ui.curve.shape === 'sheet'))) { this.draft = null; this.ed.clearTmp(); fail('That area is too small. Drag a larger one.'); return true; }
      /* It starts as high as makes it round. */ const o = this.options({ ...b, max: [b.max[0], b.max[1], b.min[2] + 1] }), across = o.axis === 0 ? y : x, s = ui.curve.shape; f.base = Math.max(ui.grid, s === 'half' && o.axis !== 2 ? across / 2 : s === 'pipe' && o.axis !== 2 ? across : s === 'arch' ? (o.axis === 0 ? y : x) / 2 : s === 'sphere' ? Math.min(x, y) : 128); f.h = f.base; f.pull = true; f.y0 = undefined; this.preview(this.boxOf(f)); say('Move the mouse up or down to set the height, then click. R turns the shape.'); return true; }
    if (D.kind === 'curveflat') { const b = D.moved ? this.flatBox(e, D.pivot!) : null; if (b) void this.commit(b); else this.ed.clearTmp(); return true; }
    if (D.kind === 'curve' && D.pts) {
      const G = D.pts; this.ed.clearTmp(); if (!D.moved) { this.ed.doc.end(''); const k = this.gripAt(e)?.keys || [...G.keys]; if (D.up) { const had = k.every(x => this.picked.has(x)); for (const x of k) if (had) this.picked.delete(x); else this.picked.add(x); } else this.picked = new Set(k); ui.rev++; this.ed.redraw(); return true; }
      const some = G.good.some(v => v), ok = this.ed.doc.end(G.keys.size > 1 ? 'Move points' : 'Move point'); if (ok && some) { this.picked = new Set([...[...this.picked].filter(k => !G.keys.has(k)), ...([...G.keys].some(k => this.picked.has(k)) ? G.at.map(p => keyOf(add(p, G.good))) : [])]); } this.done(); if (G.why) say(G.why + '.'); return true;
    }
    if (D.kind === 'band') { this.ed.band.hidden = true; if (!D.moved) { const o = D.hit && this.ed.doc.objs.get(D.hit.id); if (o && isCurve(o)) { const l = this.ed.groupOf(o, e.altKey), s = this.ed.doc.sel.ids, had = l.every(i => s.has(i)); this.ed.select(had ? [...s].filter(i => !l.includes(i)) : [...s, ...l]); } return true; } const r = [[D.x, e.clientX], [D.y, e.clientY]].map(v => v.sort((a, b) => a - b)); let n = 0; for (const [k, { p }] of this.handles()) { const s = this.ed.onScreen(p); if (s && s.every((v, i) => v >= r[i][0] && v <= r[i][1])) { this.picked.add(k); n++; } } ui.rev++; this.ed.redraw(); say(n ? `${this.picked.size} points selected. Drag one of them to move them all.` : this.list().length ? 'No point lies in that frame.' : 'Click a curve first, then its points appear.'); return true; }
    if (D.button === -2) { if (D.moved) return false; const o = D.hit && this.ed.doc.objs.get(D.hit.id); if (this.picked.size) { this.picked.clear(); ui.rev++; this.ed.redraw(); } else if (o && isCurve(o)) this.ed.clickOn(o); else { this.ed.select([]); if (o) say('This tool works on curves only. Pick a shape on the right to draw one.'); } return true; }
    return false;
  }
  key(k: string, e: KeyboardEvent): boolean {
    if (k === 'r' && !e.shiftKey && (this.draft || ui.curve.shape)) { ui.curve.turn = (ui.curve.turn + 1) & 3; if (this.draft?.pull) this.preview(this.boxOf(this.draft)); return true; } if (k === 'enter' && this.draft?.pull) { void this.commit(this.boxOf(this.draft)); return true; }
    if (k === 'escape') { if (this.draft || this.ed.drag) return false; if (ui.curve.shape) { ui.curve.shape = ''; return true; } if (this.picked.size) { this.picked.clear(); ui.rev++; this.ed.redraw(); return true; } return false; }
    if ((k === 'delete' || k === 'backspace') && this.picked.size) { e.preventDefault(); const l = this.list().flatMap(o => this.lineOf(o) ? [this.lineOf(o)!.way] : []); if (l.length) this.remove(l[0]); else say('Single points cannot be deleted. Click a line of the net to choose a whole row or column.'); return true; } return false;
  }
  cancel() { const D = this.ed.drag; if (this.draft) { this.draft = null; this.ed.clearTmp?.(); } if (D && (D.kind === 'curve' || D.kind === 'bend') && this.ed.doc.open) { this.ed.doc.reset(); this.ed.doc.end(''); this.ed.changed(); this.ed.drag = null; } }
  private done() { this.ed.world.wireDirty = true; this.ed.refreshSel(); this.ed.changed(); }
  /** Called before each picture. */
  show() {
    const on = ui.tool === 'curve', l = on ? this.list() : []; for (const o of this.things) o.visible = l.length > 0; if (!l.length) return; const put = (o: THREE.LineSegments | THREE.Points, a: Record<string, [number[], number]>) => { o.geometry.dispose(); const g = new THREE.BufferGeometry(); for (const [k, [v, n]] of Object.entries(a)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n)); o.geometry = g; };
    const N: number[] = [], M: number[] = [], P: number[] = [], C: number[] = [], Z: number[] = [], held = this.ed.drag?.pts, moved = held && new Set(held.at.map(p => keyOf(add(p, held.good)))), lit = (k: string) => moved ? moved.has(k) || this.picked.has(k) : this.picked.has(k), hot = (k: string) => !held && this.hot.has(k);
    for (const o of l) for (const way of ['w', 'h'] as Way[]) for (let k = 0; k < o[way]; k++) { const v = this.line(o, way, k), keys = v.map(keyOf), row = this.hot.size > 1 && keys.length <= this.hot.size && keys.every(hot); for (let m = 1; m < v.length; m++) (row ? M : N).push(...v[m - 1], ...v[m]); }
    /* A line out of the front, since only that side is seen in the game. */ for (const o of l) { const u = (o.w - 1) / 2, v = (o.h - 1) / 2, a = u % 2 ? u / 2 : u / 2 - 0.5, b = v % 2 ? v / 2 : v / 2 - 0.5, m = surfaceAt(o, a, b), n = cross(sub(surfaceAt(o, a + 0.1, b), surfaceAt(o, a - 0.1, b)), sub(surfaceAt(o, a, b + 0.1), surfaceAt(o, a, b - 0.1))); if (len(n) > 1e-6) M.push(...m, ...add(m, mul(norm(n), clamp(len(sub(m, this.ed.pos)) * 0.04, 8, 64)))); }
    const all = this.handles(), many = all.size > 90; for (const [k, { p, on: lies }] of all) { const s = lit(k), h = hot(k); P.push(...p); C.push(...(s ? [0.18, 0.44, 0.88] : h ? [1, 0.85, 0.2] : lies ? [1, 0.35, 0.12] : [1, 1, 1])); Z.push((many ? lies ? 8 : 6 : lies ? 11 : 9) + (s || h ? 3 : 0)); } put(this.net, { position: [N, 3] }); put(this.mark, { position: [M, 3] }); put(this.dots, { position: [P, 3], color: [C, 3], size: [Z, 1] });
  }

  /* ---- what the panel does ---- */
  /** Changes every chosen curve; `fn` may say why it cannot. */
  private each(label: string, fn: (o: Patch) => Patch | string) { const l = this.list(), out: Patch[] = []; let why = ''; for (const o of l) { const r = fn(o); if (typeof r === 'string') why = r; else if (r !== o) out.push(r); } if (!out.length) { if (why) fail(why); return; } this.ed.doc.edit(label, t => { for (const o of out) t.set(o); }); this.done(); }
  /** The row or column all picked points of a curve lie in. */
  private lineOf(o: Patch): { way: Way; k: number } | null { if (!this.picked.size) return null; const at: [number, number][] = []; for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) if (this.picked.has(keyOf(pointAt(o, i, j).p))) at.push([i, j]); if (at.length < 2) return null; if (at.every(a => a[0] === at[0][0])) return { way: 'w', k: at[0][0] }; return at.every(a => a[1] === at[0][1]) ? { way: 'h', k: at[0][1] } : null; }
  /** Where to add or remove: beside a picked point, row or column. */
  private spot(o: Patch, way: Way): number | undefined | null { if (!this.picked.size) return undefined; const s = new Set<number>(); for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) if (this.picked.has(keyOf(pointAt(o, i, j).p))) s.add(way === 'w' ? i : j); return !s.size ? null : s.size === 1 ? [...s][0] : undefined; }
  add(way: Way) { this.each(way === 'w' ? 'Add columns' : 'Add rows', o => { const k = this.spot(o, way), n = k === null ? null : addLines(o, way, k); return k === null ? o : n ? withNet(o, n) : `A curve has at most ${MOST} points each way.`; }); this.forget(); }
  remove(way: Way) { this.each(way === 'w' ? 'Remove columns' : 'Remove rows', o => { const k = this.spot(o, way), n = k === null ? null : removeLines(o, way, k); return k === null ? o : n ? withNet(o, n) : 'A curve needs at least 3 points each way.'; }); this.forget(); }
  /** How thick the chosen curves are: null if they are not, NaN if they differ. */
  thickness(): number | null { return this.thick().d; }
  /** Did an older version make this, with gaps and hidden surfaces? */
  outdated(): boolean { return this.thick().old; }
  private thick(): { d: number | null; old: boolean } { const l = this.list(), m = this.known; if (this.ed.doc.open) return m; if (l.length !== m.l.length || l.some((o, i) => o !== m.l[i]) || m.at !== this.ed.doc.head) this.known = { l, at: this.ed.doc.head, ...thickness(l, this.ed.doc.objs) }; return this.known; }
  private known: { l: Patch[]; at: number; d: number | null; old: boolean } = { l: [], at: -1, d: null, old: false };
  /** Gives a back and edges. What is thick already gets another thickness, never a second back. */
  thicken(d: number) {
    const l = this.list(); if (!l.length) return; const doc = this.ed.doc, was = this.thickness() !== null, rest = [...doc.sel.ids]; let r = { why: '', ids: [] as number[], changed: 0, gone: 0, mended: 0 }; const done = doc.edit(was ? 'Change thickness' : 'Thicken', t => { r = thickenOnce(t, doc.objs, l, d, x => this.ed.as.size(x), n => this.ed.tools.freshGroup(n)); });
    if (r.why) return fail(r.why); if (!done) return; this.ed.select([...new Set([...rest, ...r.ids])].filter(i => doc.objs.has(i))); say(`Now ${num(d)} thick${r.mended ? ': rebuilt as one solid piece of wall' : r.gone ? `, and ${r.gone} doubled parts are gone` : was ? '' : ': front, back and edges are one group'}.`);
  }
  cap(kind: CapKind) {
    const l = this.list(); if (!l.length) return; let ids: number[] = [], shut = false; const rest = [...this.ed.doc.sel.ids], near = around(l, this.ed.doc.objs); this.ed.doc.edit('Close ends', t => { ids = cap(t, l, kind, null, x => this.ed.as.size(x), n => this.ed.tools.freshGroup(n), n => !taken(n, near) || (shut = true, false)); });
    if (!ids.length) return fail(shut ? 'Its ends are closed already.' : 'There is no open rounded end to close.'); this.ed.select([...rest, ...ids]); say(`${ids.length} flat piece${ids.length > 1 ? 's' : ''} added.`);
  }
  flip() { this.each('Turn inside out', o => withNet(o, insideOut(o))); }
  swap() { this.each('Swap rows and columns', o => withNet(o, turnNet(o))); this.forget(); }
  setSolid(on: boolean) { this.each(on ? 'Stops players' : 'Lets players through', o => withSolid(o, on)); }
  setSmooth(v: number) { this.each('Smoothness', o => withSmooth(o, v || null)); }
  look(): TexLook | null { const o = this.list()[0]; return o ? look(o, this.ed.as.size(o.tex)) : null; }
  setLook(to: Partial<TexLook>) { this.each('Texture position', o => withNet(o, setLook(o, this.ed.as.size(o.tex), to))); }
  /* Bending: the angle can be changed again as long as nothing else has happened to the curves. */
  private bent: { from: Patch[]; now: Patch[]; deg: number } | null = null;
  private fresh(): Patch[] { const l = this.list(), b = this.bent; return b && b.now.length === l.length && b.now.every(o => this.ed.doc.objs.get(o.id) === o) ? b.from : l; }
  get angle(): number { return this.fresh() === this.bent?.from ? this.bent!.deg : 0; }
  ways(): string[] { const l = this.fresh(); return l.length ? bendAxes(runOf(l)).map(x => x[0]) : []; }
  /** Shows the bend. bendEnd() makes it a step. */
  bend(deg: number, way: number, other: boolean): void {
    const d = this.ed.doc; if (!d.open) { const from = this.fresh(); if (!from.length) return; this.bent = { from, now: [], deg: 0 }; d.begin(); this.ed.drag = { kind: 'bend', x: 0, y: 0, moved: true, button: -1 }; } if (this.ed.drag?.kind !== 'bend' || !this.bent) return;
    const from = this.bent.from, run = runOf(from), r = bendNets(from, run, bendAxes(run)[way][1], deg, other); if (!r.nets) { fail(r.why); return; } ui.error = ''; d.reset(); from.forEach((o, i) => d.open!.set(withNet(o, r.nets![i]))); this.bent.deg = deg; d.touch();
  }
  bendEnd() { if (this.ed.drag?.kind !== 'bend') return; this.ed.drag = null; const b = this.bent!; this.ed.doc.end('Bend'); b.now = b.from.map(o => this.ed.doc.objs.get(o.id) as Patch); this.forget(); this.done(); if (b.deg) say(`Bent by ${num(b.deg)}°. You can still change the angle.`); }
}
const cross3 = (p: V3) => [0, 1, 2].flatMap(k => { const a = [...p], b = [...p]; a[k] -= 5; b[k] += 5; return [...a, ...b]; });
