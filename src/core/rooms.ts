/** What the server's open maps ("rooms") offer. server/rooms.ts builds them; browser tabs and server/mcp.ts use them. */
import type { Doc, Entry, Tx } from './doc.ts';
import type { Start, StepInfo, Version } from './history.ts';
/** Someone who changes maps: a browser tab or a Claude session. `id` is new for every connection; a tab that lost its connection comes back with the old one. */
export interface Who { id: string; kind: 'tab' | 'claude'; name: string }
/**
 * One finished change, in the order the server made it. `seq` grows by one per room; whoever misses one asks for the whole state again.
 * `kind` says what happened to the history. 'step': a new step `sid` after `parent`. 'head': no new step, the map moved from step `parent`
 * to step `sid` (undo, redo, going back). 'amend': step `sid` grew. `swaps` is always what changed in the map.
 */
export interface Change { seq: number; who: Who; kind: 'step' | 'head' | 'amend'; entry: Pick<Entry, 'sid' | 'label' | 'swaps'>; parent: number; time: number; /** The step this took back, or brought back. */ took?: number; gave?: number }
export interface Presence { who: Who; /** Short, for people: "adds a window". */ doing: string; /** Objects this one is dragging right now. Nobody else can change them. */ held: number[] }
export interface RoomInfo { key: string; name: string; /** Not saved to its .map yet. */ dirty: boolean; people: Who[]; objects: number }
/** What the user must hear about in words, for example "Someone is moving this right now." */
export class Refused extends Error {}
export interface Heard { change?: Change; people?: Presence[]; /** Its key, name, saved step or versions are different now. */ about?: true; /** Own objects this map may use are different now. */ objects?: true }
export interface Room {
  /** Changes when a working copy ('w:...') is saved as a map ('m:name'). Rooms.open still knows the old one while the room is open. */
  readonly key: string; readonly name: string;
  /** The pak whose textures and models win, or ''. */
  readonly pak: string;
  /** The same with the map's own objects: what to ask Assets and Game with. */
  readonly look: string;
  /** The compiled map it came from, as 'pak|path', or ''. */
  readonly src: string;
  /** To read. Change it only through edit(). */
  readonly doc: Doc;
  /** One step in the history. `fn` is synchronous and all or nothing: if it throws, nothing changed. Throws Refused if it touches something held by another. Null if nothing changed.
   *  Numbers for new walls (`cut.w.id`) and groups come from `t.doc.fresh()`, never from counting up. */
  edit(who: Who, label: string, fn: (t: Tx) => void): Change | null;
  /** Takes back this one's own last step, or step `sid`, even if others did something since. Throws Refused with the reason if later steps are in the way. */
  undo(who: Who, sid?: number): Change;
  redo(who: Who): Change;
  /** Goes to any step, see docs/LIVE.md. Null if the map is there already. */
  jump(who: Who, to: number): Change | null;
  /** The step the map is at. */
  readonly head: number;
  /** Every step, oldest first. `on` says whether it is part of the map as it is now; the others were undone or lie on another branch. */
  steps(): (StepInfo & { on: boolean })[];
  versions(): Version[];
  /** Names a step. An empty name removes it. */
  version(who: Who, step: number, name: string): void;
  /** Notes a finished compile. `bsp` is the SHA-256 of the file, so that an export knows which step it shows. */
  compiled(step: number, quality: string, bsp: string): void;
  /** Throws Refused if somebody else holds one of `held` already. */
  presence(p: Presence): void;
  /** Hears about changes and people. Returns how to stop listening. */
  listen(fn: (e: Heard) => void): () => void;
}
export interface Rooms {
  list(): RoomInfo[];
  /** Opens a saved map ('m:name'), a working copy ('w:...'), or a room that is open already, where its history stands. Joining twice gives the same room. */
  open(key: string, who: Who): Room;
  /** A new room from the text of a .map, with a 'w:' key and its history file at once. `name` need not be free: saving asks. */
  create(name: string, text: string, who: Who, from?: { pak?: string; src?: string; start?: Start }): Room;
  /** Writes maps/<name>.map and its history, and says the room's key from now on. Throws Refused if another map has that name and `over` is not set.
   *  A saved map under a new name becomes a new room, which `who` moves to: open the new key after that. */
  save(key: string, who: Who, name: string, over?: boolean): { key: string; name: string };
  leave(key: string, who: Who): void;
}
