import { parentPort, workerData } from 'node:worker_threads';
import { findHole, type Shader } from '../src/build/hole.ts';
import type { Obj } from '../src/core/map.ts';
import type { V3 } from '../src/core/vec.ts';
const { objs, looks, line } = workerData as { objs: Obj[]; looks: Map<string, Shader>; line: V3[] };
parentPort!.postMessage(findHole({ objs, tail: '', eol: '\n' }, t => looks.get(t) || { parms: [], two: false }, line));
