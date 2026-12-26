/** Camera, tools and commands. */
import * as THREE from 'three';
import { Doc, noSel, originOf, type Tx } from '../core/doc.ts';
import { Assets } from './assets.ts';
import { GAMMA } from './halo.ts';
import { World, geo, texturesOf, modelOf, boxEdges, type Hit } from './scene.ts';
import { ui, say, fail, type Tool, type ViewKind } from './state.svelte.ts';
import { Aside, Ghost } from './aside.ts';
import { blocksOfObject, loadOwn, ownOf, saveObject, times } from './objects.ts';
import { nice } from '../core/chapters.ts';
import { blocksText, footOf, isThing, placed, placesOf, readBlocks, sortOut, toBlocks, tooMuch, withModel } from '../core/placed.ts';
import type { Own } from '../core/objects.ts';
import { getBytes, getJson, getLit, post, q } from './api.ts';
import { readLit } from '../core/lit.ts';
import { History, mapOf, type Joined } from './history.ts';
import type { Start } from '../core/history.ts';
import { litGroup, FOG } from './lit.ts';
import { Sky } from './sky.ts';
import { colorOf, type Fog } from '../core/sky.ts';
import { asTwin, rights, twinOf } from '../core/vehicles.ts';
import { swapModel, type Solidity } from '../core/swap.ts';
import { Live } from './live.ts';
import { Thumbs } from './thumbs.ts';
import { CurveTool } from './curves.ts';
import { texCurves } from '../core/curves.ts';
import { Shaper } from './shape.ts';
import { LandTool } from './terrain.ts';
import { shapeBrushes, SHAPES } from '../core/shapes.ts';
import { densityOf, withDensity, parseMap, latin1, toLatin1, get, withKey, num, isTool, type Brush, type Entity, type Face, type Item, type MapFile, type Obj, type Patch, type Smart, type Stones } from '../core/map.ts';
import * as B from '../core/building.ts';
import { nextCorner, type Corner } from '../core/outline.ts';
import { anglesOf, backIn } from '../core/facing.ts';
import { type Hole, type Trim, type Want } from '../core/walls.ts';
import { type Built, type CutWall, type Gap } from '../core/cutwall.ts';
import { rayBox, enters, outline, matches, solid, isValid, planeOf, boxFaces, transformFace, solidOf, prismFaces } from '../core/geom.ts';
import { gripsOf, keyOf, reshape } from '../core/corners.ts';
import { Build, ID, yard, toWall, pushWall, detailed, type Rest } from '../core/build-tools.ts';
import { angleAt, along, ringPoints, wrap } from '../core/spin.ts';
import { Finder } from './find.ts';
import { MasonTool } from './mason.ts';
import { add, sub, mul, mad, dot, cross, norm, len, clamp, snap, anglesToMatrix, boxOf, emptyBox, join, type V2, type V3, type M3, type Box } from '../core/vec.ts';

export const TOOLS: [Tool, string, string][] = [
  ['select', 'Select', 'Click to select, Shift+click to add or remove. Shift+drag a frame around several things. Drag to move, Shift+drag the selection to move it up and down. The wheel moves it too: with Shift sideways, with Option up and down, with Cmd nearer and farther. It catches on surfaces nearby, shown in blue; Alt lets it pass. Drag a building\'s wall to push it, or a window to slide it.'],
  ['push', 'Push face', 'Drag a face to make the block bigger or smaller. While blocks are selected only they are pushed: the side nearest the cursor lights up. Click something else to switch. It catches on surfaces nearby, shown in blue. Alt lets it pass.'],
  ['turn', 'Turn', 'Click something, then drag a ring to turn it, or drag the thing itself to move it. A ring catches every 5 degrees; Option (Alt) turns freely. For an exact angle use the field on the right.'],
  ['corners', 'Corners', 'Click a block, then drag its corners or, in the middle of a side, its edges. Shift moves them up and down. Click corners to pick them, Shift+click picks several. They catch on the grid and on corners nearby; Option (Alt) lets them pass.'],
  ['build', 'Building', 'Drag a rectangle on the ground, or click corner by corner: walls catch on right angles, and the first corner catches the mouse to close the outline. Then set the height and click.'],
  ['inner', 'Inner wall', 'Drag from wall to wall inside a building. The ends snap to other walls, and the wall never leaves the building.'],
  ['door', 'Door', 'Click any wall to put a door in it. Size and door are set on the right. Slide it later with Select.'],
  ['window', 'Window', 'Click any wall to put a window in it. The size is set on the right. Slide it later with Select.'],
  ['stairs', 'Stairs', 'Click a building\'s floor. The opening in the floor above is cut for you.'],
  ['block', 'Block', 'Pick a shape on the right. Drag a rectangle on the ground or on top of something, then set the height and click.'],
  ['cut', 'Cut', 'Drag a line across a block to cut it there. Selected blocks are cut together.'],
  ['trim', 'Trim', 'Click the part of a wall that sticks out past another wall. Red shows what goes.'],
  ['paint', 'Texture', 'Click a face to select it, Shift+click adds more. Click a texture below to put it there. Alt+click paints directly.'],
  ['entity', 'Objects', 'Pick something below, then click where it should go. Drag anything already placed to move it. Lamps and switches turn their back to the wall by themselves; Option puts other things on a wall.'],
  ['curve', 'Curves', 'Click a curve and drag its points: orange ones lie on the surface, white ones pull it. A line of the net moves a whole row. Shift moves up and down, Shift+click and Shift+drag pick several. They catch on the grid and on corners nearby; Option (Alt) lets them pass. To draw a new one, pick a shape on the right.'],
  ['terrain', 'Terrain', 'Make ground with hills and shape it.'],
  ['mason', 'Wall', 'A garden wall of real stones. Drag a straight wall, or click corner by corner: the stones are laid by themselves. Click the last corner again to finish, or the first one to close the ring. Orange points move corners, white ones add some.']];
type Ray = { o: V3; d: V3 };
interface Drag { /** It began in the box of the selection, not on the thing itself. */ boxed?: boolean; /** The corners being pulled, the point held, corners of others to catch on, and the last way that worked. */ grip?: { keys: Set<string>; p: V3; near: V3[]; good: V3; why: string }; /** Which ring is dragged: its axis, middle and size, the point to turn around, and how far it has come. */ turn?: { k: number; c: V3; r: number; hub: V3; from: number | null; last: number; sum: number; way: V2 }; x: number; y: number; moved: boolean; button: number; kind: string; from?: V3; hit?: Hit | null; pivot?: V3; du?: number; dz?: number; axis?: V3; up?: boolean; id?: number; face?: number; key?: string; end?: V3; off?: V2; wall?: boolean; /** The surface a thing sat on when it was grabbed. */ sat?: V3; put?: boolean; marks?: Mark[]; /** What a click without dragging selects. */ under?: Hit | null; rails?: Rail[]; sub?: boolean; back?: number[]; whole?: boolean; gap?: { w: CutWall; g: Gap }; last?: Built }
/** One direction of a move: how far the moved things reach along it, their edges, and every surface square to it. */
interface Rail { d: V3; lo: number; hi: number; edges: number[]; box: Box; marks: { at: number; v: V3[]; box: Box }[] }
/** A surface a pushed face can line up with: its position along the push, how far off to the side it is, and its outline. */
interface Mark { at: number; off: number; v: V3[] }
interface Draft { kind: 'build' | 'block'; z: number; pts: V2[]; h: number; pull: boolean; y0?: number }
const AXIS = { '3d': 2, top: 2, front: 1, side: 0 } as const, FINE = 16;

export class Editor {
  doc = new Doc(); as = new Assets(); world = new World(this.doc, this.as); ren!: THREE.WebGLRenderer; scene = new THREE.Scene(); flat = new THREE.Scene(); cam = new THREE.PerspectiveCamera(65, 1, 4, 60000); ortho = new THREE.OrthographicCamera(); pos: V3 = [-900, -1100, 700]; yaw = 0.9; pitch = -0.45; at: V3 = [0, 0, 0]; zoom = 2000;
  private el!: HTMLElement; private cv!: HTMLCanvasElement; private inset!: HTMLElement; private band!: HTMLElement; private tag!: HTMLElement; private drag: Drag | null = null; private draft: Draft | null = null; private keys = new Set<string>(); private dirty = true; private gridLines: THREE.LineSegments; private over = new THREE.Group(); private sel3 = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff5a1f', depthTest: false, transparent: true })); private tmp = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff5a1f', depthTest: false, transparent: true })); private guide = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#00a8ff', depthTest: false, transparent: true })); private pad = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#1fbf4a', transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, side: THREE.DoubleSide })); private leak = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff1010', depthTest: false, transparent: true })); private lineBox = new THREE.Vector2(); /** Lights up what others just did. */ private glow = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffc400', depthTest: false, transparent: true })); private glows: { ids: number[]; at: number }[] = []; private clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6); private sun = new THREE.DirectionalLight('#fff0d2', 2.3); private work = 0;
  hist = new History(this);
  /** While the blocks of an object are edited, `doc` holds only those, and the map waits here with its own history. Others keep working in it, and nothing half-finished can reach it. */
  private aside: Aside | null = null;
  /** The whole map, also while an object is being edited. */ get map() { return this.aside?.doc || this.doc; }
  /** The Terrain tool. */
  land = new LandTool({ doc: this.doc, world: this.world, live: () => this.live, ray: e => this.ray(e), point: (e, z) => this.point(e, z, 2), screen: p => this.onScreen(p), eye: () => this.pos, redraw: () => { this.dirty = true; }, tmp: (l, bad) => this.showTmp(l, bad), tag: (e, t) => { if (e) this.showTag(e, t); else this.tag.hidden = true; }, box: (a, b) => this.bandAt(a, b), select: ids => { if (ids.length || this.doc.sel.ids.size) this.select(ids); }, settle: () => { this.world.wireDirty = true; this.refreshSel(); this.changed(); }, here: (doing, ids) => { this.said = ''; if (!this.aside) this.hist.here(doing, ids); } });
  private bandAt(a: V2 | null, b: V2 = [0, 0]) { this.band.hidden = !a; if (!a) return; const r = this.el.getBoundingClientRect(), s = this.band.style; s.left = Math.min(a[0], b[0]) - r.left + 'px'; s.top = Math.min(a[1], b[1]) - r.top + 'px'; s.width = Math.abs(b[0] - a[0]) + 'px'; s.height = Math.abs(b[1] - a[1]) + 'px'; }
  /** A field of the size in the panel, where the middle of the view looks. */
  landHere() { const { w, h } = this.size(), r = this.cv.getBoundingClientRect(), y = this.ray({ clientX: r.left + w / 2, clientY: r.top + h / 2 }), x = this.world.pick(y.o, y.d), p = x && x.t < 6000 ? x.p : this.pos; this.land.createHere([p[0], p[1], x && x.t < 6000 ? x.p[2] + 8 : 0]); }
  /** What tools do to a map, without mouse and screen. */
  private tools = new Build(this.doc, this.world.space, (o, d, x) => this.world.pick(o, d, { ...x, all: true }));
  /** Drawing and reshaping curved patches. */
  curves!: CurveTool; mason!: MasonTool;
  /** Mirror, scale, hollow, merge. */
  shape = new Shaper(this, this.tools);
  constructor() {
    this.curves = new CurveTool(this); this.mason = new MasonTool(this);
    this.scene.background = new THREE.Color('#b7c8ce'); this.flat.background = new THREE.Color('#dcd8c8'); this.scene.add(new THREE.HemisphereLight('#eef4f8', '#9a957e', 2.7)); this.sun.position.set(-0.5, -0.8, 1); this.scene.add(this.sun, this.world.root, this.world.halos); this.over.add(this.find.arrows, this.land.group); this.over.add(this.glow, this.sel3, this.guide, this.pad, this.tmp, this.leak, ...this.rings, this.dots); this.over.children.forEach(c => { c.frustumCulled = false; c.renderOrder = 9; });
    this.over.add(...this.curves.things, this.mason.dots);
    const g = new THREE.BufferGeometry(); this.gridLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#2d3420', transparent: true, opacity: 0.22, depthWrite: false })); this.gridLines.frustumCulled = false; this.flat.add(this.world.wires); this.cam.up.set(0, 0, 1); this.world.wires.children.forEach(c => c.frustumCulled = false);
    this.as.redraw = () => { this.dirty = true; ui.loading = 0; }; this.doc.changed = ids => { if (this.aside) { this.world.change(ids); this.refreshSel(); void this.fetchFor(ids); this.changed(); return; } const soon = this.land.later(ids); if (ui.live && !soon) this.live.change(ids); if (ids.includes(this.doc.world)) void this.air(); if (ui.lit && ids.length) { this.hideLit(); say('Back to the editing view. The baked light shows the map as it was compiled.'); } if (!soon) this.world.change(ids); this.refreshSel(); void this.fetchFor(ids); this.changed(); };
  }
  mount(el: HTMLElement, cv: HTMLCanvasElement, inset: HTMLElement, tag: HTMLElement) {
    this.el = el; this.cv = cv; this.inset = inset; this.tag = tag; this.band = document.createElement('div'); this.band.className = 'band'; this.band.hidden = true; el.append(this.band); this.ren = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); this.ren.setPixelRatio(Math.min(devicePixelRatio, 2)); this.ren.autoClear = false; this.ren.clippingPlanes = [this.clip];
    new ResizeObserver(() => { this.ren.setSize(el.clientWidth, el.clientHeight, false); this.dirty = true; }).observe(el);
    cv.addEventListener('pointerdown', e => this.down(e)); cv.addEventListener('pointermove', e => this.move(e)); cv.addEventListener('pointerup', e => this.up(e)); cv.addEventListener('pointercancel', () => this.cancel()); cv.addEventListener('contextmenu', e => e.preventDefault()); cv.addEventListener('dblclick', () => { if (ui.tool === 'select' && !ui.swap) this.frame(); }); cv.addEventListener('auxclick', e => { if (e.button === 2 && e.detail === 2 && ui.tool === 'select' && ui.swap) this.frame(); }); cv.addEventListener('wheel', e => { e.preventDefault(); this.wheel(e); }, { passive: false });
    addEventListener('keydown', e => { if (e.key === 'Control') this.keys.add('control'); /* Windows would open the browser's menu */ if (e.key === 'Alt') e.preventDefault(); this.key(e); }); addEventListener('keyup', e => { const k = e.key.toLowerCase(), tap = k === 's' && this.keys.has('s') && this.tapping(); this.keys.delete(k); if (k === 's') this.tapS = 0; if (tap) this.setTool('select'); }); addEventListener('blur', () => { this.keys.clear(); this.tapS = 0; }); addEventListener('beforeunload', e => { void this.hist.flush().catch(() => {}); if (ui.dirty || this.hist.sync.pend.length || ui.edit?.changed) e.preventDefault(); }); setInterval(() => void this.autosave(), 60000);
    this.find.mount(cv);
    let last = performance.now(); const loop = (t: number) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; this.fly(dt); this.carry(); this.here(); this.land.tick(dt); if (this.glows.length || this.trip) this.show(t); if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  redraw() { this.dirty = true; }
  settled() { this.world.wireDirty = true; this.refreshSel(); this.changed(); }
  private changed() { ui.rev++; this.labels(); this.dirty = true; }
  /** What Undo and Redo would do, and whether there is something to save. */
  labels() { if (this.aside) { const u = this.doc.undo, d = this.doc.redo; ui.undo = u.at(-1)?.label || ''; ui.redo = d.at(-1)?.label || ''; ui.dirty = this.map.head !== this.hist.clean; if (ui.edit) ui.edit.changed = this.aside.dirty || u.length > 0; return; } const { can, pend } = this.hist.sync, p = pend.at(-1); ui.undo = p ? p.e.label : can.undo; ui.redo = p ? '' : can.redo; ui.dirty = this.doc.head !== this.hist.clean; }
  /* ---- others in the same map ---- */
  private said = ''; private trip: { from: V3; to: V3; at: number } | null = null;
  /** Tells the others what is being dragged, so that nobody changes it meanwhile. */
  private here() { if (this.land.busy) return; if (this.aside) { const k = `edits the object ${ui.edit?.name}`; if (k !== this.said) { this.said = k; this.hist.here(k, []); } return; } const D = this.drag, t = D?.moved ? this.doc.open : null, s = this.doc.sel.ids, k = t ? `${D!.kind} ${s.size} ${t.swaps.size}` : ''; if (k === this.said) return; this.said = k; this.hist.here(t ? DOING[D!.kind] || 'changes something' : '', t ? [...new Set([...s, ...t.swaps.keys()])] : []); }
  /** Someone else changed these. */
  others(ids: number[]) {
    if (this.aside) return;
    if (ids.some(i => this.doc.sel.ids.has(i))) { this.spin.entry = null; this.picked.clear(); } const there = ids.filter(i => this.doc.objs.has(i) && i !== this.doc.world); if (!there.length) return; this.glows.push({ ids: there.slice(0, 400), at: performance.now() }); if (!ui.follow || this.drag || this.draft) return;
    const b = this.world.selBox({ ...noSel(), ids: new Set(there) }); if (!b || !Number.isFinite(b.min[0])) return; const c = mul(add(b.min, b.max), 0.5); if (ui.view !== '3d') { this.at = c; this.dirty = true; return; }
    const d = this.dir(), f: V3 = norm([d[0], d[1], Math.min(d[2], -0.35)]); this.yaw = Math.atan2(f[1], f[0]); this.pitch = Math.asin(f[2]); this.trip = { from: this.pos, to: mad(c, f, -Math.max(220, len(sub(b.max, b.min)) * 1.4)), at: performance.now() };
  }
  private show(t: number) {
    const live = this.glows.filter(g => t - g.at < GLOW); if (live.length !== this.glows.length || this.glow.userData.last !== live.at(-1)) { this.glow.geometry.dispose(); this.glow.geometry = lines(live.length ? this.world.outline({ ...noSel(), ids: new Set(live.flatMap(g => g.ids)) }) : []); this.glow.userData.last = live.at(-1); } this.glows = live; const young = live.at(-1); if (young) (this.glow.material as THREE.LineBasicMaterial).opacity = 1 - Math.max(0, (t - young.at) / GLOW) ** 2;
    const T = this.trip; if (T) { const k = clamp((t - T.at) / 350, 0, 1), e = k * k * (3 - 2 * k); this.pos = add(T.from, mul(sub(T.to, T.from), e)); if (k === 1 || this.keys.size || this.drag) this.trip = null; } this.dirty = true;
  }
  private async fetchFor(ids: Iterable<number>, doc = this.doc, world = this.world) { const t = new Set<string>(), m = new Set<string>(); for (const id of ids) { const o = doc.objs.get(id); if (!o) continue; if (o.t === 'ent') { const k = modelOf(o); if (k && !this.as.models.has(k)) m.add(k); } else for (const x of texturesOf(o)) if (!this.as.info.has(x.toLowerCase())) t.add(x); } const w = this.work; if (t.size) { await this.as.need(t); if (w !== this.work) return; for (const k of t) { for (const id of [k.toLowerCase(), k.toLowerCase() + '|2']) { const o = this.as.mats.get(id); if (o && !o.map) this.as.mats.delete(id); } } world.change([...ids].filter(i => doc.objs.has(i))); if (ui.live) this.live.change([...ids]); } if (m.size) { await this.as.needModels(m); world.change([...ids].filter(i => doc.objs.get(i)?.t === 'ent')); this.refreshSel(); } this.dirty = true; }

  /* ---- files ---- */
  async open(text: string | MapFile, name: string, pak = '', start: Start | Joined = { kind: 'file', name }, src = '') {
    if (this.aside) this.endEdit(); this.letGo(); ui.before = null;
    await this.hist.flush().catch(() => {}); const m = typeof text === 'string' ? parseMap(text) : text, old = 'key' in start ? start : null, room = old || await this.hist.create(text as string, name, pak, src, start as Start); this.cancel(); this.hideLit(); this.hideLive(); this.work++; ui.busy = 'Loading textures and models'; this.as.key = room.key; this.as.clear(pak); this.hist.begin(room, m); ui.key = room.key; ui.name = room.name; ui.pak = pak; ui.src = room.src; ui.own = []; this.leak.geometry.dispose(); this.leak.geometry = new THREE.BufferGeometry(); ui.cut = null; this.world.show.cut = null; this.clip.constant = 1e6; this.glows = []; this.trip = null;
    const t = new Set<string>(), k = new Set<string>(); for (const o of m.objs) { if (o.t === 'ent') { const x = modelOf(o); if (x) k.add(x); } else for (const x of texturesOf(o)) t.add(x); }
    try { for (const [n, c] of this.as.classes) if (c.own) this.as.classes.delete(n); await this.as.loadClasses(); await loadOwn(this).catch(() => []); await this.as.need(t); await this.as.needModels(k); } finally { ui.busy = ''; this.world.reset(); this.refreshSel(); this.hist.go(); }
    this.find.fresh();
    ui.fog = null; void this.air(); this.changed(); this.home();
  }
  /** Goes on where a history stands. */
  async openOld(r: Joined, hint: string) { const o = r.people.filter(p => p.who.id !== r.me).map(p => p.who.name); await this.open(mapOf(r), r.name, r.pak, r); say([hint, r.note, o.length ? `You see it as it is right now, because ${o.join(' and ')} ${o.length > 1 ? 'are' : 'is'} in it too.` : '', r.later ? r.later > 1 ? `There are ${r.later} later steps you had not saved. Redo or History brings them back.` : 'There is one later step you had not saved. Redo or History brings it back.' : ''].filter(Boolean).join(' ')); }
  async openFile(from: string, path: string) {
    const name = path.replace(/^.*\//, '').replace(/\.map$/i, ''); if (from === 'maps' && /^[\w-]{1,60}\.map$/i.test(path)) { return this.openOld(await this.hist.join('m:' + name, true), 'Opened.'); }
    await this.open(latin1(await getBytes('map?' + q({ from, path }))), name, '', { kind: from === 'sources' ? 'source' : from === 'autosave' ? 'autosave' : 'map', name: path }); say(from === 'sources' ? 'This is a copy of EA\'s source. Saving puts it in your own maps.' : 'Opened.');
  }
  async openBsp(pak: string, path: string, bytes?: Uint8Array) { ui.busy = 'Turning the compiled map back into blocks'; try { const r = await (bytes ? (await post('bsp', bytes as BodyInit)).json() : getJson<{ text: string; notes: string[]; stats: Record<string, number> }>('bsp?' + q({ pak, path }))); await this.open(r.text, path.replace(/^.*\//, '').replace(/\.bsp$/i, '').replace(/[^\w-]/g, '_'), pak, { kind: 'bsp', name: (pak ? pak + ' ' : '') + path }, bytes ? '' : pak + '|' + path); say(`${r.stats.brushes} blocks, ${r.stats.patches} patches, ${r.stats.terrain} terrain patches and ${r.stats.models} objects read. ${r.notes.join(' ')}`); } finally { ui.busy = ''; } }
  async newMap() { await this.open(yard(), 'untitled', '', { kind: 'new', name: '' }); say('An empty yard with sky, sun and player starts. Pick Building and draw a house.'); }
  /** The server writes what it has, so what others did is in it too. */
  async save(name: string, fresh = false) { const r = await this.hist.save(name, !fresh); this.labels(); say(`Saved as maps/${r.name}.map.`); }
  private auto = -1; private kept = -1; private async autosave() { if (!ui.dirty || ui.busy || this.auto === ui.rev) return; this.auto = ui.rev; const first = this.kept !== this.work; this.kept = this.work; await post('backup?' + q({ name: (ui.name || 'untitled').replace(/[^\w-]/g, '_'), ...(first ? { first: '1' } : {}) }), toLatin1(this.map.text()) as BodyInit).catch(() => {}); }
  /* ---- sky and fog ---- */
  private sky = new Sky(() => { this.dirty = true; }); private told: { key: string; fog: Promise<Fog | null> } | null = null; private bright = 1;
  /** Looks up the sky most faces use, and the fog: the map's own keys first, then its script. */
  async air(gamma = this.bright) {
    this.bright = gamma; const n = new Map<string, number>(), w = this.work, world = this.map.objs.get(this.map.world) as Entity, own = Number(get(world, 'farplane') || 0); for (const o of this.map.objs.values()) if (o.t === 'brush') for (const f of o.faces) if (/^sky\//i.test(f.tex) || this.as.info.get(f.tex.toLowerCase())?.parms.includes('sky')) n.set(f.tex, (n.get(f.tex) || 0) + 1);
    void this.sky.load([...n].sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]), ui.pak, gamma).catch(() => {});
    const [pak, path] = ui.src.includes('|') ? ui.src.split('|') : [ui.pak, ''], key = [ui.name, pak, path].join('|'); if (this.told?.key !== key) this.told = { key, fog: getJson<Fog | null>('fog?' + q({ name: ui.name, pak, path, key: ui.key })).catch(() => null) };
    const f: Fog | null = own > 0 ? { d: own, c: colorOf(get(world, 'farplane_color')) || [0, 0, 0], from: '' } : await this.told.fog; if (w !== this.work) return; ui.fog = f; this.fogged();
  }
  setBounces(on: boolean) { ui.bounces = on; this.live.setBounces(on); say(on ? 'With bounced light, as the compile qualities "with bounces" and "final" make it.' : 'Without bounced light, as the compile qualities "quick" and "sky" make it. EA\'s newer mohdm6 has none either.'); }
  /** The map's script was written, and it may say something about fog. */
  scripted() { this.told = null; void this.air(); }
  fogged() { const f = ui.showFog ? ui.fog : null; FOG.value.set(...(f?.c || [0, 0, 0]) as V3, f?.d || 0); this.dirty = true; }
  setFog(d: number, c: V3 | null) { const id = this.doc.world; this.doc.edit('Change fog', t => { let o = this.doc.objs.get(id) as Entity; o = withKey(o, 'farplane', d > 0 ? String(Math.round(d)) : null); o = withKey(o, 'farplane_color', d > 0 ? (c || [0.6, 0.62, 0.65]).map(v => String(Math.round(v * 1000) / 1000)).join(' ') : null); t.set(o); }); this.refreshSel(); }
  /* ---- light ---- */
  thumbs = new Thumbs(this.as);
  live = new Live(this.doc, this.as, () => this.ren, () => { this.dirty = true; }, n => { ui.lightLeft = n; });
  /** Finding, hiding, copying, prefabs and links. */
  find = new Finder(this, { ray: e => this.ray(e), point: (e, h) => this.point(e, h), pick: e => this.pick(e), button: e => this.button(e), lines: l => this.showTmp(l), clear: () => this.clearTmp(), tag: (e, t) => this.showTag(e, t), busy: () => !!this.drag, tools: this.tools });
  hideLive() { if (!ui.live) return; ui.live = false; this.live.stop(); this.scene.remove(this.live.group); this.world.show.lit = false; this.world.recolor(); this.dirty = true; }
  async showLive() { if (this.aside) return say('Finish the object first. Then the light shows it in the map.'); this.hideLit(); if (ui.view !== '3d') this.setView('3d'); ui.busy = 'Calculating light'; try { const { gamma } = await getJson<{ gamma: number }>('gamma'); await this.live.start(gamma); ui.live = true; void this.air(gamma); this.world.show.lit = true; this.world.recolor(); this.scene.add(this.live.group); const none = ![...this.doc.objs.values()].some(o => o.t === 'ent' && get(o, 'classname') === 'light') && !get(this.doc.objs.get(this.doc.world) as Entity, 'suncolor'); say(none ? 'This map has no lamps and no sun yet, so it is dark. Add a light with the Objects tool.' : 'Live light. It follows your changes. Turn on Helpers to see and move the lamps.'); } finally { ui.busy = ''; this.dirty = true; } }
  private litRoot: THREE.Group | null = null;
  hideLit() { ui.lit = false; if (this.litRoot) { this.scene.remove(this.litRoot); (this.litRoot.userData.free as () => void)(); this.litRoot = null; } this.dirty = true; }
  async showLit() {
    if (this.aside) return say('Finish the object first. Then the light shows it in the map.'); this.hideLive(); if (ui.view !== '3d') this.setView('3d'); this.cancel(); ui.busy = 'Loading the light'; const w = this.work, [pak, path] = ui.src.includes('|') ? ui.src.split('|') : ['', ''];
    try {
      const f = await getLit({ name: (ui.name || 'untitled').replace(/[^\w-]/g, '_').slice(0, 60), pak, path }), lit = readLit(f.bytes); if (!lit.pages) throw new Error('The last compile had no light. Compile again with quick light.');
      await this.as.need(lit.meshes.map(m => m.tex)); await this.as.needModels(lit.props.map(p => p.model)); if (w !== this.work) return; this.hideLit(); this.litRoot = litGroup(lit, this.as, f.gamma); this.scene.add(this.litRoot); ui.lit = true; void this.air(f.gamma); say(f.made ? `Light from your compile of ${new Date(f.made).toLocaleString()}. Changes since then are not in it.` : 'Light from the finished map in the game, as its makers compiled it. Compile to see it with your changes.');
    } finally { ui.busy = ''; this.dirty = true; }
  }
  showLeak(p: V3[]) { const l: number[] = []; for (let i = 1; i < p.length; i++) l.push(...p[i - 1], ...p[i]); this.leak.geometry.dispose(); this.leak.geometry = lines(l); if (p.length) { this.pos = add(p[0], [-200, -200, 200]); this.lookAt(p[0]); } this.dirty = true; }

  /** Flies to the hole of a leak, into the map and not behind a wall, and selects what is around it. */
  showHole(h: { at: V3; into: V3; ids: number[] }) {
    if (ui.view !== '3d') this.setView('3d'); this.setTool('select'); this.select(h.ids.filter(i => this.doc.objs.has(i))); const n: V3 = len(h.into) ? h.into : [0, 0, 1], side: V3 = Math.abs(n[2]) > 0.9 ? [0.3, 0.3, 0] : [0, 0, 0.35], ways = [n, mul(n, -1)].map(w => { const d = norm(add(w, side)), from = add(h.at, mul(d, 2)), t = this.world.pick(from, d)?.t ?? Infinity; return { d, t: Math.min(256, t - 8) }; });
    const way = ways[0].t >= 48 || ways[0].t >= ways[1].t ? ways[0] : ways[1]; this.pos = add(h.at, mul(way.d, Math.max(24, way.t))); this.lookAt(h.at); this.at = [...h.at]; this.zoom = 512; this.dirty = true;
  }

  /* ---- camera ---- */
  /** Selects things and goes where they can be seen: not behind a wall, and not below the floor. */
  lookOver(ids: number[]) {
    this.find.reveal(ids, true); this.select(ids); const b = this.world.selBox(this.doc.sel); if (!b || ui.view !== '3d') return this.frame(); const c = mul(add(b.min, b.max), 0.5), half = mul(sub(b.max, b.min), 0.5), far = Math.max(72, len(half) * 2.6), skip = new Set(ids); let best: V3 | null = null, most = -1;
    for (let i = 0; i < 12; i++) for (const up of [0.35, 0.8, 0]) { const a = i * Math.PI / 6, d = norm([Math.cos(a), Math.sin(a), up]), out = Math.min(...[0, 1, 2].map(k => Math.abs(d[k]) < 1e-3 ? Infinity : half[k] / Math.abs(d[k]))) + 2, from = mad(c, d, out), h = this.world.space.pick(from, d, { real: true, things: true, skip }), back = this.world.space.pick(mad(c, d, far), mul(d, -1), { real: true, things: true, skip }), t = Math.min(far - out, (h?.t ?? Infinity) - 6); if (t < 4) continue;
      /* Nothing in the way back either: a ray that begins inside a wall does not notice it. */ const free = !back || back.t > far - out - 1 || h; const s = t + (free ? 1000 : 0) - (up === 0 ? 20 : 0); if (s > most) { most = s; best = mad(from, d, t); } }
    if (!best) return this.frame(); this.pos = best; this.lookAt(c); this.at = [...c]; this.zoom = len(half) * 4; this.dirty = true;
  }
  /** Stands at a place and looks to one side, `yaw` in degrees. */
  lookFrom(p: V3, yaw: number) { if (ui.view !== '3d') this.setView('3d'); this.pos = [...p]; this.yaw = yaw * Math.PI / 180; this.pitch = 0; this.at = [...p]; this.dirty = true; }
  private dir(): V3 { return [Math.cos(this.yaw) * Math.cos(this.pitch), Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch)]; }
  private lookAt(p: V3) { const d = sub(p, this.pos); this.yaw = Math.atan2(d[1], d[0]); this.pitch = clamp(Math.atan2(d[2], Math.hypot(d[0], d[1])), -1.55, 1.55); }
  home() { const s = [...this.doc.objs.values()].filter((o): o is Entity => o.t === 'ent' && /^info_player_(start|deathmatch|allied)$/.test(get(o, 'classname') || '') && !!originOf(o)).sort((a, b) => /start/.test(get(a, 'classname')!) ? -1 : 1)[0]; const p = s ? originOf(s)! : [0, 0, 0] as V3, small = this.doc.objs.size < 60, a = Number(s && get(s, 'angle') || 0) * Math.PI / 180; if (small) { this.pos = add(p, [-250, -520, 420]); this.lookAt(add(p, [100, 400, 40])); } else { this.pos = add(p, [0, 0, 82]); this.yaw = a; this.pitch = 0; } this.at = [...p]; this.zoom = 2400; this.dirty = true; }
  frame() { const b = this.world.selBox(this.doc.sel); if (!b) return; const c = mul(add(b.min, b.max), 0.5), r = Math.max(96, len(sub(b.max, b.min))); this.pos = mad(c, this.dir(), -r * 1.2); this.at = c; this.zoom = r * 2; this.dirty = true; }
  private size() { return { w: this.el.clientWidth || 1, h: this.el.clientHeight || 1 }; }
  private setCam(asp: number) { this.cam.position.set(...this.pos); this.cam.lookAt(...add(this.pos, this.dir())); this.cam.aspect = asp; this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld(); }
  private setOrtho(v: ViewKind, asp: number, z: number) { const c = this.ortho, F = 30000; c.top = z / 2; c.bottom = -z / 2; c.left = -z / 2 * asp; c.right = z / 2 * asp; c.near = 1; c.far = F * 2; const a = this.at; if (v === 'front') { c.up.set(0, 0, 1); c.position.set(a[0], -F, a[2]); c.lookAt(a[0], 0, a[2]); } else if (v === 'side') { c.up.set(0, 0, 1); c.position.set(F, a[1], a[2]); c.lookAt(0, a[1], a[2]); } else { c.up.set(0, 1, 0); c.position.set(a[0], a[1], F); c.lookAt(a[0], a[1], 0); } c.updateProjectionMatrix(); c.updateMatrixWorld(); }
  private grid(v: ViewKind, asp: number, zoom: number) { const l: number[] = [], g = ui.grid; if (v === '3d') { const s = Math.max(64, g), c = [snap(this.pos[0], s * 8), snap(this.pos[1], s * 8)], R = 32; for (let i = -R; i <= R; i++) l.push(c[0] + i * s, c[1] - R * s, 0.5, c[0] + i * s, c[1] + R * s, 0.5, c[0] - R * s, c[1] + i * s, 0.5, c[0] + R * s, c[1] + i * s, 0.5); } else { let s: number = g; while (zoom / s > 120) s *= 2; const H = zoom / 2 + s, W = H * Math.max(1, asp) + s, [i, j] = [0, 1, 2].filter(k => k !== AXIS[v]), a = this.at, P = (x: number, y: number) => { const p: V3 = [0, 0, 0]; p[i] = x; p[j] = y; p[AXIS[v]] = v === 'front' ? 20000 : -20000; return p; }; for (let x = Math.ceil((a[i] - W) / s) * s; x <= a[i] + W; x += s) l.push(...P(x, a[j] - H), ...P(x, a[j] + H)); for (let y = Math.ceil((a[j] - H) / s) * s; y <= a[j] + H; y += s) l.push(...P(a[i] - W, y), ...P(a[i] + W, y)); } this.gridLines.geometry.dispose(); this.gridLines.geometry = lines(l); }
  private render(v: ViewKind, asp: number, z: number) { this.clip.constant = this.world.show.cut === null ? 1e6 : this.world.show.cut + 0.5; const s = v === '3d' ? this.scene : this.flat, cut = this.clip.constant; if (v !== '3d') this.clip.constant = 1e6; this.grid(v, asp, z); this.showRings(); this.showDots(); this.curves.show(); this.mason.show(); s.add(this.gridLines, this.over); const back = this.aside; if (back) { if (v === '3d') this.setCam(asp); else this.setOrtho(v, asp, z); (this.gridLines.material as THREE.LineBasicMaterial).color.set(v === '3d' ? '#c9cab9' : '#2d3420'); back.draw(this.ren, v, v === '3d' ? this.cam : this.ortho); s.background = null; } if (v === '3d') { this.setCam(asp); this.world.root.visible = !this.litRoot; GAMMA.value = this.litRoot || ui.live ? 1 / this.bright : 1; if (ui.live) { this.world.hush(true); this.live.eye = [...this.pos]; this.live.held = !!this.drag; } this.gridLines.visible = !this.litRoot && !ui.live; if (this.litRoot || ui.live) { this.sky.group.position.set(...this.pos); s.add(this.sky.group); } else s.remove(this.sky.group); this.ren.render(s, this.cam); this.gridLines.visible = true; } else { this.setOrtho(v, asp, z); this.world.wires.children.forEach(c => c.frustumCulled = false); this.ren.render(s, this.ortho); } this.clip.constant = cut; }
  private draw() {
    this.world.flush(!this.drag?.moved || ui.view !== '3d'); this.aside?.world.flush(true); const { w, h } = this.size(), r = this.ren; r.setScissorTest(false); r.setViewport(0, 0, w, h); r.clear(); this.render(ui.view, w / h, this.zoom);
    const a = this.inset.getBoundingClientRect(), b = this.el.getBoundingClientRect(); if (a.width) { r.setScissorTest(true); const x = a.left - b.left, y = b.bottom - a.bottom; r.setScissor(x, y, a.width, a.height); r.setViewport(x, y, a.width, a.height); r.clear(); const keep = this.at; if (ui.view === '3d') { const d = this.dir(); this.at = [this.pos[0] + d[0] * 300, this.pos[1] + d[1] * 300, 0]; } this.render(ui.view === '3d' ? 'top' : '3d', a.width / a.height, 2200); this.at = keep; r.setScissorTest(false); }
    if (ui.view === '3d') this.setCam(w / h); else this.setOrtho(ui.view, w / h, this.zoom);
  }
  /** S walks back when held, and picks Select when only tapped. Until that is clear, the camera waits. */
  private tapS = 0; private tapping() { return this.tapS > 0 && performance.now() - this.tapS < 200; }
  private fly(dt: number) {
    const k = this.keys; if (!k.size) return; const h = (...n: string[]) => n.some(x => k.has(x)) ? 1 : 0, f = h('w', 'arrowup') - (h('arrowdown') || (this.tapping() ? 0 : h('s'))), x = h('d', 'arrowright') - h('a', 'arrowleft'), z = h('e') - h('q'); if (!f && !x && !z) return; const v = 900 * dt * (k.has('shift') ? 3 : 1);
    if (ui.view === '3d') { const d = this.dir(); this.pos = add(this.pos, [(d[0] * f + Math.sin(this.yaw) * x) * v, (d[1] * f - Math.cos(this.yaw) * x) * v, (d[2] * f + z) * v]); } else { const s = this.zoom * dt * 0.8, [i, j] = [0, 1, 2].filter(n => n !== AXIS[ui.view]); this.at[i] += x * s; this.at[j] += f * s; } this.dirty = true;
  }
  /** The wheel with a key held moves what is selected: Shift sideways, Option up and down, Cmd or Ctrl nearer and farther. A pinch also claims Ctrl, so that key must really be down. */
  private spin = { sum: 0, sign: 0, at: 0, way: '', entry: null as unknown, off: 0 };
  private nudge(e: WheelEvent, way: 'side' | 'up' | 'deep') {
    const R = this.spin, now = performance.now(), T = 60, d = clamp((e.deltaY || e.deltaX) * (e.deltaMode ? 40 : 1), -T, T); if (!d) return; /* one click of a wheel is one step; a trackpad adds up */ if (now - R.at > 250 || R.way !== way || R.sign !== Math.sign(d)) R.sum = Math.sign(d) * T; else R.sum += d; R.sign = Math.sign(d); const same = now - R.at < 1200 && R.entry && this.doc.undo.at(-1) === R.entry; R.at = now; R.way = way; const n = Math.trunc(R.sum / T); if (!n) return; R.sum -= n * T;
    const list = this.doc.selected(), g = list.every(o => o.t === 'ent') ? Math.min(ui.grid, 8) : ui.grid, main = (v: V3): V3 => { const i = [0, 1].sort((a, b) => Math.abs(v[b]) - Math.abs(v[a]))[0], r: V3 = [0, 0, 0]; r[i] = Math.sign(v[i]) || 1; return r; }, [f, r] = this.basis();
    const axis: V3 = ui.view === '3d' ? (way === 'up' ? [0, 0, -1] : way === 'side' ? main(r) : mul(main(f), -1)) : ui.view === 'top' ? (way === 'side' ? [1, 0, 0] : way === 'up' ? [0, -1, 0] : [0, 0, 1]) : way === 'up' ? [0, 0, -1] : ui.view === 'front' ? (way === 'side' ? [1, 0, 0] : [0, -1, 0]) : way === 'side' ? [0, 1, 0] : [1, 0, 0];
    const v = mul(axis, n * g).map(x => x || 0) as V3; this.doc.edit('Move', t => { this.moveAll(t, this.withKids(), ID, v); }); const u = this.doc.undo, last = u.at(-1)!; if (same && u.length > 1) { const old = u[u.length - 2], m = new Map(old.swaps.map(s => [s[0], [...s] as typeof s])); for (const s of last.swaps) { const x = m.get(s[0]); if (x) x[2] = s[2]; else m.set(s[0], s); } u.pop(); old.swaps = [...m.values()]; this.doc.merged(old, last); } R.entry = u.at(-1);
    this.world.wireDirty = true; this.refreshSel(); this.changed(); this.showMatches(this.doc.sel.ids); this.showTag(e as unknown as PointerEvent, v.map(num).join(' ')); clearTimeout(R.off); R.off = window.setTimeout(() => { if (!this.drag) this.tag.hidden = true; }, 900);
  }
  private wheel(e: WheelEvent) {
    const way = e.shiftKey ? 'side' : e.altKey ? 'up' : e.metaKey || (e.ctrlKey && this.keys.has('control')) ? 'deep' : ''; if (way && this.doc.sel.ids.size && !this.doc.sel.ids.has(this.doc.world)) { if (!this.drag && !this.draft) this.nudge(e, way); return; }
    const k = clamp(e.deltaY, -150, 150); if (ui.view === '3d') { const r = this.ray(e), h = this.world.pick(r.o, r.d); this.pos = mad(this.pos, r.d, -k * clamp((h ? h.t : 900) / 900, 0.1, 5)); } else { const p = this.point(e, 0); this.zoom = clamp(this.zoom * Math.exp(k * 0.0018), 64, 40000); this.setOrtho(ui.view, this.size().w / this.size().h, this.zoom); const n = this.point(e, 0); if (p && n) this.at = add(this.at, sub(p, n)); } this.dirty = true; }
  private ray(e: { clientX: number; clientY: number }): Ray { const b = this.cv.getBoundingClientRect(), n = this.lineBox.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), { w, h } = this.size(); if (ui.view === '3d') { this.setCam(w / h); const p = new THREE.Vector3(n.x, n.y, 0.5).unproject(this.cam); return { o: [...this.pos], d: norm([p.x - this.pos[0], p.y - this.pos[1], p.z - this.pos[2]]) }; } this.setOrtho(ui.view, w / h, this.zoom); const p = new THREE.Vector3(n.x, n.y, 0).unproject(this.ortho), d: V3 = ui.view === 'top' ? [0, 0, -1] : ui.view === 'front' ? [0, 1, 0] : [-1, 0, 0], o: V3 = [p.x, p.y, p.z]; o[AXIS[ui.view]] = ui.view === 'front' ? -30000 : 30000; return { o, d }; }
  /** The cursor on a plane square to an axis (3D: horizontal). */
  private point(e: { clientX: number; clientY: number }, h: number, ax = AXIS[ui.view] as number): V3 | null { const r = this.ray(e); if (Math.abs(r.d[ax]) < 1e-5) return null; const t = (h - r.o[ax]) / r.d[ax]; return t > 0 && t < 80000 ? mad(r.o, r.d, t) : null; }
  private pick(e: PointerEvent, holes = false): Hit | null {
    const r = this.ray(e); if (ui.view === '3d') return this.world.pick(r.o, r.d, { holes }); const p = this.point(e, 0)!, id = this.world.pickFlat(p, AXIS[ui.view]); if (id === null) return null; const h = this.world.pick(r.o, r.d, { holes, only: new Set([id]) }), o = this.doc.objs.get(id)!, b = this.world.box(o)!; if (o.t === 'smart') { const g = this.partUnder(o, p, holes); if (g) { const x = solidOf(g.faces.map(planeOf)); return { t: 0, p: p.map((v, i) => i === AXIS[ui.view] ? (x.box.min[i] + x.box.max[i]) / 2 : v) as V3, n: mul(r.d, -1), id, face: 0, tex: '', gen: g }; } } if (h && h.id === id) return h; p[AXIS[ui.view]] = (b.min[AXIS[ui.view]] + b.max[AXIS[ui.view]]) / 2; return { t: 0, p, n: mul(r.d, -1), id, face: -1, tex: '' };
  }

  /** The face a drag would push. With brushes selected it is always one of theirs: the one under the cursor, or else the side nearest to it. */
  private pushAt(e: PointerEvent, under: Hit | null): Hit | null {
    const l = this.doc.selected().filter((o): o is Brush => o.t === 'brush'); if (!l.length) return under; const r = this.ray(e), box = this.cv.getBoundingClientRect(), flat = ui.view !== '3d', cam = flat ? this.ortho : this.cam, v = new THREE.Vector3();
    const px = (p: V3): V2 | null => { v.set(...p).applyMatrix4(cam.matrixWorldInverse); if (!flat && v.z > -1) return null; v.applyMatrix4(cam.projectionMatrix); return [box.left + (v.x + 1) / 2 * box.width, box.top + (1 - v.y) / 2 * box.height]; }; let on: Hit | null = null, side: Hit | null = null, far = Infinity;
    for (const o of l) {
      const s = solid(o), x = enters(s, r.o, r.d); if (x && (!on || x.t < on.t)) on = { t: x.t, p: mad(r.o, r.d, x.t), n: x.n, id: o.id, face: x.face, tex: o.faces[x.face].tex };
      for (const g of outline(s, p => flat ? r.d : sub(p, r.o))) { const a = px(g.a), b = px(g.b); if (!a || !b) continue; const w = [b[0] - a[0], b[1] - a[1]], q = w[0] ** 2 + w[1] ** 2, k = q ? clamp(((e.clientX - a[0]) * w[0] + (e.clientY - a[1]) * w[1]) / q, 0, 1) : 0, dist = Math.hypot(e.clientX - a[0] - w[0] * k, e.clientY - a[1] - w[1] * k); if (dist >= far) continue; const p = add(g.a, mul(sub(g.b, g.a), k)); far = dist; side = { t: len(sub(p, r.o)), p, n: g.n, id: o.id, face: g.face, tex: o.faces[g.face].tex }; }
    }
    return on && !(side && far < 7) ? on : side || under;
  }
  /** How far along a line the cursor points. */
  private along(e: PointerEvent, from: V3, n: V3): number | null { const r = this.ray(e), w = sub(r.o, from), b = dot(n, r.d), c = 1 - b * b; return c < 1e-4 ? null : (dot(n, w) - b * dot(r.d, w)) / c; }
  /** The wall, opening or stairs of a building under the cursor in a flat view, on the floor being shown. */
  private partUnder(o: Smart, p: V3, holes: boolean) { const cut = this.world.show.cut, ax = AXIS[ui.view], [i, j] = [0, 1, 2].filter(k => k !== ax); let best: B.GenBrush | null = null, a = Infinity; for (const g of B.generate(o.data)) { if ((!g.ref.k && g.ref.stair === undefined) || (g.hole && !holes)) continue; if (ax === 2 && B.floorZ(o.data, g.lvl) >= (cut ?? B.floorZ(o.data, 0) + 1)) continue; if (ax === 2 && cut !== null && B.floorZ(o.data, g.lvl + 1) < cut) continue; const s = solidOf(g.faces.map(planeOf)); if (s.planes.some(q => { const c: V3 = [0, 0, 0]; c[i] = p[i]; c[j] = p[j]; return Math.abs(q.n[ax]) < 0.01 && dot(q.n, c) > q.d + 1; })) continue; const b = s.box, z = (g.hole ? 0 : 1e9) + (b.max[i] - b.min[i]) * (b.max[j] - b.min[j]); if (z < a) { a = z; best = g; } } return best; }

  /* ---- overlays ---- */
  refreshSel() { this.find.refresh(); const s = this.doc.sel, l = this.world.outline({ ...s, ids: this.curves.outlined(s.ids) }); for (const f of s.faces) for (const v of this.world.faceLoop(f.id, f.face)) l.push(v); this.sel3.geometry.dispose(); this.sel3.geometry = lines(l); this.dirty = true; }
  private showTmp(l: number[], bad = false) { this.tmp.geometry.dispose(); this.tmp.geometry = lines(l); (this.tmp.material as THREE.LineBasicMaterial).color.set(bad ? '#e01010' : '#ff5a1f'); this.dirty = true; }
  private showTag(e: PointerEvent, t: string) { const b = this.el.getBoundingClientRect(); this.tag.hidden = !t; this.tag.textContent = t; this.tag.style.left = Math.min(e.clientX - b.left, b.width - 170) + 'px'; this.tag.style.top = Math.max(40, e.clientY - b.top) + 'px'; }
  private showGuide(l: number[]) { this.guide.geometry.dispose(); this.guide.geometry = lines(l); this.dirty = true; }
  private clearTmp() { this.showTmp([]); this.showGuide([]); this.showPad(null); this.tag.hidden = true; }
  /** The green patch where a thing touches what it stands on or hangs from. */
  /** Green: the sides of moved things that touch a neighbour or run on flush from it. */
  private showMatches(ids: Iterable<number>) {
    const only = [...ids], thing = only.length === 1 ? this.doc.objs.get(only[0]) : null; if (thing && this.rests(thing)) return this.showPad(null, this.touching(thing));
    const own = new Set(ids), mine = [...own].flatMap(i => { const o = this.doc.objs.get(i); return o && o.t !== 'ent' ? geo(o).solids.filter(x => !x.gen?.hole) : []; }), out = new Map<string, V3[]>(); if (!mine.length) return this.showPad(null); const b = mine.map(x => x.s.box).reduce(join);
    for (const o of this.doc.objs.values()) { if (own.has(o.id) || (o.t !== 'brush' && o.t !== 'smart' && o.t !== 'stones') || this.world.hide.has(o)) continue; const g = geo(o); if ([0, 1, 2].some(k => g.box.min[k] > b.max[k] + 0.1 || g.box.max[k] < b.min[k] - 0.1)) continue; for (const x of g.solids) { if (x.gen?.hole || x.faces.every(f => isTool(f.tex) && !/^common\/caulk$/i.test(f.tex))) continue; for (const m of mine) for (const v of matches(m.s, x.s)) out.set(v.map(p => p.map(c => Math.round(c)).join()).join(' '), v); } }
    this.showPad(null, [...out.values()]);
  }
  /** The sides of a thing that lie on a surface. */
  private touching(o: Entity): V3[][] {
    const b = this.world.pointBox(o)!, [zl, zh] = this.world.reach(o), lo: V3 = [b.min[0], b.min[1], Math.max(b.min[2], zl)], hi: V3 = [b.max[0], b.max[1], Math.min(b.max[2], zh)], c = mul(add(lo, hi), 0.5), out: V3[][] = [];
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { const d: V3 = [0, 0, 0]; d[k] = s; const at = s < 0 ? lo[k] : hi[k], h = this.world.pick(c, d, { real: true, things: true, skip: o.id }); if (!h || Math.abs(h.p[k] - at) > 1 || h.n[k] * s > -0.7) continue; const [i, j] = [0, 1, 2].filter(x => x !== k); out.push([[lo[i], lo[j]], [hi[i], lo[j]], [hi[i], hi[j]], [lo[i], hi[j]]].map(q => { const p: V3 = [0, 0, 0]; p[i] = q[0]; p[j] = q[1]; p[k] = at; return p; })); }
    return out;
  }
  private showPad(r: V3[] | null, polys: V3[][] = r ? [r] : [], color = '#1fbf4a') { (this.pad.material as THREE.MeshBasicMaterial).color.set(color); this.pad.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(polys.flatMap(v => v.slice(2).flatMap((p, i) => [...v[0], ...v[i + 1], ...p])), 3)); this.pad.geometry = g; this.dirty = true; }
  select(ids: number[], face: { id: number; face: number } | null = null, part: { id: number; ref: B.Ref } | null = null) { this.find.reveal(ids); this.doc.sel = { ids: new Set(ids), face, faces: face ? [face] : [], part }; this.spin.entry = null; this.picked.clear(); this.curves.forget(); this.mason.forget(); this.showPad(null); this.refreshSel(); ui.rev++; }
  setTool(t: Tool) {
    if (this.aside && NOBLOCKS[t]) return say(NOBLOCKS[t]!); this.cancel(); if (ui.held) this.letGo(); ui.grab = false; const was = ui.tool; ui.tool = t; say(TOOLS.find(x => x[0] === t)![2]); if (t === 'terrain' || was === 'terrain') this.land.show(t === 'terrain'); if (this.doc.sel.face && t !== 'paint') this.select([...this.doc.sel.ids]);
    this.refreshSel(); }
  setView(v: ViewKind) { this.cancel(); if (v !== '3d' && ui.view === '3d') { const b = this.world.selBox(this.doc.sel), d = this.dir(); this.at = b ? mul(add(b.min, b.max), 0.5) : mad(this.pos, d, 400); } ui.view = v; this.world.wireDirty = true; this.dirty = true; }
  setShow() { Object.assign(this.world.show, { helpers: ui.helpers, brushes: ui.brushes, models: ui.models, cut: ui.cut }); this.world.recolor(); this.dirty = true; }
  cancel() {
    this.curves.cancel(); this.mason.cancel(); this.find.drop();
    if (this.drag?.moved && ['move', 'part', 'push', 'set', 'slide', 'turn', 'grip'].includes(this.drag.kind)) { this.doc.reset(); this.doc.end(''); this.changed(); } this.land.cancel(); this.drag = null; this.draft = null; if (this.tag) this.clearTmp(); if (this.band) this.band.hidden = true; }

  /* ---- pointer ---- */
  private g2(p: V3): V2 { return [snap(p[0], ui.grid), snap(p[1], ui.grid)]; }
  /** 0 works, 1 slides, 2 looks around, whichever way round the mouse is set. */
  private button(e: PointerEvent) { return ui.swap && e.pointerType === 'mouse' && e.button !== 1 ? 2 - e.button : e.button; }
  private through = false;
  /** Where the mouse meets the box of the selection, if a drag from here should move that. Things in front of the box or wholly inside it come first. */
  private boxed(e: PointerEvent, h: Hit | null | undefined): Hit | null {
    const s = this.doc.sel; if (this.through || ui.view !== '3d' || !s.ids.size || s.part || s.ids.has(this.doc.world) || (h && s.ids.has(h.id))) return null; const b = this.world.selBox(s), y = this.ray(e), t = b && rayBox(y.o, y.d, b); if (!b || !t) return null;
    if (h === undefined) h = this.pick(e, true); if (h) { if (s.ids.has(h.id) || h.t < t - 1) return null; const x = this.world.box(this.doc.objs.get(h.id)!); if (x && x.min.every((v, i) => v >= b.min[i] - 1 && x.max[i] <= b.max[i] + 1)) return null; }
    const l = this.doc.selected(); if (l.some(o => o.cut?.part[0] === 'o' && !o.g) || (e.shiftKey && l.length > 1 && !l.every(o => o.g && o.g.id === l[0].g?.id))) return null; return { t, p: mad(y.o, y.d, t), n: [0, 0, 1], id: l[0].id, face: -1, tex: '' };
  }
  private down(e: PointerEvent) {
    this.cv.focus(); try { this.cv.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } const d: Drag = { x: e.clientX, y: e.clientY, moved: false, button: this.button(e), kind: '' }, T = ui.tool, sel = this.doc.sel;
    if (d.button) { const h = ui.view === '3d' ? this.pick(e) : null; this.drag = { ...d, kind: e.button === 1 || ui.view !== '3d' ? 'pan' : e.shiftKey ? 'pan' : 'look', pivot: h?.p, hit: h }; return; }
    if (this.draft?.pull) return;
    if (T === 'curve') return this.curves.down(e, d); if (!this.draft && this.mason.down(e, d)) return;
    if (T === 'terrain') { if (this.land.down(e)) { this.drag = { ...d, kind: 'land' }; return; } const h = this.pick(e); this.drag = { ...d, kind: ui.view === '3d' ? 'orbit' : 'pan', button: -2, pivot: h?.p || this.point(e, 0) || mad(this.pos, this.dir(), 600) }; return; }
    if (T === 'paint' && !e.shiftKey && this.land.paint(this.pick(e))) return;
    if (T === 'build' || T === 'block') {
      if (T === 'build' && (ui.view === 'front' || ui.view === 'side')) return say('Draw buildings in the 3D or top view.');
      if (!this.draft) { const h = ui.view === '3d' ? this.pick(e) : null, z = h && h.n[2] > 0.9 ? h.p[2] : 0, p = h && h.n[2] > 0.9 ? h.p : this.point(e, ui.view === '3d' ? z : 0); if (!p) return; if (ui.view === 'front' || ui.view === 'side') { if (ui.shape !== 'box') return say('Draw this shape in the 3D or top view.'); this.drag = { ...d, kind: 'blockflat', from: p.map(v => snap(v, ui.grid)) as V3 }; return; } this.draft = { kind: T, z: Math.round(z * 8) / 8, pts: [this.g2(p)], h: 0, pull: false }; this.drag = { ...d, kind: 'rect' }; } else this.drag = { ...d, kind: 'corner' }; return;
    }
    if (T === 'inner') { const s = this.insideAt(e); if (!s) return say('Start inside a building.'); this.drag = { ...d, kind: 'inner', id: s.o.id, face: s.s, from: [...s.p, 0] }; return; }
    if (T === 'entity') { this.mouse = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey }; const h = this.thingAt(e); if (h && !(ui.held && e.shiftKey)) { if (!ui.held) this.select([h.id]); this.grabThing(e, d, h); this.drag!.put = !!ui.held; return; } }
    if (T === 'door' || T === 'window' || T === 'entity' || T === 'trim') { this.drag = { ...d, kind: 'place' }; return; }
    if (T === 'stairs') { this.drag = { ...d, kind: 'place' }; return; }
    if (T === 'corners') {
      const H = this.gripAt(e); if (H) { const keys = H.keys.every(k => this.picked.has(k)) ? new Set(this.picked) : new Set(H.keys), near = this.othersNear(H.p); this.drag = { ...d, kind: 'grip', up: e.shiftKey, grip: { keys, p: H.p, near, good: [0, 0, 0], why: '' } }; this.doc.begin(); return; }
      const h = this.pick(e); if (e.shiftKey) { this.drag = { ...d, kind: 'band', hit: h }; return; } if (h && !this.doc.sel.ids.has(h.id)) { this.select(this.groupOf(this.doc.objs.get(h.id)!, e.altKey)); this.noGrips(); this.drag = { ...d, kind: 'none' }; return; } if (this.picked.size) { this.picked.clear(); this.dirty = true; } this.drag = { ...d, kind: ui.view === '3d' ? 'orbit' : 'pan', button: -1, pivot: h?.p || this.point(e, 0) || mad(this.pos, this.dir(), 600) }; return;
    }
    if (T === 'turn') {
      const R = this.ringAt(e), hub = R && this.hub(R.k); if (R && hub) { if (!this.turnable(R.k, 90)) return; const y = this.ray(e), a = angleAt(R.k, R.c, y.o, y.d), p = this.onScreen(R.p), w = along(R.k, R.c, R.p), q = this.onScreen(mad(R.p, w, R.r * 0.02)), v = p && q ? [q[0] - p[0], q[1] - p[1]] : [1, 0], n = (v[0] * v[0] + v[1] * v[1]) || 1; this.drag = { ...d, kind: 'turn', turn: { k: R.k, c: R.c, r: R.r, hub, from: a, last: a ?? 0, sum: 0, way: [v[0] / n * 0.02, v[1] / n * 0.02] } }; this.doc.begin(); return; }
      /* Beside the rings it works like Select, but always with whole things: drag moves, a click picks. */
    }
    if (T === 'cut') { const h = this.pick(e), p = h && ui.view === '3d' ? h.p : this.point(e, 0); if (p) this.drag = { ...d, kind: 'cut', from: p.map(v => snap(v, ui.grid)) as V3, hit: h }; return; }
    if (T === 'paint') { const h = this.pick(e); if (e.shiftKey) { this.drag = { ...d, kind: 'band', hit: h }; return; } if (!h) return; const o = this.doc.objs.get(h.id)!;
      if (o.t === 'patch' && !e.altKey) return this.select([h.id]);
      if (e.altKey || o.t !== 'brush') { this.paint(h); return; } const same = sel.face?.id === h.id && sel.face.face === h.face; this.select([h.id], same ? null : { id: h.id, face: h.face }); return; }
    if (T === 'push') { const under = this.pick(e), h = this.pushAt(e, under), o = h && this.doc.objs.get(h.id); if (!h || o?.t !== 'brush' || h.face < 0) return say('Push face works on blocks. Drag a building\'s walls with Select.'); this.clearTmp(); const had = this.doc.sel.ids.has(h.id); if (!had) this.select([h.id], { id: h.id, face: h.face }); this.drag = { ...d, kind: 'push', under: had ? under : undefined, du: this.along(e, h.p, h.n) ?? 0, from: h.p, axis: h.n, id: h.id, face: h.face, marks: this.marksFor(o, h.face) }; this.doc.begin(); return; }
    let h = this.pick(e, true); if (h && ui.view !== '3d' && sel.ids.size) { const p = this.point(e, 0)!, b = this.world.selBox(sel), [i, j] = [0, 1, 2].filter(k => k !== AXIS[ui.view]); if (b && !e.shiftKey && p[i] >= b.min[i] && p[i] <= b.max[i] && p[j] >= b.min[j] && p[j] <= b.max[j] && !sel.part) h = { ...h, id: sel.ids.values().next().value!, p: h.p, gen: undefined }; }
    const inBox = this.boxed(e, h); if (inBox) { const o = this.doc.objs.get(inBox.id)!, single = sel.ids.size === 1 && !o.g, sub = !!o.g && !e.altKey && this.inside(o.g.id); if (single && !e.shiftKey && this.rests(o)) this.grabThing(e, d, inBox); else { this.drag = { ...d, kind: 'move', up: e.shiftKey, hit: inBox, from: inBox.p, id: inBox.id, ...(sub ? { sub } : {}) }; this.doc.begin(); } this.drag!.boxed = true; return; }
    if (!h && e.shiftKey) { this.drag = { ...d, kind: 'band' }; return; }
    if (!h) { this.drag = { ...d, kind: ui.view === '3d' ? 'orbit' : 'pan', button: -1, pivot: this.point(e, 0) || mad(this.pos, this.dir(), 600) }; return; }
    const o = this.doc.objs.get(h.id)!, inG = !!o.g && !e.altKey && this.inside(o.g.id); if (inG && T !== 'turn' && o.cut?.part[0] === 'o' && !e.shiftKey && this.gapSelected() && this.part(o).every(i => sel.ids.has(i))) { const w = this.absorbed(o.cut.w); this.drag = { ...d, kind: 'slide', hit: h, from: h.p, id: h.id, whole: true, gap: { w, g: w.open.find(x => 'o' + x.i === o.cut!.part)! } }; this.doc.begin(); return; } if (inG && (!e.shiftKey || this.part(o).every(i => sel.ids.has(i)))) { this.drag = { ...d, kind: 'move', up: e.shiftKey, hit: h, from: h.p, id: h.id, sub: true }; this.doc.begin(); return; }
    if (T !== 'turn' && o.cut?.part[0] === 'o' && !e.altKey && !e.shiftKey && !o.g) { const l = this.part(o), had = l.length === sel.ids.size && l.every(i => sel.ids.has(i)), w = this.absorbed(o.cut.w), g = w.open.find(x => 'o' + x.i === o.cut!.part); if (!had) this.select(l); if (g) { this.drag = { ...d, kind: 'slide', hit: h, from: h.p, id: h.id, whole: had, gap: { w, g } }; this.doc.begin(); return; } }
    const group = this.groupOf(o, e.altKey), had = group.every(i => sel.ids.has(i)); let part = T !== 'turn' && o.t === 'smart' && !(o.g && !e.altKey) && h.gen && (h.gen.ref.k || h.gen.ref.stair !== undefined) ? { id: o.id, ref: h.gen.ref } : null;
    if (e.shiftKey && !had) { this.drag = { ...d, kind: 'band', hit: h }; return; } if (e.shiftKey && had) this.drag = { ...d, kind: 'move', up: true, hit: h, from: h.p, id: h.id }; else { if (!had || o.t === 'smart') this.select(had && sel.ids.size > group.length ? [...sel.ids] : group, null, sel.ids.size > group.length && had ? null : part); part = this.doc.sel.part; if (ui.view === '3d' && !part && this.doc.sel.ids.size === 1 && this.rests(o)) return this.grabThing(e, d, h); this.drag = { ...d, kind: part ? 'part' : 'move', hit: h, from: h.p, id: h.id, whole: had }; }
    if (part && this.drag.kind === 'part' && part.ref.o !== undefined) { const b = (o as Smart).data, op = b.open.find(x => x.id === part!.ref.o)!, f = B.frame(b, op.k)!, r = B.fitOpening(b, op, f); this.drag.du = r.u - ((h.p[0] - f.o[0]) * f.d[0] + (h.p[1] - f.o[1]) * f.d[1]); this.drag.dz = r.sill - h.p[2]; } this.doc.begin();
  }
  /** Everything completely inside a frame on the screen. In 3D it must also be in sight, or things behind walls would come along; `all` takes those too. */
  private framed(x0: number, y0: number, x1: number, y1: number, all: boolean): number[] {
    const r = this.cv.getBoundingClientRect(), { w, h } = this.size(), d3 = ui.view === '3d', cam = d3 ? this.cam : this.ortho; if (d3) this.setCam(w / h); else this.setOrtho(ui.view, w / h, this.zoom); cam.updateMatrixWorld(); const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), X = [x0, x1].map(x => (x - r.left) / r.width * 2 - 1).sort((a, b) => a - b), Y = [y0, y1].map(y => 1 - (y - r.top) / r.height * 2).sort((a, b) => a - b), v = new THREE.Vector4(), cut = this.world.show.cut, ids = new Set<number>(), ents = new Set([...this.world.pointEnts()].map(e => e.id));
    const inside = (l: number[]) => { for (let i = 0; i < l.length; i += 3) { v.set(l[i], l[i + 1], l[i + 2], 1).applyMatrix4(m); if (v.w <= 0 || v.x < X[0] * v.w || v.x > X[1] * v.w || v.y < Y[0] * v.w || v.y > Y[1] * v.w) return false; } return l.length > 0; };
    const seen = (l: number[]) => { const n = l.length / 3, c = [0, 1, 2].map(k => { let s = 0; for (let i = k; i < l.length; i += 3) s += l[i]; return s / n; }) as V3; for (let i = 0; i < Math.min(n, 24); i++) { const j = Math.floor(i * n / Math.min(n, 24)) * 3, p = add(mul(c, 0.06), mul([l[j], l[j + 1], l[j + 2]], 0.94)), q = sub(p, this.pos), t = len(q), hit = this.world.pick(this.pos, mul(q, 1 / t), { real: true, things: true }); if (!hit || hit.t >= t - 6) return true; } return false; };
    for (const o of this.doc.objs.values()) { if (this.world.hide.has(o) || (o.t === 'ent' ? !ents.has(o.id) : !texturesOf(o).some(t => this.world.visible(t)))) continue; const l = o.t === 'ent' ? boxEdges(this.world.pointBox(o)!) : geo(o).edges; if (cut !== null && this.world.box(o)!.min[2] >= cut) continue; if (inside(l) && (!d3 || all || seen(l))) for (const i of this.groupOf(o, false)) ids.add(i); } return [...ids];
  }
  /** Shift+click with the Texture tool: one more face, or one less. With whole objects chosen it goes by objects. */
  private also(h: Hit) {
    const s = this.doc.sel, o = this.doc.objs.get(h.id)!; if (s.faces.length || !s.ids.size) { if (o.t !== 'brush' || h.face < 0) return say('Only faces of blocks can be added here.'); const had = s.faces.some(f => f.id === h.id && f.face === h.face), faces = had ? s.faces.filter(f => f.id !== h.id || f.face !== h.face) : [...s.faces, { id: h.id, face: h.face }]; this.doc.sel = { ids: new Set(faces.map(f => f.id)), faces, face: faces.at(-1) || null, part: null }; this.refreshSel(); ui.rev++; say(`${faces.length} face${faces.length === 1 ? '' : 's'} selected. A texture below goes on all of them.`); return; }
    const l = this.groupOf(o, false), had = l.every(i => s.ids.has(i)); this.select(had ? [...s.ids].filter(i => !l.includes(i)) : [...s.ids, ...l]); say(`${this.doc.sel.ids.size} objects selected.`);
  }
  /** What one click means: a brush, or all brushes of the entity it belongs to. */
  private part(o: Obj): number[] { if (o.cut) return this.wallIds(o.cut.w.id, o.cut.part[0] === 'o' ? o.cut.part : ''); return o.t === 'ent' || o.ent === this.doc.world ? [o.id] : this.doc.kids(o.ent).map(k => k.id); }
  private groupOf(o: Obj, single: boolean): number[] { return single ? [o.id] : o.g ? this.members(o.g.id) : this.part(o); }
  members(g: number) { return this.tools.members(g); }
  /** Is only a part of this group selected? */
  inside(g: number): boolean { const l = this.doc.selected(); return l.length > 0 && l.every(o => o.g?.id === g) && l.length < this.members(g).length; }
  /** What repeated clicks go through: the group, the wall, opening or entity in it, then for cut walls the single brush. */
  private clickOn(o: Obj) { const p = this.part(o), l = [...(o.g ? [this.members(o.g.id)] : []), p, ...(o.cut && p.length > 1 ? [[o.id]] : [])], s = this.doc.sel.ids, k = l.findIndex(x => x.length === s.size && x.every(i => s.has(i))); this.select(k >= 0 ? l[(k + 1) % l.length] : o.g && this.inside(o.g.id) ? p : l[0]); }
  group() { const l = [...new Set(this.doc.selected().flatMap(o => o.cut ? this.wallIds(o.cut.w.id) : [o.id]))].map(i => this.doc.objs.get(i)!).filter(o => o.id !== this.doc.world); if (l.length < 2) return say('Select two or more things first. Shift+drag a frame around them.'); const g = this.tools.freshGroup(); this.doc.edit('Group', t => { for (const o of l) t.set({ ...o, g }, true); }); this.select(this.members(g.id)); say(`${g.name}: ${l.length} parts. Drag to move it all, click again to pick one part.`); }
  ungroup() { const ids = new Set(this.doc.selected().flatMap(o => o.g ? [o.g.id] : [])); if (!ids.size) return; const l = [...this.doc.objs.values()].filter(o => o.g && ids.has(o.g.id)); this.doc.edit('Ungroup', t => { for (const o of l) { const c = { ...o }; delete c.g; t.set(c, true); } }); this.select(l.map(o => o.id)); }
  rename(g: number, name: string) { name = name.replace(/[\r\n{}]/g, '').trim().slice(0, 60); if (!name) return; this.doc.edit('Rename group', t => { for (const i of this.members(g)) { const o = this.doc.objs.get(i)!; t.set({ ...o, g: { id: g, name } }, true); } }); }
  private move(e: PointerEvent) {
    const D = this.drag; if (D && !D.moved && Math.hypot(e.clientX - D.x, e.clientY - D.y) > 4) D.moved = true; const dx = D ? e.clientX - D.x : 0, dy = D ? e.clientY - D.y : 0;
    if (D && ['look', 'orbit', 'pan'].includes(D.kind)) { if (!D.moved) return; D.x = e.clientX; D.y = e.clientY; const { h } = this.size();
      if (D.kind === 'pan') { if (ui.view === '3d') { const s = clamp(D.pivot ? len(sub(D.pivot, this.pos)) : 900, 60, 6000) / h * 1.25, f = this.dir(), r: V3 = [Math.sin(this.yaw), -Math.cos(this.yaw), 0], u = cross(r, f); this.pos = mad(mad(this.pos, r, -dx * s), u, dy * s); } else { const k = this.zoom / h, [i, j] = [0, 1, 2].filter(n => n !== AXIS[ui.view]); this.at[i] -= dx * k; this.at[j] += dy * k; } }
      else { const a = -dx * 0.005, np = clamp(this.pitch - dy * 0.005, -1.55, 1.55); if (D.pivot && D.kind === 'orbit') { const v = sub(this.pos, D.pivot), f0 = this.basis(), l = [dot(v, f0[0]), dot(v, f0[1]), dot(v, f0[2])]; this.yaw += a; this.pitch = np; const f = this.basis(); this.pos = add(D.pivot, add(mul(f[0], l[0]), add(mul(f[1], l[1]), mul(f[2], l[2])))); } else { this.yaw += a; this.pitch = np; } } this.dirty = true; return; }
    if (ui.tool === 'curve' && this.curves.move(e)) return; if (this.mason.move(e)) return;
    if (ui.tool === 'terrain') { if (!D || D.kind === 'land') this.land.move(e); return; }
    if (this.draft) { const f = this.draft; if (f.pull) { f.y0 ??= e.clientY; const blk = f.kind === 'block', g = blk ? ui.grid : 8; f.h = clamp(snap((blk ? 64 : 128) + (f.y0 - e.clientY) * 0.7, g), blk ? g : 96, blk ? 2048 : 256); this.showDraft(f); this.showTag(e, 'Height ' + f.h); return; } const p3 = this.point(e, f.z); if (!p3) return; const p = this.g2(p3); if (D?.kind === 'rect' && D.moved && !(f.kind === 'block' && ui.shape === 'free')) { this.showTmp(loop(rectOf(f.pts[0], p), f.z)); this.showTag(e, `${Math.abs(p[0] - f.pts[0][0])} × ${Math.abs(p[1] - f.pts[0][1])}`); } else this.showCorner(e, f, [p3[0], p3[1]]); return; }
    if (ui.tool === 'door' || ui.tool === 'window') { const o = this.openingAt(e); if (o) { this.showTmp(openingEdges(o.b, o.f, o.o), o.bad); this.showTag(e, o.bad ? 'No room here' : `${o.o.w} × ${o.o.h}`); return; } const h = this.holeAt(e); if (h) { this.showTmp(prismEdges(h.r.foot, h.r.z, h.r.z + h.r.h), !!h.r.why); this.showTag(e, h.r.why || `${h.r.w} × ${h.r.h}, ${Math.round(h.r.depth)} deep`); } else this.clearTmp(); return; }
    if (ui.tool === 'push' && !D) { const h = this.pushAt(e, this.pick(e)), ok = h && h.face >= 0 && this.doc.objs.get(h.id)?.t === 'brush'; ui.grab = !!ok; const f = ok && solid(this.doc.objs.get(h.id) as Brush).polys.find(q => q.face === h.face); this.showPad(null, f ? [f.v] : [], '#ff8a3c'); return; }
    if (ui.tool === 'corners' && !D) { const H = this.gripAt(e), k = H ? H.keys.join('|') : ''; ui.grab = !!H; if (k !== this.over1) { this.over1 = k; this.dirty = true; } return; }
    if (ui.tool === 'turn' && !D) { const k = this.ringAt(e)?.k ?? -1; ui.grab = k >= 0 || !!this.pick(e) || !!this.boxed(e, undefined); if (k !== this.hot) { this.hot = k; this.dirty = true; } return; }
    if (ui.tool === 'trim') { const t = this.trimAt(e); if (t) { this.showTmp(t.lines, true); this.showTag(e, t.why || 'Click to remove'); } else this.clearTmp(); return; }
    if (ui.tool === 'stairs') { const s = this.stairsAt(e); if (s) { const z = B.floorZ(s.o.data, s.x.s); this.showTmp(prismEdges(B.stairFoot(s.o.data, s.x), z, z + s.o.data.h + 8), !s.ok); this.showTag(e, s.ok ? 'Stairs, R turns them' : s.o.data.st < s.x.s + 2 ? 'Add another floor first' : 'No room here'); } else this.clearTmp(); return; }
    if (ui.tool === 'entity' && !D) { const h = this.thingAt(e); ui.grab = !!h && !ui.held; if (!ui.held) { if (h) { this.showPad(null); this.showTmp(boxEdges(this.world.pointBox(this.doc.objs.get(h.id) as Entity)!)); this.showTag(e, 'Drag to move'); } else this.clearTmp(); return; } this.mouse = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey }; this.hover(); if (this.at1) this.showTag(e, h ? 'Click to place, drag to move this' : this.at1.on ? this.restText(this.at1, this.over3(e)) : ''); return; }
    if (!D && ui.tool === 'select') { const b = this.doc.sel.ids.size && ui.view === '3d' && !this.doc.sel.ids.has(this.doc.world) ? this.world.selBox(this.doc.sel) : null, y = b && this.ray(e); ui.grab = !!b && !!rayBox(y!.o, y!.d, b) && (this.doc.sel.ids.has(this.pick(e, true)?.id ?? -1) || !!this.boxed(e, undefined)); return; }
    if (!D || !D.moved) return;
    if (D.kind === 'band') { const r = this.el.getBoundingClientRect(), s = this.band.style; this.band.hidden = false; s.left = Math.min(D.x, e.clientX) - r.left + 'px'; s.top = Math.min(D.y, e.clientY) - r.top + 'px'; s.width = Math.abs(dx) + 'px'; s.height = Math.abs(dy) + 'px'; return; }
    if (D.kind === 'blockflat') { const p = this.point(e, 0)!, b = this.flatBox(D.from!, p); this.showTmp(boxEdges(b)); this.showTag(e, b.max.map((v, i) => v - b.min[i]).join(' × ')); return; }
    if (D.kind === 'inner') { const o = this.doc.objs.get(D.id!) as Smart, p = this.point(e, B.floorZ(o.data, D.face!), 2); if (!p) return; const a = D.from!, c = B.wallEnd(o.data, D.face!, [a[0], a[1]], e.altKey ? [p[0], p[1]] : this.g2(p), Math.max(18, ui.grid)); if (!c) { D.end = undefined; this.clearTmp(); return; } D.end = [...c, 0]; this.showTmp(loop([[a[0], a[1]], c], B.floorZ(o.data, D.face!), false)); this.showTag(e, Math.round(Math.hypot(c[0] - a[0], c[1] - a[1])) + ' long'); return; }
    if (D.kind === 'cut') { const p = this.cutPoint(e, D); if (!p) return; D.end = p; this.showTmp([...D.from!, ...p]); return; }
    if (D.sub && !D.back) { const o = this.doc.objs.get(D.id!)!; D.back = [...this.doc.sel.ids]; this.select(this.members(o.g!.id)); }
    const tx = this.doc.open; if (!tx) return; if (D.kind === 'turn') return this.turnDrag(e, D, tx); if (D.kind === 'grip') return this.gripDrag(e, D, tx);
    if (D.kind === 'push') { const n = D.axis!, at = this.along(e, D.from!, n); if (at === null) return; const t = at - D.du!, plane = Math.max(...n.map(Math.abs)) > 0.999, d0 = dot(D.from!, n), g = plane ? snap(d0 + t, ui.grid) - d0 : snap(t, ui.grid), reach = Math.max(3, clamp(len(sub(D.from!, this.pos)), 60, 6000) / this.size().h * 1.25 * 9), mark = e.altKey ? undefined : D.marks!.filter(m => Math.abs(m.at - d0 - t) <= reach).sort((a, b) => Math.abs(a.at - d0 - t) + a.off * 0.02 - Math.abs(b.at - d0 - t) - b.off * 0.02)[0], k = mark ? mark.at - d0 : g; this.doc.reset(); const o = this.doc.objs.get(D.id!) as Brush, faces = o.faces.map((f, i) => i === D.face ? transformFace(f, ID, mul(n, k), true) : f), nb = { ...o, faces }; const good = isValid(solid(nb)) && solid(nb).polys.length === solid(o).polys.length; if (good) tx.set(nb); this.doc.touch(); this.showGuide(good && mark ? guideLines(mark.v, solid(nb).polys.find(p => p.face === D.face)!.v) : []); this.showTag(e, (k >= 0 ? 'Out ' : 'In ') + num(Math.abs(Math.round(k * 8) / 8)) + (good && mark ? ', lined up' : '')); this.showMatches([D.id!]); return; }
    if (D.kind === 'set') { this.doc.reset(); const o = this.doc.objs.get(D.id!) as Entity, y = this.ray({ clientX: e.clientX + D.off![0], clientY: e.clientY + D.off![1] }), h = this.world.pick(y.o, y.d, { real: true, things: true, skip: o.id }), r = h && this.rest(o, h, e.altKey, D.wall || e.altKey, D.sat); if (r) { tx.set(withKey(r.o, 'origin', r.origin.map(num).join(' '))); this.showPad(r.rect); } this.doc.touch(); this.showTag(e, this.restText(r, h)); return; }
    if (D.kind === 'part') return this.dragPart(e, D, tx); if (D.kind === 'slide') return this.slide(e, D, tx);
    if (D.kind === 'move') { let raw: V3 = [0, 0, 0]; if (ui.view === '3d' && D.up) raw[2] = (D.y - e.clientY) * clamp(D.hit!.t, 60, 6000) / this.size().h * 1.25; else { const ax = AXIS[ui.view], p = this.point(e, D.from![ax]); if (!p) return; raw = sub(p, D.from!).map((v, i) => i === ax ? 0 : v) as V3; } this.doc.reset(); D.rails ||= this.railsFor(!!D.up && ui.view === '3d'); const { m, lines: guide } = this.lineUp(D.rails, raw, e.altKey); if (m.some(v => v)) this.moveAll(tx, this.withKids(), ID, m); this.doc.touch(); this.showGuide(guide); this.showMatches(this.doc.sel.ids); this.showTag(e, m.map(v => num(Math.round(v * 8) / 8)).join(' ') + (guide.length ? ', lined up' : '')); }
  }
  private basis(): V3[] { const f = this.dir(), r: V3 = [Math.sin(this.yaw), -Math.cos(this.yaw), 0]; return [f, r, cross(r, f)]; }
  private up(e: PointerEvent) {
    const D = this.drag; this.drag = null;
    /* A click inside the box means what is under the mouse there, only a drag means the box. */ if (D?.boxed && !D.moved) { this.doc.end(''); this.through = true; try { this.down(e); this.up(e); } finally { this.through = false; } return; }
    if (ui.tool === 'curve' && this.curves.up(e, D)) return; if (this.mason.up(e, D)) return;
    if (this.draft?.pull && !D) { if (!this.button(e)) this.commitDraft(); return; } if (!D) return;
    if (D.kind === 'land') return this.land.up(e);
    if (D.kind === 'band') { this.band.hidden = true; const sel = this.doc.sel.ids; if (!D.moved && ui.tool === 'paint') { if (D.hit) this.also(D.hit); return; } if (!D.moved) { const o = D.hit && this.doc.objs.get(D.hit.id); if (o?.g && this.inside(o.g.id)) this.select([...sel, ...this.part(o)]); else if (D.hit) this.select([...sel, ...this.groupOf(this.doc.objs.get(D.hit.id)!, e.altKey)]); return; } const l = this.framed(D.x, D.y, e.clientX, e.clientY, e.altKey), all = new Set([...sel, ...l]); this.select([...all]); say(l.length ? `${all.size} selected. Drag one of them to move them all, Shift+drag moves them up and down.` : 'Nothing lies completely inside that frame.'); return; }
    if (D.sub) { if (!D.moved) { this.doc.end(''); const o = this.doc.objs.get(D.id!)!, s = new Set(this.doc.sel.ids); if (D.put) { void this.placeEntity(e); return; } if (D.up) { for (const i of this.part(o)) s.delete(i); this.select(s.size ? [...s] : this.members(o.g!.id)); } else if (ui.tool === 'select') this.clickOn(o); return; } const back = D.back || []; D.sub = false; this.drag = D; this.up(e); this.select(back.filter(i => this.doc.objs.has(i))); return; }
    if (!D.moved && D.kind === 'move' && D.up && (ui.tool === 'select' || ui.tool === 'turn')) { this.doc.end(''); const g = new Set(this.groupOf(this.doc.objs.get(D.id!)!, e.altKey)); this.select([...this.doc.sel.ids].filter(i => !g.has(i))); return; }
    if (!D.moved && D.button <= 0 && (D.kind === 'orbit' || (D.kind === 'pan' && D.button === -1))) { this.select([]); return; } if (!D.moved && !e.shiftKey && !e.altKey && ui.view !== '3d' && D.kind === 'move') { this.doc.end(''); const id = this.world.pickFlat(this.point(e, 0)!, AXIS[ui.view]); if (id !== null) { const o = this.doc.objs.get(id)!; if (ui.tool === 'turn') this.select(this.groupOf(o, false)); else this.clickOn(o); } return; }
    if (!D.moved && !e.shiftKey && !e.altKey && D.kind === 'move' && ui.tool === 'select' && (this.doc.objs.get(D.id!)?.g || this.doc.objs.get(D.id!)?.cut)) { this.doc.end(''); if (D.whole) this.clickOn(this.doc.objs.get(D.id!)!); return; } if (['pan', 'orbit', 'none'].includes(D.kind)) return; if (D.kind === 'look') { if (!D.moved && D.hit) { const o = this.doc.objs.get(D.hit.id)!; this.select(this.groupOf(o, false)); } return; }
    if (D.kind === 'set' || (D.kind === 'move' && ui.tool === 'entity')) { this.clearTmp(); if (!D.moved) { this.doc.end(''); if (D.put) void this.placeEntity(e); return; } this.select([D.id!]); }
    const f = this.draft; if (D.kind === 'rect' && f) { const p = this.point(e, f.z); if (D.moved && !(f.kind === 'block' && ui.shape === 'free')) { if (p) this.finish(rectOf(f.pts[0], this.g2(p))); else this.cancel(); } else if (f.kind === 'block' && ui.shape !== 'free') { this.cancel(); say('Hold the button and drag to draw a block.'); } else say('Click the next corner. Walls catch on right angles; Option (Alt) lets them go.'); return; }
    if (D.kind === 'corner' && f) { const p3 = this.point(e, f.z); if (!p3) return; const c = this.corner(e, f, [p3[0], p3[1]]), l = f.pts.at(-1)!; if (c.closes || Math.hypot(c.p[0] - l[0], c.p[1] - l[1]) < 1) { if (f.pts.length > 2) this.finish(f.pts); } else { f.pts.push(c.p); this.showCorner(e, f, [p3[0], p3[1]]); if (f.pts.length === 3) say('The next corner, or back to the first one, which catches the mouse. Enter closes it too, Backspace takes the last corner back.'); } return; }
    if (D.kind === 'grip') {
      const G = D.grip!; this.clearTmp(); if (!D.moved) { this.doc.end(''); const all = [...G.keys]; const H = this.gripAt(e), k = H ? H.keys : all; if (D.up) { const had = k.every(x => this.picked.has(x)); for (const x of k) if (had) this.picked.delete(x); else this.picked.add(x); } else this.picked = new Set(k); this.dirty = true; return; }
      const some = G.good.some(v => v), ok = this.doc.end(G.keys.size > 1 ? 'Move corners' : 'Move corner'); if (some && this.picked.size) this.picked = new Set([...this.picked].map(k => G.keys.has(k) ? keyOf(add(k.split(',').map(v => Number(v) / 8) as V3, G.good)) : k)); this.world.wireDirty = true; if (ok) this.changed(); this.refreshSel(); ui.rev++; if (G.why) say(/dent/.test(G.why) ? 'That would make a dent, and the game only knows shapes without. Cut the block in two first, then pull one part.' : G.why + '.'); return;
    }
    if (D.kind === 'turn') { this.clearTmp(); const ok = this.doc.end('Turn'); this.world.wireDirty = true; if (ok) this.changed(); this.refreshSel(); ui.rev++; if (ok) this.showMatches(this.doc.sel.ids); return; }
    if (D.kind === 'move' || D.kind === 'set' || D.kind === 'part' || D.kind === 'push' || D.kind === 'slide') { if (D.kind === 'push' && !D.moved) { this.doc.end(''); const u = D.under; if (u) this.select([u.id], u.face >= 0 && this.doc.objs.get(u.id)?.t === 'brush' ? { id: u.id, face: u.face } : null); return; } if (D.kind === 'slide' && !D.moved) { this.doc.end(''); if (D.whole) this.clickOn(this.doc.objs.get(D.id!)!); return; } this.tag.hidden = true; this.showGuide([]); const ok = this.doc.end(D.kind === 'move' || D.kind === 'set' ? 'Move' : D.kind === 'push' ? 'Push face' : D.kind === 'slide' ? 'Move opening' : 'Change building'); this.world.wireDirty = true; if (ok) this.changed(); if (ok && (D.kind === 'move' || D.kind === 'push' || D.kind === 'set')) this.showMatches(this.doc.sel.ids); else this.showPad(null); this.dirty = true; return; }
    this.clearTmp();
    if (D.kind === 'blockflat') { const b = this.flatBox(D.from!, this.point(e, 0)!); if (D.moved && b.max.every((v, i) => v - b.min[i] > 0)) this.addBlock(boxFaces(b.min, b.max, ui.tex)); return; }
    if (D.kind === 'inner') { const a = D.from!, c = D.end; if (c && Math.hypot(c[0] - a[0], c[1] - a[1]) >= 32) this.smart(D.id!, 'Inner wall', b => { const id = b.n++; b.inner.push({ id, s: D.face!, a: [a[0], a[1]], b: [c[0], c[1]] }); return { k: 'i' + id }; }); else say('Hold the button and drag to draw the wall.'); return; }
    if (D.kind === 'cut') { if (D.end && len(sub(D.end, D.from!)) > 1) this.cut(D.from!, D.end, D.hit || null); return; }
    if (D.kind === 'place') { if (ui.tool === 'trim') return this.trim(e); if (ui.tool === 'entity') { if (ui.held) return void this.placeEntity(e); this.select([]); return; } if (ui.tool === 'stairs') { const s = this.stairsAt(e); if (s?.ok) this.smart(s.o.id, 'Stairs', b => { const id = b.n++; b.stairs.push({ ...s.x, id }); return { stair: id }; }); return; } const o = this.openingAt(e); if (o && !o.bad) this.smart(o.id, o.o.kind === 'door' ? 'Door' : 'Window', b => { const id = b.n++; b.open.push({ ...o.o, id }); return { k: o.o.k, o: id }; }); else if (!o) this.placeHole(e); }
  }
  /** Surfaces near a brush that lie square to the push. The nearest one wins where several share a plane. */
  private marksFor(o: Brush, face: number): Mark[] {
    const n = planeOf(o.faces[face]).n, own = solid(o), mine = own.polys.find(p => p.face === face)!, a = own.box, by = new Map<number, Mark>(), side = (p: V3) => { let s = 0; for (let i = 0; i < 3; i++) { const g = Math.max(a.min[i] - p[i], p[i] - a.max[i], 0) * (1 - Math.abs(n[i])); s += g * g; } return Math.sqrt(s); };
    for (const x of this.doc.objs.values()) { if (x.t === 'ent' || x.id === o.id || this.world.hide.has(x)) continue; const b = geo(x).box; if (b.min.some((v, i) => v > a.max[i] + 512) || b.max.some((v, i) => v < a.min[i] - 512)) continue;
      for (const { s, faces, gen } of geo(x).solids) { if (gen?.hole) continue; for (const p of s.polys) { const c = dot(p.n, n); if (Math.abs(c) < 0.9995 || !this.world.visible(faces[p.face].tex)) continue; const at = dot(p.v[0], n); if (Math.abs(at - dot(mine.v[0], n)) < 0.02) continue; const off = Math.min(...p.v.map(side), side(mul(p.v.reduce((s, v) => add(s, v), [0, 0, 0] as V3), 1 / p.v.length))); if (off > 384) continue; const k = Math.round(at * 8), was = by.get(k); if (!was || off < was.off) by.set(k, { at, off, v: p.v }); } } }
    return [...by.values()];
  }
  /** What a move can line up with, gathered once when it starts. A slanted wall slides along its own directions. */
  private railsFor(up: boolean): Rail[] {
    const sel = this.doc.selected().filter(o => o.t !== 'ent'); if (!sel.length) return []; let dirs: V3[] = up ? [[0, 0, 1]] : ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).filter((_, i) => i !== AXIS[ui.view]);
    if (!up && AXIS[ui.view] === 2) { let a = 0, n: V3 | null = null; for (const o of sel) for (const { s, gen } of geo(o).solids) if (!gen?.hole) for (const p of s.polys) if (Math.abs(p.n[2]) < 0.01) { let c: V3 = [0, 0, 0]; for (let i = 1; i < p.v.length - 1; i++) c = add(c, cross(sub(p.v[i], p.v[0]), sub(p.v[i + 1], p.v[0]))); if (len(c) > a + 1) { a = len(c); n = p.n; } } if (n && Math.min(Math.abs(n[0]), Math.abs(n[1])) > 0.001) dirs = [n, [-n[1], n[0], 0]]; }
    const edges = sel.flatMap(o => geo(o).edges), box = sel.reduce((b, o) => join(b, geo(o).box), emptyBox()), rails: Rail[] = dirs.map(d => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < edges.length; i += 3) { const k = edges[i] * d[0] + edges[i + 1] * d[1] + edges[i + 2] * d[2]; if (k < lo) lo = k; if (k > hi) hi = k; } return { d, lo, hi, edges, box, marks: [] }; });
    for (const o of this.doc.objs.values()) if (o.t !== 'ent' && !this.doc.sel.ids.has(o.id) && !this.world.hide.has(o)) for (const { s, faces, gen } of geo(o).solids) if (!gen?.hole) for (const p of s.polys) for (const r of rails) if (Math.abs(dot(p.n, r.d)) > 0.9995 && this.world.visible(faces[p.face].tex)) r.marks.push({ at: dot(p.v[0], r.d), v: p.v, box: boxOf(p.v) });
    return rails;
  }
  /** What is already touching only holds against a slip of the hand, so small moves away from it stay possible.
   *  Otherwise each direction takes the nearest matching surface, or the grid. */
  private lineUp(rails: Rail[], raw: V3, free: boolean): { m: V3; lines: number[] } {
    const grid = raw.map(v => snap(v, ui.grid)) as V3; if (free || !rails.length) return { m: grid, lines: [] }; const px = ui.view === '3d' ? clamp(len(sub(this.drag!.from!, this.pos)), 60, 6000) / this.size().h * 1.25 : this.zoom / this.size().h, reach = Math.max(9 * px, Math.min(ui.grid / 2, 8)), found: { r: Rail; mark: Rail['marks'][0] }[] = []; let m = grid;
    for (const r of rails) {
      const want = dot(raw, r.d); if (Math.abs(want) < 0.01) continue; let best: { mark: Rail['marks'][0]; k: number } | null = null, score = Infinity; const lo = add(r.box.min, raw), hi = add(r.box.max, raw);
      for (const mark of r.marks) for (const side of [r.lo, r.hi]) { const k = mark.at - side, miss = Math.abs(k - want); if (miss > (Math.abs(k) < 0.05 ? Math.min(reach, 4 * px) : reach)) continue; let off = 0; for (let i = 0; i < 3; i++) { const g = Math.max(mark.box.min[i] - hi[i], lo[i] - mark.box.max[i], 0) * (1 - Math.abs(r.d[i])); off += g * g; } off = Math.sqrt(off); const s = miss + off * 0.03; if (off <= 192 && s < score) { score = s; best = { mark, k }; } }
      if (best) { if (Math.abs(best.k) >= 0.05) found.push({ r, mark: best.mark }); m = mad(m, r.d, best.k - dot(m, r.d)); }
    }
    const lines: number[] = []; for (const { r, mark } of found) { const E = r.edges, own: V3[] = []; for (let i = 0; i < E.length; i += 6) { const a = add([E[i], E[i + 1], E[i + 2]], m), b = add([E[i + 3], E[i + 4], E[i + 5]], m); if (Math.abs(dot(a, r.d) - mark.at) < 0.05 && Math.abs(dot(b, r.d) - mark.at) < 0.05) { lines.push(...a, ...b); own.push(a, b); } } mark.v.forEach((p, i) => lines.push(...p, ...mark.v[(i + 1) % mark.v.length])); let d = Infinity, w: V3[] = []; for (const a of own.slice(0, 200)) for (const b of mark.v) { const l = len(sub(a, b)); if (l < d) { d = l; w = [a, b]; } } if (w.length) lines.push(...w[0], ...w[1]); } return { m, lines };
  }
  private dragPart(e: PointerEvent, D: Drag, tx: Tx) {
    this.doc.reset(); const o = this.doc.objs.get(D.id!) as Smart, b = structuredClone(o.data), r = this.doc.sel.part!.ref; let tag = '';
    if (r.o !== undefined) { const op = b.open.find(x => x.id === r.o)!, f = B.frame(b, op.k)!, y = this.ray(e), n: V3 = [f.n[0], f.n[1], 0]; let p: V3 | null; if (ui.view === 'top') p = this.point(e, D.from![2]); else { const c = dot(n, y.d); p = Math.abs(c) < 1e-5 ? null : mad(y.o, y.d, dot(n, sub(D.from!, y.o)) / c); } if (!p) return; const g = Math.min(ui.grid, FINE), t = B.fitOpening(b, { ...op, u: snap((p[0] - f.o[0]) * f.d[0] + (p[1] - f.o[1]) * f.d[1] + D.du!, g), sill: ui.view === 'top' ? op.sill : snap(p[2] + D.dz!, 4) }, f); if (!B.clash(b, t, f)) Object.assign(op, { u: t.u, sill: t.sill }); tag = `${Math.round(op.u - op.w / 2)} from corner${op.kind === 'window' ? ', sill ' + op.sill : ''}`; }
    else { const p = this.point(e, D.from![AXIS[ui.view]]); if (!p) return; const m = sub(p, D.from!); if (r.stair !== undefined) { const s = b.stairs.find(x => x.id === r.stair)!; s.at = [s.at[0] + snap(m[0], ui.grid), s.at[1] + snap(m[1], ui.grid)]; if (!B.stairsOk(b, s)) return this.doc.touch(); } else if (!pushWall(b, r.k!, snap(m[0] * B.frame(b, r.k!)!.n[0] + m[1] * B.frame(b, r.k!)!.n[1], ui.grid))) return this.doc.touch(); const f = r.k && B.frame(b, r.k); if (f) tag = Math.round(f.L) + ' long'; }
    tx.set({ ...o, data: b }); this.doc.touch(); this.showTag(e, tag);
  }

  /* ---- building helpers ---- */
  smart(id: number, label: string, fn: (b: B.Building) => B.Ref | void) { let r = undefined as B.Ref | void; this.doc.edit(label, t => { const o = this.doc.objs.get(id) as Smart, b = structuredClone(o.data); r = fn(b); t.set({ ...o, data: b }); }); if (r) this.select([id], null, { id, ref: r }); this.refreshSel(); }
  private openingAt(e: PointerEvent) { const h = this.pick(e), o = h && this.doc.objs.get(h.id); if (!h || o?.t !== 'smart' || !h.gen?.ref.k || (ui.view === '3d' && Math.abs(h.n[2]) > 0.5)) return null; const b = o.data, f = B.frame(b, h.gen.ref.k)!, kind = ui.tool as 'door' | 'window', x = B.fitOpening(b, { id: 0, k: h.gen.ref.k, kind, ...ui.hole[kind], ...(kind === 'door' && ui.leaf.on ? { leaf: this.leafNow() } : {}), u: snap((h.p[0] - f.o[0]) * f.d[0] + (h.p[1] - f.o[1]) * f.d[1], Math.min(ui.grid, FINE)) }, f); return { id: o.id, b, f, o: x, bad: x.w < 24 || B.clash(b, x, f) }; }
  /* ---- doors, windows and trimming in ordinary brushes ---- */
  private want(): Want { const kind = ui.tool as 'door' | 'window'; return { kind, ...ui.hole[kind], frame: ui.frame, tex: ui.frameTex }; }
  private holeAt(e: PointerEvent): { r: Hole; o: Brush; p: V3; n: V3 } | null {
    if (ui.view !== '3d') return null; const y = this.ray(e), h = this.world.pick(y.o, y.d, { real: true }); return h && this.tools.gapAt(h, this.want(), Math.min(ui.grid, FINE));
  }
  private leafNow() { const l = ui.leaf; return l.on && !this.aside ? { tex: l.tex, ...(l.double ? { double: true } : {}), ...(l.right ? { right: true } : {}) } : undefined; }
  private placeHole(e: PointerEvent) {
    const x = this.holeAt(e), kind = ui.tool as 'door' | 'window', name = kind === 'door' ? 'Door' : 'Window'; if (!x) return say(ui.view === '3d' ? 'Click an upright wall.' : 'Put doors and windows into walls in the 3D view.'); if (x.r.why) return fail(x.r.why + '.');
    const { b, g, open } = this.tools.gapIn(x, this.want(), kind === 'door' ? this.leafNow() : undefined); if (b.why) return fail(b.why + '.'); this.doc.edit(name, t => this.commit(t, b)); this.select(this.gapIds(b.w.id, g.i)); say(b.note || (open ? `${name} added, but nothing closes the map behind it, so it may leak.` : `${name} added. Drag it along the wall with Select. Removing it closes the wall again.`));
  }

  /* ---- cut walls ---- */
  private wallIds(id: number, part = '', ents = false) { return this.tools.wallIds(id, part, ents); }
  gapIds(w: number, g: number) { return this.wallIds(w, 'o' + g); }
  /** The wall with whatever was painted on its pieces since. */
  private absorbed(w: CutWall) { return this.tools.absorbed(w); }
  /** Plans a wall anew. An opening that reaches into another cut wall joins the two. */
  private compose(w: CutWall) { return this.tools.compose(w); }
  /** Puts a planned wall into the map. Objects keep their numbers where they can. */
  private commit(t: Tx, b: Built & { gone: number[] }) { this.tools.commit(t, b); }
  private wallOf(id: number) { return this.tools.wallOf(id); }
  editGap(w: number, g: number, fn: (g: Gap) => Gap | null) {
    const old = this.wallOf(w); if (!old) return; const x = this.tools.gapChange(old, g, fn); if (!x) return; const { gap, n, b, own } = x; if (b.why) return fail(b.why + '.'); const name = gap.kind === 'door' ? 'door' : 'window';
    this.doc.edit(n ? 'Change ' + name : 'Remove ' + name, t => this.commit(t, b)); this.select(n ? this.gapIds(b.w.id, g) : []); say((n ? 'Changed.' : `The ${name} is gone and the wall is closed as it was.`) + (own ? ' Pieces you had reshaped by hand were reset. Undo brings them back.' : ''));
  }
  forgetWall(w: number) { this.doc.edit('Forget openings', t => this.tools.forget(t, w)); this.refreshSel(); say('These are ordinary blocks now.'); }
  /** The opening that is selected as a whole. */
  gapSelected(): { w: CutWall; g: Gap } | null { const l = this.doc.selected(), c = l[0]?.cut; if (!c || c.part[0] !== 'o' || l.some(o => o.cut?.w.id !== c.w.id || o.cut.part !== c.part)) return null; const g = c.w.open.find(x => 'o' + x.i === c.part); return g && l.length === this.gapIds(c.w.id, g.i).length ? { w: c.w, g } : null; }
  private slide(e: PointerEvent, D: Drag, tx: Tx) {
    const { w, g } = D.gap!, y = this.ray(e), d: V3 = [-g.n[1], g.n[0], 0]; let p: V3 | null; if (ui.view === 'top') p = this.point(e, D.from![2]); else { const c = dot(g.n, y.d); p = Math.abs(c) < 1e-5 ? null : mad(y.o, y.d, dot(g.n, sub(D.from!, y.o)) / c); } if (!p) return; const m = sub(p, D.from!), s = e.altKey ? 1 : Math.min(ui.grid, FINE), u = snap(dot(m, d), s), z = g.kind === 'window' && ui.view !== 'top' ? snap(m[2], Math.min(s, 4)) : 0;
    this.doc.reset(); const b = this.compose({ ...w, open: w.open.map(x => x === g ? { ...g, p: add(mad(g.p, d, u), [0, 0, z]), z: g.z + z } : x) }); if (!b.why) D.last = b; if (D.last) this.commit(tx, D.last as Built & { gone: number[] }); this.doc.touch(); this.doc.sel.ids = new Set(this.gapIds((D.last || b).w.id, g.i)); this.refreshSel(); this.showTag(e, b.why || `${u >= 0 ? '+' : ''}${u}${z ? `, ${z > 0 ? '+' : ''}${z} up` : ''}`);
  }
  /** Moves objects. Where all of a cut wall moves, its memory moves along. */
  private moveAll(t: Tx, list: Obj[], m: M3, d: V3, turn = 0) { this.tools.moveAll(t, list, m, d, turn); }
  private trimAt(e: PointerEvent): { lines: number[]; why: string; go: () => void } | null {
    const h = this.pick(e), o = h && this.doc.objs.get(h.id); if (!h || !o) return null;
    if (o.t === 'smart') { const k = h.gen?.ref.k; if (!k) return null; if (k[0] !== 'i') return { lines: [], why: 'Outer walls cannot be trimmed', go: () => {} }; const b = o.data, id = Number(k.slice(1)), f = B.frame(b, k)!, r = B.trimPiece(b, id, (h.p[0] - f.o[0]) * f.d[0] + (h.p[1] - f.o[1]) * f.d[1]); if (!r) return { lines: [], why: 'Nothing crosses this wall', go: () => {} }; const z = B.floorZ(b, f.s); return { lines: prismEdges([B.along(f.o, f.d, r[0]), B.along(f.o, f.d, r[1]), B.along(f.o, f.d, r[1], f.n, f.t), B.along(f.o, f.d, r[0], f.n, f.t)], z, z + b.h), why: '', go: () => { this.smart(o.id, 'Trim wall', x => B.trimWall(x, id, r[0], r[1])); this.select([o.id]); } }; }
    if (o.t !== 'brush') return null; const t: Trim = this.tools.trimAt(o, h.p); return { lines: t.gone ? t.gone.polys.flatMap(p => p.v.flatMap((a, i) => [...a, ...p.v[(i + 1) % p.v.length]])) : [], why: t.why, go: () => { let ids: number[] = []; this.doc.edit('Trim', x => { ids = this.tools.trim(x, o, t); }); this.select(ids); } };
  }
  private trim(e: PointerEvent) { const t = this.trimAt(e); if (!t) return say('Click the part of a wall that sticks out.'); if (t.why) return fail(t.why + '.'); t.go(); say('Trimmed.'); }
  private *smarts() { for (const o of this.doc.objs.values()) if (o.t === 'smart') yield o; }
  private insideAt(e: PointerEvent): { o: Smart; s: number; p: V2 } | null { const cut = this.world.show.cut, h = this.pick(e); for (const o of this.smarts()) { const b = o.data; let s = 0; for (let i = 0; i < b.st; i++) if (cut !== null ? B.floorZ(b, i) < cut - 8 : ui.view === '3d' && h && h.id === o.id && h.p[2] > B.floorZ(b, i) - 9) s = i; const p = this.point(e, B.floorZ(b, s), 2); if (p && B.inside([p[0], p[1]], B.offset(b.pts, -24))) return { o, s, p: this.toWall(b, s, [p[0], p[1]]) }; } return null; }
  private toWall(b: B.Building, s: number, p: V2) { return toWall(b, s, p, ui.grid); }
  private stairDir = 0; private stairsAt(e: PointerEvent) { const s = this.insideAt(e); if (!s) return null; const x: B.Stairs = { id: 0, s: s.s, at: s.p, dir: this.stairDir, w: 48 }; return { o: s.o, x, ok: B.stairsOk(s.o.data, x) }; }
  /** Where a click would put the next corner of an outline. */
  private corner(e: { altKey: boolean }, f: Draft, raw: V2): Corner { const at = (p: V2) => this.onScreen([p[0], p[1], f.z]), near = (a: V2, b: V2) => { const x = at(a), y = at(b); return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1]) : Infinity; }; return nextCorner(f.pts, raw, this.g2([...raw, 0]), near, e.altKey); }
  private showCorner(e: PointerEvent, f: Draft, raw: V2) {
    const c = this.corner(e, f, raw), [x, y] = f.pts[0], l = f.pts.at(-1)!, d3 = ui.view === '3d', unit = d3 ? clamp(len(sub([x, y, f.z], this.pos)), 60, 12000) / this.size().h * 1.25 : this.zoom / this.size().h, r = (c.closes ? 13 : 9) * unit, good = !c.closes || (f.kind === 'block' ? B.simple(B.tidyOutline(f.pts.map(q => [...q] as V2))) : B.outlineOk(B.tidyOutline(f.pts.map(q => [...q] as V2))));
    this.showTmp([...loop(c.closes ? f.pts : [...f.pts, c.p], f.z, c.closes), ...(f.pts.length > 2 || c.closes ? circle([x, y], f.z, r).flatMap((p, i, a) => [...p, ...a[(i + 1) % a.length]]) : [])], !good); this.showGuide(c.with.flatMap(q => q === l ? [] : [...q, f.z + 1, ...c.p, f.z + 1]));
    this.showPad(null, c.closes ? [circle([x, y], f.z, r)] : [], good ? '#1fbf4a' : '#e01010'); this.showTag(e, c.closes ? good ? 'Click to close' : 'Sides cross or are too short' : `${Math.round(Math.hypot(c.p[0] - l[0], c.p[1] - l[1]))} long${c.with.length ? ', lined up' : ''}`);
  }
  private finish(pts: V2[]) { const f = this.draft!; const p = B.tidyOutline(pts.map(q => [...q] as V2)); if (f.kind === 'block' ? ui.shape === 'free' ? p.length < 3 || !B.simple(p) : p.length !== 4 : !B.outlineOk(p)) { const again = pts === f.pts; if (!again) this.cancel(); fail((f.kind === 'block' ? ui.shape === 'free' ? 'That outline does not work: its sides must not cross.' : 'That block is too small. Drag a larger area.' : 'That outline does not work: sides need 48 units or more and must not cross.') + (again ? ' Backspace takes the last corner back.' : '')); return; } this.draft = { ...f, pts: p, h: f.kind === 'block' ? 64 : 128, pull: true }; this.showDraft(this.draft); say('Move the mouse up or down to set the height, then click.' + (f.kind === 'block' && ui.shape === 'ramp' ? ' R turns the ramp.' : '')); }
  private commitDraft() { const f = this.draft!; this.draft = null; this.clearTmp(); if (f.kind === 'block') { const l = this.shaped(f); return l.length ? this.addBlock(...l) : fail('That is too flat or too narrow for this shape.'); } let id = 0; this.doc.edit('Building', t => { id = t.add<Smart>({ t: 'smart', ent: this.doc.world, data: B.newBuilding(f.pts, f.h, f.z) }).id; }); this.setTool('select'); this.select([id]); say('Your building is ready. Set floors and roof on the right, or add doors, windows and stairs.'); }
  private showDraft(f: Draft) { this.showTmp(f.kind === 'block' ? this.shaped(f).flatMap(q => solidOf(q.map(planeOf)).polys.flatMap(p => p.v.flatMap((a, i) => [...a, ...p.v[(i + 1) % p.v.length]]))) : prismEdges(f.pts, f.z, f.z + f.h)); }
  private shaped(f: Draft) { return shapeBrushes(ui.shape, f.pts, f.z, f.h, ui.tex, ui.sides, ui.rise); }
  /** Shapes of several brushes come as a group, so they move as one. */
  private addBlock(...list: Face[][]) { const ids: number[] = []; const g = list.length > 1 ? { g: this.tools.freshGroup(SHAPES.find(x => x[0] === ui.shape)![1]) } : {}; this.doc.edit('Block', t => { for (const faces of list) ids.push(t.add<Brush>({ t: 'brush', ent: this.doc.world, faces, ...g }).id); }); this.select(ids); }
  private flatBox(a: V3, c: V3): Box { const ax = AXIS[ui.view], b = this.world.selBox(this.doc.sel), lo = [0, 0, 0] as V3, hi = [0, 0, 0] as V3; for (let i = 0; i < 3; i++) if (i === ax) { lo[i] = b ? b.min[i] : -32; hi[i] = b ? b.max[i] : 32; } else { const v = snap(c[i], ui.grid); lo[i] = Math.min(a[i], v); hi[i] = Math.max(a[i], v); } return { min: lo, max: hi }; }
  private cutPoint(e: PointerEvent, D: Drag): V3 | null { if (ui.view !== '3d') return this.point(e, 0)?.map(v => snap(v, ui.grid)) as V3 || null; const r = this.ray(e), n = D.hit!.n, c = dot(n, r.d); return Math.abs(c) < 1e-4 ? null : mad(r.o, r.d, dot(n, sub(D.hit!.p, r.o)) / c).map((v, i) => Math.abs(n[i]) > 0.9 ? v : snap(v, ui.grid)) as V3; }
  private cut(a: V3, c: V3, h: Hit | null) {
    const n = ui.view === '3d' ? h!.n : mul(this.ray({ clientX: 0, clientY: 0 }).d, -1), k = norm(cross(sub(c, a), n)); if (!len(k)) return; let l = this.doc.selected().filter((o): o is Brush => o.t === 'brush'); if (!l.length || (h && !l.some(o => o.id === h.id))) { const o = h && this.doc.objs.get(h.id); if (o?.t !== 'brush') return say(o?.t === 'smart' ? 'Turn the building into blocks first, then cut it.' : 'Drag the line across a block.'); l = [o]; }
    let ids: number[] = []; this.doc.edit('Cut', t => { ids = this.tools.split(t, l, { n: k, d: dot(k, a) }); }); if (ids.length) this.select(ids); else say('The line does not cross a block.');
  }

  /* ---- textures ---- */
  /** Everything a texture change reaches from here: one face, one object, or the group (without a group, all that is selected). Hidden sides are left alone. */
  /** The sides a texture change reaches: those of the chosen kind, not hidden ones. Caulk counts as hidden only while something covers it. */
  private sides(o: Brush, alone: boolean) { return this.tools.sides(o, alone); }
  /** Everything a texture change reaches, by the choice of face, object or group. `h` is a surface clicked directly. */
  private goal(h?: Hit): { o: Brush | Patch; on: Set<number> }[] {
    const s = this.doc.sel, base = h ? [this.doc.objs.get(h.id)!] : this.doc.selected(), l = ui.scope === 'group' ? base.flatMap(o => o.g ? this.members(o.g.id).map(i => this.doc.objs.get(i)!) : h && s.ids.has(h.id) ? this.doc.selected() : [o]) : base, some = ui.scope !== 'face' ? [] : h ? [{ id: h.id, face: h.face }] : s.faces, all = [...new Set(l)].filter((o): o is Brush | Patch => o.t === 'brush' || o.t === 'patch');
    return all.map(o => ({ o, on: o.t === 'patch' ? new Set<number>() : some.length ? new Set(some.filter(f => f.id === o.id).map(f => f.face)) : this.sides(o, all.length === 1) })).filter(x => x.o.t === 'patch' || x.on.size);
  }
  private retex(label: string, fn: (f: Face, o: Brush) => Face, patch?: (o: Patch) => Patch, h?: Hit) { const l = this.goal(h); if (!l.length) return; this.doc.edit(label, t => { for (const { o, on } of l) if (o.t === 'patch') { if (patch) t.set(patch(o)); } else t.set({ ...o, faces: o.faces.map((f, i) => on.has(i) ? fn(f, o) : f) }); }); }
  private paint(h: Hit) { const o = this.doc.objs.get(h.id)!; if (o.t === 'stones') this.mason.paint(o, h); else if (o.t === 'brush' || o.t === 'patch') this.retex('Texture', f => ({ ...f, tex: ui.tex }), p => ({ ...p, tex: ui.tex }), h); else if (o.t === 'smart' && h.gen) { const k = h.gen.k[h.face]; if (!k || k[1] === 'hidden') return; const b = structuredClone(o.data); if (k[1] === 'leaf') { for (const x of b.open) if (x.leaf && (ui.scope !== 'face' || 'leaf' + x.id === k[0])) x.leaf.tex = ui.tex; } else if (ui.scope !== 'face') { for (const g of B.generate(b)) for (const [a, c] of g.k) if (c === k[1]) delete b.paint[a]; b.tex[k[1]] = ui.tex; } else b.paint[k[0]] = ui.tex; this.doc.edit('Texture', t => t.set({ ...o, data: b })); } }
  useTexture(t: string) { if (this.find.picks(t)) return; ui.tex = t; const s = this.doc.sel, set = (f: Face) => ({ ...f, tex: t }), pset = (p: Patch) => ({ ...p, tex: t }); if (s.face) this.retex('Texture', set, pset); else if (ui.tool === 'paint' && this.doc.selected().some(o => o.t === 'brush' || o.t === 'patch')) this.retex('Texture', set, pset); else if (ui.tool !== 'block' && ui.tool !== 'terrain') { this.setTool('paint'); say('Alt+click a surface to paint it, or click a face to select it first.'); } }
  editFace(fn: (f: Face) => Face) { this.retex('Texture position', fn); }
  /** Units between light points on the chosen faces; 0 is the normal amount, null if there is nothing to choose for. */
  sharpness(): number | null { for (const { o, on } of this.goal()) if (o.t === 'patch') return densityOf(o.ext) || 0; else return densityOf(o.faces[this.doc.sel.face?.id === o.id ? this.doc.sel.face.face : [...on][0]].ext) || 0; return null; }
  sharpen(v: number) { this.retex('Shadow edges', f => ({ ...f, ext: withDensity(f.ext, v || null) }), o => ({ ...o, ext: withDensity(o.ext, v || null) })); }
  /** Back to the size and place a new brush has. */
  resetTexture() { const c = this.laid('reset'); this.retex('Reset texture', f => ({ ...f, shift: [0, 0], rot: 0, scale: [0.5, 0.5] }), o => c.get(o.id)!); }
  /** The curves a texture button reaches, as they are after it. */
  private laid(how: 'reset' | 'fit' | 'join' | 'line') { return texCurves(this.goal().flatMap(x => x.o.t === 'patch' ? [x.o] : []), how, t => this.as.size(t), ui.repeat, this.doc.objs.values()); }
  /** Stretches the picture over one face, or once over the whole side of an object or group. */
  fitFace() {
    const aim = this.goal(), to = this.tools.fit(aim, ui.scope === 'face', ...ui.repeat), c = this.laid(ui.scope === 'group' ? 'join' : 'fit'); if (to.size || c.size) this.doc.edit('Fit texture', t => { for (const o of c.values()) t.set(o); for (const { o } of aim) { const m = to.get(o.id); if (m && o.t === 'brush') t.set({ ...o, faces: o.faces.map((f, i) => m.get(i) || f) }); } });
  }
  /** Same picture size everywhere, running on from one part to the next. */
  alignFaces() { const s = this.doc.sel.face, x = this.goal().find(x => x.o.t === 'brush'), c = this.laid('line'); if (!x) return this.retex('Align texture', f => f, o => c.get(o.id)!); const f = s ? (this.doc.objs.get(s.id) as Brush).faces[s.face] : (x.o as Brush).faces[[...x.on][0]]; this.retex('Align texture', q => ({ ...q, shift: [...f.shift], rot: f.rot, scale: [Math.abs(f.scale[0]) || 0.5, Math.abs(f.scale[1]) || 0.5] }), o => c.get(o.id)!); }

  /* ---- entities ---- */
  /** What the Entity tool would place, standing at the origin of the map. */
  private modelWait: Promise<void> | null = null; private fresh(): Entity { const c = this.as.classes.get(ui.cls), H = ui.held, model = H?.model || c?.model, kv: [string, string][] = [['classname', ui.cls]]; if (model) { kv.push(['model', model]); if (!this.as.models.has(model)) this.modelWait = this.as.needModels([model]).then(() => { this.at1 = null; this.dirty = true; }); } kv.push(['origin', '0 0 0']); if (ui.cls === 'light') kv.push(['light', '300'], ['_color', '1 0.93 0.8']); else kv.push(['angle', num(H?.turn || 0)]); return { t: 'ent', id: -1, ord: 0, kv }; }
  /** Things with a body stand on surfaces. Lights and other markers touch the surface under the cursor when placed, walls too, and float where they are moved after that. */
  private rests(o: Obj): o is Entity { if (o.t !== 'ent' || !originOf(o)) return false; const c = get(o, 'classname') || '', m = modelOf(o); return (!!m && !!this.as.models.get(m)) || (!/^light/.test(c) && this.as.classes.get(c)?.min?.length === 3); }
  private thingAt(e: PointerEvent): Hit | null { const h = this.pick(e); return h && this.doc.objs.get(h.id)?.t === 'ent' ? h : null; }
  /** Puts a thing on the surface that was hit: standing, hanging from a ceiling or, if asked, against a wall. Without that, a wall lets it drop to the floor in front. */
  private rest(o: Entity, h: Hit, free: boolean, wall: boolean, sat?: V3): Rest | null { return this.tools.rest(o, h, wall, free ? 1 : Math.min(ui.grid, 8), sat); }
  /** The side that belongs on a wall, if this thing has one. */
  private backFor(o: Entity) { return this.tools.backFor(o); }
  private restText(r: Rest | null, h: Hit | null) { return !r?.on ? '' : r.on === 'floor' && get(r.o, 'classname') === 'light' ? 'On the floor. Once placed, Shift+drag lifts it' : r.on === 'floor' && h && Math.abs(h.n[2]) <= 0.7 ? 'On the floor. Option: on this wall' : 'On the ' + r.on; }
  /** Starts moving a thing. The point it stands on, or hangs from, stays under the same spot of the cursor. */
  private grabThing(e: PointerEvent, d: Drag, h: Hit) {
    const o = this.doc.objs.get(h.id)!; this.clearTmp(); this.drag = { ...d, kind: 'move', hit: h, from: h.p, id: h.id, up: ui.view === '3d' && e.shiftKey }; if (o.g && !e.altKey) { this.drag.sub = true; this.doc.begin(); return; } if (ui.view === '3d' && !e.shiftKey && this.rests(o)) {
      const b = this.world.pointBox(o)!, [zl, zh] = this.world.reach(o), c = mul(add(b.min, b.max), 0.5), near = (p: V3, d: V3, n: number) => { const x = this.world.pick(p, d, { real: true, things: true, skip: o.id }); return !!x && x.t < n; }, at = originOf(o)!, back = this.backFor(o), way = back && backIn(o, back); let a: V3 = [at[0], at[1], zl], wall = false, sat: V3 | undefined;
      const deep = way ? Math.max(...[b.min[0], b.max[0]].flatMap(x => [b.min[1], b.max[1]].flatMap(y => [b.min[2], b.max[2]].map(z => dot(sub([x, y, z], c), way))))) : 0;
      if (way && near(c, way, deep + 2)) { sat = mul(way, -1); a = mad(c, way, deep); wall = Math.abs(way[2]) < 0.7; } else if (near([a[0], a[1], zl + 2], [0, 0, -1], 4)) sat = back ? undefined : [0, 0, 1]; else if (!near([a[0], a[1], zl + 2], [0, 0, -1], 4)) { if (near([a[0], a[1], zh - 2], [0, 0, 1], 4)) a = [a[0], a[1], zh]; else for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (near(c, [x, y, 0], (x ? b.max[0] - b.min[0] : b.max[1] - b.min[1]) / 2 + 2)) { wall = true; a = add(c, [x * (b.max[0] - b.min[0]) / 2, y * (b.max[1] - b.min[1]) / 2, 0]); break; } }
      const { w, h: H } = this.size(); this.setCam(w / H); const v = new THREE.Vector3(...a).project(this.cam), r = this.cv.getBoundingClientRect(); Object.assign(this.drag, { kind: 'set', wall, sat, off: [r.left + (v.x + 1) / 2 * r.width - e.clientX, r.top + (1 - v.y) / 2 * r.height - e.clientY] });
    }
    this.doc.begin();
  }
  private over3(e: At) { if (ui.view !== '3d') return null; const y = this.ray(e); return this.world.pick(y.o, y.d, { real: true, things: true }); }
  private placeAt(e: At): Rest | null {
    const f = this.fresh(), s = (v: number) => snap(v, Math.min(ui.grid, 8)); if (zoned()) { const p = ui.view === '3d' ? this.over3(e as PointerEvent)?.p || this.point(e, 0) : this.point(e, 0); if (!p) return null; const ax = AXIS[ui.view]; if (ui.view === 'front' || ui.view === 'side') { p[ax] = 0; } return { origin: [snap(p[0], ui.grid), snap(p[1], ui.grid), snap(p[2], ui.view === '3d' ? 1 : ui.grid)], rect: null, o: f, on: '' }; } if (ui.view !== '3d') { const p = this.point(e, 0)!, b = this.world.selBox(this.doc.sel); p[AXIS[ui.view]] = b ? b.max[AXIS[ui.view]] : 0; return { origin: p.map(s) as V3, rect: null, o: f, on: '' }; }
    const y = this.ray(e), h = this.world.pick(y.o, y.d, { real: true, things: true }); if (h) return this.rest(f, h, e.altKey, e.altKey || !this.rests(f)); const p = this.point(e, 0); return p && { origin: [s(p[0]), s(p[1]), Math.round(p[2] + 8)], rect: null, o: f, on: '' };
  }
  private async placeEntity(e: At & { shiftKey?: boolean }) {
    this.fresh(); await this.modelWait; const H = ui.held; if (ui.tool !== 'entity' || !H) return; const r = this.placeAt(e); if (!r) return say('There is nothing here it could stand on.'); let id = 0; const at = r.origin;
    const ok = this.doc.edit('Add ' + this.heldName(), t => { if (zoned()) { const b = t.add<Brush>({ t: 'brush', ent: this.doc.world, faces: boxFaces([at[0] - 64, at[1] - 64, at[2]], [at[0] + 64, at[1] + 64, at[2] + 128], 'common/trigger') }); id = b.id; this.tools.toEntity(t, [b], ui.cls); } else id = t.add<Entity>({ t: 'ent', kv: withKey(r.o, 'origin', r.origin.map(num).join(' ')).kv }).id; }); if (!ok) return;
    if (e.shiftKey || H.several) { this.at1 = null; return; } this.setTool('select'); this.select([id]); say('Placed. Drag it to move it.');
  }

  /* ---- objects ---- */
  private ghost = new Ghost(); private mouse: At | null = null; private at1: Rest | null = null; private many = false;
  heldName() { return ui.held ? ownOf(ui.held.model || ui.held.cls)?.name || nice(ui.held.cls) : ''; }
  /** Takes an object in hand: it hangs on the cursor until a click puts it down. */
  hold(cls: string, model = '') { if (!this.leave()) return; ui.page = 'map'; this.setTool('entity'); this.select([]); ui.cls = cls; ui.held = { cls, model: model || this.as.classes.get(cls)?.model || '', turn: 0, several: this.many }; this.at1 = null; this.fresh(); say(''); this.cv?.focus(); this.dirty = true; }
  /** Lets go of what is in hand. */
  letGo() { if (!ui.held) return; this.many = ui.held.several; ui.held = null; this.at1 = null; this.ghost.clear(); if (this.tag) this.clearTmp(); this.dirty = true; }
  turnHeld(to: number) { if (!ui.held) return; ui.held.turn = ((Math.round(to * 100) / 100 % 360) + 360) % 360; this.at1 = null; this.dirty = true; }
  /** Where the cursor is, or the middle of the view for those who only use the keys. */
  private aim(): At { if (this.mouse) return this.mouse; const r = this.cv.getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, altKey: false }; }
  /** Shows what is in hand at its place. */
  private hover() {
    if (!ui.held) return; const r = this.at1 = this.placeAt(this.aim()); if (!r) { this.ghost.hide(); this.clearTmp(); this.at1 = NOWHERE; return; } const e = withKey(r.o, 'origin', r.origin.map(num).join(' ')), m = modelOf(e), mm = m && this.as.models.get(m), z = zoned(), b = z ? { min: add(r.origin, [-64, -64, 0]), max: add(r.origin, [64, 64, 128]) } as Box : this.world.pointBox(e)!; this.ghost.put(this.as, mm || null, e, b, this.as.classes.get(ui.cls)?.color); if (!this.ghost.root.parent) this.scene.add(this.ghost.root);
    const [zl] = z ? [b.min[2]] : this.world.reach(e), c: V3 = [r.origin[0], r.origin[1], zl], f = anglesToMatrix(anglesOf(e)), way = norm([f[0][0], f[1][0], 0]), R = clamp(Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1]) * 0.55, 14, 400), ring = circle([c[0], c[1]], c[2], R); this.showTmp([...(ui.view === '3d' && mm ? [] : boxEdges(b)), ...ring.flatMap((p, i) => [...p, ...ring[(i + 1) % ring.length]]), ...(len(way) ? [...mad(c, way, R * 0.6), ...mad(c, way, R * 1.25)] : [])]); this.showPad(r.rect); this.dirty = true;
  }
  /** Keeps it under the cursor when the camera moves or its model has just arrived. */
  private carried = ''; private carry() { if (!ui.held || this.drag || ui.page !== 'map') return; const k = [...this.pos, this.yaw, this.pitch, ...this.at, this.zoom, ui.view].join(); if (k !== this.carried || !this.at1) { this.carried = k; this.hover(); } }
  /** Selects every place of an object and looks at them. */
  showAll(cls: string, model = '') { if (!this.leave()) return; ui.page = 'map'; if (ui.tool !== 'select') this.setTool('select'); const l = placesOf(this.doc, cls, model, this.as.classes), kids = l.flatMap(i => { const k = this.doc.kids(i).map(o => o.id); return k.length ? k : [i]; }); if (!l.length) return say('It is not placed in this map.'); this.find.show(kids); this.frame(); say(l.length === 1 ? 'It is selected.' : `All ${l.length} are selected.`); }
  /** Opens the dialog "Save as object", or says what is needed for it. */
  startSave() { if (this.aside) return say('Finish the object you are editing first.'); ui.page = 'map'; const p = sortOut(this.doc, this.doc.sel.ids); if (!p.blocks.length && !p.whole.length) { if (ui.tool !== 'select') this.setTool('select'); return say('Select the blocks in the map first, then press Save as object.'); } ui.saving = true; }
  /** The chosen blocks become one object in the same place. Its blocks are kept by the server. */
  async saveAs(o: { name: string; only: boolean; stop: Own['stop']; over: boolean }) {
    const p = sortOut(this.doc, this.doc.sel.ids), at = footOf(p.blocks), was = p.blocks, why = tooMuch(was, t => !this.as.info.get(t)?.none); if (why) throw new Error(why); const key = ui.key, r = await saveObject(this, { ...o, text: blocksText(this.tools, was, at) }); if (key !== ui.key) return;
    await this.as.needModels([r.model]); if (was.some(b => this.doc.objs.get(b.id) !== b)) throw new Error(`The object ${r.name} is saved, but somebody changed the blocks in the map meanwhile, so they stay as they are.`); let id = 0;
    const ok = this.doc.edit('Save as object', t => { for (const w of new Set(was.flatMap(b => b.cut ? [b.cut.w.id] : []))) this.tools.forget(t, w); this.tools.drop(t, was.map(b => this.doc.objs.get(b.id)!)); id = t.add<Entity>(placed(r.class, r.model, at)).id; }); if (!ok) return; this.settled(); this.select([id]); say(`${r.name} is saved. You find it under My objects.`);
  }
  /** Another object in the place of this one, which is what a copy of one's own needs. */
  becomes(id: number, o: Own, label: string) { const e = this.doc.objs.get(id); if (e?.t !== 'ent') return; this.doc.edit(label, t => t.set(withModel(e, o.class, o.model))); this.redrawModels(); this.settled(); }
  /** Places of an object become plain blocks again, as they are turned and scaled: all of them, or only some. */
  async toBlocks(name: string, ids?: number[]) {
    const o = ownOf(name); if (!o) return; if (!this.leave()) return; const l = readBlocks(await blocksOfObject(o.name)), key = ui.key; await this.as.need(new Set(l.flatMap(texturesOf))); if (key !== ui.key) return; const to = ids || placesOf(this.doc, o.class, o.model, this.as.classes); if (!to.length) return say('It is not placed in this map, so nothing changes.'); const out: number[] = [];
    if (this.doc.edit('Turn back into blocks', t => { for (const i of to) { const e = this.doc.objs.get(i); if (isThing(e)) out.push(...toBlocks(this.tools, t, e, l, o.name)); } })) { this.select(out); this.settled(); say(to.length === 1 && ids ? 'This one is plain blocks again. The others stay as they are.' : `${o.name} is plain blocks again.`); }
  }
  /** Opens the blocks of an object by themselves, at the place of one of them, with the map around it. */
  async editBlocks(name: string, at?: number, kept?: string) {
    if (!this.leave()) return; ui.before = null; const o = ownOf(name); if (!o) return fail(`There is no object ${name} for this map.`); const key = ui.key, text = kept ?? await blocksOfObject(o.name), l = readBlocks(text); if (!l.length) return fail('This object has no blocks to edit.'); await this.as.need(new Set(l.flatMap(texturesOf))); if (key !== ui.key || this.aside) return;
    const back = ui.page, ids = placesOf(this.doc, o.class, o.model, this.as.classes), id = at ?? [...this.doc.sel.ids].find(i => ids.includes(i)) ?? ids[0], e = id === undefined ? null : this.doc.objs.get(id), place = isThing(e) ? e : null; ui.page = 'map'; this.setTool('select'); this.hideLive(); this.hideLit();
    const eye = { pos: this.pos, yaw: this.yaw, pitch: this.pitch, at: this.at, zoom: this.zoom }, A = this.aside = new Aside(this.doc, this.world, this.as, { own: o, place, eye, back, hidden: this.find.swapHidden(new Set()), cut: ui.cut, dirty: kept !== undefined }); this.hist.sync.doc = A.doc; A.doc.changed = i => { A.world.change(i); void this.fetchFor(i, A.doc, A.world); this.labels(); this.dirty = true; };
    ui.cut = null; this.setShow(); this.doc.load({ objs: [{ t: 'ent', id: 1, ord: 1, kv: [['classname', 'worldspawn']] }, ...l.map((b, i) => ({ ...b, id: i + 2, ord: i + 2, ent: 1 }))], tail: '\n', eol: '\n' }); this.doc.hook = null; this.world.reset(); ui.edit = { name: o.name, used: ids.length, only: o.only, ask: false, changed: A.dirty, busy: false };
    const d = A.frame.into(add(A.frame.at, this.dir())); this.yaw = Math.atan2(d[1], d[0]); this.pitch = clamp(this.pitch, -1.2, -0.25); this.doc.sel.ids = new Set(l.map((_, i) => i + 2)); this.frame(); this.select([]); this.settled(); say('');
  }
  /** Back to the map as it is now, whatever the blocks look like. */
  private endEdit() { const A = this.aside; if (!A) return; this.cancel(); A.back(this.doc); this.aside = null; this.hist.sync.doc = this.doc; ui.edit = null; this.said = '-'; this.scene.background = new THREE.Color('#b7c8ce'); this.flat.background = new THREE.Color('#dcd8c8'); (this.gridLines.material as THREE.LineBasicMaterial).color.set('#2d3420'); ui.cut = A.o.cut; Object.assign(this, A.o.eye); this.find.swapHidden(A.o.hidden); this.setShow(); this.world.reset(); if (ui.tool !== 'select') this.setTool('select'); this.settled(); A.free(); }
  private closeEdit(hint: string, back = true) { const A = this.aside!; this.endEdit(); if (back) ui.page = A.o.back; if (A.o.place && this.doc.objs.has(A.o.place.id)) this.select([A.o.place.id]); say(hint); }
  /** May the map be left or changed as a whole? Asks first if blocks of an object would be lost. */
  leave(): boolean { if (!this.aside) return true; if (ui.edit!.busy) return false; if (!ui.edit!.changed) { this.closeEdit('', false); return true; } ui.edit!.ask = true; ui.page = 'map'; return false; }
  dropEdit() { if (this.aside && !ui.edit!.busy) this.closeEdit(ui.edit!.changed ? 'Your changes are dropped.' : 'Nothing changed.'); }
  /** The changed blocks become the object, in every place. Until the server has it, nothing else changes. */
  async doneEdit() {
    const A = this.aside; if (!A || ui.edit!.busy) return; this.cancel(); if (!ui.edit!.changed) return this.closeEdit('Nothing changed.'); const p = sortOut(this.doc, this.doc.objs.keys()); if (p.whole.length || p.besideIds.length) { this.select([...p.whole.map(o => o.id), ...p.besideIds]); return fail('Only blocks and curves can be in an object. What is selected now has to go, or be turned into blocks.'); }
    if (!p.blocks.length) return fail('An object needs at least one block.'); const why = tooMuch(p.blocks, t => !this.as.info.get(t)?.none); if (why) return fail(why); ui.edit!.busy = true; ui.error = '';
    let undo = ''; try { const o = ownOf(A.o.own.model) || A.o.own; undo = (await saveObject(this, { name: o.name, only: o.only, stop: o.stop, over: true, text: blocksText(this.tools, p.blocks, [0, 0, 0]) })).undo || ''; } catch (e) { ui.edit!.busy = false; return fail((e as Error).message); } if (this.aside !== A) return; const n = ui.edit!.used; ui.edit!.busy = false; const text = n > 1 ? `${A.o.own.name} is changed in all ${n} places.` : `${A.o.own.name} is changed.`; this.closeEdit(text); if (undo && ui.page === 'map') { say(''); const b = ui.before = { id: undo, name: A.o.own.name, text }; setTimeout(() => { if (ui.before?.id === b.id) ui.before = null; }, 20000); }
  }
  /** What is being edited, for a server that had to begin the map anew. */
  unfinished(): { name: string; text: string; at?: number } | null { if (!this.aside || !ui.edit!.changed) return null; const p = sortOut(this.doc, this.doc.objs.keys()); return p.blocks.length ? { name: ui.edit!.name, text: blocksText(this.tools, p.blocks, [0, 0, 0]), at: this.aside.o.place?.id } : null; }
  /** Models are other ones now. */
  redrawModels() { const A = this.aside; for (const w of [this.world, ...(A ? [A.world] : [])]) w.change([...w.doc.objs.values()].filter(o => o.t === 'ent').map(o => o.id)); this.at1 = null; this.refreshSel(); this.dirty = true; }
  /** Puts a thing somewhere else by numbers. */
  putAt(id: number, k: number, v: number) { const e = this.doc.objs.get(id), p = isThing(e) && originOf(e); if (!p || !Number.isFinite(v)) return; const q = [...p] as V3; q[k] = v; this.doc.edit('Move', t => t.set(withKey(e as Entity, 'origin', q.map(num).join(' ')))); this.settled(); }
  /** Entities that point at this one, or that it points at. */
  links(e: Entity): { id: number; text: string }[] { const a = get(e, 'target'), b = get(e, 'targetname'), r: { id: number; text: string }[] = []; if (!a && !b) return r; for (const o of this.doc.objs.values()) if (o.t === 'ent' && o.id !== e.id) { const c = get(o, 'classname'); if (a && get(o, 'targetname') === a) r.push({ id: o.id, text: `Points to ${c}` }); if (b && get(o, 'target') === b) r.push({ id: o.id, text: `Used by ${c}` }); } return r.slice(0, 12); }
  goTo(id: number) { const k = this.doc.kids(id).map(o => o.id); this.select(k.length ? k : [id]); this.frame(); }
  /** Of a vehicle the game would set upright: the class that keeps its angle, or ''. Otherwise null. */
  upright(e: Entity): string | null { const m = modelOf(e); return rights(e, m ? this.as.models.get(m) : null) ? twinOf(e, n => this.as.classes.get(n))?.name || '' : null; }
  /** Another model in the place of one, with blocks that stop players. */
  async replaceModel(id: number, cls: string, model: string, blocks: Solidity[]) { await this.as.needModels([model]); const e = this.doc.objs.get(id); if (e?.t !== 'ent') return; let l: number[] = []; this.doc.edit('Replace model', t => { l = swapModel(this.tools, t, e, { class: cls, model }, blocks).ids; }); this.world.reset(); this.select(l); this.settled(); }
  toScenery(id: number) { const e = this.doc.objs.get(id) as Entity, t = twinOf(e, n => this.as.classes.get(n)); if (!t) return; this.doc.edit('Make it scenery', x => x.set(asTwin(e, t))); void this.as.needModels([t.model]).then(() => { this.world.reset(); this.settled(); }); this.settled(); say('It keeps this angle in the game now, but does not drive.'); }
  setKey(id: number, k: string, v: string | null) { const o = this.doc.objs.get(id) as Entity; if (/["\n\r{}]/.test(k + (v ?? ''))) return fail('Quotes, braces and line breaks cannot be used in keys and values.'); this.doc.edit('Change ' + k, t => t.set(withKey(o, k, v))); this.refreshSel(); }
  makeEntity(cls: string) { if (this.aside) return say('An object is made of blocks only.'); const l = this.doc.selected().filter((o): o is Item => o.t === 'brush' || o.t === 'patch'); if (!l.length || !cls) return; this.doc.edit('Make ' + cls, t => { this.tools.toEntity(t, l, cls); }); this.select(l.map(o => o.id)); }
  toWorld() { this.doc.edit('Back to world', t => { this.tools.toWorld(t, this.doc.selected()); }); this.refreshSel(); }
  setDetail(on: boolean) { this.doc.edit(on ? 'Detail' : 'Structural', t => { for (const o of this.doc.selected()) if (o.t === 'brush') t.set({ ...o, faces: o.faces.map(f => detailed(f, on)) }); }); }

  /* ---- commands ---- */
  /** Everything a move has to touch: the entity's origin follows its brushes. */
  private withKids(): Obj[] { return this.doc.selected(); }
  moved(o: Obj, m: M3, d: V3, turn = 0) { return this.tools.moved(o, m, d, turn); }
  /** Turns the selection: about the vertical, or tipped towards the viewer, or rolled to the side as seen. */
  rotate(how: 'turn' | 'tip' | 'roll' = 'turn', deg = 90) {
    const l = this.turnable(how === 'turn' ? 2 : 0, deg); if (!l) return; const [f, r] = this.basis(), a = how === 'turn' ? [0, 0, 1] : how === 'tip' ? r : f, k = how === 'turn' ? 2 : Math.abs(a[0]) > Math.abs(a[1]) ? 0 : 1, c = this.hub(k); if (!c || !Number.isFinite(deg)) return;
    this.doc.edit(how === 'turn' ? 'Turn' : how === 'tip' ? 'Tip' : 'Roll', t => this.turnAll(t, l, k, deg * (Math.sign(a[k]) || 1), c)); this.world.wireDirty = true; this.refreshSel(); this.changed(); this.showMatches(this.doc.sel.ids);
  }
  private turnAll(t: Tx, l: Obj[], k: number, deg: number, c: V3) { this.tools.turnAll(t, l, k, deg, c); }
  /** What of the selection can turn about axis k, or null with a word why not. */
  private turnable(k: number, deg: number): Obj[] | null {
    const l = this.doc.selected().filter(o => o.id !== this.doc.world); if (!l.length) return null; const no = (s: string) => { say(s); return null; };
    if ((k !== 2 || deg % 90) && l.some(o => o.t === 'terrain')) return no('Terrain only turns about the vertical, and by 90°.'); if (k !== 2 && l.some(o => o.t === 'smart' || o.t === 'stones')) return no('Buildings and garden walls can only be turned, not tipped. "Turn into blocks" lifts that.');
    if (deg % 90 && l.some(o => o.t === 'smart' && o.data.stairs.length)) return no('A building with stairs only turns by 90°. "Turn into blocks" lifts that.'); return l;
  }
  /** The point a turn goes around: the spot of a single thing, else the middle, on the grid of 8 where possible. */
  private hub(k: number): V3 | null { const b = this.world.selBox(this.doc.sel), one = this.doc.selected(); if (!b) return null; return (one.length === 1 && one[0].t === 'ent' && originOf(one[0])) || b.min.map((v, i) => i < 2 || k !== 2 ? snap((v + b.max[i]) / 2, one.some(o => o.t === 'terrain') ? 64 : 8) : (v + b.max[i]) / 2) as V3; }
  /* The handles of the Corners tool: dark-edged squares on corners, smaller ones on the middle of edges. */
  private picked = new Set<string>(); private over1 = '';
  private dots = (() => { const m = new THREE.ShaderMaterial({ depthTest: false, transparent: true, uniforms: { k: { value: Math.min(devicePixelRatio, 2) } }, vertexShader: 'attribute float size; attribute vec3 color; varying vec3 c; uniform float k; void main(){ c = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * k; }', fragmentShader: 'varying vec3 c; void main(){ vec2 p = abs(gl_PointCoord - 0.5); gl_FragColor = vec4(max(p.x, p.y) > 0.34 ? vec3(0.1) : c, 1.0); }' }), o = new THREE.Points(new THREE.BufferGeometry(), m); o.renderOrder = 11; o.frustumCulled = false; o.visible = false; return o; })();
  private grips(): { p: V3; keys: string[] }[] { if (ui.tool !== 'corners') return []; const r = new Map<string, { p: V3; keys: string[] }>(); for (const o of this.doc.selected()) { if (o.t !== 'brush') continue; const g = gripsOf(solid(o)); if (g.corners.length > 80) continue; for (const p of g.corners) r.set(keyOf(p), { p, keys: [keyOf(p)] }); for (const [a, b] of g.edges) { const p = mul(add(a, b), 0.5); r.set('e' + keyOf(p), { p, keys: [keyOf(a), keyOf(b)] }); } if (r.size > 3000) break; } return [...r.values()]; }
  private noGrips() { const l = this.doc.selected(); if (!l.some(o => o.t === 'brush')) say(l.some(o => o.t === 'smart') ? 'This is a building: drag its walls with Select, or use "Turn into blocks" first.' : 'Only blocks have corners to drag.'); }
  private showDots() {
    const l = this.grips(); this.dots.visible = !!l.length; if (!l.length) return; const P: number[] = [], C: number[] = [], Z: number[] = []; for (const g of l) { const one = g.keys.length === 1, on = g.keys.every(k => this.picked.has(k)) || (this.drag?.grip && g.keys.every(k => this.drag!.grip!.keys.has(k))), hot = g.keys.join('|') === this.over1; P.push(...g.p); C.push(...(on ? [0.18, 0.44, 0.88] : hot ? [1, 0.85, 0.2] : one ? [1, 0.35, 0.12] : [1, 1, 1])); Z.push((one ? 11 : 8) + (hot || on ? 3 : 0)); }
    this.dots.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('size', new THREE.Float32BufferAttribute(Z, 1)); this.dots.geometry = g;
  }
  /** The handle under the cursor. Of several in one place the nearest to the eye wins, and in flat views all corners behind each other move together. */
  private gripAt(e: { clientX: number; clientY: number }): { p: V3; keys: string[] } | null {
    let best: { p: V3; keys: string[] } | null = null, d = Infinity; const flat = ui.view !== '3d', l = this.grips(); for (const g of l) { const s = this.onScreen(g.p); if (!s) continue; const x = Math.hypot(s[0] - e.clientX, s[1] - e.clientY); if (x > 10) continue; const far = flat ? 0 : len(sub(g.p, this.pos)), v = x + far * 0.002 + (g.keys.length > 1 ? 3 : 0); if (v < d) { d = v; best = g; } }
    if (!best || !flat) return best; const ax = AXIS[ui.view], [i, j] = [0, 1, 2].filter(k => k !== ax), b = best as { p: V3; keys: string[] }, all = new Set<string>(); for (const g of l) if ((g.keys.length === b.keys.length || b.keys.length > 1) && Math.abs(g.p[i] - b.p[i]) < 0.2 && Math.abs(g.p[j] - b.p[j]) < 0.2) for (const k of g.keys) all.add(k); return { p: b.p, keys: [...all] };
  }
  /** Corners of brushes that are not selected, to catch on. */
  private othersNear(p: V3): V3[] { const r = new Map<string, V3>(); for (const o of this.doc.objs.values()) { if (o.t !== 'brush' || this.doc.sel.ids.has(o.id) || this.world.hide.has(o)) continue; const b = geo(o).box; if (b.min.some((v, i) => v > p[i] + 512) || b.max.some((v, i) => v < p[i] - 512)) continue; for (const q of gripsOf(solid(o)).corners) r.set(keyOf(q), q); if (r.size > 4000) break; } return [...r.values()]; }
  private gripDrag(e: PointerEvent, D: Drag, tx: Tx) {
    const G = D.grip!, ax = AXIS[ui.view]; let raw: V3 = [0, 0, 0], hit: V3 | null = null; if (ui.view === '3d' && D.up) raw[2] = (D.y - e.clientY) * clamp(len(sub(G.p, this.pos)), 60, 6000) / this.size().h * 1.25; else { const a = this.point({ clientX: D.x, clientY: D.y }, G.p[ax]), p = this.point(e, G.p[ax]); if (!a || !p) return; raw = sub(p, a).map((v, i) => i === ax ? 0 : v) as V3; }
    const from = [...G.keys][0].split(',').map(v => Number(v) / 8) as V3; if (!e.altKey && !D.up && G.keys.size === 1) { let d = 10; for (const q of G.near) { const s = this.onScreen(q); if (!s) continue; const x = Math.hypot(s[0] - e.clientX, s[1] - e.clientY); if (x < d) { d = x; hit = q; } } }
    const g = e.altKey ? 0.125 : ui.grid, m = hit ? sub(hit, from) : raw.map((v, i) => Math.abs(v) < g / 2 ? 0 : snap(from[i] + v, g) - from[i]) as V3, go = (d: V3): string => { this.doc.reset(); if (!d.some(v => v)) return ''; const set: Brush[] = []; for (const o of this.doc.selected()) { if (o.t !== 'brush') continue; const s = solid(o); if (!gripsOf(s).corners.some(p => G.keys.has(keyOf(p)))) continue; const r = reshape(o.faces, s, p => G.keys.has(keyOf(p)) ? add(p, d) : null); if (!r.faces) return r.why; set.push({ ...o, faces: r.faces }); } for (const b of set) tx.set(b); return ''; };
    G.why = go(m); if (G.why) go(G.good); else G.good = m; this.doc.touch(); const at = add(from, G.good); this.showTmp(hit && !G.why ? boxEdges({ min: add(at, [-3, -3, -3]), max: add(at, [3, 3, 3]) }) : []); this.refreshSel(); this.showTag(e, G.why || (hit ? 'On the corner' : m.map(v => num(Math.round(v * 8) / 8)).join(' ')));
  }
  /* The rings of the Turn tool. They keep their place while dragged, whatever the box of the selection does. */
  private rings = [0, 1, 2].map(k => { const g = new THREE.TorusGeometry(1, 0.016, 6, 96), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: ['#e0452f', '#2f9e44', '#2f6fe0'][k], depthTest: false, transparent: true, opacity: 0.85 })); if (k === 0) m.rotation.y = Math.PI / 2; if (k === 1) m.rotation.x = Math.PI / 2; m.renderOrder = 10; m.frustumCulled = false; m.visible = false; return m; });
  private hot = -1;
  private ringOf(): { c: V3; r: number; axes: number[] } | null {
    if (ui.tool !== 'turn') return null; const D = this.drag; if (D?.kind === 'turn' && D.turn) return { c: D.turn.c, r: D.turn.r, axes: [D.turn.k] }; const b = this.world.selBox(this.doc.sel); if (!b) return null; const c = mul(add(b.min, b.max), 0.5), far = ui.view === '3d' ? len(sub(c, this.pos)) : this.zoom;
    const l = this.doc.selected(), flat = l.some(o => o.t === 'smart' || o.t === 'stones'); const land = l.some(o => o.t === 'terrain'); return { c, r: Math.max(len(sub(b.max, b.min)) * 0.55, far * (ui.view === '3d' ? 0.1 : 0.08)), axes: (ui.view === '3d' ? [0, 1, 2] : [AXIS[ui.view]]).filter(k => k === 2 || (!flat && !land)) };
  }
  private showRings() { const R = this.ringOf(); this.rings.forEach((m, k) => { m.visible = !!R && R.axes.includes(k); if (!R) return; m.position.set(...R.c); m.scale.setScalar(R.r); const on = this.hot === k || this.drag?.kind === 'turn'; (m.material as THREE.MeshBasicMaterial).opacity = on ? 1 : 0.6; m.scale.z = on ? R.r * 1.6 : R.r; }); }
  /** Where a point of the map is on the screen. */
  private onScreen(p: V3): V2 | null { const { w, h } = this.size(), c = ui.view === '3d' ? this.cam : this.ortho, v = new THREE.Vector3(...p).applyMatrix4(c.matrixWorldInverse); if (ui.view === '3d' && v.z > -1) return null; v.applyMatrix4(c.projectionMatrix); const b = this.cv.getBoundingClientRect(); return [b.left + (v.x + 1) / 2 * w, b.top + (1 - v.y) / 2 * h]; }
  /** The ring under the cursor, and the point of it. */
  /** Rings cross in front of the thing they turn. There they only catch right on the line, so that the rest of it can be dragged. */
  private onChosen(e: { clientX: number; clientY: number }) { const h = this.pick(e as PointerEvent); return !!h && this.doc.sel.ids.has(h.id); }
  private ringAt(e: { clientX: number; clientY: number }): { k: number; p: V3; c: V3; r: number } | null {
    const R = this.ringOf(); if (!R) return null; let best: { k: number; p: V3; c: V3; r: number } | null = null, d = this.onChosen(e) ? 4 : 11; for (const k of R.axes) { const l = ringPoints(k, R.c, R.r), s = l.map(p => this.onScreen(p)); s.forEach((a, i) => { const j = (i + 1) % s.length, b = s[j]; if (!a || !b) return; const u = [b[0] - a[0], b[1] - a[1]], q = u[0] * u[0] + u[1] * u[1], t = q ? clamp(((e.clientX - a[0]) * u[0] + (e.clientY - a[1]) * u[1]) / q, 0, 1) : 0, x = Math.hypot(a[0] + u[0] * t - e.clientX, a[1] + u[1] * t - e.clientY); if (x < d) { d = x; best = { k, p: mad(l[i], sub(l[j], l[i]), t), c: R.c, r: R.r }; } }); } return best;
  }
  private turnDrag(e: PointerEvent, D: Drag, tx: Tx) {
    const T = D.turn!, y = this.ray(e), a = T.from === null ? null : angleAt(T.k, T.c, y.o, y.d); if (T.from !== null) { if (a !== null) { T.sum += wrap(a - T.last); T.last = a; } } else T.sum = ((e.clientX - D.x) * T.way[0] + (e.clientY - D.y) * T.way[1]) * 180 / Math.PI;
    const deg = this.doc.selected().some(o => o.t === 'terrain') ? snap(T.sum, 90) : e.altKey ? Math.round(T.sum * 10) / 10 : snap(T.sum, 5); this.doc.reset(); if (deg % 360) { if (!this.turnable(T.k, deg)) { this.doc.touch(); return; } this.turnAll(tx, this.doc.selected(), T.k, deg, T.hub); } this.doc.touch(); const u = ringPoints(T.k, T.c, T.r, 360), at = (g: number) => u[((Math.round(g) % 360) + 360) % 360], s = T.from ?? 0; this.showTmp(T.from === null ? [] : [...T.c, ...at(s), ...T.c, ...at(s + deg)]); this.showTag(e, `${num(deg)}°`);
  }
  duplicate() { const s = this.doc.selected(); if (!s.length) return; const inner = !!s[0].g && this.inside(s[0].g.id); let ids: number[] = []; this.doc.edit('Duplicate', t => { ids = this.tools.copy(t, s, s.some(o => o.t === 'terrain') ? [Math.max(64, ui.grid), Math.max(64, ui.grid), 0] : [ui.grid, ui.grid, 0], inner); }); this.select(ids); say('The copy is selected. Drag it into place.'); }
  dropAll(t: Tx, ids: number[]) { this.tools.drop(t, ids.map(i => this.doc.objs.get(i)!).filter(Boolean)); }
  remove() { const s = this.doc.selected(), p = this.doc.sel.part, gap = this.gapSelected(); if (!s.length) return; if (gap) return this.editGap(gap.w.id, gap.g.i, () => null); if (p) { const r = p.ref; if (r.o !== undefined) this.smart(p.id, 'Delete opening', b => { b.open = b.open.filter(o => o.id !== r.o); }); else if (r.stair !== undefined) this.smart(p.id, 'Delete stairs', b => { b.stairs = b.stairs.filter(x => x.id !== r.stair); }); else if (r.k?.[0] === 'i') this.smart(p.id, 'Delete wall', b => { b.inner = b.inner.filter(w => 'i' + w.id !== r.k); b.open = b.open.filter(o => o.k !== r.k); }); else return say('Outer walls belong to the building. Choose "Whole building" to delete it.'); this.select([p.id]); return; } this.doc.edit('Delete', t => this.tools.drop(t, s)); this.select([]); }
  explode() { const s = this.doc.selected().filter((o): o is Smart | Stones => o.t === 'smart' || o.t === 'stones'), out: { ids: number[] } = { ids: [] }; this.doc.edit('Turn into brushes', t => { out.ids = this.tools.explode(t, s); }); this.select(out.ids); }
  carve() { const s = this.doc.selected().filter((o): o is Brush => o.t === 'brush'); if (!s.length) return; let n = 0; this.doc.edit('Cut out', t => { n = this.tools.carve(t, s); }); say(n ? `${n} block${n > 1 ? 's' : ''} cut. Delete or move the selected block to see the hole.` : 'The selected block does not overlap another one.'); }
  undo() { if (this.aside) { this.cancel(); this.doc.back(); return this.settled(); } this.hist.undo().catch(e => { if (e.message) fail('Not undone. ' + e.message); }); }
  redo() { if (this.aside) { this.cancel(); this.doc.forward(); return this.settled(); } this.hist.redo().catch(e => { if (e.message) fail('Not redone. ' + e.message); }); }
  private key(e: KeyboardEvent) {
    const k = e.key.toLowerCase(), t = e.target as HTMLElement; if (document.querySelector('dialog[open]')) return; if (t.matches?.('input,select,textarea') && k !== 'escape') return; const c = e.metaKey || e.ctrlKey; if (ui.page !== 'map' && !(c && /^[zy]$/.test(k))) return; if (c) { if (k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); } else if (k === 'y') { e.preventDefault(); this.redo(); } else if (k === 'd') { e.preventDefault(); this.duplicate(); } else if (k === 'g') { e.preventDefault(); if (e.shiftKey) this.ungroup(); else this.group(); } return; }
    if (ui.held) { if (k === 'r') { e.preventDefault(); return this.turnHeld(ui.held.turn + (e.shiftKey ? -45 : 45)); } if (k === 'escape') { t.blur?.(); this.letGo(); say('Placing cancelled.'); return this.cv.focus(); } if ((k === 'enter' || k === ' ') && t === this.cv) { e.preventDefault(); if (!e.repeat) void this.placeEntity({ ...this.aim(), shiftKey: e.shiftKey }); return; } if (k === 'delete' || k === 'backspace') return; }
    if (ui.tool === 'curve' && this.curves.key(k, e)) { this.dirty = true; return; } if (this.mason.key(k, e)) { this.dirty = true; return; } if (k === 'c') return this.setTool('curve');
    if (k === 'm' && !this.drag && !this.draft) return this.shape.mirror();
    if (/^(w|a|s|d|q|e|arrow\w+|shift)$/.test(k)) { if (!e.repeat) this.tapS = k === 's' && !this.keys.size && !this.drag && !this.draft ? performance.now() : 0; this.keys.add(k); if (k.startsWith('arrow')) e.preventDefault(); return; } if (k === 'escape') { (document.activeElement as HTMLElement)?.blur?.(); if (this.draft || this.drag) this.cancel(); else if (this.doc.selected()[0]?.g && this.inside(this.doc.selected()[0].g!.id)) this.select(this.members(this.doc.selected()[0].g!.id)); else if (this.doc.sel.ids.size) this.select([]); else this.setTool('select'); return; }
    if (k === 'enter' && this.draft && t === this.cv) { if (this.draft.pull) this.commitDraft(); else if (this.draft.pts.length > 2) this.finish(this.draft.pts); } else if (k === 'delete' || k === 'backspace') { e.preventDefault(); if (this.draft && !this.draft.pull && this.draft.pts.length > 1) this.draft.pts.pop(); else if (!this.draft) this.remove(); } else if (k === 'f') this.frame(); else if (k === 'r' && e.shiftKey && !this.draft && ui.tool !== 'stairs') this.rotate('tip'); else if (k === 'r') { if (ui.tool === 'stairs') this.stairDir = (this.stairDir + 1) & 3; else if (this.draft) { ui.rise = (ui.rise + 1) & 3; if (this.draft.pull && this.draft.kind === 'block') this.showDraft(this.draft); } else this.rotate(); } else if (k === '[' || k === ']') ui.grid = clamp(k === '[' ? ui.grid / 2 : ui.grid * 2, 1, 256); else { const i = '12tv34567890-=cgb'.indexOf(k); if (i >= 0 && TOOLS[i]) this.setTool(TOOLS[i][0]); }
    this.dirty = true;
  }
}
type At = { clientX: number; clientY: number; altKey: boolean };
const NOWHERE: Rest = { origin: [0, 0, 0], rect: null, o: { t: 'ent', id: -1, ord: 0, kv: [] }, on: '' };
/** Triggers are blocks: they come as a cube to be pulled to its size. */
const zoned = () => /^trigger_/i.test(ui.cls) && !ui.held?.model;
/** What cannot go into an object. */
const NOBLOCKS: Partial<Record<Tool, string>> = Object.fromEntries((['build', 'inner', 'stairs', 'entity', 'terrain', 'mason'] as Tool[]).map(t => [t, 'An object is made of blocks and curves only. Finish it first, then use this tool in the map.']));
const GLOW = 1600, DOING: Record<string, string> = { move: 'moves something', set: 'moves something', push: 'pushes a face', turn: 'turns something', grip: 'moves corners', slide: 'moves an opening', part: 'changes a building' };
Object.assign(DOING, { stone: 'changes a garden wall', curve: 'reshapes a curve', bend: 'bends a curve' });
const lines = (l: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); return g; };
/** The matching surface, the pushed face, and the shortest way between their corners. */
const guideLines = (a: V3[], b: V3[]) => { let best: [V3, V3] = [a[0], b[0]], d = Infinity; for (const p of a) for (const q of b) { const l = len(sub(p, q)); if (l < d) { d = l; best = [p, q]; } } const ring = (v: V3[]) => v.flatMap((p, i) => [...p, ...v[(i + 1) % v.length]]); return [...ring(a), ...ring(b), ...best[0], ...best[1]]; };
const rectOf = (a: V2, b: V2): V2[] => [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])], [Math.min(a[0], b[0]), Math.max(a[1], b[1])]];
const loop = (p: V2[], z: number, close = true) => p.flatMap((a, i) => i < p.length - 1 || close ? [...a, z + 1, ...p[(i + 1) % p.length], z + 1] : []);
const circle = (c: V2, z: number, r: number): V3[] => Array.from({ length: 20 }, (_, i) => [c[0] + Math.cos(i * Math.PI / 10) * r, c[1] + Math.sin(i * Math.PI / 10) * r, z + 1]);
const prismEdges = (p: V2[], z: number, Z: number) => [...loop(p, z - 1), ...loop(p, Z - 1), ...p.flatMap(a => [...a, z, ...a, Z])];
const openingEdges = (b: B.Building, f: B.Frame, o: B.Opening) => { const z = B.floorZ(b, f.s) + o.sill, p = [-2, f.t + 2].flatMap((w, i) => { const l = [B.along(f.o, f.d, o.u - o.w / 2, f.n, w), B.along(f.o, f.d, o.u + o.w / 2, f.n, w)]; return i ? l.reverse() : l; }); return prismEdges(p, z, z + o.h); };

