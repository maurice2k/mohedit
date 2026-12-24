/** Claude's tools for what the find panel does: other textures, copying between maps, prefabs, links. The words and checks are those of mcp-tools.ts, which hands them over. */
import type { Build } from '../src/core/build-tools.ts';
import { Build as Tools } from '../src/core/build-tools.ts';
import type { Doc } from '../src/core/doc.ts';
import { clipBox, clipText, inClip, prefabName, putClip, readClip, seat, turnClip } from '../src/core/clip.ts';
import { countTextures, replaceTextures, type Fit } from '../src/core/retexture.ts';
import { entOf, link, targetOf, unlink } from '../src/core/find.ts';
import { Space } from '../src/core/space.ts';
import type { Obj } from '../src/core/map.ts';
import type { V3 } from '../src/core/vec.ts';
import type { Ctx, Env, Out, Schema, Session, Tool } from './mcp-tools.ts';
type Args = Record<string, any>; type Handle = string | number;
export interface Words {
  E(name: string, title: string, label: string, doing: string, description: string, schema: Schema, run: (c: Ctx, a: Args) => object | void): Tool; L(name: string, title: string, description: string, schema: Schema, run: Tool['run'], acts?: boolean): Tool; Say: new (s: string) => Error;
  obj(p: Record<string, Schema>, required?: string[]): Schema; str(d: string, e?: string[]): Schema; yes(d: string): Schema; nr(d: string, lo?: number, hi?: number): Schema; p3(d: string): Schema; handle(d: string): Schema; handles(d: string): Schema; named: Schema;
  answer(head: string, o?: Record<string, unknown>): Out; clean(s: string, n?: number): string; texture(c: Ctx, t: string): string; objects(doc: Doc, b: Build, names: Map<string, Handle>, l: Handle[]): Obj[]; room(s: Session): { doc: Doc }; tools(env: Env, s: Session): Build; made(c: Ctx, h: Handle, a?: Args): void; inWorld(p: readonly number[], what: string): void;
}
export function findTools(w: Words): { edits: Tool[]; looks: Tool[] } {
  const { E, L, Say, obj, str, yes, nr, p3, handle, handles } = w, handleOf = (c: Ctx, o: Obj): Handle => o.g ? `group:${o.g.id}` : o.cut ? `wall:${o.cut.w.id}` : o.t !== 'ent' && o.ent !== c.doc.world ? o.ent : o.id;
  const words = <T>(f: () => T): T => { try { return f(); } catch (e) { throw new Say((e as Error).message); } };
  const edits = [
    E('replace_textures', 'Replace a texture', 'Replace texture', 'replaces a texture', 'Puts another texture wherever one is: on blocks, walls, curves, terrain and buildings, in the whole map or in some things only. count_textures shows what is there.', obj({ from: str('Exact name of the texture to replace'), to: str('The new one, as search_textures gives it'), ids: handles('Only in these things. Default: the whole map'), picture: str('Size and place of the picture. keep: the same numbers, so a larger picture shows larger. area: covers what the old one did, for pictures of another size. reset: as on a new block. Default keep', ['keep', 'area', 'reset']) }, ['from', 'to']), (c, a) => {
      const scope = a.ids ? { ids: new Set(w.objects(c.doc, c.b, c.names, a.ids).map(o => o.id)) } : {};
      const old = a.from.trim().replace(/^textures\//i, '').toLowerCase(), r = replaceTextures(c.b, c.t, scope, old, w.texture(c, a.to), (a.picture || 'keep') as Fit); if (!r.sides) throw new Say(`Nothing there has the texture "${w.clean(old, 80)}". The most used: ${countTextures(c.doc, scope).slice(0, 12).map(x => w.clean(x.tex, 80)).join(', ')}.`); return { sides_changed: r.sides, objects_changed: r.objects };
    }),
    E('paste_objects', 'Paste', 'Paste', 'puts in a copy', 'Puts into the open map what copy_objects took, also from another map, or a prefab. Everything gets ids of its own; names that are taken already change, and links inside the copy follow.', obj({ prefab: str('Name of a prefab from list_prefabs. Default: what copy_objects took last'), at: p3('Where the middle of its underside goes. Default: the same place as in its own map'), turn: nr('Degrees, against the clock seen from above', -360, 360), name: w.named }), (c, a) => {
      const text = a.prefab ? words(() => c.env.prefabs.read(a.prefab)) : c.s.clip; if (!text) throw new Say('Nothing was copied yet. Call copy_objects first, or give "prefab".'); const { doc, notes } = words(() => readClip(text)), b = new Tools(doc, new Space(doc, c.b.space.kit)), why = a.turn ? turnClip(b, a.turn, 1) : ''; if (why) throw new Say(why); c.notes.push(...notes);
      const box = clipBox(b), d: V3 = a.at ? seat(box, a.at, [0, 0, 1], 0.125) : [0, 0, 0]; for (const p of [box.min, box.max]) w.inWorld(p.map((v, i) => v + d[i]), 'The place'); const ids = putClip(c.b, c.t, doc, d), said = new Set<Handle>(); for (const i of ids) { c.ids.add(i); const h = handleOf(c, c.doc.objs.get(i)!); if (!said.has(h)) { said.add(h); w.made(c, h, said.size === 1 ? a : {}); } } return { pasted: ids.length };
    }),
    E('link_objects', 'Link', 'Link', 'links things', 'Makes one entity set off another, such as a trigger a door: writes "target" and "targetname" and picks a free name if the second has none. With "unlink" the first points to nothing any more.', obj({ from: handle('What sets something off, for example a trigger'), to: handle('What is set off, for example a door. Not needed for unlink'), unlink: yes('Takes the link away') }, ['from']), (c, a) => {
      const ent = (h: Handle) => { const e = w.objects(c.doc, c.b, c.names, [h]).map(o => entOf(c.doc, o)).find(Boolean); if (!e) throw new Say(`${JSON.stringify(h)} is not an entity. shape_blocks with "to_entity" makes blocks one.`); return e; }, A = ent(a.from); if (a.unlink) { if (!targetOf(A)) throw new Say('It points to nothing.'); unlink(c.t, A); w.made(c, A.id); return; } if (a.to === undefined) throw new Say('Give "to", or "unlink": true.'); const Z = ent(a.to), r = words(() => link(c.doc, c.t, A, Z)); if (r.was) c.notes.push(`Before, it pointed to "${w.clean(r.was, 60)}".`); w.made(c, A.id); w.made(c, Z.id); return { name: r.name };
    }),
  ];
  const looks = [
    L('count_textures', 'Count textures', 'All textures of the open map, or of some things in it, with how many sides and objects have them.', obj({ ids: handles('Only in these things. Default: the whole map') }), (env, s, a) => { const d = w.room(s).doc, l = countTextures(d, a.ids ? { ids: new Set(w.objects(d, w.tools(env, s), s.names, a.ids).map(o => o.id)) } : {}); return w.answer(`${l.length} textures${l.length > 100 ? ', the 100 most used' : ''}.`, { textures: l.slice(0, 100).map(x => `${w.clean(x.tex, 80)}, ${x.sides} sides on ${x.objects} objects`) }); }),
    L('copy_objects', 'Copy', 'Remembers things of the open map for paste_objects, also in another map after open_map. With "prefab" it also keeps them under that name for the user, in every map. Never replaces a prefab. Changes nothing in the map.', obj({ ids: handles('What to copy: ids, "$name", "group:3", "wall:5"'), prefab: str('Name to keep it under: letters, digits, spaces, - and _. Only when the user asks for it') }, ['ids']), (env, s, a) => {
      const l = w.objects(w.room(s).doc, w.tools(env, s), s.names, a.ids), text = clipText(w.room(s).doc, l.map(o => o.id)); if (!text) throw new Say('The world itself cannot be copied.'); if (a.prefab) { if (env.may.stopped) throw new Say('The user has pressed Stop, so nothing can be saved right now.'); const n = words(() => prefabName(a.prefab)); words(() => env.prefabs.save(n, text)); } s.clip = text; return w.answer(`${inClip(readClip(text).doc).length} objects copied${a.prefab ? ` and kept as the prefab "${a.prefab}"` : ''}. paste_objects puts them into the open map.`);
    }),
    L('list_prefabs', 'List prefabs', 'Pieces of maps the user or you kept for later. paste_objects places them.', obj({}), env => { const l = env.prefabs.list(); return w.answer(l.length ? 'Prefabs:' : 'There are no prefabs yet. copy_objects with "prefab" keeps one.', { prefabs: l.slice(0, 200).map(p => w.clean(p.name, 60)) }); }),
  ];
  return { edits, looks };
}
