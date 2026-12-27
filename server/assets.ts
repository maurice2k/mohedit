/** Shaders, texture sizes, models and entity classes, looked up in the game's files. */
import { DRIVES } from '../src/core/vehicles.ts';
import { parseShaders, clean, type Shader } from '../src/core/shader.ts';
import { parseTik, expandTik, readSkd, joinModels, hang, looksOf, type Bone, type ModelMesh } from '../src/core/model.ts';
import { parseMap, type Brush, type Face } from '../src/core/map.ts';
import { Game, inScope, readEntry, scope, type Pak } from './paks.ts';
import type { V3 } from '../src/core/vec.ts';
export interface TexInfo { path: string | null; w: number; h: number; mask: boolean; blend: string; trans: number; two: boolean; parms: string[]; pak: string; sun?: number[]; glow?: number[]; turn?: 'halo' | 'sprite'; none?: boolean; tint?: number[] }
import { ENTITIES } from './entities.ts';
export interface EntClass { name: string; color: [number, number, number]; min?: number[]; max?: number[]; flags: string[]; doc: string; model?: string; /** Brought in by the user. */ own?: boolean }
const EXT = ['.tga', '.jpg', '.jpeg'];
export class Assets {
  game: Game; byPak = new Map<string, Map<string, Shader>>(); all = new Map<string, { sh: Shader; pak: string }>(); private models = new Map<string, ModelMesh | null>(); private sizes = new Map<string, [number, number]>();
  constructor(game: Game) {
    this.game = game;
    for (const p of game.paks) this.scripts(p); this.join();
  }
  private scripts(p: Pak) { const m = new Map<string, Shader>(); for (const [k, e] of p.files) if (/^scripts\/[^/]+\.shader$/.test(k)) { try { for (const s of parseShaders(readEntry(e).toString('latin1'), true)) if (!m.has(s.name)) m.set(s.name, s); } catch (x) { console.warn(`${p.name}: ${e.name}: ${(x as Error).message}`); } } this.byPak.set(p.name, m); }
  private join() { this.all.clear(); for (const p of [...this.game.paks].sort((a, b) => Number(a.stock) - Number(b.stock))) for (const [k, sh] of this.byPak.get(p.name) || []) this.all.set(k, { sh, pak: p.name }); }
  /** The files of a pak of the editor's own are others now. */
  changed(p: Pak) { this.scripts(p); this.join(); this.models.clear(); this.sizes.clear(); this.known.clear(); }
  /** A pak that is gone. */
  gone(p: Pak) { this.byPak.delete(p.name); this.models.clear(); this.sizes.clear(); this.known.clear(); }
  /** Where a model has places to hold on to: the muzzle of a gun, the seat of a jeep. In the units of its file. */
  tags(name: string, prefer = ''): { name: string; p: V3 }[] { const k = ('models/' + looksOf(name)[0].replace(/^models\//i, '')).replace(/\/+/g, '/'), text = (n: string) => this.game.read(n, prefer)?.toString('latin1') ?? null, t = text(k), out: { name: string; p: V3 }[] = []; if (!t) return out; try { const tik = parseTik(expandTik(t, text)), skc = tik.anim ? this.game.read(tik.anim, prefer) : null; for (const f of tik.parts) { const b = this.game.read(f.replace(/\.skb$/i, '.skd'), prefer); if (b) readSkd(b, skc, tik, (n, x) => { if (/^tag_/.test(n) && !out.some(o => o.name === n)) out.push({ name: n, p: x.p }); }); } } catch { /* then without */ } return out; }
  shader(name: string, prefer = '') { const k = clean(name); for (const p of [this.game.layer(prefer)?.name, inScope(prefer)[0]]) { const own = p && this.byPak.get(p)?.get(k); if (own) return { sh: own, pak: p }; } return this.all.get(k); }
  image(name: string, prefer = '') { const k = clean(name); for (const e of EXT) { const f = this.game.find(k + e, prefer); if (f) return f; } return undefined; }
  /** After a file has changed. */
  resized() { this.sizes.clear(); }
  size(name: string, prefer = ''): [number, number] {
    const f = this.image(name, prefer); if (!f) return [64, 64]; const key = f.pak.name + '/' + f.name; let s = this.sizes.get(key); if (s) return s; const b = readEntry(f); s = [64, 64];
    if (/\.tga$/i.test(f.name)) s = [b.readUInt16LE(12), b.readUInt16LE(14)];
    else for (let o = 2; o + 9 < b.length && b[o] === 0xff;) { if (b[o + 1] >= 0xc0 && b[o + 1] <= 0xc3) { s = [b.readUInt16BE(o + 7), b.readUInt16BE(o + 5)]; break; } o += 2 + b.readUInt16BE(o + 2); }
    this.sizes.set(key, s); return s;
  }
  /** `texture` is the name as a .map has it, without textures/. Models pass their full shader name. */
  tex(name: string, prefer = '', full = false): TexInfo {
    const k = full ? name : 'textures/' + name, s = this.shader(k, prefer), sh = s?.sh, [pak, key] = inScope(prefer), pf = scope(pak || (s && !this.game.paks.find(p => p.name === s.pak)?.stock && !this.game.layers.has(inScope(s.pak)[1]) ? s.pak : ''), key), show = [sh?.img, sh?.edit, k].find(n => n && this.image(n, pf)), ruler = [sh?.edit, k, sh?.img].find(n => n && this.image(n, pf)), f = show ? this.image(show, pf) : undefined, [w, h] = ruler ? this.size(ruler, pf) : [64, 64];
    return { path: f ? f.name : null, w, h, mask: !!sh?.mask, blend: sh?.blend || '', trans: sh?.trans ?? 1, two: !!sh?.two, parms: sh?.parms || [], pak: f?.pak.name || '', ...(sh?.sun ? { sun: sh.sun } : {}), ...(sh?.glow ? { glow: sh.glow } : {}), ...(sh?.turn ? { turn: sh.turn } : {}), ...(sh?.none ? { none: true } : {}), ...(sh?.tint ? { tint: sh.tint } : {}) };
  }
  /** The game's own list of what mappers call a weapon. */
  private guns: Map<string, string> | null = null;
  private gun(name: string, prefer: string): { tik: string; group: string } | null {
    if (!this.guns) { this.guns = new Map(); const s = (this.game.read('global/weapon.scr')?.toString('latin1') || '').replace(/\/\/[^\n]*/g, ''); for (const m of s.matchAll(/case\s+"([^"]+)"\s*:\s*local\.name\s*=\s*(\S+\.tik)/gi)) this.guns.set(m[1].toLowerCase(), m[2]); }
    const tik = this.guns.get(name.toLowerCase()), t = tik && this.game.read(tik, prefer)?.toString('latin1'); return t ? { tik: tik!, group: /^\s*weapongroup\s+"?(\w+)/im.exec(t)?.[1] || 'rifle' } : null;
  }
  /** `name` may say more than the file: see withLooks. */
  model(name: string, prefer = ''): ModelMesh | null {
    if (!this.game.layer(prefer)) prefer = inScope(prefer)[0];
    const [file, looks] = looksOf(name), k = ('models/' + file.replace(/^models\//i, '')).replace(/\/+/g, '/'), key = prefer + k.toLowerCase() + JSON.stringify(looks); if (this.models.has(key)) return this.models.get(key)!; let r: ModelMesh | null = null;
    try {
      const text = (n: string) => this.game.read(n, prefer)?.toString('latin1') ?? null, t = text(k);
      if (t) {
        const full = expandTik(t, text); let tik = parseTik(full, looks), hand: Bone | null = null; const gun = this.gun(tik.weapon || '', prefer), l: ModelMesh[] = [];
        // someone who just stands there holds the weapon the way its kind is held
        if (gun && !looks.anim) { const held = parseTik(full, { ...looks, anim: gun.group + '_stand_bored_a01' }); if (held.anim) tik = held; }
        const skc = tik.anim ? this.game.read(tik.anim, prefer) : null;
        for (const f of tik.parts) { const skd = this.game.read(f.replace(/\.skb$/i, '.skd'), prefer); if (skd) l.push(readSkd(skd, skc, tik, (n, b) => { if (n === 'tag_weapon_right') hand ||= b; })); }
        const m = hand && gun ? this.model(gun.tik, prefer) : null; if (m) l.push(hang(m, hand!, tik.scale)); if (l.length) r = joinModels(l); if (r && DRIVES.test(full)) r = { ...r, drives: true };
      }
    } catch (e) { console.warn(`${k}: ${(e as Error).message}`); }
    this.models.set(key, r); return r;
  }
  /** All textures a mapper can use, and whether they came with the game. */
  names(): [string, number][] { const s = new Map<string, number>(); for (const [n, x] of this.all) if (n.startsWith('textures/')) s.set(n.slice(9), this.game.paks.find(p => p.name === x.pak)?.stock ? 1 : 0); for (const p of this.game.paks) for (const f of p.files.keys()) if (/^textures\/.+\.(tga|jpg)$/.test(f)) { const n = f.slice(9).replace(/\.\w+$/, ''); s.set(n, Math.max(s.get(n) || 0, p.stock ? 1 : 0)); } return [...s].filter(([n]) => { const k = 'textures/' + n, sh = this.all.get(k)?.sh; return [k, sh?.edit, sh?.img].some(x => x && this.image(x)); }).sort((a, b) => a[0] < b[0] ? -1 : 1); }
  props(name: string, prefer = ''): { faces: Face[] }[] | null { const b = this.game.read(('models/' + name.replace(/^models\//i, '')).replace(/\/+/g, '/').replace(/\.tik$/i, '.map'), prefer); if (!b) return null; try { return parseMap(b.toString('latin1')).objs.filter(o => o.t === 'brush') as Brush[]; } catch { return null; } }
  private known = new Map<string, EntClass[]>();
  /** Entity classes. With a scope also those of the map's own objects, which come first. */
  classes(prefer = ''): EntClass[] {
    const l = prefer ? this.game.layer(prefer) : undefined, had = this.known.get(l?.name || ''); if (had) return had; const out = new Map<string, EntClass>(), scan = (s: string, model?: string) => { for (const m of s.matchAll(/\/\*QUAKED\s+(\S+)\s*\(([^)]*)\)\s*(\?|\(([^)]*)\)\s*\(([^)]*)\))?([^\n]*)\n?([\s\S]*?)\*\//g)) { const v = (t?: string) => t?.trim().split(/\s+/).map(Number); if (!out.has(m[1])) out.set(m[1], { name: m[1], color: (v(m[2]) as [number, number, number]) || [1, 0, 1], min: v(m[4]), max: v(m[5]), flags: m[6].trim().split(/\s+/).filter(Boolean), doc: m[7].replace(/\*{5,}.*/, '').trim(), model }); } };
    for (const p of [...(l ? [l] : []), ...[...this.game.paks].reverse()]) if (p === l || p.stock || p.name === 'entdefs.pk3' || p.name === 'mohedit_models') for (const [k, e] of p.files) { if (p.name === 'entdefs.pk3' && k.endsWith('.cpp')) scan(readEntry(e).toString('latin1')); else if (/^models\/.*\.tik$/.test(k)) scan(readEntry(e).toString('latin1'), e.name.replace(/^models\//i, '')); }
    for (const c of ENTITIES) if (!out.has(c.name)) out.set(c.name, c);
    for (const c of out.values()) if (c.model && this.game.find('models/' + c.model, prefer)?.pak.name.startsWith('mohedit_models')) c.own = true;
    const all = [...out.values()].sort((a, b) => a.name < b.name ? -1 : 1); this.known.set(l?.name || '', all); return all;
  }
}
