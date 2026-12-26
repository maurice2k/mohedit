/** The user's own objects as the server keeps them. Every change here also refreshes the classes, the pictures and the 3D view. */
import type { Editor } from './editor.ts';
import { getBytes, getJson, post, q } from './api.ts';
import { say, ui } from './state.svelte.ts';
import { get, latin1, toLatin1, type Entity } from '../core/map.ts';
import { placesOf, sameModel, withModel } from '../core/placed.ts';
import { cleanName, type Own, type Stop } from '../core/objects.ts';
import type { Facts } from '../core/catalog.ts';
export type { Facts } from '../core/catalog.ts';
const told = new Map<string, Facts | null>(); let toldFor = '';
export const nameIn = (model: string) => model.toLowerCase().replace(/\?.*/, '').replace(/^.*\/|\.tik$/g, '');
/** The user's own object of a thing in the map, a model or a class. */
export function ownOf(x: Entity | string | null | undefined): Own | undefined { if (!x) return undefined; const m = typeof x === 'string' ? x : get(x, 'model') || '', c = typeof x === 'string' ? x : m ? '' : get(x, 'classname') || ''; return ui.own.find(o => (m && sameModel(o.model, m)) || o.class === c || o.name === c); }
export async function loadOwn(ed: Editor) { const key = ui.key; const r = await getJson<{ objects: Own[]; map?: string[] }>('objects?' + q({ key, pak: ui.pak })); if (key === ui.key) { ui.own = r.objects; ui.brought = r.map || []; ui.rev++; } return r.objects; }
/** After any change of an object, by this window or another one. Names tell what to draw anew; without them it is everything of the user's own. */
export async function refresh(ed: Editor, models: string[] = []) {
  const before = ui.own; toldFor = ''; const now = await loadOwn(ed), as = ed.as; for (const [k, c] of as.classes) if (c.own) as.classes.delete(k); await as.loadClasses(); const all = models.length ? models : [...before, ...now].map(o => o.model);
  await as.renew(all); ed.redrawModels(); ed.thumbs.forget(models.length === 1 ? models[0] : undefined); ui.rev++; if (ui.live) { ed.hideLive(); await ed.showLive(); }
}
const own = async (r: Promise<Response>) => (await r).json() as Promise<Own & { /** For restoreObject. */ undo?: string }>;
export interface Save { name: string; only: boolean; stop: Stop; over?: boolean; text: string }
/** Makes an object from blocks, or gives one that is there new blocks. Rejects with a plain sentence if the game could not show it. */
export async function saveObject(ed: Editor, o: Save) { const r = await own(post('objects/save?' + q({ key: ui.key, name: o.name, only: o.only ? '1' : '0', stop: o.stop, over: o.over ? '1' : '0' }), toLatin1(o.text) as BodyInit)); await refresh(ed, [r.model]); return r; }
export async function takeBack(ed: Editor) { const b = ui.before; if (!b) return; ui.before = null; await restoreObject(ed, b.id); say(`${b.name} is as it was before.`); }
/** Name, use, what players do at it, textures. With a new name the things in this map get it too, in one step. */
export async function setObject(ed: Editor, name: string, o: { name?: string; only?: boolean; stop?: Stop; textures?: Record<string, string> }) {
  const old = ownOf(name), r = await own(post('objects/set?' + q({ key: ui.key, name }), JSON.stringify(o))); await refresh(ed, [...(old ? [old.model] : []), r.model]);
  if (old && r.name !== old.name) { const ids = placesOf(ed.map, old.class, old.model, ed.as.classes); if (ids.length) { await ed.as.needModels([r.model]); ed.map.edit(`Rename ${old.name}`, t => { for (const i of ids) t.set(withModel(ed.map.objs.get(i) as Entity, r.class, r.model)); }); ed.redrawModels(); } } return r;
}
export async function copyObject(ed: Editor, model: string, name: string) { const r = await own(post('objects/copy?' + q({ key: ui.key, model, name }))); await refresh(ed, [r.model]); return r; }
/** `undo` brings it back, see restoreObject. */
export async function removeObject(ed: Editor, name: string) { const o = ownOf(name), r = (await (await post('objects/remove?' + q({ key: ui.key, name }))).json()) as { objects: Own[]; undo: string }; await refresh(ed, o ? [o.model] : []); return r; }
export async function restoreObject(ed: Editor, id: string) { await post('objects/restore?' + q({ key: ui.key, id })); await refresh(ed); }
export const blocksOfObject = async (name: string) => latin1(await getBytes('objects/blocks?' + q({ key: ui.key, name })));
/** Without `keep` it only says what would come out. */
export async function importGlb<T extends { model: string }>(ed: Editor, data: Uint8Array, opts: Record<string, string>, keep: boolean): Promise<T> { const r = await (await post('models/import?' + q({ key: ui.key, ...opts, ...(keep ? { keep: '1' } : {}) }), data as BodyInit)).json() as T; if (keep) await refresh(ed, [r.model]); return r; }
/** Size, triangles and textures of models, asked for once per map. */
export async function facts(ed: Editor, models: string[]): Promise<Map<string, Facts | null>> {
  const at = ui.key + '|' + ui.pak; if (toldFor !== at) { told.clear(); toldFor = at; } const need = [...new Set(models)].filter(m => !told.has(m)); for (let i = 0; i < need.length; i += 60) { const l = need.slice(i, i + 60), p = new URLSearchParams({ key: ui.key, pak: ui.pak }); for (const m of l) p.append('model', m); const r = (await getJson<{ facts: Record<string, Facts | null> }>('objects/facts?' + p)).facts; if (toldFor !== at) return facts(ed, models); for (const m of l) told.set(m, r[m] ?? null); }
  return new Map(models.filter(m => told.has(m)).map(m => [m, told.get(m) ?? null])); /* null: there is no such model */
}
/** Where an object comes from: made by the user, brought by the map that was opened, or part of the game. */
export function whereFrom(_: Editor, model: string): 'mine' | 'map' | 'game' { if (ownOf(model)) return 'mine'; return model && ui.brought.some(m => sameModel(m, model)) ? 'map' : 'game'; }
export function sourceText(ed: Editor, model: string): string { const o = ownOf(model); return o ? o.from === 'file' ? 'My object, from a .glb file' : o.from === 'copy' || o.of ? `My object, copied from ${o.of || 'another'}` : 'My object, made from blocks' : whereFrom(ed, model) === 'map' ? 'Comes with the map' : 'From the game'; }
export const whyFixed = (ed: Editor, model: string) => whereFrom(ed, model) === 'map' ? 'It belongs to the map you opened. To change it, make your own copy.' : 'It belongs to the game and stays as it is. To change it, make your own copy.';
/** Is a name free, the user's own, or taken by the game or this map? */
export function nameState(ed: Editor, name: string): 'free' | 'mine' | 'taken' | 'empty' { const n = cleanName(name); return n.length < 2 ? 'empty' : ui.own.some(o => o.name === n) ? 'mine' : ed.as.classes.has('static_' + n) ? 'taken' : 'free'; }
/** A name for a copy that nobody has yet. */
export function freeName(ed: Editor, model: string): string { const b = (cleanName(nameIn(model)).replace(/_copy\d*$/, '').slice(0, 24) || 'object') + '_copy'; let n = b, i = 2; while (nameState(ed, n) !== 'free') n = b + i++; return n; }
export const times = (n: number) => n === 1 ? 'once' : n + ' times';
