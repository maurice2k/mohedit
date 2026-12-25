/** Puts another model in the place of one, with invisible blocks that stop players if wanted. */
import type { Build } from './build-tools.ts'; import { detailed } from './build-tools.ts'; import type { Tx } from './doc.ts'; import { boxFaces } from './geom.ts'; import { get, withKey, type Brush, type Entity } from './map.ts'; import type { V3 } from './vec.ts';
export interface Solidity { min: V3; max: V3 }
/** Classes named static_ belong to one model each; others, like script_model, only name theirs. */
export function swapModel(b: Build, t: Tx, e: Entity, to: { class: string; model: string }, blocks: Solidity[] = []): { ids: number[]; tilted: boolean } {
  let n = withKey(e, 'model', to.model); if (/^static_/i.test(get(e, 'classname') || '')) n = withKey(n, 'classname', to.class); const at = (get(e, 'origin') || '0 0 0').trim().split(/\s+/).map(Number) as V3, a = get(e, 'angles')?.trim().split(/\s+/).map(Number), yaw = a?.length === 3 ? a[1] : Number(get(e, 'angle')) || 0, tilted = !!a && [a[0], a[2]].some(v => Math.abs(v || 0) > 0.5), k = Number(get(e, 'scale')) || 1, ids: number[] = [];
  if (blocks.length && !tilted) { const g = e.g || b.freshGroup(to.class.replace(/^static_/, '')), l: Brush[] = blocks.map(s => t.add<Brush>({ t: 'brush', ent: b.doc.world, g, faces: boxFaces(s.min.map((v, q) => at[q] + v * k) as V3, s.max.map((v, q) => at[q] + v * k) as V3, 'common/clip').map(f => detailed(f, true)) })); n = { ...n, g }; if (yaw) b.turnAll(t, l, 2, yaw, at); ids.push(...l.map(o => o.id)); }
  t.set(n); return { ids: [n.id, ...ids], tilted };
}
