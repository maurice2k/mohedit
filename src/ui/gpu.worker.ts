/** Calculates light on the graphics card. Answers the same jobs as light.worker.ts, which takes over where this cannot run. */
import { shaders, RAYS } from './light.wgsl.ts';
import { DOME, LIFT, type Lights } from '../core/light.ts';
import { rulesOf, type Patches } from '../core/bounce.ts';
import { NET, places, sizeOf, type Net } from '../core/net.ts';
import { layAll, layAround, writeSpot, SPOT, loosePoints, fillGaps, edgesOf, soften, type Spot } from '../core/sheets.ts';
import type { Job, Done, Scene } from './light.worker.ts';
type Pipe = 'pair' | 'link' | 'sort' | 'start' | 'pass' | 'end' | 'spread' | 'models';
let dev: GPUDevice, more: Record<Pipe, GPUComputePipeline>, pipes: { light: GPUComputePipeline; survey: GPUComputePipeline; begin: GPUComputePipeline; bounce: GPUComputePipeline; gather: GPUComputePipeline };
interface OnCard { L: Lights; sky: boolean; nodes: GPUBuffer; items: GPUBuffer; data: GPUBuffer; veils: GPUBuffer; lamps: GPUBuffer; skyRoot: number; P: null | { n: number; surfs: GPUBuffer; sides: GPUBuffer; patches: GPUBuffer; tint: GPUBuffer; own: GPUBuffer; hits: GPUBuffer; gives: GPUBuffer }; all: GPUBuffer[]; /** Jobs still working with it, and whether a newer map has replaced it. */ users: number; gone: boolean }
let S: OnCard | null = null;
/** Patches that follow MOHlight, with their links, the light that reached them and what they show to models. */
interface Woven { N: Net; patches: GPUBuffer; own: GPUBuffer; lists: GPUBuffer; blocks: GPUBuffer; heads: GPUBuffer; links: GPUBuffer; room: number; got: GPUBuffer; gives: GPUBuffer; users: number; gone: boolean }
let W: Woven | null = null;
const send = (d: Done | { ready: boolean; why?: string }, transfer: Transferable[] = []) => postMessage(d, { transfer }), fail = (why: string) => send({ ready: false, why });
const make = (size: number, usage: number) => dev.createBuffer({ size: Math.max(32, Math.ceil(size / 4) * 4), usage });
const fill = (a: ArrayBufferView<ArrayBuffer>, usage: number = GPUBufferUsage.STORAGE) => { const b = make(a.byteLength, usage | GPUBufferUsage.COPY_DST); if (a.byteLength) dev.queue.writeBuffer(b, 0, a.buffer, a.byteOffset, a.byteLength); return b; };
const group = (p: GPUComputePipeline, i: number, l: Record<number, GPUBuffer>) => dev.createBindGroup({ layout: p.getBindGroupLayout(i), entries: Object.entries(l).map(([binding, buffer]) => ({ binding: Number(binding), resource: { buffer } })) });
/** Starts reading a buffer back. The order of the calls is the order on the card. */
function read(from: GPUBuffer, bytes: number, enc: GPUCommandEncoder): () => Promise<ArrayBuffer> { const b = make(bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST); enc.copyBufferToBuffer(from, 0, b, 0, bytes); return async () => { await b.mapAsync(GPUMapMode.READ); const r = b.getMappedRange().slice(0); b.destroy(); return r; }; }
const vec3 = (f: Float32Array, n: number) => { const o = new Float32Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[i * 4 + k] = f[i * 3 + k]; return o; };

/** Frees a replaced map once nobody uses it. */
function tidy(s: OnCard) { if (s.gone && !s.users) void dev.queue.onSubmittedWorkDone().then(() => s.all.forEach(b => b.destroy())); }
function load(s: Scene) {
  const old = S; if (old) { old.gone = true; tidy(old); }
  const { T, L } = s, n = T.node.length / 2, N = new Float32Array(Math.max(1, n) * 8), I = new Int32Array(N.buffer); if (!n) { N.set([1, 1, 1, 0, -1, -1, -1, 0]); I[3] = -1; } for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { N[i * 8 + k] = T.box[i * 6 + k]; N[i * 8 + 4 + k] = T.box[i * 6 + 3 + k]; } I[i * 8 + 3] = T.node[i * 2]; I[i * 8 + 7] = T.node[i * 2 + 1]; }
  const m = T.kind.length / 3, it = new Int32Array(m * 4); for (let i = 0; i < m; i++) { it[i * 4] = T.kind[i * 3]; it[i * 4 + 1] = T.kind[i * 3 + 1]; it[i * 4 + 2] = T.kind[i * 3 + 2]; it[i * 4 + 3] = T.tag[i]; }
  let at = T.veils.length * 3; const head: number[] = []; for (const v of T.veils) { head.push(v.w, v.h, at); at += Math.ceil(v.a.length / 4); } const V = new Uint32Array(at); V.set(head); T.veils.forEach((v, i) => new Uint8Array(V.buffer).set(v.a, head[i * 3 + 2] * 4));
  const dirs = L.q3?.sky || [], la = new Float32Array(L.lamps.length * 16 + dirs.length * 4); dirs.forEach((d, i) => la.set(d, L.lamps.length * 16 + i * 4)); L.lamps.forEach((l, i) => la.set([...l.p, l.k, ...l.c, l.linear, ...(l.spot ? [...l.spot.d, l.spot.by] : [0, 0, 0, 0]), l.range, l.reach, l.spot ? 1 : 0, l.spot?.near || 0], i * 16));
  const b = { nodes: fill(N), items: fill(it), data: fill(Float32Array.from(T.data)), veils: fill(V), lamps: fill(la) }; let P: OnCard['P'] = null; if (s.P) P = patches(s.P); S = { L, sky: s.sky, skyRoot: Math.max(0, T.sky), ...b, P, all: [...Object.values(b), ...(P ? [P.surfs, P.sides, P.patches, P.tint, P.own, P.hits, P.gives] : [])], users: 0, gone: false };
}
const STORE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
function weave(N: Net) {
  if (W) { W.gone = true; tidyNet(W); } const n = N.n, A = new Float32Array(n * 8), O = new Float32Array(n * 8); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { A[i * 8 + k] = N.at[i * 3 + k]; A[i * 8 + 4 + k] = N.nrm[i * 3 + k]; O[i * 8 + k] = N.first[i * 3 + k]; O[i * 8 + 4 + k] = N.give[i * 3 + k]; } A[i * 8 + 3] = N.area[i]; A[i * 8 + 7] = O[i * 8 + 3] = N.ground[i]; }
  const nb = N.blocks.length / 7, B = new Float32Array(nb * 8); for (let i = 0; i < nb; i++) { B.set(N.blocks.subarray(i * 7, i * 7 + 3), i * 8); B.set(N.blocks.subarray(i * 7 + 3, i * 7 + 7), i * 8 + 4); }
  const room = Math.max(W?.room || 0, n * 100); W = { N, patches: fill(A), own: fill(O), lists: fill(N.lists as Uint32Array<ArrayBuffer>), blocks: fill(B), heads: make(16, STORE), links: make(8, STORE), room, got: make(n * 16, STORE), gives: make(n * 16, STORE), users: 0, gone: false };
}
function tidyNet(w: Woven) { if (w.gone && !w.users) void dev.queue.onSubmittedWorkDone().then(() => { for (const b of [w.patches, w.own, w.lists, w.blocks, w.heads, w.links, w.got, w.gives]) b.destroy(); }); }
/** Numbers for the shaders that work with patches. */
function rule(w: Woven, first: number, count: number, room = 0): GPUBuffer { const f = new Float32Array(8), u = new Uint32Array(f.buffer); u.set([w.N.n, first, count, room]); f.set([w.N.least, w.N.x, Math.log(NET.keep) / 16, NET.most], 4); return fill(f, GPUBufferUsage.UNIFORM); }
/** Finds all links: pairs that may see each other, a ray for each, and the lists made from them. How many pairs there are is only known afterwards; if they do not fit, it is done again with room enough. */
async function linkAll(s: OnCard, w: Woven) {
  const n = w.N.n; let room = w.room, pairs = make(room * 8, STORE), count = 0; for (;;) { const total = make(4, STORE), U = rule(w, 0, n, room); count = new Uint32Array(await run([{ p: more.pair, g: [group(more.pair, 0, { 0: U, 1: w.patches, 2: w.blocks, 3: pairs, 4: total })], n: Math.ceil(n / 64) }], { b: total, bytes: 4 })!())[0]; total.destroy(); U.destroy(); if (count <= room) break; pairs.destroy(); room = count; pairs = make(room * 8, STORE); }
  const sums = make(n * 8, STORE), U = rule(w, 0, count, room), wide = [Math.min(1024, Math.ceil(count / 64)), Math.ceil(count / 65536)] as const, c = new Uint32Array(await run([{ p: more.link, g: [group(more.link, 0, { 1: s.nodes, 2: s.items, 3: s.data, 4: s.veils }), group(more.link, 1, { 0: U, 1: w.patches, 2: pairs, 3: sums })], n: wide[0], rows: wide[1] }], { b: sums, bytes: n * 8 })!()), H = new Uint32Array(n * 4), F = new Float32Array(H.buffer); let k = 0;
  for (let i = 0; i < n; i++) { H[i * 4] = k; F[i * 4 + 2] = c[i * 2 + 1] / 1048576; k += c[i * 2]; } w.heads.destroy(); w.heads = fill(H); w.links.destroy(); w.links = make(Math.max(1, k) * 8, STORE); const V = rule(w, 0, count, k); run([{ p: more.sort, g: [group(more.sort, 0, { 0: V, 1: w.patches, 2: pairs, 3: w.heads, 4: w.links })], n: wide[0], rows: wide[1] }]); for (const b of [pairs, sums, U, V]) b.destroy(); w.room = room;
}
function patches(p: Patches): OnCard['P'] {
  const n = p.n, k = p.surf.length / 3, F = new Float32Array(k * 12), U = new Uint32Array(F.buffer), A = new Float32Array(n * 20); for (let i = 0; i < k; i++) { U[i * 12] = p.surf[i * 3]; U[i * 12 + 1] = p.surf[i * 3 + 1]; U[i * 12 + 2] = p.surf[i * 3 + 2]; F.set(p.frame.subarray(i * 8, i * 8 + 8), i * 12 + 4); }
  for (let i = 0; i < n; i++) { for (let j = 0; j < 4; j++) for (let q = 0; q < 3; q++) A[i * 20 + j * 4 + q] = p.at[i * 12 + j * 3 + q]; for (let q = 0; q < 3; q++) A[i * 20 + 16 + q] = p.nrm[i * 3 + q]; } const st = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC; return { n, surfs: fill(F), sides: fill(p.sides as Int32Array<ArrayBuffer>), patches: fill(A), tint: fill(vec3(p.tint, n)), own: make(n * 16, st), hits: make(n * RAYS * 4, st), gives: make(n * 16, st) };
}
/** Numbers that are the same for a whole piece of work. */
function params(first: number, count: number, quality: number, s = S!): GPUBuffer { const f = new Float32Array(28), u = new Uint32Array(f.buffer), L = s.L; f.set(L.ambient, 0); if (L.sun) { f.set([...L.sun.d, 1], 4); f.set(L.sun.c, 8); } if (s.sky && L.sky) f.set([...L.sky, L.q3 ? 2 : 1], 12); u.set([first, count, L.lamps.length, quality, 0, L.q3?.sky.length || 0, s.skyRoot, L.q3 ? 1 : 0], 16); const R = rulesOf(L.q3); f.set([R.scale, R.loss, R.from], 24); return fill(f, GPUBufferUsage.UNIFORM); }
function run(steps: { p: GPUComputePipeline; g: GPUBindGroup[]; n: number; rows?: number }[], out?: { b: GPUBuffer; bytes: number }) { const e = dev.createCommandEncoder(); for (const s of steps) { const c = e.beginComputePass(); c.setPipeline(s.p); s.g.forEach((g, i) => c.setBindGroup(i, g)); c.dispatchWorkgroups(s.n, s.rows); c.end(); } const r = out && read(out.b, out.bytes, e); dev.queue.submit([e.finish()]); return r; }
const tree = (s: OnCard, P: GPUBuffer) => ({ 0: P, 1: s.nodes, 2: s.items, 3: s.data });
/** `s` is the map as it was when the job began; a newer one may have arrived since. */
function light(pts: Float32Array<ArrayBuffer>, n: number, quality: number, s = S!) { const P = params(0, n, quality, s), I = fill(pts), O = make(n * 8, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), r = run([{ p: pipes.light, g: [group(pipes.light, 0, { ...tree(s, P), 4: s.veils, 5: s.lamps, 6: I, 7: O })], n: Math.ceil(n / 64) }], { b: O, bytes: n * 8 })!; return async () => { const a = await r(); for (const b of [P, I, O]) b.destroy(); return new Uint16Array(a); }; }
/** Collects points for the card. */
function list(n: number) { const f = new Float32Array(n * SPOT); let o = 0; return { f, put: (x: Spot) => { writeSpot(x, f, o); o += SPOT; } }; }
/** A direction in 32 bits. */
function pack(x: number, y: number, z: number): number { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let a = x / l, b = y / l; if (z < 0) { const c = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1); b = (1 - Math.abs(a)) * (b >= 0 ? 1 : -1); a = c; } return ((Math.round(a * 32767) & 0xffff) | (Math.round(b * 32767) << 16)) >>> 0; }
function loose(list: { pos: Float32Array; nrm: Float32Array; model?: boolean }[]) { const n = list.reduce((k, x) => k + x.pos.length / 3, 0), f = new Float32Array(n * 8), u = new Uint32Array(f.buffer); let o = 0; for (const { pos, nrm, model } of list) for (let i = 0; i < pos.length; i += 3, o += 8) { for (let k = 0; k < 3; k++) f[o + k] = pos[i + k] + nrm[i + k] * LIFT; u[o + 3] = pack(nrm[i], nrm[i + 1], nrm[i + 2]); u[o + 4] = model ? 1 : 0; } return { n, u }; }

async function work(m: Job) { const s = S!, w = W; s.users++; if (w) w.users++; try { if (m.kind === 'link' || m.kind === 'settle' || m.kind === 'spread' || m.kind === 'models') await pass(m, s, w!); else await answer(m, s); } finally { s.users--; tidy(s); if (w) { w.users--; tidyNet(w); } } }
/** Bounced light by the rules of MOHlight. */
async function pass(m: Extract<Job, { kind: 'link' | 'settle' | 'spread' | 'models' }>, s: OnCard, w: Woven) {
  const { id, lane } = m, n = w.N.n;
  if (m.kind === 'link') { await linkAll(s, w); return send({ id, lane, kind: 'link', links: null }); }
  if (m.kind === 'settle') {
    const U = rule(w, 0, n), A = make(n * 16, STORE), B = make(n * 16, STORE), k = Math.ceil(n / 64), steps = [{ p: more.start, g: [group(more.start, 0, { 0: U, 1: w.heads, 3: w.own, 4: A, 6: w.got })], n: k }]; for (let i = 0; i < w.N.bounces; i++) steps.push({ p: more.pass, g: [group(more.pass, 0, { 0: U, 1: w.heads, 2: w.links, 3: w.own, 4: i & 1 ? B : A, 5: i & 1 ? A : B, 6: w.got })], n: k });
    steps.push({ p: more.end, g: [group(more.end, 0, { 0: U, 3: w.own, 6: w.got, 7: w.gives })], n: k }); run(steps); await dev.queue.onSubmittedWorkDone(); for (const b of [U, A, B]) b.destroy(); return send({ id, lane, kind: 'settle', got: null, gives: null });
  }
  if (m.kind === 'spread') {
    const c = m.list.reduce((k, x) => k + sizeOf(x), 0), f = new Float32Array(c * 4), u = new Uint32Array(f.buffer), G: number[] = []; let o = 0, a = -1, b = -1; for (const x of m.list) places(x, (X, Y, Z, from, count) => { if (from !== a || count !== b) { G.push(a = from, b = count); } f[o] = X; f[o + 1] = Y; f[o + 2] = Z; u[o + 3] = G.length / 2 - 1; o += 4; });
    const U = rule(w, 0, c), I = fill(f), J = fill(Uint32Array.from(G)), O = make(c * 16, STORE), r = new Float32Array(await run([{ p: more.spread, g: [group(more.spread, 0, { 0: U, 1: w.patches, 2: w.lists, 3: w.got, 4: I, 5: J, 6: O })], n: Math.ceil(c / 64) }], { b: O, bytes: c * 16 })!()); for (const x of [U, I, J, O]) x.destroy(); return back(r, m.list.map(x => ({ slot: x.slot, n: sizeOf(x) })));
  }
  const c = m.list.reduce((k, x) => k + x.pos.length / 3, 0), f = new Float32Array(c * 8); let o = 0; for (const x of m.list) for (let i = 0; i < x.pos.length; i += 3, o += 8) for (let q = 0; q < 3; q++) { f[o + q] = x.pos[i + q]; f[o + 4 + q] = x.nrm[i + q]; }
  const U = rule(w, 0, c), I = fill(f), O = make(c * 16, STORE), r = new Float32Array(await run([{ p: more.models, g: [group(more.models, 0, { 1: s.nodes, 2: s.items, 3: s.data, 4: s.veils }), group(more.models, 1, { 0: U, 1: w.patches, 2: w.gives, 3: I, 4: O, 5: w.blocks })], n: Math.ceil(c / 16) }], { b: O, bytes: c * 16 })!()); for (const x of [U, I, O]) x.destroy(); back(r, m.list.map(x => ({ slot: x.slot, n: x.pos.length / 3 })));
  function back(r: Float32Array, l: { slot: number; n: number }[]) { let k = 0; const list = l.map(x => { const c = new Float32Array(x.n * 3); for (let i = 0; i < c.length; i += 3, k += 4) { c[i] = r[k]; c[i + 1] = r[k + 1]; c[i + 2] = r[k + 2]; } return { slot: x.slot, c }; }); send({ id, lane, kind: m.kind as 'spread', list }, list.map(x => x.c.buffer)); }
}
async function answer(m: Exclude<Job, { kind: 'link' | 'settle' | 'spread' | 'models' }>, s: OnCard) {
  const { id, lane } = m;
  if (m.kind === 'sheets') {
    const n = m.sheets.reduce((k, x) => k + x.s.w * x.s.h, 0), q3 = !!s.L.q3, pts = new Float32Array(n * SPOT); let o = 0; for (const x of m.sheets) o = layAll(x.s, q3, pts, o); const px = await light(pts, n, m.quality, s)(); let k = 0;
    const done = m.sheets.map(x => { const c = x.s.w * x.s.h * 4, a = px.slice(k, k + c); k += c; return { slot: x.slot, px: a as Uint16Array<ArrayBuffer> | null }; }), at = m.quality < 2 ? [] : m.sheets.map((x, i) => edgesOf(x.s, done[i].px!)), more = at.reduce((q, l) => q + l.length * 4, 0);
    if (more) { const extra = new Float32Array(more * SPOT); let q = 0; m.sheets.forEach((x, i) => { q = layAround(x.s, at[i], q3, extra, q); }); const sub = await light(extra, more, m.quality, s)(); let from = 0; m.sheets.forEach((_, i) => { soften(done[i].px!, at[i], sub, from, q3); from += at[i].length * 16; }); }
    m.sheets.forEach((x, i) => { if (!fillGaps(x.s, done[i].px!, q3)) done[i].px = null; }); send({ id, lane, kind: 'sheets', list: done }, done.flatMap(x => x.px ? [x.px.buffer] : []));
  } else if (m.kind === 'points') { const n = m.list.reduce((k, x) => k + x.pos.length / 3, 0), pts = list(n); for (const x of m.list) loosePoints(x.pos, x.nrm, x.model, !!s.L.q3, pts.put); const a = await light(pts.f, n, m.quality, s)(); let q = 0; const done = m.list.map(x => { const c = x.pos.length / 3 * 4, px = a.slice(q, q + c); q += c; return { slot: x.slot, px }; }); send({ id, lane, kind: 'points', list: done }, done.map(x => x.px.buffer)); }
  else if (m.kind === 'survey') { const P = s.P!, U = params(m.from, m.n, 0); run([{ p: pipes.survey, g: [group(pipes.survey, 0, { ...tree(s, U), 4: s.veils, 5: s.lamps, 6: P.surfs, 7: P.sides }), group(pipes.survey, 1, { 0: P.patches, 1: P.own, 2: P.hits })], n: Math.ceil(m.n / 32) }]); await dev.queue.onSubmittedWorkDone(); U.destroy(); const e = () => new Float32Array(0); send({ id, lane, kind: 'survey', seen: { from: m.from, n: m.n, own: e(), ok: new Uint8Array(0), to: new Int32Array(0), w: e() } }); }
  else if (m.kind === 'solve') {
    const P = s.P!, R = rulesOf(s.L.q3), n = P.n, st = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, A = make(n * 16, st), B = make(n * 16, st), G = make(n * 16, st), f = new Float32Array(4); new Uint32Array(f.buffer)[0] = n; f[2] = R.scale; f[3] = R.first; const U = fill(f, GPUBufferUsage.UNIFORM), w = Math.ceil(n / 64), steps = [{ p: pipes.begin, g: [group(pipes.begin, 0, { 0: U, 2: P.tint, 3: P.own, 4: A, 6: G, 7: P.gives })], n: w }]; for (let i = 0; i < R.bounces; i++) steps.push({ p: pipes.bounce, g: [group(pipes.bounce, 0, { 0: U, 1: P.hits, 2: P.tint, 4: i & 1 ? B : A, 5: i & 1 ? A : B, 6: G, 7: P.gives })], n: w });
    const r = new Float32Array(await run(steps, { b: G, bytes: n * 16 })!()), got = new Float32Array(n * 3), ok = new Uint8Array(n); for (let i = 0; i < n; i++) { got[i * 3] = r[i * 4]; got[i * 3 + 1] = r[i * 4 + 1]; got[i * 3 + 2] = r[i * 4 + 2]; ok[i] = r[i * 4 + 3]; } for (const b of [A, B, G, U]) b.destroy(); send({ id, lane, kind: 'solve', got, gives: null, ok }, [got.buffer, ok.buffer]);
  } else { const { n, u } = loose(m.list), P = s.P!, U = params(0, n, 0), I = fill(u), O = make(n * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), a = new Float32Array(await run([{ p: pipes.gather, g: [group(pipes.gather, 0, { ...tree(s, U), 4: I, 5: P.gives, 6: P.surfs, 7: P.sides, 8: O })], n: Math.ceil(n / 32) }], { b: O, bytes: n * 16 })!()); for (const b of [U, I, O]) b.destroy(); let k = 0; const list = m.list.map(x => { const c = new Float32Array(x.pos.length); for (let i = 0; i < c.length; i += 3, k += 4) { c[i] = a[k]; c[i + 1] = a[k + 1]; c[i + 2] = a[k + 2]; } return { slot: x.slot, c }; }); send({ id, lane, kind: 'gather', list }, list.map(x => x.c.buffer)); }
}
async function start() {
  const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!a) return fail('This browser has no WebGPU'); if (a.info?.isFallbackAdapter) return fail('Only a software GPU'); const l = a.limits; if (l.maxStorageBuffersPerShaderStage < 10) return fail('Too few buffers');
  dev = await a.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: 10, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxBufferSize: l.maxBufferSize } }); void dev.lost.then(i => { if (i.reason !== 'destroyed') fail('The graphics card stopped: ' + i.message); }); dev.onuncapturederror = e => fail(e.error.message);
  const src = shaders(DOME), p = (code: string, entryPoint = 'main') => dev.createComputePipelineAsync({ layout: 'auto', compute: { module: dev.createShaderModule({ code }), entryPoint } }); const [light, survey, begin, bounce, gather] = await Promise.all([p(src.light), p(src.survey), p(src.solve, 'begin'), p(src.solve, 'bounce'), p(src.gather)]); pipes = { light, survey, begin, bounce, gather };
  const [pair, link, sort, first, pass, end, spread, models] = await Promise.all([p(src.pair), p(src.link), p(src.sort), p(src.settle, 'begin'), p(src.settle, 'bounce'), p(src.settle, 'end'), p(src.spread), p(src.models)]); more = { pair, link, sort, start: first, pass, end, spread, models }; send({ ready: true });
}
onmessage = (e: MessageEvent<{ scene: Scene } | { net: Net } | { gives: Float32Array } | Job>) => { const m = e.data; if ('scene' in m) load(m.scene); else if ('net' in m) weave(m.net); else if (!('gives' in m)) work(m).catch(x => fail(String(x))); };
start().catch(x => fail(String(x)));
