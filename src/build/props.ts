/** What a surface is made of and what it stops: the numbers the game reads, worked out from shader and face settings. */
export const SURF = { nodamage: 0x1, slick: 0x2, sky: 0x4, ladder: 0x8, noimpact: 0x10, nomarks: 0x20, castshadow: 0x40, nodraw: 0x80, nolightmap: 0x100, alphashadow: 0x200, nosteps: 0x400, nonsolid: 0x800, twosided: 0x10000000, hint: 0x40000000, patch: 0x80000000 | 0 } as const;
const STUFF: Record<string, number> = { paper: 0x2000, wood: 0x4000, metal: 0x8000, stone: 0x10000, rock: 0x10000, dirt: 0x20000, grill: 0x40000, grass: 0x80000, mud: 0x100000, puddle: 0x200000, glass: 0x400000, gravel: 0x800000, sand: 0x1000000, foliage: 0x2000000, snow: 0x4000000, carpet: 0x8000000 };
const ANY = Object.values(STUFF).reduce((a, b) => a | b, 0);
export const CONT = { solid: 0x1, lava: 0x8, slime: 0x10, water: 0x20, fog: 0x40, fence: 0x2000, areaportal: 0x8000, playerclip: 0x10000, monsterclip: 0x20000, weaponclip: 0x40000, vehicleclip: 0x80000, shootonly: 0x100000, origin: 0x1000000, detail: 0x8000000, structural: 0x10000000, trans: 0x20000000, trigger: 0x40000000, nodrop: 0x80000000 | 0 } as const;
export interface Props { flags: number; contents: number }
/** `parms` come from the shader, `ext` holds what a single face adds or takes away. */
export function propsOf(parms: string[], ext: string, twosided = false): Props {
  const on = new Set(['solid', ...parms]), more = [...ext.matchAll(/([+-])surfaceparm\s+(\w+)/gi)]; const SOFT = ['nonsolid', 'fence', 'water', 'slime', 'lava', 'fog', 'playerclip', 'monsterclip', 'weaponclip', 'vehicleclip'], soften = () => { if (SOFT.some(k => on.has(k))) on.delete('solid'); }; soften();
  /* Whatever stops only some things is not solid for all, even if a face alone asks for it. */ for (const [, s, k] of more) { if (s === '+') { on.add(k.toLowerCase()); soften(); } else on.delete(k.toLowerCase()); }
  let flags = twosided ? SURF.twosided : 0, contents = 0; for (const k of on) { if (STUFF[k]) flags &= ~ANY; /* made of one thing: the last one named */ flags |= (SURF as Record<string, number>)[k] || STUFF[k] || 0; contents |= (CONT as Record<string, number>)[k] || 0; }
  if (!(flags & ANY)) flags |= STUFF.stone; return { flags, contents };
}
/** The surface number EA's editor writes into a map for a texture: 0 if its shader names no material. */
export const writtenFlags = (parms: string[]) => { const f = propsOf(parms, '').flags; return parms.some(k => STUFF[k]) ? f : f & ~ANY; };
