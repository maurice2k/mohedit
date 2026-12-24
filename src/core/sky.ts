/** What lies behind and between everything: the sky a shader names, and the fog set in a map or its script. */
export interface SkyLayer { img: string; add: boolean; scale: [number, number] }
export interface SkyDef { box: string; layers: SkyLayer[] }
/** Fog hides `depth / d` of a surface and all beyond `d`. It never touches the sky. Colours are 0 to 1. */
export interface Fog { d: number; c: [number, number, number]; from: string }
export function skyOf(text: string): SkyDef | null {
  const s = text.replace(/\/\/[^\n]*/g, ''), box = /^\s*skyparms\s+(\S+)/im.exec(s)?.[1]; if (!box || box === '-') return null; const layers: SkyLayer[] = [];
  for (const m of s.slice(s.indexOf('{') + 1).matchAll(/\{([^{}]*)\}/g)) { const img = /^\s*(?:clamp)?map\s+([^\s$*]\S*)/im.exec(m[1])?.[1], b = /^\s*blendfunc\s+(\S+)(?:\s+(\S+))?/im.exec(m[1]), sc = /^\s*tcmod\s+scale\s+(\S+)\s+(\S+)/im.exec(m[1]); if (img) layers.push({ img, add: !!b && (/^add$/i.test(b[1]) || /^gl_one$/i.test(b[2] || '')), scale: sc ? [Number(sc[1]) || 1, Number(sc[2]) || 1] : [1, 1] }); }
  return { box, layers };
}
export const colorOf = (s: string | undefined): [number, number, number] | null => { const n = (s || '').replace(/[()"]/g, ' ').trim().split(/\s+/).map(Number); return n.length >= 3 && n.slice(0, 3).every(Number.isFinite) ? n.slice(0, 3).map(v => Math.max(0, Math.min(1, v))) as [number, number, number] : null; };
/** The first fog a map's script asks for. Scripts may change it later in the game. */
export function scriptFog(text: string, from: string): Fog | null {
  const s = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')./* what only a game setting turns on */replace(/\bif\s*\(\s*getcvar[^\n]*\s*\{[^{}]*\}/gi, ''), vars = new Map<string, string>(); for (const m of s.matchAll(/^\s*(level\.\w+)\s*=\s*([^\n]+)/gim)) if (!vars.has(m[1].toLowerCase())) vars.set(m[1].toLowerCase(), m[2].trim());
  const val = (v: string) => vars.get(v.trim().toLowerCase()) ?? v.trim(), all = (k: string) => [...s.matchAll(new RegExp(`\\$world\\s+${k}[ \\t]+([^\\n]+)`, 'gi'))].map(m => val(m[1])), d = all('farplane').map(parseFloat).find(v => v > 0), c = all('farplane_color').map(colorOf).find(Boolean);
  return d ? { d, c: c || [0, 0, 0], from } : null;
}
