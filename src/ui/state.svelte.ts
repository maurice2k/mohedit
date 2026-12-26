/** What the panels show. The map itself lives in Doc and is not reactive; `rev` says it changed. */
import type { Fog } from '../core/sky.ts';
import type { Own } from '../core/objects.ts';
import type { Shape } from '../core/shapes.ts';
import type { CurveShape } from '../core/curves.ts';
import { isMac, keyNames, shortcut } from '../core/keynames.ts';
export type Tool = 'select' | 'push' | 'turn' | 'corners' | 'build' | 'inner' | 'door' | 'window' | 'stairs' | 'block' | 'cut' | 'trim' | 'paint' | 'entity' | 'curve' | 'terrain' | 'mason';
export type ViewKind = '3d' | 'top' | 'front' | 'side';
export const ui = $state({ rev: 0,
  /** What the Curves tool draws next. `run`: '' is how the shape usually runs, 'along' lies, 'under' lies open above, 'up' stands. */
  curve: { shape: '' as CurveShape | '', round: 2 as 1 | 2, run: '' as '' | 'along' | 'under' | 'up', turn: 0, inside: false, caps: false, fill: true, cols: 3, rows: 3, stand: false, thick: 8 },
  tool: 'select' as Tool, view: '3d' as ViewKind, hint: '', error: '', grid: 16, /** Degrees for the turn buttons. */ angle: 90, tex: 'general_structure/brickwall_set3', shape: 'box' as Shape, sides: 12, rise: 0, chapter: 'All kinds', scope: 'face' as 'face' | 'object' | 'group', repeat: [1, 1] as [number, number], frame: true, leaf: { on: true, tex: 'central_europe/frenchdoor_wood1', double: false, right: false }, frameTex: 'mohcommon/woodpost_1drk', hole: { door: { w: 56, h: 104, sill: 0 }, window: { w: 64, h: 64, sill: 40 } }, cls: 'light', name: '', pak: '', dirty: false, helpers: false, brushes: false, models: true, cut: null as number | null, busy: '', lit: false, live: false, /** Fog in the light views, if wanted, and what the map or its script says. */ showFog: true, /** Bounced light in Live light. */ bounces: true, fog: null as Fog | null, lightLeft: 0, src: '', grab: false, /** The right button works and the left one looks around. */ swap: false, undo: '', redo: '', /** The history panel, if it is open, and why steps are not being recorded. */ history: '' as '' | 'steps' | 'openings', unrecorded: '', /** The room this map is in, see docs/LIVE.md. */ key: '', /** Who else is in it, and what they do. */ people: [] as { name: string; text: string }[], /** The camera goes where others work. */ follow: false, loading: 0,
  /** The check of the map is open. */ check: false,
  /** The find panel, if it is open. */ panel: '' as '' | 'find' | 'replace' | 'prefabs', /** Kinds switched off in this view, and in words what is hidden. */ off: [] as string[], hidden: [] as string[], /** Arrows between all linked things. */ links: false, /** A link is being drawn. */ linking: false,
  /** What is shown: the map, or the page with all objects. */ page: 'map' as 'map' | 'objects', /** Objects of the user's own that this map may use. */ own: [] as Own[], /** Models that came with the opened map. */ brought: [] as string[], /** The object chosen on that page: the model of its class, or the class if it has none. */ pick: '',
  /** The object in hand, on its way into the map. */ held: null as { cls: string; model: string; turn: number; several: boolean } | null, /** The object whose blocks are being edited. */ edit: null as { name: string; used: number; only: boolean; /** Leaving would lose changes. */ ask: boolean; changed: boolean; busy: boolean } | null, /** The dialog "Save as object" is open. */ saving: false, /** An object was changed just now. `id` brings back how it was. */ before: null as { id: string; name: string; text: string } | null });
const nav = navigator as Navigator & { userAgentData?: { platform: string } }, mac = isMac(nav.userAgentData?.platform || nav.platform);
/** Names the keys as they are on this computer. */
export const kb = (s: string) => keyNames(s, mac);
export const short = (s: string) => shortcut(s, mac);
const SWAP = 'swapMouse', swapped = () => { try { return localStorage.getItem(SWAP) === '1'; } catch { return false; } };
export const setSwap = (on: boolean) => { ui.swap = on; try { localStorage.setItem(SWAP, on ? '1' : '0'); } catch { /* no storage */ } };
export const say = (s: string) => { ui.hint = kb(s); ui.error = ''; };
export const fail = (s: string) => { ui.error = s; };
ui.swap = swapped();
