/** Calculates light away from the page, so dragging stays smooth. */
import { lightSheet, lightPoints, type Sheet } from '../core/sheets.ts';
import { survey, solve, gather, rulesOf, type Patches, type Seen } from '../core/bounce.ts';
import { link, settle, spread, onModel, places, sizeOf, type Net, type Linked, type Wish } from '../core/net.ts';
import type { Lights, Blockers } from '../core/light.ts';
/**
 * Direct light comes first. Bounced light follows in steps: link (in pieces), settle (once), spread for everything with patches of its own, models for the rest.
 * With the rules of q3map2 they are survey, solve, and gather for loose points.
 */
export type Job = { id: number; /** Which of the page's places to work this came from. */ lane?: number } & (
  { kind: 'sheets'; quality: 0 | 1 | 2; step: 1 | 2; sheets: { slot: number; s: Sheet }[] } | { kind: 'points'; quality: 0 | 1 | 2; list: { slot: number; pos: Float32Array; nrm: Float32Array; model: boolean }[] }
  | { kind: 'link'; from: number; n: number } | { kind: 'settle'; links: Linked[] } | { kind: 'spread'; list: Wish[] } | { kind: 'models'; list: { slot: number; pos: Float32Array; nrm: Float32Array }[] }
  | { kind: 'survey'; from: number; n: number } | { kind: 'solve'; seen: Seen[] } | { kind: 'gather'; list: { slot: number; pos: Float32Array; nrm: Float32Array }[] });
export type Done = { id: number; lane?: number } & ({ kind: 'sheets'; list: { slot: number; px: Uint16Array | null }[] } | { kind: 'points'; list: { slot: number; px: Uint16Array }[] } | { kind: 'survey'; seen: Seen } | { kind: 'solve'; got: Float32Array; /** Null if the worker keeps it. */ gives: Float32Array | null; ok?: Uint8Array } | { kind: 'gather' | 'spread' | 'models'; list: { slot: number; c: Float32Array }[] } | { kind: 'link'; links: Linked | null } | { kind: 'settle'; got: Float32Array | null; gives: Float32Array | null });
export type Scene = { L: Lights; T: Blockers; P: Patches | null; sky: boolean };
let S: Scene, N: Net, got = new Float32Array(0), gives = new Float32Array(0);
const send = (d: Done, transfer: Transferable[]) => postMessage(d, { transfer });
onmessage = (e: MessageEvent<{ scene: Scene } | { net: Net } | { gives: Float32Array; got?: Float32Array } | Job>) => {
  const m = e.data; if ('scene' in m) { S = m.scene; return; } if ('net' in m) { N = m.net; return; } if ('gives' in m) { gives = m.gives as Float32Array<ArrayBuffer>; if (m.got) got = m.got as Float32Array<ArrayBuffer>; return; } const { L, T, P, sky } = S, id = m.id, lane = m.lane;
  if (m.kind === 'sheets') { const list = m.sheets.map(x => ({ slot: x.slot, px: lightSheet(L, T, x.s, m.quality, sky, m.step) })); send({ id, lane, kind: 'sheets', list }, list.flatMap(x => x.px ? [x.px.buffer] : [])); }
  else if (m.kind === 'points') { const list = m.list.map(x => ({ slot: x.slot, px: lightPoints(L, T, x.pos, x.nrm, x.model, m.quality, sky) })); send({ id, lane, kind: 'points', list }, list.map(x => x.px.buffer)); }
  else if (m.kind === 'link') { const l = link(T, N, m.from, m.n); send({ id, lane, kind: 'link', links: l }, [l.start.buffer, l.to.buffer, l.w.buffer, l.share.buffer]); }
  else if (m.kind === 'settle') { const r = settle(N, m.links); send({ id, lane, kind: 'settle', ...r }, [r.got.buffer, r.gives.buffer]); }
  else if (m.kind === 'spread') { const list = m.list.map(x => { const c = new Float32Array(sizeOf(x) * 3); let o = 0; places(x, (a, b, z, from, count) => { spread(N, got, from, count, a, b, z, c, o); o += 3; }); return { slot: x.slot, c }; }); send({ id, lane, kind: 'spread', list }, list.map(x => x.c.buffer)); }
  else if (m.kind === 'models') { const list = m.list.map(x => ({ slot: x.slot, c: onModel(T, N, gives, x.pos, x.nrm) })); send({ id, lane, kind: 'models', list }, list.map(x => x.c.buffer)); }
  else if (m.kind === 'survey') { const seen = survey(L, T, P!, m.from, m.n, sky); send({ id, lane, kind: 'survey', seen }, [seen.own.buffer, seen.ok.buffer, seen.to.buffer, seen.w.buffer]); }
  else if (m.kind === 'solve') { const r = solve(P!, m.seen, rulesOf(L.q3)); send({ id, lane, kind: 'solve', ...r }, [r.got.buffer, r.gives.buffer]); }
  else { const list = m.list.map(x => ({ slot: x.slot, c: gather(T, P!, gives, x.pos, x.nrm, rulesOf(L.q3)) })); send({ id, lane, kind: 'gather', list }, list.map(x => x.c.buffer)); }
};
