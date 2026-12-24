/** Vehicles that can drive stand on their wheels in the game, whatever their angles say. Most have a twin that only stands there and keeps any angle. */
import { facingOf } from './facing.ts';
import { get, withKey, type Entity } from './map.ts';
import type { ModelMesh } from './model.ts';
import { apply } from './vec.ts';
export const DRIVES = /^\s*classname\s+(drivablevehicle|vehicletank)\s*$/im;
/** Would the game set this thing upright? */
export const rights = (e: Entity, m: ModelMesh | null | undefined) => !!m?.drives && apply(facingOf(e), [0, 0, 1])[2] < 0.9999;
/** The twin's class, if the game has one. */
export function twinOf(e: Entity, cls: (name: string) => { name?: string; model?: string } | undefined): { name: string; model: string } | null {
  const n = get(e, 'classname') || ''; if (!/^vehicle_/i.test(n)) return null; const name = 'static_' + n, c = cls(name); return c?.model ? { name, model: c.model } : null;
}
export const asTwin = (e: Entity, t: { name: string; model: string }) => withKey(withKey(e, 'classname', t.name), 'model', t.model);
