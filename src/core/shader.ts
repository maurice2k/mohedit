/** MOHAA shader scripts, reduced to what an editor has to know. */
export interface Shader { name: string; img: string; edit?: string; mask: boolean; blend: '' | 'add' | 'blend' | 'filter'; trans: number; two: boolean; parms: string[]; sky?: string; /** Always faces the viewer: a halo also steps out of its lamp, a sprite stays put. */ turn?: 'halo' | 'sprite'; /** Every layer says "draw nothing". */ none?: boolean; /** `rgbGen constant` of the picture shown: glass that is only a faint shine. */ tint?: number[]; /** Red, green, blue, strength, compass direction, height: `q3map_sun`, used by q3map2 only. */ sun?: number[]; /** Strength and fineness: `q3map_skylight`, likewise. */ glow?: number[]; text?: string }
interface Layer { img: string; env: boolean; mask: boolean; blend: Shader['blend']; done: boolean; none?: boolean; tint?: number[] }
export function parseShaders(s: string, keepText = false): Shader[] {
  const out: Shader[] = [], re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"[^"\n]*"|[{}]|[^\s{}"]+|\n/g; let d = 0, name = '', sh: Shader | null = null, line: string[] = [], m: RegExpExecArray | null, from = 0, layers: Layer[] = [];
  const flush = () => {
    if (line.length && sh) {
      const [k, a, b] = [line[0].toLowerCase(), line[1], line[2]];
      if (d === 1) { if (k === 'qer_editorimage' && a) sh.edit = clean(a); else if (k === 'surfaceparm' && a) sh.parms.push(a.toLowerCase()); else if (k === 'qer_trans') sh.trans = Number(a) || 1; else if (k === 'cull' && /none|twosided|disable/i.test(a || '')) sh.two = true; else if (k === 'skyparms' && a) sh.sky = a; else if (k === 'deformvertexes' && /^(lightglow|autosprite)$/i.test(a || '')) sh.turn = a.toLowerCase() === 'lightglow' ? 'halo' : 'sprite'; else if (/^(q3map_)?sun(ext)?$/.test(k) && !sh.sun) { const v = line.slice(1, 7).map(Number); if (v.length === 6 && v.every(Number.isFinite)) sh.sun = v; } else if (k === 'q3map_skylight' && !sh.glow) { const v = line.slice(1, 3).map(Number); if (v[0] > 0) sh.glow = v; } }
      else if (d === 2) {
        const img = (k === 'map' || k === 'clampmap' || k === 'clampmapx' || k === 'clampmapy') ? a : k === 'animmap' || k === 'animmaponce' ? b : undefined;
        const l = layers[layers.length - 1]; if (img) { if (!l.img) l.img = img; } else if (k === 'nextbundle') l.done = true;
        else if (k === 'rgbgen') { const v = line.slice(2).filter(x => !/^[()]$/.test(x)).map(x => Number(x.replace(/[()]/g, ''))); l.tint = /^const(ant)?$/i.test(a || '') && v.length === 3 && v.every(x => x >= 0 && x <= 1) ? v : undefined; }
        else if (k === 'alphafunc') l.mask = true; else if (k === 'tcgen' && /^environment/i.test(a || '') && !l.done) l.env = true;
        else if (k === 'blendfunc' && /^gl_zero gl_one$/i.test(`${a} ${b}`)) l.none = true; else if (k === 'blendfunc') { const f = `${a} ${b || ''}`.toLowerCase(); l.blend = /^add|one gl_one\b|^gl_one gl_one /.test(f + ' ') ? 'add' : /^blend|src_alpha /.test(f) ? 'blend' : /filter|dst_color/.test(f) ? 'filter' : ''; }
      }
    }
    line = [];
  };
  /** The picture to show is the first real one. Reflections (tcGen environment) and light maps only count when there is nothing else, and whatever lies on an opaque layer is opaque. */
  const settle = (sh: Shader) => { if (layers.some(l => l.none)) { if (layers.every(l => l.none)) sh.none = true; else layers = layers.filter(l => !l.none); } const pic = (l: Layer) => !!l.img && l.img[0] !== '$' && l.img[0] !== '*', i = Math.max(layers.findIndex(l => pic(l) && !l.env), -1), n = i >= 0 ? i : layers.findIndex(pic); if (n < 0) return; const l = layers[n], solid = layers.slice(0, n).some(x => x.img && ((!x.blend && !x.mask) || /^\$white/i.test(x.img))); sh.img = clean(l.img); sh.mask = l.mask && !solid; sh.blend = solid ? '' : l.blend; if (l.tint && sh.blend === 'add') sh.tint = l.tint; };
  while ((m = re.exec(s))) {
    const t = m[0]; if (t === '\n') { if (d) flush(); continue; } if (t[0] === '/' && (t[1] === '/' || t[1] === '*')) continue;
    if (t === '{') { flush(); d++; if (d === 1) { sh = { name: clean(name), img: '', mask: false, blend: '', trans: 1, two: false, parms: [] }; layers = []; } else if (d === 2) layers.push({ img: '', env: false, mask: false, blend: '', done: false }); continue; }
    if (t === '}') { flush(); d = Math.max(0, d - 1); if (!d && sh) { settle(sh); if (keepText) sh.text = s.slice(from, m.index + 1); if (sh.name) out.push(sh); sh = null; name = ''; } continue; }
    if (d) line.push(t.replace(/^"|"$/g, '')); else { name = t; from = m.index; }
  }
  return out;
}
export const clean = (s: string) => s.replace(/^"|"$/g, '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\.(tga|jpg|jpeg|dds)$/i, '').toLowerCase();
