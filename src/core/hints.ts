/** What to look at before a map is given to others: mistakes, things that look wrong, and what makes it slow. The words are for people; the finding is in check.ts and views.ts. */
import { get, type Entity, type Obj, type Patch } from './map.ts';
import { isCurve, smoothOf, withSmooth } from './curves.ts';
import { geo, modelOf, texturesOf, type Space } from './space.ts';
import { curveTriangles, type Spot, type Views } from './views.ts';
import { troubles, type Kind } from './check.ts';
import { add, len, mul, sub, type V3 } from './vec.ts';

export type Level = 'must' | 'wrong' | 'slow';
/** Somewhere to go: things to select, or a spot to look from. `text` says what is special about this one. */
export interface Place { ids: number[]; from?: V3; yaw?: number; text?: string }
export interface Hint { /** The same for the same matter, so that it can be ignored. */ key: string; level: Level; title: string; why: string; places: Place[]; /** Name of the fix, see `fixes`. */ fix?: Fix }
export type Fix = 'coarser' | 'undouble';
export const LEVELS: [Level, string][] = [['must', 'Must fix'], ['wrong', 'Looks or plays wrong'], ['slow', 'Makes it faster']];

const TOLD: Partial<Record<Kind, [Level, string, string]>> = {
  nostart: ['must', 'No player starts', 'Nobody can enter the map. Place info_player_deathmatch, or info_player_start for a single player map.'],
  stuck: ['must', 'Player start is stuck', 'A player needs 32 x 32 x 96 units of free space, otherwise they cannot move.'],
  high: ['wrong', 'Player start is high above the floor', 'Players fall when they enter the game.'],
  crowded: ['wrong', 'Player starts in the same place', 'Two players who enter there at the same time get stuck in each other.'],
  dark: ['wrong', 'No light at all', 'There are no lamps and no sun, so the map will be black.'],
  darklamp: ['wrong', 'Light inside a wall', 'It gives no light from there.'],
  doubled: ['wrong', 'Parts lie exactly on others', 'Both are drawn in the same place, so they flicker in the game.'],
  inwall: ['wrong', 'Thing is stuck in a wall', 'A good part of it is hidden inside something solid.'],
  same: ['wrong', 'Things in the same place', 'One of them was probably placed twice.'],
  tilted: ['wrong', 'Vehicle stands upright in the game', 'The game takes the tilt away from vehicles that can drive.'],
  floats: ['wrong', 'Thing floats', 'It touches neither floor, wall nor ceiling.'],
  hangs: ['wrong', 'Block hangs in the air', 'It touches nothing.'],
  corner: ['wrong', 'Building hangs above the ground', 'There is a gap below one of its corners.'],
};
/** One hint for each kind of mistake, with every place it was found. What lies outside is left out: the compile tells for sure whether the map leaks. */
export function mapHints(space: Space): Hint[] {
  const by = new Map<Kind, Hint>(); for (const t of troubles(space, undefined, 2000, false)) {
    const k = TOLD[t.kind]; if (!k) continue; let h = by.get(t.kind); if (!h) by.set(t.kind, h = { key: t.kind, level: k[0], title: k[1], why: k[2], places: [], ...(t.kind === 'doubled' ? { fix: 'undouble' as const } : {}) });
    if (t.ids) h.places.push(...t.ids.map(id => ({ ids: [id] }))); else h.places.push({ ids: t.id ? [t.id] : [], ...(t.id ? { text: t.what } : {}) });
  }
  return [...by.values(), ...costHints(space)];
}
/** What can be told without looking for mistakes: objects the game cannot take, and curves that cost too much. */
export const costHints = (space: Space): Hint[] => [...modelHints(space), ...curveHints(space.doc.objs.values())];
/** The game stops with an error on models with more parts than this. */
const PARTS = 24;
function modelHints(space: Space): Hint[] {
  const heavy: Place[] = []; for (const o of space.doc.objs.values()) { if (o.t !== 'ent') continue; const m = modelOf(o), x = m && space.kit.model(m); if (x && x.surfaces.length > PARTS) heavy.push({ ids: [o.id], text: `${get(o, 'classname')} has ${x.surfaces.length} parts.` }); }
  return heavy.length ? [{ key: 'parts', level: 'must', title: `Object with more than ${PARTS} parts`, why: 'The game can crash on it. Every texture counts as a part, and so does every 1,000 corners.', places: heavy }] : [];
}

/* ---- curves ---- */
/** The game's own value, and what still looks the same on large ground. At 20, gaps show between neighbouring pieces; and the game multiplies this with the player's setting, so low settings make it coarser still. */
const FINE = 4, COARSE = 10, WIDE = 768;
const trianglesOf = (o: Patch, tol: number) => curveTriangles(o.w, o.h, (i, j) => o.pts[i * o.h + j].p, tol);
/** Large curves that would be a good deal lighter with a coarser smoothness. */
const wasteful = (o: Obj): o is Patch => { if (!isCurve(o)) return false; const v = smoothOf(o) ?? FINE; if (v >= COARSE) return false; const b = geo(o).box; return Math.max(...sub(b.max, b.min)) >= WIDE && trianglesOf(o, v) - trianglesOf(o, COARSE) >= 64; };
function curveHints(objs: Iterable<Obj>): Hint[] {
  let now = 0, then = 0; const l = [...objs].filter(wasteful); for (const o of l) { now += trianglesOf(o, smoothOf(o) ?? FINE); then += trianglesOf(o, COARSE); } if (now - then < 2000) return [];
  return [{ key: 'curves', level: 'slow', title: 'Large curves are finer than needed', why: `About ${big(now)} triangles, ${big(then)} with a smoothness of ${COARSE}. It looks nearly the same, but have a look afterwards.`, places: l.map(o => ({ ids: [o.id] })), fix: 'coarser' }];
}
const big = (n: number) => { const p = n >= 10000 ? 1000 : 100; return (Math.round(n / p) * p).toLocaleString('en-US'); };

/* ---- known only after a compile ---- */
/** With models and terrain, EA's own multiplayer maps reach about 90,000. */
const MANY = 100000, EA = 90000;
export function viewHints(v: Views | null): Hint[] {
  if (!v) return []; const out: Hint[] = [], l = v.spots.filter(s => s.triangles > MANY), says = (s: Spot) => { const parts = ([['walls and blocks', s.flat], ['curves', s.curves], ['terrain', s.terrain], ['objects', s.things]] as [string, number][]).sort((a, b) => b[1] - a[1]).filter(p => p[1] > s.triangles * 0.1); return `Up to ${big(s.triangles)} triangles from here: ${parts.map(p => `${p[0]} ${big(p[1])}`).join(', ')}.`; };
  if (l.length) out.push({ key: 'heavy', level: 'slow', title: 'Too much to draw from one place', why: `The heaviest multiplayer maps of the game have about ${big(EA)} triangles at such a place.`, places: l.map(s => ({ ids: [], from: s.at, yaw: s.yaw, text: says(s) })) });
  if (!v.farplane && v.open > 0.6 && v.spots[0].triangles > EA / 2) out.push({ key: 'open', level: 'slow', title: 'Nearly everything is visible from everywhere', why: `From an average place ${Math.round(v.open * 100)}% of the map is drawn, even behind houses. Set a view distance in the map settings, or let solid walls and hills block the view. Detail blocks, curves and objects hide nothing.`, places: [{ ids: [] }] }); return out;
}
/** The line a leak follows is in `ids` as far as something is there to select. */
export const leakHint = (h: { text: string; at: V3; into: V3; ids: number[] } | null): Hint => ({ key: 'leak', level: 'must', title: 'The map leaks', why: h?.text || 'Something inside can see the void. Then nothing hides anything, and the light is wrong.', places: [{ ids: h?.ids || [] }] });
export const missingHint = (files: string[]): Hint[] => files.length ? [{ key: 'missing', level: 'must', title: 'Missing textures or models', why: 'They are neither in the game nor in the map, so nobody will see them.', places: files.map(f => ({ ids: [], text: f })) }] : [];
export const nameHint = (name: string, taken: boolean): Hint[] => taken ? [{ key: 'name', level: 'wrong', title: 'Named like a map of the game', why: `With the name ${name} it would replace that map for everyone who installs it. Save it under another name.`, places: [{ ids: [] }] }] : [];

/* ---- fixing and ignoring ---- */
/** The changed objects of a fix that is made by changing them. */
export const coarser = (l: Iterable<Obj>): Patch[] => [...l].filter(wasteful).map(o => withSmooth(o, COARSE));
/** What an ignored place is remembered by. Something new in the same matter shows again. */
export const signOf = (h: Hint, p: Place) => p.ids.length ? `${h.key}:${[...p.ids].sort((a, b) => a - b).join('+')}` : h.key === 'missing' ? `missing:${p.text}` : p.from ? `${h.key}:${p.from.map(x => Math.round(x / 256)).join()}` : h.key;
/** Hints without the ignored places, by severity, and how many places were left out. A leak cannot be ignored: it is one thing or another each time. */
export function shown(l: Hint[], ignored: ReadonlySet<string>): { hints: Hint[]; hidden: number } { let hidden = 0; const hints = l.map(h => { const places = h.key === 'leak' ? h.places : h.places.filter(p => !ignored.has(signOf(h, p))); hidden += h.places.length - places.length; return { ...h, places }; }).filter(h => h.places.length), at = (h: Hint) => LEVELS.findIndex(x => x[0] === h.level); return { hints: hints.sort((a, b) => at(a) - at(b)), hidden }; }
/** The middle of what a place is about. */
export const middle = (b: { min: V3; max: V3 }): V3 => mul(add(b.min, b.max), 0.5);
