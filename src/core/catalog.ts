/** Everything that can be placed, each thing once, with how often it stands in the map. The Objects page, the strip and the panel count with this. */
import { get, type Entity, type Obj } from './map.ts';
import type { Own } from './objects.ts';
import { aboutOf, kindOf, nice, sortOf } from './chapters.ts';
import type { V3 } from './vec.ts';
import { ENTITIES } from '../../server/entities.ts';
/** Our own descriptions say it plainer than those of the mapping tools, which win on the server. */
const DOCS = new Map(ENTITIES.map(e => [e.name, aboutOf(e.doc)]));
export interface Cls { name: string; min?: number[]; model?: string; doc: string; own?: boolean }
export interface Facts { size: V3; triangles: number; surfaces: number; materials: string[] }
export type From = 'mine' | 'map' | 'game';
export interface Thing { /** The model in small letters, or the class of what has none. */ key: string; cls: string; model: string; name: string; kind: string; from: From; own?: Own; /** The entities that are it. */ ids: number[]; about: string }
/** As the game reads it: small letters, one slash, no models/ in front. */
export const modelKey = (m: string) => m.toLowerCase().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/?models\//, '').replace(/\?.*$/, '');
/** Blocks with a task, such as doors, are built and not placed. Triggers are the exception: they stand somewhere like an object does. */
export const placeable = (c: Cls) => !!c.model || !!c.min || /^trigger_/i.test(c.name);
/** What an entity is in the list, or '' if it is not an object. */
export function keyOf(o: Entity, classes: Map<string, Cls>): string {
  const cls = get(o, 'classname') || '', m = get(o, 'model') || '', c = classes.get(cls); if (/\.tik$/i.test(m)) return modelKey(m); if (c?.model) return modelKey(c.model); return c ? placeable(c) ? cls.toLowerCase() : '' : /^trigger_/i.test(cls) ? cls.toLowerCase() : '';
}
const known = new Map<string, [string, string]>(), words = (n: string) => { let w = known.get(n); if (!w) known.set(n, w = [nice(n), kindOf(n)]); return w; };
/** `extra`: models that came with the opened map, placed or not. */
export function catalog(objs: Iterable<Obj>, classes: Map<string, Cls>, own: Own[], extra: string[] = []): Thing[] {
  const all = new Map<string, Thing>(), mine = new Map(own.map(o => [modelKey(o.model), o])), put = (key: string, cls: string, model: string, from: From, about = '') => { const o = mine.get(key), [name, kind] = words(cls), t: Thing = { key, cls: o?.class || cls, model, name: o?.name || name, kind: o?.from === 'blocks' && kind === 'Other' ? 'Building parts' : kind, from: o ? 'mine' : from, own: o, ids: [], about }; all.set(key, t); return t; };
  for (const o of own) put(modelKey(o.model), o.class, o.model, 'mine');
  /* An own object that another map keeps for itself has no place here. */
  for (const c of classes.values()) { if (!placeable(c) || c.own) continue; const key = c.model ? modelKey(c.model) : c.name.toLowerCase(); if (!all.has(key)) put(key, c.name, c.model || '', 'game', c.model ? '' : DOCS.get(c.name) || aboutOf(c.doc)); }
  for (const m of extra) if (!all.has(modelKey(m))) put(modelKey(m), 'static_' + modelKey(m).replace(/^.*\/|\.tik$/g, ''), m, 'map');
  for (const o of objs) { if (o.t !== 'ent') continue; const key = keyOf(o, classes); if (!key) continue; const m = get(o, 'model') || ''; (all.get(key) || put(key, get(o, 'classname') || '', /\.tik$/i.test(m) ? m : '', 'game')).ids.push(o.id); }
  const l = [...all.values()], twice = new Map<string, number>(); for (const t of l) twice.set(t.name, (twice.get(t.name) || 0) + 1);
  for (const t of l) if (!t.own && twice.get(t.name)! > 1) { const w = sortOf(t.cls); if (w) t.name += `, ${w}`; } return l;
}
export const SOURCES: [string, string, (t: Thing) => boolean][] = [['here', 'In this map', t => t.ids.length > 0], ['map', 'Comes with the map', t => t.from === 'map'], ['mine', 'My objects', t => t.from === 'mine'], ['game', 'From the game', t => t.from === 'game']];
export const findIn = (l: Thing[], text: string) => { const w = text.toLowerCase().split(/\s+/).filter(Boolean); return w.length ? l.filter(t => { const s = `${t.name} ${t.cls} ${t.model} ${t.kind}`.toLowerCase(); return w.every(x => s.includes(x)); }) : l; };
export const kindsIn = (l: Thing[]) => { const m = new Map<string, number>(); for (const t of l) m.set(t.kind, (m.get(t.kind) || 0) + 1); return [...m].sort((a, b) => a[0] < b[0] ? -1 : 1); };
