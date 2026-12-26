/** Finding, hiding, copying between maps, prefabs and links: what the editor does with core/find.ts, core/clip.ts and core/retexture.ts. */
import * as THREE from 'three';
import type { Editor } from './editor.ts';
import { World, boxEdges, geo, modelOf, texturesOf } from './scene.ts';
import { ui, say, fail } from './state.svelte.ts';
import { getBytes, getJson, post, q } from './api.ts';
import { nameIn, ownOf, refresh } from './objects.ts';
import { Doc, noSel, originOf } from '../core/doc.ts';
import { Build } from '../core/build-tools.ts';
import { Space } from '../core/space.ts';
import { latin1, type Entity, type Obj } from '../core/map.ts';
import { clipBox, clipText, inClip, prefabName, putClip, readClip, seat, turnClip } from '../core/clip.ts';
import { countTextures, replaceTextures, type Fit, type Scope } from '../core/retexture.ts';
import { HELPERS, KINDS, entOf, link, linksOf, targetOf, titleOf, unlink, type Hit, type Kind } from '../core/find.ts';
import { add, clamp, cross, join, len, mad, mul, norm, snap, sub, type Box, type V3 } from '../core/vec.ts';
type At = { clientX: number; clientY: number };
/** What the editor lends: its private hands for screen and mouse. */
export interface Hands { ray(e: At): { o: V3; d: V3 }; point(e: At, h: number): V3 | null; pick(e: PointerEvent): { id: number } | null; button(e: PointerEvent): number; lines(l: number[]): void; clear(): void; tag(e: PointerEvent, t: string): void; busy(): boolean; tools: Build }
export interface Prefab { name: string; size: number; time: number; pic: number }
/** A clip on its way to its place. */
interface Carry { c: Build; name: string; box: Box; edges: number[] }
const AXIS = { '3d': 2, top: 2, front: 1, side: 0 } as const, NAME = new Map<string, string>(KINDS), W = 176, H = 128;
export class Finder {
  /** Arrows between linked things. */
  arrows = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#d63cff', depthTest: false, transparent: true }));
  private ed: Editor; private h: Hands; private mouse: At | null = null; private cv!: HTMLCanvasElement; private carry: Carry | null = null; private from: { id: number; at: V3 } | null = null; private linking = false; /** Only some helpers were switched on. The others are as they always are, not hidden. */ private some = false; private ren: THREE.WebGLRenderer | null = null;
  constructor(ed: Editor, h: Hands) { this.ed = ed; this.h = h; ed.live.hide = o => ed.world.hide.has(o); }
  mount(cv: HTMLCanvasElement) {
    this.cv = cv; cv.addEventListener('pointermove', e => this.move(e), true); cv.addEventListener('pointerleave', () => { this.mouse = null; }); cv.addEventListener('pointerdown', e => this.down(e), true); cv.addEventListener('pointerup', e => this.up(e), true); addEventListener('keydown', e => { if (this.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    for (const k of ['copy', 'cut'] as const) document.addEventListener(k, e => { if (!this.free()) return; const n = this.ed.doc.sel.ids.size; if (!n) return; if (k === 'cut' && this.ed.doc.sel.part) { e.preventDefault(); return fail('This is a part of a building. Choose "Whole building" to cut it out, or press Delete to remove the part.'); } const t = clipText(this.ed.doc, this.ed.doc.sel.ids); if (!t) return; e.preventDefault(); e.clipboardData!.setData('text/plain', t); if (k === 'cut') { if (!this.ed.doc.edit('Cut out', x => this.h.tools.drop(x, this.ed.doc.selected()))) return; /* Somebody else holds one of them: said already. */ this.ed.select([]); } say(`${n} object${n > 1 ? 's' : ''} ${k === 'cut' ? 'cut out' : 'copied'}. Cmd (Ctrl)+V puts ${n > 1 ? 'them' : 'it'} where the mouse is, here or in another map or tab.`); });
    document.addEventListener('paste', e => { if (!this.free()) return; const t = e.clipboardData?.getData('text/plain') || ''; e.preventDefault(); this.paste(t).catch(x => fail((x as Error).message)); });
  }
  /** Is the clipboard ours, or does somebody write or mark text? */
  private free() { if (ui.page !== 'map') return false; const a = document.activeElement, s = getSelection(); return !document.querySelector('dialog[open]') && !a?.matches('input,textarea,select,[contenteditable]') && !(s && !s.isCollapsed && s.toString().trim()); }

  /* ---- keys and mouse ---- */
  private key(e: KeyboardEvent): boolean {
    if (ui.page !== 'map' || document.querySelector('dialog[open]')) return false; const k = e.key.toLowerCase(), c = e.metaKey || e.ctrlKey; if (c && k === 'f' && !e.altKey && !e.shiftKey) { this.panel('find'); return true; } if ((e.target as HTMLElement).matches?.('input,select,textarea') || c || e.altKey) return false;
    if (k === 'h') { if (!e.repeat) { if (e.shiftKey) this.showAll(); else this.hideSelected(); } return true; } if (this.carry && k === 'r') { this.turn(); return true; } if (k === 'escape' && (this.carry || this.linking)) { this.drop(); say('Stopped.'); return true; } return false;
  }
  private move(e: PointerEvent) { this.mouse = e; if (this.carry && !this.h.busy()) this.ghost(e); if (this.linking) { if (this.from && !this.h.busy()) { const to = this.under(e), p = to ? this.middle(to) : this.spot(e).p; this.h.lines(p ? arrow(this.from.at, p) : []); this.h.tag(e, to ? titleOf(to) : ''); } e.stopImmediatePropagation(); } }
  private down(e: PointerEvent) {
    if (this.h.button(e) !== 0) return; if (this.carry) { e.stopImmediatePropagation(); this.cv.focus(); const c = this.carry; if (!e.shiftKey) this.carry = null; this.h.clear(); this.put(c.c, e, c.name); return; }
    if (this.linking) { e.stopImmediatePropagation(); const o = this.under(e); if (!o) return say('Press on a door, a trigger or another object, then drag to the one it should set off.'); this.from = { id: o.id, at: this.middle(o)! }; try { this.cv.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } }
  }
  private up(e: PointerEvent) { if (!this.linking || !this.from) return; e.stopImmediatePropagation(); const a = this.from.id, b = this.under(e); this.from = null; this.h.clear(); if (!b || b.id === a) return say('Let go on another object. Escape stops.'); this.linking = false; ui.linking = false; this.link(a, b.id); }
  /** The entity below the cursor. */
  private under(e: PointerEvent): Entity | null { const h = this.h.pick(e), o = h && this.ed.doc.objs.get(h.id); return o ? entOf(this.ed.doc, o) : null; }
  /** Ends placing and linking. */
  drop() { if (this.carry || this.linking) { this.carry = this.from = null; this.linking = ui.linking = false; this.h.clear(); } }
  panel(k: typeof ui.panel) { if (k && ui.panel === k) (document.querySelector('#findtext') as HTMLInputElement | null)?.select(); ui.panel = k; if (k) { ui.history = ''; ui.check = false; } }

  /* ---- hiding ---- */
  private get hide() { return this.ed.world.hide; }
  /** Brings the view in line with what is hidden, and says so in the bar. */
  private shown() { const H = this.hide, now = [...H.ids].filter(i => this.ed.doc.objs.has(i)).length; ui.hidden = [...(now ? [`${now} object${now > 1 ? 's' : ''}`] : []), ...KINDS.filter(k => H.off.has(k[0]) && (!HELPERS.has(k[0]) || (ui.helpers && !this.some))).map(k => k[1].toLowerCase())]; ui.off = [...H.off]; this.ed.setShow(); this.ed.live.rehide(); this.ed.refreshSel(); ui.rev++; }
  private hideAll(ids: Iterable<number>) { for (const i of ids) if (i !== this.ed.doc.world) this.hide.ids.add(i); this.ed.doc.sel = noSel(); this.shown(); }
  hideSelected() { const s = this.ed.doc.sel.ids, n = s.size; if (!n) return say('Select what you want to hide first.'); this.ed.cancel(); this.hideAll([...s]); say(`${n} object${n > 1 ? 's' : ''} hidden, only in this view. Shift+H shows everything again.`); }
  /** What is drawn later still shows. */
  only() { const s = new Set(this.ed.doc.sel.ids); if (!s.size) return say('Select what you want to see first.'); this.ed.cancel(); const sel = this.ed.doc.copySel(); for (const o of this.ed.doc.objs.values()) if (o.id !== this.ed.doc.world && !s.has(o.id) && !(o.t === 'ent' && !originOf(o))) this.hide.ids.add(o.id); for (const i of s) this.hide.ids.delete(i); this.ed.doc.sel = sel; this.shown(); say('Only this is shown. Shift+H shows everything again.'); }
  showAll() { if (!ui.hidden.length) return say('Nothing is hidden.'); this.hide.ids.clear(); for (const k of [...this.hide.off]) if (!this.some || !HELPERS.has(k)) this.hide.off.delete(k); ui.models = true; this.shown(); say('Everything is shown again.'); }
  isOn(k: Kind) { return k === 'models' ? ui.models : !ui.off.includes(k) && (ui.helpers || !HELPERS.has(k)); }
  setKind(k: Kind, on: boolean) {
    const off = this.hide.off; if (k === 'models') { ui.models = on; if (on) off.delete(k); else off.add(k); } else if (HELPERS.has(k) && on && !ui.helpers) { ui.helpers = this.some = true; for (const x of HELPERS) if (x !== k) off.add(x); off.delete(k); } else if (on) off.delete(k); else { off.add(k); if (HELPERS.has(k) && [...HELPERS].every(x => off.has(x))) return this.helpers(false); } this.shown();
  }
  helpers(on: boolean) { ui.helpers = on; this.some = false; for (const k of HELPERS) this.hide.off.delete(k); this.shown(); }
  /** Another map: nothing is hidden in it, except kinds, which stay as they are set. */
  fresh() { this.drop(); this.hide.ids.clear(); this.shown(); }
  /** Hides other things instead, and gives those that were hidden. */
  swapHidden(ids: Set<number>) { this.drop(); const was = new Set(this.hide.ids); this.hide.ids.clear(); for (const i of ids) this.hide.ids.add(i); this.shown(); return was; }
  /** What is chosen on purpose, such as a new thing or a search result, must be seen. */
  reveal(ids: number[], helpers = false) {
    const l = ids.map(i => this.ed.doc.objs.get(i)).filter((o): o is Obj => !!o); if (!l.length) return; let any = false; const kinds = new Set<Kind>(); if (l.every(o => this.hide.has(o))) for (const o of l) { this.hide.ids.delete(o.id); kinds.add(this.hide.kind(o)); any = true; }
    if (helpers) for (const o of l) { const k = this.hide.kind(o); if (o.t === 'ent' ? k === 'nodes' && !this.isOn(k) : !texturesOf(o).some(t => this.ed.world.visible(t))) kinds.add(k); if (k === 'models' && !ui.models) kinds.add(k); } for (const k of kinds) if (!this.isOn(k) && (helpers || !HELPERS.has(k))) { this.setKind(k, true); any = true; } if (any) this.shown();
  }
  /** Nobody should change what they cannot see: if all of the selection is hidden, it goes. Called whenever the selection is drawn. */
  refresh() { const s = this.ed.doc.sel; if (s.ids.size && this.hide.any && [...s.ids].every(i => { const o = this.ed.doc.objs.get(i); return !o || this.hide.has(o); })) this.ed.doc.sel = noSel(); this.draw(); }

  /* ---- search and replace ---- */
  go(h: Hit) { this.show(h.ids); this.ed.frame(); }
  show(ids: number[]) { this.reveal(ids, true); this.ed.select(ids); }
  /** The faces or things chosen, or everything. */
  scope(all: boolean): Scope { const s = this.ed.doc.sel; return all ? {} : s.faces.length ? { faces: s.faces } : { ids: new Set(s.ids) }; }
  textures(all: boolean) { return countTextures(this.ed.doc, this.scope(all)); }
  async replace(all: boolean, from: string, to: string, fit: Fit) {
    const key = ui.key; await this.ed.as.need([from, to]); if (key !== ui.key) return; let r = { sides: 0, objects: 0 }; const done = this.ed.doc.edit('Replace texture', t => { r = replaceTextures(this.h.tools, t, this.scope(all), from, to, fit); }); if (r.sides && !done) return; say(r.sides ? `${r.sides} surface${r.sides > 1 ? 's' : ''} on ${r.objects} object${r.objects > 1 ? 's' : ''} changed. Undo takes it back in one step.` : 'Nothing has that texture any more.');
  }
  /** While textures are being replaced, a click on one below only chooses it. */
  picks(t: string) { if (ui.panel !== 'replace') return false; ui.tex = t; return true; }

  /* ---- placing ---- */
  private async build(text: string): Promise<{ c: Build; notes: string[] }> { const { doc, notes } = readClip(text), as = this.ed.as, m = new Set<string>(); if (!as.classes.size) await as.loadClasses(); for (const o of doc.objs.values()) { const x = o.t === 'ent' && modelOf(o); if (x) m.add(x); } /* Objects that only the other map had come along. */ const own = [...m].filter(x => /^(models\/)?static\/\w+\.tik$/i.test(x) && !ownOf(x) && !as.classes.has('static_' + nameIn(x))); if (own.length) { const p = new URLSearchParams({ key: ui.key }); for (const x of own) p.append('model', x); await post('objects/bring?' + p).then(() => refresh(this.ed, own)).catch(() => {}); } await as.needModels(m); return { c: new Build(doc, new Space(doc, this.ed.world.space.kit)), notes }; }
  /** Where something lands: the surface under the cursor, or in flat views the point there. */
  private spot(e: At): { p: V3; n: V3 } {
    if (ui.view !== '3d') { const p = this.h.point(e, 0) || this.ed.at; return { p, n: [0, 0, 1] }; } const r = this.h.ray(e), h = this.ed.world.pick(r.o, r.d, { real: true }); if (h) return { p: h.p, n: h.n }; const g = this.h.point(e, 0); return { p: g && len(sub(g, r.o)) < 6000 ? g : mad(r.o, r.d, 600), n: [0, 0, 1] };
  }
  private shift(c: Build, e: At): V3 { const { p, n } = this.spot(e), b = clipBox(c); if (ui.view === '3d') return seat(b, p, n, ui.grid); /* The third direction cannot be seen, so there it keeps its place. */ return p.map((v, i) => i === AXIS[ui.view] ? 0 : snap(v - (b.min[i] + b.max[i]) / 2, ui.grid)) as V3; }
  private centre(): At { const r = this.cv.getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }; }
  private put(c: Build, e: At, what: string, note = '') {
    const d = this.shift(c, e); let ids: number[] = []; this.ed.doc.edit(what, t => { ids = putClip(this.h.tools, t, c.doc, d); }); if (!this.carry) this.ed.setTool('select'); this.ed.select(ids); say(`${ids.length} object${ids.length > 1 ? 's' : ''} placed${what === 'Paste' ? '' : ': ' + what.replace(/^Prefab /, '')}. ${note}Drag to move ${ids.length > 1 ? 'them' : 'it'}.`);
  }
  async paste(text: string) { const key = ui.key, { c, notes } = await this.build(text); if (key !== ui.key) return; this.drop(); this.ed.cancel(); this.put(c, this.mouse || this.centre(), 'Paste', notes.map(n => n + ' ').join('')); }
  private ghost(e: PointerEvent) { const c = this.carry!, d = this.shift(c.c, e), l = new Array<number>(c.edges.length); for (let i = 0; i < l.length; i++) l[i] = c.edges[i] + d[i % 3]; this.h.lines(l); this.h.tag(e, 'Click to place, R turns'); }
  private outline(c: Build) { const l: number[] = [], box = clipBox(c); for (const o of inClip(c.doc)) { if (l.length > 240000) { l.length = 0; boxEdges(box, l); break; } if (o.t === 'ent') { const b = c.space.box(o); if (b) boxEdges(b, l); } else for (const v of geo(o).edges) l.push(v); } return { box, edges: l }; }
  private turn() { const c = this.carry!, why = turnClip(c.c, 90, ui.grid); if (why) return say(why); Object.assign(c, this.outline(c.c)); if (this.mouse) this.ghost(this.mouse as PointerEvent); }
  async place(name: string) { const { c, notes } = await this.build(latin1(await getBytes('prefab?' + q({ name })))); this.ed.setTool('select'); this.carry = { c, name: 'Prefab ' + name, ...this.outline(c) }; say(`Click where "${name}" should go. R turns it, Shift+click places several, Escape stops. ${notes.join(' ')}`); }

  /* ---- prefabs ---- */
  list() { return getJson<Prefab[]>('prefabs'); }
  async keep(name: string, over: boolean) { name = prefabName(name); const text = clipText(this.ed.doc, this.ed.doc.sel.ids); if (!text) throw new Error('Select what you want to keep first.'); await post('prefab?' + q({ name, ...(over ? { over: '1' } : {}) }), text); await this.picture(name, text).catch(() => {}); say(`"${name}" is kept. Find it under Prefabs, in every map.`); }
  /** Those Claude made have no picture yet. */
  async picture(name: string, text?: string) { const png = await this.photo(text ?? latin1(await getBytes('prefab?' + q({ name })))); await post('prefabpic?' + q({ name }), png); }
  async forget(name: string) { await post('prefabgone?' + q({ name })); }
  async photo(text: string): Promise<Blob> {
    const { c } = await this.build(text), as = this.ed.as; await as.need(new Set(inClip(c.doc).flatMap(texturesOf))); const w = new World(c.doc, as), l = inClip(c.doc); /* Clip and trigger brushes only where there is nothing else. */ w.show.helpers = !l.some(o => o.t === 'ent' ? !!modelOf(o) : texturesOf(o).some(t => !as.helper(t))); w.reset(); const b = clipBox(c), mid = mul(add(b.min, b.max), 0.5), r = Math.max(8, len(sub(b.max, b.min)) / 2), scene = new THREE.Scene(), sun = new THREE.DirectionalLight('#fff', 2.2), cam = new THREE.PerspectiveCamera(30, W / H, r / 50, r * 20); w.flush(false); for (let i = 0; i < 60 && as.loading; i++) await new Promise(x => setTimeout(x, 50));
    scene.background = new THREE.Color('#b7c8ce'); sun.position.set(1, -2, 3); scene.add(new THREE.HemisphereLight('#ffffff', '#8d8a80', 2), sun, w.root, w.halos); cam.up.set(0, 0, 1); cam.position.set(...mad(mid, norm([0.9, -1.3, 0.75]), r * 3.9)); cam.lookAt(...mid); const ren = this.ren ||= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); ren.setSize(W, H, false); ren.render(scene, cam); const out = await new Promise<Blob | null>(ok => ren.domElement.toBlob(ok, 'image/png')); w.root.traverse(o => (o as THREE.Mesh).geometry?.dispose()); if (!out) throw new Error('No picture'); return out;
  }

  /* ---- links ---- */
  /** The entities in the selection, in the order they were chosen. */
  chosen(): Entity[] { const d = this.ed.doc, r = new Map<number, Entity>(); for (const i of d.sel.ids) { const o = d.objs.get(i), e = o && entOf(d, o); if (e) { r.set(e.id, e); if (r.size > 2) break; } } return [...r.values()]; }
  link(a: number, b: number) { const d = this.ed.doc, A = d.objs.get(a), Z = d.objs.get(b); if (A?.t !== 'ent' || Z?.t !== 'ent') return; let r = { name: '', was: '' }; try { if (!d.edit('Link', t => { r = link(d, t, A, Z); })) return; } catch (e) { return fail((e as Error).message); } say(`${titleOf(A)} now sets off ${titleOf(Z)} by the name "${r.name}".${r.was ? ` Before, it pointed to "${r.was}".` : ''}`); }
  unlink(a: number) { const A = this.ed.doc.objs.get(a); if (A?.t !== 'ent' || !targetOf(A)) return; this.ed.doc.edit('Unlink', t => unlink(t, A)); say('Not linked any more. The name stays, because a script may use it.'); }
  dragLink() { this.ed.setTool('select'); this.linking = ui.linking = true; say('Drag from the thing that sets something off, such as a trigger, to the thing it should set off, such as a door.'); }
  private middle(e: Entity, kids?: Map<number, Obj[]>): V3 | null { let b: Box | null = null; for (const o of originOf(e) ? [e] : kids?.get(e.id) || this.ed.doc.kids(e.id)) { const x = this.ed.world.box(o); if (x && Number.isFinite(x.min[0])) b = b ? join(b, x) : x; } return b && mul(add(b.min, b.max), 0.5); }
  private seen(e: Entity, kids: Map<number, Obj[]>) { const l = originOf(e) ? [e] : kids.get(e.id) || []; return l.some(o => !this.hide.has(o)); }
  private draw() {
    const d = this.ed.doc, l: number[] = [], own = new Set<number>(); if (!ui.links) for (const i of d.sel.ids) { const o = d.objs.get(i), e = o && entOf(d, o); if (e) own.add(e.id); }
    if (ui.links || own.size) { const all = linksOf(d, ui.links ? undefined : own), ends = new Set(all.flatMap(x => [x.from, x.to])), kids = new Map<number, Obj[]>(); if (ends.size) for (const o of d.objs.values()) if (o.t !== 'ent' && ends.has(o.ent)) { const k = kids.get(o.ent); if (k) k.push(o); else kids.set(o.ent, [o]); } const at = new Map<number, V3 | null>(); for (const i of ends) { const e = d.objs.get(i) as Entity; at.set(i, this.seen(e, kids) ? this.middle(e, kids) : null); } for (const x of all) { const a = at.get(x.from), b = at.get(x.to); if (a && b) for (const v of arrow(a, b)) l.push(v); } }
    if (!l.length && !this.arrows.visible) return; this.arrows.visible = l.length > 0; this.arrows.geometry.dispose(); this.arrows.geometry = new THREE.BufferGeometry(); this.arrows.geometry.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); this.ed.redraw();
  }
  kindName(k: string) { return NAME.get(k) || k; }
}
/** A line with its head past the middle, to be seen from every side. */
function arrow(a: V3, b: V3): number[] { const v = sub(b, a), L = len(v); if (L < 1) return []; const d = mul(v, 1 / L), s = norm(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), u = cross(s, d), k = clamp(L * 0.12, 6, 40), t = mad(a, d, Math.min(L, L * 0.6 + k)), f = mad(t, d, -k), r = [...a, ...b]; for (const w of [s, mul(s, -1), u, mul(u, -1)]) r.push(...t, ...mad(f, w, k * 0.45)); return r; }
