/** Sounds and animations a mapper can choose from, read out of the game's lists. */
import { expandTik } from './model.ts';
/** `maps` names the beginnings of the maps the game loads it for; none means all. `say` is what is spoken. */
export interface Sound { name: string; file: string; maps?: string[]; say?: string; /** Plays this sound file itself instead of a name for it. */ raw?: true; /** A name for several, of which the game takes one by chance. */ any?: number }
/** Keys that name a sound. sound_awareness is a number, soundtrack a list of music. */
export const takesSound = (k: string) => /^\$?(noise|pushsound|sound|sound_(?!awareness)\w+)$/i.test(k);
export const takesAnim = (k: string) => /^\$?(testanim|anim)$/i.test(k);
/** ubersound.scr and uberdialog.scr: `aliascache name file soundparms ... maps "m dm"`. */
export function soundNames(s: string): Sound[] {
  const out: Sound[] = []; for (const l of s.split(/\r?\n/)) { const m = /^\s*alias(?:cache)?\s+(\S+)\s+(\S+\.(?:wav|mp3))(.*)$/i.exec(l); if (!m) continue; const maps = /\bmaps\s+"([^"]*)"/i.exec(m[3])?.[1].trim().split(/\s+/).filter(Boolean), say = /\bsubtitle\s+"([^"]*)"/i.exec(m[3])?.[1].trim(); out.push({ name: m[1], file: m[2].replace(/\\/g, '/'), ...(maps?.length ? { maps } : {}), ...(say ? { say } : {}) }); } return out;
}
/** door_open1, door_open2 and so on are asked for as door_open: the game picks one each time. */
export function families(l: Sound[]): Sound[] { const has = new Set(l.map(s => s.name.toLowerCase())), by = new Map<string, Sound>(); for (const s of l) { const b = s.name.replace(/\d+$/, ''), k = b.toLowerCase(); if (b === s.name || b.length < 3 || has.has(k)) continue; const f = by.get(k); if (f) f.any!++; else by.set(k, { ...s, name: b, any: 1 }); } return [...by.values()].filter(s => s.any! > 1); }
/** Every word must be in the name, the file or what is spoken. Names that begin with the first word come first. */
export function findSounds(l: Sound[], q: string): Sound[] { const w = q.toLowerCase().split(/[\s,]+/).filter(Boolean); if (!w.length) return l; const hit = l.filter(s => { const t = `${s.name} ${s.file} ${s.say || ''}`.toLowerCase(); return w.every(x => t.includes(x)); }), top = (s: Sound) => s.name.toLowerCase().startsWith(w[0]) ? 0 : 1; return hit.sort((a, b) => top(a) - top(b)); }
/** The names of all animations a definition has, in its order. */
export function animNames(src: string, read: (name: string) => string | null): string[] {
  const s = expandTik(src, read), out = new Set<string>(); let depth = 0, from = -1; for (const l of s.split('\n')) for (const part of l.split(/([{}])/)) { if (part === '{') { depth++; continue; } if (part === '}') { depth--; if (depth <= from) from = -1; continue; } const w = part.trim().split(/\s+/).map(x => x.replace(/"/g, '')); if (/^animations$/i.test(w[0])) from = depth; else if (from >= 0 && /\.skc$/i.test(w[1] || '')) out.add(w[0]); } return [...out];
}
