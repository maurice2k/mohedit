import { parentPort, workerData } from 'node:worker_threads';
import { Doc } from '../src/core/doc.ts';
import { Space } from '../src/core/space.ts';
import { mapHints, viewHints } from '../src/core/hints.ts';
import { viewsOf } from '../src/core/views.ts';
import type { Obj } from '../src/core/map.ts';
import type { ModelMesh } from '../src/core/model.ts';
import type { EntClass } from './assets.ts';
export interface Things { objs: Obj[]; models: Map<string, ModelMesh | null>; flat: Set<string>; classes: EntClass[]; sizes: Map<string, [number, number]> }
export interface Seen { bsp: Uint8Array; triangles: Map<string, number>; farplane: number }
const d = workerData as { things?: Things; seen?: Seen };
if (d.seen) parentPort!.postMessage(viewHints(viewsOf(d.seen.bsp, d.seen.triangles, d.seen.farplane)));
else {
  const { objs, models, flat, classes, sizes } = d.things!, doc = new Doc(), cls = new Map(classes.map(c => [c.name, c])), flats = new Set([...flat].map(n => models.get(n))); doc.load({ objs, tail: '', eol: '\n' });
  parentPort!.postMessage(mapHints(new Space(doc, { model: m => models.get(m) ?? null, flat: m => flats.has(m), cls: c => cls.get(c), size: t => sizes.get(t) || [128, 128] })));
}
