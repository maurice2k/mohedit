/** What tabs and the server say to each other over /live. One JSON object per message, `t` names it. Rules in docs/LIVE.md. */
import { pack, unpack, type Packed, type Start, type StepInfo, type Version } from './history.ts';
import type { Obj } from './map.ts';
import type { Presence } from './rooms.ts';
/** New contents by number. What was there before is known on both sides. */
export interface Now { set: Packed; del: number[] }
export type After = [number, Obj | undefined];
export const toWire = (l: Iterable<After>): Now => { const set: [number, undefined, Obj][] = [], del: number[] = []; for (const [id, o] of l) if (o) set.push([id, undefined, o]); else del.push(id); return { set: pack(set), del }; };
export const fromWire = (n: Now): After[] => [...n.del.map((i): After => [i, undefined]), ...unpack(n.set).map(([id, , b]): After => [id, b])];
/** Labels of what Undo and Redo would do for this tab, or ''. */
export interface Can { undo: string; redo: string }
export type ToServer =
  | { t: 'join'; q: number; key: string; /** Go to the saved state, if nobody is there. */ saved?: boolean; /** Only look. */ view?: boolean; /** Who this tab was before the line broke, and its numbers. */ me?: string; ids?: [number, number] }
  | { t: 'create'; q: number; name: string; text: string; pak: string; src: string; start: Start; me?: string }
  | { t: 'step'; n: number; /** The last change this tab had when it sent it. */ seen: number; label: string; now: Now; /** The step to make longer. */ into?: number }
  | { t: 'undo'; n: number; sid?: number } | { t: 'redo'; n: number } | { t: 'jump'; n: number; to: number }
  /** After a refused step the server ignores everything until this, because later steps may build on the refused one. */
  | { t: 'again' }
  | { t: 'here'; doing: string; held: number[] }
  | { t: 'save'; q: number; name: string; over: boolean };
export interface About { key: string; name: string; /** New whenever a room opens. */ life: string; seq: number; head: number; /** The step at which nothing is unsaved, or -1. */ clean: number; versions: Version[]; steps: StepInfo[] }
export interface Joined extends About { t: 'room'; q: number; me: string; ids: [number, number]; pak: string; src: string; tail: string; eol: string; people: Presence[]; can: Can; later: number; note: string; /** Left out if the tab just sent this very map. */ state?: Packed }
/** A change by anyone. One's own steps come back as 'ok', without their contents. */
export interface Changed { t: 'change'; seq: number; kind: 'step' | 'head' | 'amend'; who: Presence['who']; sid: number; parent: number; label: string; time: number; took?: number; gave?: number; now: Now; can: Can; /** The request of this tab that caused it. */ n?: number }
export interface Okay { t: 'ok'; n: number; seq: number; sid: number; parent: number; kind: 'step' | 'amend' | 'none'; time: number; can: Can }
export type ToTab = Joined | Changed | Okay
  | { t: 'no'; n: number; why: string; /** It was a step, so the server waits for 'again'. */ step: boolean }
  | { t: 'nohold'; why: string } | { t: 'people'; people: Presence[] } | { t: 'about'; about: About; can: Can } | { t: 'ids'; ids: [number, number] }
  | { t: 'done'; q: number; key: string; name: string } | { t: 'fail'; q: number; why: string; /** The map itself is not there. */ gone?: boolean } | { t: 'hi' }
  /** The user's own objects have changed, also when this tab did it: ask for objects, classes and models again. */
  | { t: 'objects'; n: number };
