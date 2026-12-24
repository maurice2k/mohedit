/** Map scripts (.scr): coloring, a look for names the map does not have, and a first one to start from. */
import { get, type Entity, type Obj } from './map.ts';
export type Kind = '' | 'note' | 'text' | 'name' | 'label' | 'word' | 'var' | 'num' | 'cmd';
export interface Piece { k: Kind; s: string }
const LABEL = /[A-Za-z_][\w@#'-]*(?=(?:[ \t]+(?:local|group)\.\w+)*[ \t]*:(?!:))/;
const PARTS: [Kind, RegExp][] = [['note', /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S]))/], ['text', /"(?:\\.|[^"\\\n])*"?/], ['name', /\$[A-Za-z_]\w*/], ['label', new RegExp('^[ \\t]*' + LABEL.source)], ['var', /\b(?:local|level|game|group|parm|self|owner)\b(?:\.\w+)*/], ['num', /\b\d+(?:\.\d+)?\b/], ['', /[A-Za-z_]\w*/]];
const RX = new RegExp(PARTS.map(p => `(${p[1].source})`).join('|'), 'gm');
const words = new Set('if else while for switch case default break continue goto end try catch NIL NULL'.split(' ')), cmds = new Set('thread waitthread exec waitexec waittill waittillframeend waitframe wait notify endon throw delaythrow spawn setcvar cache'.split(' '));
export function pieces(s: string): Piece[] {
  const out: Piece[] = []; let at = 0; const put = (k: Kind, t: string) => { if (!t) return; const l = out.at(-1); if (l && l.k === k) l.s += t; else out.push({ k, s: t }); };
  for (const m of s.matchAll(RX)) { put('', s.slice(at, m.index)); at = m.index + m[0].length; const k = PARTS[m.slice(1).findIndex(x => x !== undefined)][0]; put(k === 'label' && words.has(m[0].trim()) ? 'word' : k || (words.has(m[0]) ? 'word' : cmds.has(m[0].toLowerCase()) ? 'cmd' : ''), m[0]); }
  put('', s.slice(at)); return out;
}
const esc = (s: string) => s.replace(/[&<>]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;');
/** The text as colored HTML. All of it is escaped. */
export const paintScript = (s: string) => pieces(s).map(p => p.k ? `<i class="${p.k}">${esc(p.s)}</i>` : esc(p.s)).join('');

export interface Finding { line: number; text: string }
/** Names the engine makes itself. */
const OWN = new Set(['player', 'world', 'camera']);
/**
 * Things the script calls by a targetname that nothing in the map has, and parts the map calls that the script lacks.
 * Only a hint: a script can also give names while the game runs, and names it puts together cannot be seen here.
 */
export function lookOver(text: string, objs: Iterable<Obj>, pre = false): Finding[] {
  const ents = [...objs].filter((o): o is Entity => o.t === 'ent'), names = new Map<string, string>(), out: Finding[] = [], all = pieces(text), bare = all.map(p => p.k === 'note' ? p.s.replace(/[^\n]/g, ' ') : p.s).join('');
  for (const e of ents) for (const key of ['targetname', '$targetname']) { const n = get(e, key); if (n) names.set(n.toLowerCase(), n); }
  /* What the script names itself: x.targetname = foo, x targetname "foo", spawn ... targetname "foo", ("foo" + 1). */
  const made = new Set<string>(), begins: string[] = []; for (const m of bare.matchAll(/targetname"?[ \t]*=?[ \t]*(\(?)[ \t]*"?([A-Za-z_]\w*)"?[ \t]*(\+?)/gi)) { if (/^(local|level|self|game|group)$/i.test(m[2])) continue; const n = m[2].toLowerCase(); made.add(n); if (m[1] || m[3]) begins.push(n); }
  let line = 1; const seen = new Set<string>(); for (const p of all) {
    if (p.k === 'name') { const n = p.s.slice(1), k = n.toLowerCase(), has = names.get(k); if (!OWN.has(k) && !made.has(k) && !seen.has(k) && !begins.some(b => k.startsWith(b)) && has !== n) { seen.add(k); out.push({ line, text: has ? `The script says $${n}, the map writes that name ${has}.` : `Nothing in the map has the targetname ${n}.` }); } }
    for (const c of p.s) if (c === '\n') line++;
  }
  if (!pre && text.trim()) {
    const labels = new Set(all.filter(p => p.k === 'label').map(p => p.s.trim().toLowerCase())), asked = new Set<string>(); for (const e of ents) for (const key of ['setthread', '$setthread']) { const v = get(e, key)?.trim(), k = v?.toLowerCase(); if (!v || !k || /[\s/:]/.test(v) || asked.has(k)) continue; asked.add(k); if (!labels.has(k)) out.push({ line: 0, text: `${get(e, 'targetname') || get(e, 'classname')} in the map starts the part "${v}", which the script does not have.` }); }
  }
  return out.sort((a, b) => a.line - b.line).slice(0, 100);
}
/** A first script that works as it is. What it holds depends on whether the map is for many players. */
export function firstScript(name: string, objs: Iterable<Obj>): string {
  const cls = new Set([...objs].flatMap(o => o.t === 'ent' ? [get(o, 'classname')] : [])), many = cls.has('info_player_deathmatch') || cls.has('info_player_allied') || cls.has('info_player_axis'), n = name.replace(/[^\w -]/g, ' ').trim() || 'My map';
  const board = ['allied', 'axis'].flatMap(s => [1, 2, 3].map(i => `\tsetcvar "g_obj_${s}text${i}" "${s === 'allied' && i === 1 ? n : ''}"`));
  return [`// ${n}`, '// The game runs this script when the map starts. Lines that begin with // are notes and do nothing.', '', 'main:', '',
    ...(many ? ['\t// The scoreboard: three lines for each side.', ...board, ''] : []),
    '\t// The map is loaded, but nobody is in it yet. What it needs is loaded here.', '\tlevel waittill prespawn', '',
    ...(many ? ['\t// Models and sounds every multiplayer map needs.', '\texec global/DMprecache.scr', ''] : []), '\t// The sound of locked doors.', '\texec global/door_locked.scr::lock', '',
    '\t// The first player is in the map now.', '\tlevel waittill spawn', '',
    ...(many ? ['\t// Only for round based games: minutes for a round, and who wins when they are over (axis, allies, kills or draw).', '\tlevel.dmrespawning = 0', '\tlevel.dmroundlimit = 5', '\tlevel.clockside = kills', ''] : []),
    '\t// Take away the // to use the example below. Things in the map are called by their targetname, with a $ in front.', '\t//thread lamp_off', '', 'end', '',
    '// A part of its own. "thread lamp_off" starts it, and so does a trigger with the key setthread and the value lamp_off.', '//lamp_off:', '//\twait 10', '//\t$mylamp hide', '//end', ''].join('\n');
}
