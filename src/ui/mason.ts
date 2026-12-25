/** The Garden wall tool: drawing the line, dragging corners, gates and collapsed spots, and what the panel does. The stones are laid in core/masonry.ts. */
import * as THREE from 'three';
import { ui, say, fail } from './state.svelte.ts';
import { mason, type Picked } from './mason.svelte.ts';
import type { Hit, World } from './scene.ts';
import type { Doc } from '../core/doc.ts';
import type { Build } from '../core/build-tools.ts';
import type { Obj, Stones } from '../core/map.ts';
import { nextCorner } from '../core/outline.ts';
import { addCorner, dress, dropCorner, fitGate, lineWhy, nearOn, newStyle, paintSlot, placeOn, reline, segments, skin, startOf, stonesOf, wallEdges, type Gap, type Gate, type Kind, type Look, type Masonry, type Slot, type Style } from '../core/masonry.ts';
import { clamp, snap, type V2, type V3 } from '../core/vec.ts';

/** `new` is the middle of a stretch, which becomes a corner when it is dragged. */
interface Grip { k: Picked['k'] | 'new'; n: number; p: V3 }
interface Held { kind: string; x: number; y: number; moved: boolean; button: number; hit?: Hit | null; wall?: boolean; stone?: { id: number; g: Grip; next: Masonry | null; why: string } }
interface Host {
  doc: Doc; world: World; tools: Build; as: { size(t: string): V2; need(l: string[]): Promise<void> }; pos: V3; drag: Held | null;
  size(): { w: number; h: number }; point(e: At, h: number, ax?: number): V3 | null; pick(e: PointerEvent): Hit | null; onScreen(p: V3): V2 | null;
  showTmp(l: number[], bad?: boolean): void; showTag(e: PointerEvent, t: string): void; showGuide(l: number[]): void; clearTmp(): void; select(ids: number[]): void; refreshSel(): void; changed(): void; redraw(): void;
}
type At = { clientX: number; clientY: number };
interface Draft { z: number; pts: V2[] }

export class MasonTool {
  draft: Draft | null = null; private ed: Host; private hot: Grip | null = null;
  readonly dots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 12, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true }));
  constructor(ed: unknown) { this.ed = ed as Host; this.dots.renderOrder = 12; this.dots.frustumCulled = false; }
  private size = (t: string): V2 => this.ed.as.size(t);
  /** The one wall that is chosen. */
  one(): Stones | null { const l = this.ed.doc.selected(); return l.length === 1 && l[0].t === 'stones' ? l[0] : null; }
  forget() { mason.picked = null; this.hot = null; }
  /** How the next wall will be, or how the chosen one is. */
  style(): Style { return mason.style || newStyle('field', this.size); }

  /* ---- handles ---- */
  private live() { return ui.tool === 'select' || (ui.tool === 'mason' && mason.mode === 'draw'); }
  private grips(): Grip[] {
    const o = this.live() && !this.draft ? this.one() : null; if (!o) return []; const m = o.data, up = (p: V3, h: number): V3 => [p[0], p[1], p[2] + h], h = m.h + 10;
    return [...m.pts.map((p, n): Grip => ({ k: 'corner', n, p: up(p, h) })), ...m.gates.map((g): Grip => ({ k: 'gate', n: g.id, p: up(placeOn(m, g.i, g.u), m.h * 0.5) })), ...m.gaps.map((g): Grip => ({ k: 'gap', n: g.id, p: up(placeOn(m, g.i, g.u), h) })), ...(ui.tool === 'mason' ? segments(m).filter(s => s.L > 96 && !m.gates.some(g => g.i === s.i && Math.abs(g.u - s.L / 2) < g.w)).map((s): Grip => ({ k: 'new', n: s.i, p: up(placeOn(m, s.i, s.L / 2), h) })) : [])];
  }
  private gripAt(e: At): Grip | null { let best: Grip | null = null, d = 12; for (const g of this.grips()) { const s = this.ed.onScreen(g.p); if (!s) continue; const x = Math.hypot(s[0] - e.clientX, s[1] - e.clientY) + (g.k === 'new' ? 3 : 0); if (x < d) { d = x; best = g; } } return best; }
  /** Called before each picture. */
  show() {
    const l = this.grips(); this.dots.visible = l.length > 0; if (!l.length) return; const P: number[] = [], C: number[] = [], held = this.ed.drag?.stone?.g; for (const g of l) { const on = mason.picked?.k === g.k && mason.picked.n === g.n, hot = !held && this.hot?.k === g.k && this.hot.n === g.n; P.push(...g.p); C.push(...(on ? [0.18, 0.44, 0.88] : hot ? [1, 0.85, 0.2] : g.k === 'corner' ? [1, 0.35, 0.12] : g.k === 'new' ? [1, 1, 1] : g.k === 'gate' ? [0.12, 0.75, 0.29] : [0.65, 0.4, 0.9])); }
    this.dots.geometry.dispose(); const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); b.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); this.dots.geometry = b;
  }

  /* ---- mouse and keys. Each says whether it has dealt with it. ---- */
  private flat() { return ui.view === 'front' || ui.view === 'side'; }
  private near(z: number) { return (a: V2, b: V2) => { const x = this.ed.onScreen([a[0], a[1], z]), y = this.ed.onScreen([b[0], b[1], z]); return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1]) : Infinity; }; }
  /** Where a click puts the next corner. `ends` means the last corner was clicked again. */
  private corner(e: PointerEvent, f: Draft): { p: V2; closes: boolean; ends: boolean; with: V2[] } | null {
    const q = this.ed.point(e, f.z, 2); if (!q) return null; const raw: V2 = [q[0], q[1]], near = this.near(f.z), last = f.pts[f.pts.length - 1]; if (f.pts.length > 1 && near(raw, last) <= 12) return { p: last, closes: false, ends: true, with: [] };
    return { ...nextCorner(f.pts, raw, [snap(raw[0], ui.grid), snap(raw[1], ui.grid)], near, e.altKey), ends: false };
  }
  down(e: PointerEvent, d: Held): boolean {
    if (d.button || (ui.tool !== 'mason' && ui.tool !== 'select')) return false; const mine = ui.tool === 'mason', g = this.gripAt(e), o = this.one();
    if (g && o && !e.shiftKey) { this.ed.drag = { ...d, kind: 'stone', stone: { id: o.id, g, next: null, why: '' } }; this.ed.doc.begin(); return true; } if (!mine) return false;
    if (this.flat()) { say('Draw walls in the 3D view or from the top.'); return true; } const f = this.draft;
    if (f) { const c = this.corner(e, f); if (!c) return true; if (c.ends) void this.finish(false); else if (c.closes) void this.finish(true); else { f.pts.push(c.p); this.preview(e); } this.ed.drag = { ...d, kind: 'none' }; return true; }
    const h = this.ed.pick(e), x = h && this.ed.doc.objs.get(h.id); if (mason.mode !== 'draw') { if (x?.t === 'stones') this.open(x, [h!.p[0], h!.p[1]]); else say(mason.mode === 'gate' ? 'Click a garden wall where the gate should be.' : 'Click a garden wall where it should have collapsed.'); this.ed.drag = { ...d, kind: 'none' }; return true; }
    if (x?.t === 'stones') { this.ed.select([x.id]); this.ed.drag = { ...d, kind: 'none' }; return true; }
    const z = h && h.n[2] > 0.7 ? Math.round(h.p[2] * 8) / 8 : 0, p = h && h.n[2] > 0.7 ? h.p : this.ed.point(e, 0, 2); if (!p) return true; this.ed.select([]); this.draft = { z, pts: [[snap(p[0], ui.grid), snap(p[1], ui.grid)]] }; this.ed.drag = { ...d, kind: 'stoneline' }; return true;
  }
  private preview(e: PointerEvent) {
    const f = this.draft!, c = this.corner(e, f); if (!c) return; const s = this.style(), pts = (c.closes || c.ends ? f.pts : [...f.pts, c.p]).map(p => [p[0], p[1], f.z] as V3), m = { pts, closed: c.closes, h: s.h, t: s.t } as Masonry, why = pts.length > 1 ? lineWhy(pts, c.closes) : '', l = f.pts[f.pts.length - 1];
    this.ed.showTmp(pts.length > 1 ? wallEdges(m) : [], !!why); this.ed.showGuide(c.with.flatMap(q => q === l ? [] : [...q, f.z + 1, ...c.p, f.z + 1])); this.ed.showTag(e, why || (c.ends ? 'Click to finish' : c.closes ? 'Click to close the ring' : `${Math.round(Math.hypot(c.p[0] - l[0], c.p[1] - l[1]))} long`));
  }
  move(e: PointerEvent): boolean {
    const D = this.ed.drag; if (D?.kind === 'stone' && D.stone) { if (D.moved) this.pull(e, D); return true; }
    if (this.draft && (!D || D.kind === 'stoneline' || D.kind === 'none')) { this.preview(e); return true; } if (D) return false;
    const g = this.gripAt(e), was = this.hot; this.hot = g; if (g?.k !== was?.k || g?.n !== was?.n) this.ed.redraw(); if (g) { ui.grab = true; return true; }
    if (ui.tool !== 'mason') return false; ui.grab = false; if (mason.mode === 'draw') return true; const h = this.ed.pick(e), o = h && this.ed.doc.objs.get(h.id); if (o?.t !== 'stones') { this.ed.clearTmp(); return true; } const r = this.opening(o.data, [h!.p[0], h!.p[1]]); this.ed.showTmp(this.mark(o.data, r.g), !!r.why); this.ed.showTag(e, r.why || `${Math.round(r.g.w)} wide`); return true;
  }
  /** Something of a wall is being dragged. The new wall is shown as lines and laid when the button is let go. */
  private pull(e: PointerEvent, D: Held) {
    const S = D.stone!, o = this.ed.doc.objs.get(S.id) as Stones, m = o.data, g = S.g; if (this.flat()) return; const z = g.p[2], q = this.ed.point(e, z, 2); if (!q) return; let n: Masonry | null = null, why = '', tag = '';
    if (g.k === 'corner' || g.k === 'new') {
      const i = g.k === 'new' ? g.n + 1 : g.n, N = m.pts.length + Number(g.k === 'new'), p: V2 = e.altKey ? [Math.round(q[0]), Math.round(q[1])] : [snap(q[0], ui.grid), snap(q[1], ui.grid)], base = g.k === 'new' ? addCorner(m, g.n, placeOn(m, g.n, segments(m)[g.n].L / 2)) : m, by = [m.closed || i > 0 ? base.pts[(i + N - 1) % N] : null, m.closed || i < N - 1 ? base.pts[(i + 1) % N] : null].filter(Boolean) as V3[], on: V3[] = [];
      if (!e.altKey) for (const k of [0, 1] as const) for (const b of by) { const r: V2 = [q[0], q[1]]; r[k] = b[k]; if (this.near(z)([q[0], q[1]], r) < 10) { p[k] = b[k]; on.push(b); } }
      const pts = base.pts.map((x, k) => k === i ? [p[0], p[1], x[2]] as V3 : x); why = lineWhy(pts, m.closed); if (!why) n = this.settle(reline(base, pts), [i]); this.ed.showTmp(wallEdges({ ...m, pts }), !!why); this.ed.showGuide(on.flatMap(b => [b[0], b[1], z, p[0], p[1], z])); tag = why || by.map(b => Math.round(Math.hypot(b[0] - p[0], b[1] - p[1]))).join(' and ') + ' long';
    } else {
      const a = nearOn(m, [q[0], q[1]]), u = e.altKey ? a.u : snap(a.u, Math.min(ui.grid, 8)); if (g.k === 'gate') { const x = m.gates.find(x => x.id === g.n)!, y = fitGate(m, { ...x, i: a.i, u }); if (y) n = { ...m, gates: m.gates.map(q => q.id === g.n ? y : q) }; else why = 'No room here'; this.ed.showTmp(this.mark(m, y || { ...x, i: a.i, u }), !y); } else { n = { ...m, gaps: m.gaps.map(q => q.id === g.n ? { ...q, i: a.i, u } : q) }; this.ed.showTmp(this.mark(m, n.gaps.find(q => q.id === g.n)!)); } tag = why || `${Math.round(u)} from the corner`;
    } S.next = n; S.why = why; this.ed.showTag(e, tag);
  }
  up(e: PointerEvent, D: Held | null): boolean {
    if (!D) return false; if (D.kind === 'none' && ui.tool === 'mason') return true;
    if (D.kind === 'stoneline') { const f = this.draft; if (D.moved && f) { const c = this.corner(e, f); if (c && !c.closes && !c.ends) { f.pts.push(c.p); void this.finish(false); } else this.cancel(); } else say('Click the next corner. Click the last corner again, or press Enter, to finish; the first one closes the ring.'); return true; }
    if (D.kind !== 'stone' || !D.stone) return false; const S = D.stone; this.ed.clearTmp(); this.ed.doc.end('');
    if (!D.moved) { mason.picked = S.g.k === 'new' ? null : { k: S.g.k, n: S.g.n }; ui.rev++; this.ed.redraw(); return true; }
    if (S.why) say(S.why); if (S.next) { this.put(S.id, S.g.k === 'gate' ? 'Move gate' : S.g.k === 'gap' ? 'Move collapsed spot' : S.g.k === 'new' ? 'Add corner' : 'Move corner', S.next); mason.picked = S.g.k === 'new' ? { k: 'corner', n: S.g.n + 1 } : { k: S.g.k, n: S.g.n }; ui.rev++; } return true;
  }
  key(k: string, e: KeyboardEvent): boolean {
    const f = this.draft; if (f) { if (k === 'enter') { void this.finish(false); return true; } if (k === 'escape') { this.cancel(); return true; } if (k === 'backspace' || k === 'delete') { e.preventDefault(); if (f.pts.length > 1) f.pts.pop(); else this.cancel(); this.ed.clearTmp(); return true; } }
    if ((k === 'delete' || k === 'backspace') && mason.picked && (ui.tool === 'mason' || ui.tool === 'select') && this.one()) { e.preventDefault(); this.dropPicked(); return true; } if (k === 'escape' && mason.picked && !this.ed.drag) { this.forget(); ui.rev++; this.ed.redraw(); return true; } return false;
  }
  cancel() { const D = this.ed.drag; if (this.draft) { this.draft = null; this.ed.clearTmp?.(); } if (D?.kind === 'stone' && this.ed.doc.open) { this.ed.doc.reset(); this.ed.doc.end(''); this.ed.clearTmp(); this.ed.drag = null; } }

  /* ---- changing walls ---- */
  /** Corners stand on what is below them. */
  private settle(m: Masonry, which?: number[]): Masonry { const own = this.ed.doc.selected().filter(o => o.t === 'stones').map(o => o.id), pts = m.pts.map((p, i) => { if (which && !which.includes(i)) return p; const h = this.ed.tools.look([p[0], p[1], p[2] + 96], [0, 0, -1], { real: true, skip: new Set(own) }); return [p[0], p[1], h && h.n[2] > 0.5 && Math.abs(h.p[2] - p[2]) < 512 ? Math.round(h.p[2] * 8) / 8 : p[2]] as V3; }); return { ...m, pts }; }
  private async finish(closed: boolean) {
    const f = this.draft!; if (f.pts.length < 2) return say('A wall needs two corners. Click where it should go.'); const pts = f.pts.map(p => [p[0], p[1], f.z] as V3), why = lineWhy(pts, closed); if (why) return fail(why + ' Backspace takes the last corner back.'); this.draft = null; this.ed.clearTmp(); let id = 0; const s = plain(this.style()), names = { stone: s.stone.map(x => x.t), cap: s.cap.map(x => x.t), joint: s.joint.t, side: s.side.t };
    /* How often a picture repeats depends on its size. */ await this.ed.as.need([...names.stone, ...names.cap, names.joint, names.side]).catch(() => {}); const m = this.settle({ ...s, ...dress(names, this.size), seed: 1 + Math.floor(Math.random() * 9999), n: 1, pts, closed, gates: [], gaps: [] });
    this.ed.doc.edit('Garden wall', t => { id = t.add<Stones>({ t: 'stones', ent: this.ed.doc.world, data: m }).id; }); this.ed.select([id]); this.done(); say('The stones are laid. Orange points move corners, white ones add some. Type, stone and gates are on the right.');
  }
  private done() { this.ed.world.wireDirty = true; this.ed.refreshSel(); this.ed.changed(); }
  private put(id: number, label: string, m: Masonry) { const o = this.ed.doc.objs.get(id) as Stones; void this.ed.as.need([...new Set([...m.stone, ...m.cap, m.joint, m.side].map(s => s.t))]).catch(() => {}); this.ed.doc.edit(label, t => t.set({ ...o, data: m })); this.done(); }
  private walls(): Stones[] { return this.ed.doc.selected().filter((o): o is Stones => o.t === 'stones'); }
  /** Changes every chosen wall, and what the next one starts with. */
  set(label: string, fn: (s: Style) => Partial<Style>) {
    const l = this.walls(), s = this.style(), from: Style = l.length ? styleOf(l[0].data) : s; mason.style = plain({ ...from, ...fn(from), seed: s.seed }); if (!l.length) return;
    this.ed.doc.edit(label, t => { for (const o of l) { const m = { ...o.data, ...fn(o.data) }; t.set({ ...o, data: reline(m, m.pts) }); } }); this.done();
  }
  /** Another type brings its own stones and sizes; height and thickness stay. */
  async setKind(k: Kind) { const s = newStyle(k, this.size); await this.ed.as.need([...s.stone, ...s.cap, s.joint, s.side].map(x => x.t)).catch(() => {}); const n = newStyle(k, this.size); this.set('Type of wall', () => ({ kind: k, level: n.level, size: n.size, rough: startOf(k).rough, stone: n.stone, cap: n.cap, joint: n.joint, side: n.side })); }
  async setLook(l: Omit<Look, 'id' | 'name'>) { await this.ed.as.need([...l.stone, ...l.cap, l.joint, l.side]).catch(() => {}); const d = dress(l, this.size); this.set('Stones of the wall', () => d); }
  async setSlot(slot: Slot, t: string) { await this.ed.as.need([t]).catch(() => {}); this.set('Texture', s => { const m = paintSlot(s as Masonry, slot, k => skin(k, t, this.size)); return { stone: m.stone, cap: m.cap, joint: m.joint, side: m.side }; }); }
  shuffle() { this.set('Shuffle stones', s => ({ seed: (s.seed * 31 + 17) % 99991 })); }
  /** Looks other walls of this map wear. */
  around(): Look[] { const r = new Map<string, Look>(); for (const o of this.ed.doc.objs.values()) if (o.t === 'stones') { const m = o.data, l: Look = { id: '', name: '', stone: m.stone.map(s => s.t), cap: m.cap.map(s => s.t), joint: m.joint.t, side: m.side.t }, k = JSON.stringify(l); r.set(k, { ...l, id: k, name: 'From this map' }); } return [...r.values()]; }
  private opening(m: Masonry, p: V2): { g: Gap | Gate; why: string } { const a = nearOn(m, p), u = snap(a.u, Math.min(ui.grid, 8)); if (mason.mode === 'gap') return { g: { id: m.n, i: a.i, u, w: mason.gap.w, d: mason.gap.d }, why: '' }; const g = { id: m.n, i: a.i, u, w: mason.gate }, f = fitGate(m, g); return { g: f || g, why: f ? '' : 'No room here' }; }
  private mark(m: Masonry, g: Gate): number[] { const s = segments(m)[g.i], a = placeOn(m, g.i, clamp(g.u - g.w / 2, 0, s.L)), b = placeOn(m, g.i, clamp(g.u + g.w / 2, 0, s.L)); return wallEdges({ ...m, pts: [a, b], closed: false }); }
  private open(o: Stones, p: V2) { const r = this.opening(o.data, p); if (r.why) return fail('There is no room for a gate here.'); const m = o.data, gap = 'd' in r.g; this.ed.select([o.id]); this.put(o.id, gap ? 'Collapsed spot' : 'Add gate', { ...m, n: m.n + 1, ...(gap ? { gaps: [...m.gaps, r.g as Gap] } : { gates: [...m.gates, r.g] }) }); mason.picked = { k: gap ? 'gap' : 'gate', n: m.n }; this.ed.clearTmp(); ui.rev++; }
  /** Width or depth of an opening. */
  resize(k: 'gate' | 'gap', id: number, v: { w?: number; d?: number }) { const o = this.one(); if (!o) return; const m = o.data; if (k === 'gap') { Object.assign(mason.gap, v); return this.put(o.id, 'Collapsed spot', { ...m, gaps: m.gaps.map(g => g.id === id ? { ...g, ...v } : g) }); } const g = fitGate(m, { ...m.gates.find(g => g.id === id)!, ...v }); if (!g) return fail('There is no room for a gate that wide.'); mason.gate = g.w; this.put(o.id, 'Gate', { ...m, gates: m.gates.map(x => x.id === id ? g : x) }); }
  drop(p: Picked) { const o = this.one(); if (!o) return; const m = o.data; this.forget(); if (p.k === 'corner') { const n = dropCorner(m, p.n); return n && !lineWhy(n.pts, n.closed) ? this.put(o.id, 'Delete corner', n) : fail('The wall needs this corner.'); } this.put(o.id, p.k === 'gate' ? 'Close gate' : 'Repair wall', p.k === 'gate' ? { ...m, gates: m.gates.filter(g => g.id !== p.n) } : { ...m, gaps: m.gaps.filter(g => g.id !== p.n) }); }
  private dropPicked() { if (mason.picked) this.drop({ ...mason.picked }); }
  /** Joins the two ends, or opens the ring at its first corner. */
  ring(on: boolean) { const o = this.one(); if (!o) return; const why = lineWhy(o.data.pts, on); if (why) return fail(why); this.put(o.id, on ? 'Close ring' : 'Open ring', reline(o.data, o.data.pts, on)); }
  count(m: Masonry) { return stonesOf(m).length; }
  /** The Texture tool on a wall paints all stones of that kind. */
  paint(o: Obj, h: Hit) { const slot = h.gen?.slot; if (o.t !== 'stones' || !slot) return; if (!this.ed.doc.sel.ids.has(o.id) || this.ed.doc.sel.ids.size > 1) this.ed.select([o.id]); void this.setSlot(slot, ui.tex); }
}
const styleOf = (m: Masonry): Style => ({ kind: m.kind, level: m.level, h: m.h, t: m.t, size: m.size, rough: m.rough, seed: m.seed, caps: m.caps, posts: m.posts, clip: m.clip, stone: m.stone, cap: m.cap, joint: m.joint, side: m.side });
/** The panel keeps the style in a reactive proxy, which cannot be copied as it is. */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));
