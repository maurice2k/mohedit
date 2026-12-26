/** Requests about the history of an open map: naming versions, compiles, sharing, and maps that come from others. Changes themselves go through rooms.ts. */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { adopt } from './project.ts';
import { stamp, type MapRooms, type OpenMap } from './rooms.ts';
import { listDir, readEntry, type Game } from './paks.ts';
import { OWN } from './textures.ts'; import { MODELS } from './models.ts';
import { texturesOf } from '../src/core/space.ts';
import type { Assets } from './assets.ts';
import type { Scripts } from './scripts.ts';
import { readZip, writeZip } from './zip.ts'; import { renameInBsp } from './bspnames.ts'; import { Project } from './project.ts';
import type { Obj } from '../src/core/map.ts';
import { brushesOf, doorsOf } from '../src/core/building.ts';

export interface Around { rooms: MapRooms; work: string; /** Where our compiled maps are. */ built: string; game: Game; assets: Assets; openBsp: (b: Uint8Array) => unknown; mapName: (n: string | null) => string; /** The scripts that belong to a map. */ scripts: Scripts; /** The files of the user's own models among these, under names that belong to the map. */ models(l: Iterable<string>, look: string, map: string): { files: { name: string; data: Uint8Array }[]; names: Map<string, string>; text: (s: string) => string }; /** Keeps a .pk3 with all its files and says under which name. */ pack(name: string, b: Uint8Array): string; Bad: new (m: string, code?: number) => Error }
const sum = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
/** The game writes a list of slow files for its loading bar and crashes on its own empty one. One entry prevents that. */
const minFile = () => { const slow = 'ntextures/mohmenu/black.tga'; return Buffer.from(`3\n1 ${slow.length + 1}\n${slow}\n1\n`); };

export function history(x: Around) {
  const { Bad } = x;
  const ownTextures = (objs: Iterable<Obj>, pak: string) => { const l = new Set<string>(); for (const o of objs) for (const t of texturesOf(o)) l.add(t.toLowerCase()); return [...l].map(t => x.assets.image('textures/' + t, pak)).filter(e => e?.pak.name === OWN).map(e => e!); };
  const objsModels = (objs: Iterable<Obj>) => { const l = new Set<string>(); for (const o of objs) if (o.t === 'ent') { const v = o.kv.find(k => k[0] === 'model')?.[1]; if (v && /\.tik$/i.test(v)) l.add(v); } return l; };
  /** Files a map needs that did not come with the game. */
  function needs(objs: Obj[], pak: string) {
    const tex = new Set<string>(), models = new Set<string>(), found = new Map<string, Set<string>>(), missing = new Set<string>(), stock = (n: string) => !!x.game.paks.find(p => p.name === n)?.stock, note = (p: string, f: string) => { if (stock(p) || p === OWN || p.startsWith(MODELS)) return; const s = found.get(p); if (s) s.add(f); else found.set(p, new Set([f])); };
    for (const o of objs) { if (o.t === 'brush' || o.t === 'stones') texturesOf(o).forEach(t => tex.add(t)); else if (o.t === 'smart') { brushesOf(o.data).forEach(b => b.faces.forEach(f => tex.add(f.tex))); doorsOf(o.data).forEach(d => d.leaf.forEach(f => tex.add(f.tex))); } else if (o.t === 'patch') tex.add(o.tex); else if (o.t === 'terrain') o.cells.forEach(c => tex.add(c.tex)); else if (o.t === 'ent') { const v = o.kv.find(k => k[0] === 'model')?.[1]; if (v && /\.tik$/i.test(v)) models.add(v); } }
    for (const t of tex) { if (/^common\//i.test(t)) continue; const k = 'textures/' + t, s = x.assets.shader(k, pak), i = x.assets.image(k, pak); if (s) note(s.pak, k + ' (shader)'); else if (!i) missing.add(k); if (i) note(i.pak.name, i.name); if (s && !stock(s.pak)) for (const w of s.sh.text?.match(/[\w\/\\.-]+\.(tga|jpg)/gi) || []) { const e = x.assets.image(w, pak); if (e) note(e.pak.name, e.name); } }
    for (const m of models) { const k = ('models/' + m.replace(/^models\//i, '')).replace(/\/+/g, '/'), e = x.game.find(k, pak); if (e) note(e.pak.name, e.name); else missing.add(k); }
    return { from: [...found].map(([pak, f]) => ({ pak, files: [...f].sort() })).sort((a, b) => a.pak < b.pak ? -1 : 1), missing: [...missing].sort() };
  }
  const bspOf = (name: string) => join(x.built, x.mapName(name) + '.bsp');
  function ready(r: OpenMap, name: string) { const p = r.p, f = bspOf(name), c = existsSync(f) ? p.compileOf(sum(readFileSync(f))) : null, objs = [...r.doc.objs.values()]; return { compile: c, current: !!c && (c.step === p.meta.head || !p.between(c.step, p.meta.head).some(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b))), dm: objs.some(o => o.t === 'ent' && o.kv.some(k => k[1] === 'info_player_deathmatch')), needs: needs(objs, r.look) }; }
  function exported(r: OpenMap, name: string, mode: string, dir: string, anyway: boolean) {
    const n = x.mapName(name), p = r.p, s = ready(r, n); if (!s.compile) throw new Bad('Compile the map first.'); if (!s.current && !anyway) throw new Bad('The map has changed since it was compiled. Compile it again.', 409); if (!['', 'dm', 'obj'].includes(dir)) throw new Bad('Unknown folder');
    const base = `maps/${dir ? dir + '/' : ''}${n}`, files: { name: string; data: Uint8Array }[] = [{ name: base + '.bsp', data: new Uint8Array() }, { name: base + '.min', data: minFile() }];
    /* Nobody else has the user's objects. Older steps may use some that the map no longer has. */ const l = objsModels(r.doc.objs.values()); if (mode === 'full') p.rewrite(s => { for (const m of s.matchAll(/static[\\/]+\w+\.tik/gi)) l.add(m[0].replace(/\\+/g, '/').toLowerCase()); return s; }); const own = x.models(l, r.look, n), has = new Set<string>(); files[0].data = renameInBsp(readFileSync(bspOf(n)), own.text); for (const f of own.files) { files.push(f); has.add(f.name.toLowerCase()); }
    for (const s of x.scripts.files(r.key)) files.push({ name: base + s.end, data: s.data });
    /* Nobody else has the textures made for this editor. */ for (const e of ownTextures(r.doc.objs.values(), r.p.meta.pak)) if (!has.has(e.name.toLowerCase())) files.push({ name: e.name, data: readEntry(e) });
    if (mode === 'full' || mode === 'openings') { const tmp = join(x.work, `share-${randomUUID()}.tmp`); try { p.share(tmp, n, mode); if (own.names.size) { const q = Project.open(tmp); try { q.rewrite(own.text); q.db.exec('VACUUM'); } finally { q.close(); } } files.push({ name: base + '.mohedit', data: readFileSync(tmp) }); } finally { rmSync(tmp, { force: true }); } } else if (mode !== 'none') throw new Bad('Unknown choice'); return writeZip(files);
  }
  const read = (b: Buffer) => { try { return x.openBsp(b); } catch (e) { throw new Bad(e instanceof RangeError ? 'The compiled map in this .pk3 is damaged.' : (e as Error).message); } };
  function imported(b: Buffer, file: string) {
    let pak = '';
    let data = b, bsp: Buffer | null = null, more = 0; if (b.length > 30 && b.readUInt32LE(0) === 0x04034b50) { const l = readZip(b).filter(e => /^maps\//i.test(e.name)), h = l.filter(e => /\.mohedit$/i.test(e.name)), m = l.filter(e => /\.bsp$/i.test(e.name)); if (h.length) { data = h[0].read(); more = h.length - 1; } else if (m.length) { bsp = m[0].read(); more = m.length - 1; } else throw new Bad('There is no map in this .pk3.');
      const from = (h[0] || m[0]).name.replace(/\.\w+$/, '').toLowerCase(), scr = (end: string) => readZip(b).find(e => e.name.toLowerCase() === from + end)?.read(), scripts = { main: scr('.scr'), pre: scr('_precache.scr') }; const extra = more ? ` It holds ${more} more map${more > 1 ? 's' : ''}; this is the first.` : ''; if (readZip(b).some(e => /^(textures|models|scripts|env|sound|ubersound|gfx)\//i.test(e.name))) try { pak = x.pack(file || m[0]?.name || 'map', b); } catch (e) { throw new Bad((e as Error).message); } if (bsp && pak) return { pak, path: m[0].name, name: m[0].name.replace(/^.*\//, '').replace(/\.bsp$/i, ''), note: 'It has no history, so the compiled map was turned back into brushes. Its textures and models came along.' + (scripts.main ? ' Its script was not taken over.' : '') + extra }; if (bsp) return { bsp: read(bsp), name: m[0].name.replace(/^.*\//, '').replace(/\.bsp$/i, ''), note: 'It has no history, so the compiled map was turned back into brushes.' + (scripts.main ? ' Its script was not taken over.' : '') + extra }; const r = take(data, extra, pak); x.scripts.adopt(r.key, scripts); return r; }
    return take(data, '');
  }
  function take(data: Uint8Array, extra: string, pak = '') { const tmp = join(x.work, `opening-${randomUUID()}.tmp`), p = adopt(data, tmp), name = p.meta.name, n = p.steps.size - 1; if (pak) p.set({ pak }); else if (p.meta.pak && !x.game.paks.some(q => q.name === p.meta.pak)) p.set({ pak: '' }); p.close(); let key = `w:${name}~${stamp()}`; for (let i = 2; existsSync(x.rooms.fileOf(key)); i++) key = `w:${name}~${stamp()}-${i}`; renameSync(tmp, x.rooms.fileOf(key)); return { key, note: (n ? `Opened with its history of ${n} step${n > 1 ? 's' : ''}.` : 'Opened. It came without earlier steps.') + extra }; }
  return {
    /** Textures and models that are nowhere to be found. */ missing: (objs: Obj[], look: string) => needs(objs, look).missing,
    list: () => listDir(x.work, /\.mohedit$/i).map(f => ({ ...f, path: f.path.replace(/\.mohedit$/i, '') })),
    async handle(k: string, body: () => Promise<Buffer>, file = ''): Promise<unknown> {
      const js = async () => { const b = JSON.parse((await body()).toString('utf8')); return { b, r: x.rooms.at(String(b.key)) }; };
      try {
        switch (k) {
          case 'POST version': { const { b, r } = await js(); r.version(null, b.step, b.name); return { ok: true }; }
          case 'POST compiled': { const { b, r } = await js(), f = bspOf(b.name); if (!existsSync(f)) throw new Bad('Compile the map first.'); r.compiled(b.step, b.quality, sum(readFileSync(f))); return { ok: true }; }
          case 'POST ready': { const { b, r } = await js(); return ready(r, b.name); }
          case 'POST export': { const { b, r } = await js(); return exported(r, b.name, b.mode, b.dir, !!b.anyway); }
          case 'POST import': return imported(await body(), file);
          default: throw new Bad('Not found', 404);
        }
      } catch (e) { if (e instanceof Bad) throw e; throw new Bad((e as Error).message); }
    },
  };
}
