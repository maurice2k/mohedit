/** Finding things in a map, sorting them into kinds, and links between them. */
import { DETAIL, get, isTool, withKey, type Entity, type Face, type Item, type Obj } from './map.ts';
import { originOf, type Doc, type Tx } from './doc.ts';
import { modelOf, texturesOf } from './space.ts';
import { doorsOf } from './building.ts';
import { plainOf } from './masonry.ts';

/* ---- kinds, for hiding ---- */
/** Kinds that can be left out of the view. The last ones only show with Helpers on. */
export const KINDS = [['brushes', 'Brushes and buildings'], ['detail', 'Detail brushes'], ['curves', 'Curves'], ['terrain', 'Terrain'], ['water', 'Water'], ['models', 'Objects'], ['lights', 'Lights'], ['markers', 'Player starts, sounds, others'], ['triggers', 'Triggers'], ['clip', 'Clip'], ['hint', 'Hint and skip'], ['sky', 'Sky'], ['nodes', 'Path nodes'], ['tools', 'Other helpers']] as const;
export type Kind = typeof KINDS[number][0];
export const HELPERS = new Set<Kind>(['triggers', 'clip', 'hint', 'sky', 'nodes', 'tools']);
type Parms = (tex: string) => string[] | undefined;
/** What an editor texture stands for, or '' for a real one. */
export function texKind(t: string, parms?: Parms): Kind | '' {
  if (/^sky\//i.test(t)) return 'sky'; if (!isTool(t)) return parms?.(t)?.includes('sky') ? 'sky' : '';
  return /^common\/\w*clip/i.test(t) ? 'clip' : /^common\/trigger$/i.test(t) ? 'triggers' : /^common\/(hint|skip|waterskip)$/i.test(t) ? 'hint' : /^common\/caulksky$/i.test(t) ? 'sky' : 'tools';
}
const PLAIN = /^common\/caulk$/i, isDetail = (f: Face) => !!(f.c & DETAIL) || /\+surfaceparm detail/.test(f.ext);
export function kindOf(doc: Doc, o: Obj, parms?: Parms): Kind {
  const cls = (e?: Obj) => e?.t === 'ent' ? get(e, 'classname') || '' : '';
  if (o.t === 'ent') { const c = cls(o); return modelOf(o) ? 'models' : /^light/i.test(c) ? 'lights' : /^trigger/i.test(c) ? 'triggers' : /^info_(pathnode|splinepath|grenadehint)/i.test(c) ? 'nodes' : 'markers'; }
  if (o.ent !== doc.world && /^trigger/i.test(cls(doc.objs.get(o.ent)))) return 'triggers'; if (o.t === 'terrain') return 'terrain'; if (o.t === 'stones') return 'detail'; if (o.t === 'smart' || o.t === 'unknown') return 'brushes';
  const tex = o.t === 'patch' ? [o.tex] : o.faces.map(f => f.tex), own = tex.filter(t => !PLAIN.test(t)), k = own.map(t => texKind(t, parms));
  for (const x of ['hint', 'sky', 'triggers'] as Kind[]) if (k.includes(x)) return x; if (k.length && k.every(Boolean)) return k.every(x => x === 'clip') ? 'clip' : 'tools'; if (own.some(t => parms?.(t)?.includes('water'))) return 'water';
  return o.t === 'patch' ? 'curves' : o.faces.some(isDetail) ? 'detail' : 'brushes';
}
/** What somebody does not want to see right now. A matter of one view: never in the map, its history or what others see. */
export class Hidden {
  ids = new Set<number>(); off = new Set<Kind>(); private doc: Doc; private parms: Parms; private kinds = new WeakMap<Obj, Kind>();
  constructor(doc: Doc, parms: Parms) { this.doc = doc; this.parms = parms; }
  get any() { return this.ids.size > 0 || this.off.size > 0; }
  /** Kinds are remembered until something changes. */
  forget() { this.kinds = new WeakMap(); }
  kind(o: Obj): Kind { let k = this.kinds.get(o); if (!k) this.kinds.set(o, k = kindOf(this.doc, o, this.parms)); return k; }
  has(o: Obj): boolean { return this.ids.has(o.id) || (this.off.size > 0 && this.off.has(this.kind(o))); }
  /** An editor texture that is switched off by itself. */
  tex(t: string): boolean { if (!this.off.size) return false; const k = texKind(t, this.parms); return !!k && this.off.has(k); }
}

/* ---- numbers as MOHRadiant and the compilers count ---- */
/** Entity 0 is the world. Brushes and curves count from 0 in each entity. A building counts as all its brushes, and its doors stand at the end of the file. */
export interface Numbers { of(id: number): { entity: number; brush?: number; last?: number } | undefined; at(entity: number, brush?: number): number | undefined; count: number }
export function numbersOf(doc: Doc): Numbers {
  const ents: Entity[] = [], kids = new Map<number, Item[]>(), of = new Map<number, { entity: number; brush?: number; last?: number }>(), at = new Map<string, number>(), tail: number[] = [], by = (a: Obj, b: Obj) => a.ord - b.ord;
  for (const o of doc.objs.values()) if (o.t === 'ent') ents.push(o); else { const l = kids.get(o.ent); if (l) l.push(o); else kids.set(o.ent, [o]); }
  ents.sort(by).forEach((e, i) => { of.set(e.id, { entity: i }); at.set(String(i), e.id); let n = 0; for (const o of (kids.get(e.id) || []).sort(by)) { const c = o.t === 'smart' || o.t === 'stones' ? plainOf(o).length : 1; of.set(o.id, { entity: i, brush: n, ...(c > 1 ? { last: n + c - 1 } : {}) }); for (let j = 0; j < c; j++) at.set(`${i} ${n++}`, o.id); if (o.t === 'smart') for (const d of doorsOf(o.data)) { void d; tail.push(o.id); } } });
  tail.forEach((id, i) => { const e = ents.length + i; at.set(String(e), id); at.set(`${e} 0`, id); at.set(`${e} 1`, id); });
  return { of: id => of.get(id), at: (e, b) => at.get(b === undefined ? String(e) : `${e} ${b}`), count: ents.length + tail.length };
}
export const numberText = (n: ReturnType<Numbers['of']>) => !n ? '' : `entity ${n.entity}` + (n.brush === undefined ? '' : `, brush ${n.brush}${n.last ? ` to ${n.last}` : ''}`);

/* ---- search ---- */
/** `ids` is what gets selected: an entity made of brushes is its brushes. */
export interface Hit { id: number; ids: number[]; title: string; why: string }
const NAME: Record<Obj['t'], string> = { ent: 'Entity', brush: 'Brush', patch: 'Curve', terrain: 'Terrain', smart: 'Building', stones: 'Garden wall', unknown: 'Unknown object' };
export const titleOf = (o: Obj) => o.t === 'ent' ? get(o, 'classname') || 'Entity' : NAME[o.t];
/** Looks through classes, keys, values, group names, textures and numbers. `key=value` looks at one key only; `12`, `entity 3` and `entity 3 brush 12` go by number. */
export function search(doc: Doc, query: string): Hit[] {
  const q = query.trim().toLowerCase(), out: Hit[] = []; if (!q) return out; const kids = new Map<number, number[]>(); for (const o of doc.objs.values()) if (o.t !== 'ent') { const l = kids.get(o.ent); if (l) l.push(o.id); else kids.set(o.ent, [o.id]); }
  const put = (o: Obj, why: string) => { if (o.id === doc.world) return; const ids = o.t === 'ent' && !originOf(o) ? kids.get(o.id) || [o.id] : [o.id]; out.push({ id: o.id, ids, title: titleOf(o), why }); }, one = (id: number | undefined, why: string) => { const o = id === undefined ? undefined : doc.objs.get(id); if (o && !out.some(h => h.id === o.id)) put(o, why); };
  const m = /^(?:entity\s*)?(\d+)[\s,]+(?:brush\s*)?(\d+)$/.exec(q), e = /^entity\s*(\d+)$/.exec(q), b = /^brush\s*(\d+)$/.exec(q), n = /^#?(\d+)$/.exec(q);
  if (m || e || b || n) { const N = numbersOf(doc); if (m) one(N.at(+m[1], +m[2]), `entity ${m[1]}, brush ${m[2]}`); if (e) one(N.at(+e[1]), `entity ${e[1]}`); if (b) one(N.at(0, +b[1]), `brush ${b[1]} of the world`); if (n) { one(+n[1], `object ${n[1]}`); if (q[0] !== '#') { one(N.at(+n[1]), `entity ${n[1]}`); one(N.at(0, +n[1]), `brush ${n[1]} of the world`); } } if (m || e || b || q[0] === '#') return out; }
  const eq = /^([^\s=]+)\s*=\s*(.*)$/.exec(q), words = q.split(/\s+/), all = (s: string) => { s = s.toLowerCase(); return words.every(w => s.includes(w)); }, had = new Set(out.map(h => h.id));
  for (const o of doc.objs.values()) {
    if (had.has(o.id)) continue;
    if (o.t === 'ent') { if (eq) { const k = o.kv.find(([k, v]) => k.toLowerCase() === eq[1] && v.toLowerCase().includes(eq[2])); if (k) put(o, `${k[0]} "${k[1]}"`); continue; } if (all(get(o, 'classname') || '')) { put(o, get(o, 'targetname') ? `named "${get(o, 'targetname')}"` : 'class'); continue; } const k = o.kv.find(([k, v]) => all(k + ' ' + v)); if (k) { put(o, `${k[0]} "${k[1]}"`); continue; } }
    else if (!eq && !n) { const t = texturesOf(o).find(all); if (t) { put(o, t); continue; } if ((o.t === 'smart' && all('building')) || (o.t === 'stones' && all('garden wall stone'))) { put(o, 'class'); continue; } }
    if (!eq && o.g && all(o.g.name)) put(o, `group "${o.g.name}"`);
  } return out;
}

/* ---- names and links ---- */
const NAMED = /^\$?targetname$/i, /** Keys that say another thing's name. EA's scripts also read keys that begin with $. */ POINTS = /^(target|killtarget|\$.+)$/i;
export const nameOf = (e: Entity) => get(e, 'targetname') || get(e, '$targetname') || '';
export const targetOf = (e: Entity) => get(e, 'target') || '';
/** The entity behind an object, or null for the world. */
export const entOf = (doc: Doc, o: Obj): Entity | null => { const e = doc.ent(o); return e && e.id !== doc.world ? e : null; };
/** All names in use, in small letters, also names something points to although nothing has them. */
export function takenNames(doc: Doc, skip?: Set<number>): Set<string> { const r = new Set<string>(); for (const o of doc.objs.values()) if (o.t === 'ent' && !skip?.has(o.id)) for (const [k, v] of o.kv) if (v && (NAMED.test(k) || POINTS.test(k))) r.add(v.toLowerCase()); return r; }
/** door1, door2 and so on, counting on from the number the name has. */
export function freeName(taken: Set<string>, like: string): string { const m = /^(.*?)(\d*)$/.exec(like)!; for (let n = m[2] ? Number(m[2]) + 1 : 2; ; n++) { const s = m[1] + n; if (!taken.has(s.toLowerCase())) { taken.add(s.toLowerCase()); return s; } } }
/** Copies whose names are taken get new ones, and whatever among the copies points to them follows. Links to things outside of the copies stay. */
export function freshNames(ents: Entity[], taken: Set<string>): Entity[] {
  const map = new Map<string, string>(), own = new Set<string>(); for (const e of ents) for (const [k, v] of e.kv) if (v && NAMED.test(k)) own.add(v.toLowerCase()); if (!own.size) return []; const all = new Set([...taken, ...own]);
  for (const e of ents) for (const [k, v] of e.kv) if (v && NAMED.test(k) && taken.has(v.toLowerCase()) && !map.has(v.toLowerCase())) map.set(v.toLowerCase(), freeName(all, v)); if (!map.size) return [];
  return ents.flatMap(e => { let any = false; const kv = e.kv.map(([k, v]): [string, string] => { const n = (NAMED.test(k) || POINTS.test(k)) && map.get(v.toLowerCase()); if (!n) return [k, v]; any = true; return [k, n]; }); return any ? [{ ...e, kv }] : []; });
}
/** The same for copies that are in the map already. */
export function renameCopies(doc: Doc, t: Tx, ids: Iterable<number>) { const e = new Map<number, Entity>(); for (const i of ids) { const o = doc.objs.get(i), x = o && entOf(doc, o); if (x) e.set(x.id, x); } if (![...e.values()].some(x => nameOf(x))) return; for (const x of freshNames([...e.values()], takenNames(doc, new Set(e.keys())))) t.set(x); }
export interface Link { from: number; to: number }
/** Who points to whom. With `ids` only links that begin or end there. */
export function linksOf(doc: Doc, ids?: Set<number>): Link[] {
  const by = new Map<string, number[]>(), out: Link[] = []; for (const o of doc.objs.values()) if (o.t === 'ent') for (const n of new Set([get(o, 'targetname'), get(o, '$targetname')])) if (n) { const k = n.toLowerCase(), l = by.get(k); if (l) l.push(o.id); else by.set(k, [o.id]); }
  if (by.size) for (const o of doc.objs.values()) if (o.t === 'ent') for (const k of ['target', 'killtarget']) for (const to of by.get((get(o, k) || '').toLowerCase()) || []) if (to !== o.id && (!ids || ids.has(o.id) || ids.has(to))) out.push({ from: o.id, to }); return out;
}
const callIt = (cls: string) => /door/i.test(cls) ? 'door' : /trigger/i.test(cls) ? 'trigger' : /light/i.test(cls) ? 'light' : (/([a-z]+)\d*$/i.exec(cls)?.[1] || 'thing').toLowerCase();
/** Makes `a` point to `b`. A name `b` has already stays; if not, it takes the one `a` looks for in vain, or a new one. */
export function link(doc: Doc, t: Tx, a: Entity, b: Entity): { name: string; was: string } {
  if (a.id === b.id) throw new Error('A thing cannot be linked to itself.'); if (a.id === doc.world || b.id === doc.world) throw new Error('Plain blocks cannot be linked. Choose what they do first, for example a door.');
  const was = targetOf(a); let name = nameOf(b); if (!name) { const lost = was && ![...doc.objs.values()].some(o => o.t === 'ent' && nameOf(o).toLowerCase() === was.toLowerCase()); if (lost) name = was; else { const s = takenNames(doc); name = freeName(s, callIt(get(b, 'classname') || '') + '0'); } t.set(withKey(b, 'targetname', name)); }
  if (was !== name) t.set(withKey(doc.objs.get(a.id) as Entity, 'target', name)); return { name, was: was === name ? '' : was };
}
/** `a` points to nothing any more. Names stay, because scripts may use them. */
export function unlink(t: Tx, a: Entity) { if (targetOf(a)) t.set(withKey(a, 'target', null)); }
