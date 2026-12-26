/** Objects of the user's own: from a .glb, from blocks, or copied from another. What the server keeps and the windows show. */
import type { V3 } from './vec.ts';
export type Origin = 'file' | 'blocks' | 'copy';
/** What players do at it: walk through, or stop at one box around it or at boxes in its shape. */
export type Stop = 'none' | 'box' | 'shape';
export const STOPS: [Stop, string][] = [['none', 'Walk through it'], ['box', 'Are stopped by a box'], ['shape', 'Are stopped by its shape']];
export interface Own {
  name: string; /** static_<name>, as the map names it. */ class: string; /** Path without models/, as in the key "model". */ model: string;
  from: Origin; /** What a copy was made from. */ of?: string; /** Only for the map it was made in. */ only: boolean; stop: Stop;
  /** Its blocks are kept with it. */ blocks: boolean; size: V3; triangles: number; surfaces: number;
  /** Texture names for blocks, picture names otherwise. */ textures: string[]; /** Invisible blocks for `stop`, about its origin. */ solid: { min: V3; max: V3 }[];
}
/** Small letters, digits and _, beginning with a letter. Empty if nothing is left. */
export const cleanName = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 31);
