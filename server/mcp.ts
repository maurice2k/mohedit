/**
 * Lets Claude Code work in the open maps: an MCP server over "Streamable HTTP" at /mcp, written by hand because a release has no
 * node_modules. It speaks the versions with sessions, up to 2025-11-25. Clients of the newer one without sessions (2026-07-28)
 * get an error they know as "older server" and fall back to `initialize`, as its rules say.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { call, INSTRUCTIONS, TOOLS, toolOf, type Env, type Session } from './mcp-tools.ts';

export const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const BIG = 4 << 20, AWAY = 10 * 60000, GONE = 24 * 3600000, MOST = 32, SLOW = new Set(['take_picture', 'compile_map']);
interface Seat extends Session { id: string; version: string; since: number; seen: number; busy: Map<string | number, () => void>; /** The map it was in before it was quiet for long. */ away: string }
interface Rpc { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, any>; result?: unknown; error?: unknown }
/** `stop` ends a running compile. `version` is the editor's. */
export interface Panel { on: boolean; play: boolean; stopped: boolean; command: string; browser: string; sessions: { name: string; since: number; seen: number; map: string }[] }
export function mcp(env: Env, o: { port: number; version: string; /** Was it switched on? */ on: () => boolean; keep: (v: { claude?: boolean; claudePlay?: boolean }) => void; browser: () => string; stop: () => void }) {
  const seats = new Map<string, Seat>(), end = (s: Seat) => { for (const f of s.busy.values()) f(); if (s.room) env.rooms.leave(s.room.key, s.who); s.room = null; seats.delete(s.id); };
  /** Somebody quiet for long leaves the map, so that it can close, and comes back with the next call. */
  setInterval(() => { for (const s of [...seats.values()]) { const quiet = Date.now() - s.seen; if (s.busy.size) continue; if (quiet > GONE) end(s); else if (quiet > AWAY && s.room) { s.away = s.room.key; env.rooms.leave(s.away, s.who); s.room = null; } } }, 60000).unref();
  const back = (s: Seat) => { s.seen = Date.now(); if (!s.away) return; const k = s.away; s.away = ''; try { s.room = env.rooms.open(k, s.who); } catch { /* deleted meanwhile: it hears that no map is open */ } };
  const send = (r: ServerResponse, code: number, v?: object) => { r.statusCode = code; if (!v) return r.end(); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(v)); }, fail = (id: Rpc['id'], code: number, message: string, data?: object) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } }), fine = (id: Rpc['id'], result: object) => ({ jsonrpc: '2.0', id, result });
  const read = (q: IncomingMessage) => new Promise<string | null>((ok, no) => { const a: Buffer[] = []; let n = 0; q.on('data', (c: Buffer) => { n += c.length; if (n <= BIG) a.push(c); else { a.length = 0; } }); q.on('end', () => ok(n > BIG ? null : Buffer.concat(a).toString('utf8'))); q.on('error', no); });
  function hello(m: Rpc): { seat: Seat; result: object } {
    const p = m.params || {}, version = VERSIONS.includes(p.protocolVersion) ? p.protocolVersion as string : VERSIONS[0], id = randomUUID(); let n = 1; const name = () => n > 1 ? `Claude ${n}` : 'Claude'; /* One that has been quiet for long is probably gone without a word. */ while ([...seats.values()].some(s => s.who.name === name() && Date.now() - s.seen < AWAY)) n++;
    if (seats.size >= MOST) end([...seats.values()].sort((a, b) => a.seen - b.seen)[0]); const seat: Seat = { id, version, who: { id, kind: 'claude', name: name() }, room: null, names: new Map(), leak: null, since: Date.now(), seen: Date.now(), busy: new Map(), away: '' }; seats.set(id, seat);
    return { seat, result: { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'mohedit', title: 'MOHAA map editor', version: o.version }, instructions: INSTRUCTIONS } };
  }
  const list = () => ({ tools: TOOLS.map(t => ({ name: t.name, title: t.title, description: t.description, inputSchema: { ...t.schema }, annotations: { title: t.title, readOnlyHint: !t.acts, destructiveHint: t.name === 'delete_objects', openWorldHint: false } })) });
  /** Answers one request, or gives null for what needs no answer. */
  async function reply(s: Seat, m: Rpc, note: (line: string) => void): Promise<object | null> {
    if (m.method === 'ping') return fine(m.id, {}); if (m.method === 'tools/list') return fine(m.id, list());
    if (m.method !== 'tools/call') return fail(m.id, -32601, `Method not found: ${String(m.method).slice(0, 80)}`); const t = toolOf(m.params?.name), args = m.params?.arguments ?? {}; if (!t) return fail(m.id, -32602, `Unknown tool: ${String(m.params?.name).slice(0, 80)}`); if (typeof args !== 'object' || Array.isArray(args)) return fail(m.id, -32602, '"arguments" must be an object.');
    let gone = false; s.busy.set(m.id!, () => { gone = true; if (t.name === 'compile_map') o.stop(); }); try { const r = await call(env, s, t, structuredClone(args), note); return gone ? null : fine(m.id, { content: [...(r.image ? [{ type: 'image', data: r.image.data, mimeType: r.image.mime }] : []), { type: 'text', text: r.text }], isError: !!r.bad }); } finally { s.busy.delete(m.id!); s.seen = Date.now(); }
  }
  /** The caller has checked Host and Origin already. */
  async function handle(q: IncomingMessage, r: ServerResponse) {
    r.setHeader('cache-control', 'no-store'); if (!o.on()) return send(r, 403, fail(null, -32000, 'Claude is switched off in the editor. The user can switch it on there with the button "Claude".'));
    const sid = String(q.headers['mcp-session-id'] || ''), said = q.headers['mcp-protocol-version'], s = seats.get(sid); if (q.method === 'DELETE') { if (!s) return send(r, 404, fail(null, -32001, 'Session not found')); end(s); return send(r, 200); } if (q.method !== 'POST') { r.setHeader('allow', 'POST, DELETE'); return send(r, 405, fail(null, -32000, 'This server sends nothing by itself. Use POST.')); }
    if (!/^application\/json\s*(;|$)/i.test(q.headers['content-type'] || '')) return send(r, 415, fail(null, -32000, 'Content-Type must be application/json.')); const text = await read(q); if (text === null) return send(r, 413, fail(null, -32600, 'That message is too large.')); let m: Rpc | Rpc[]; try { m = JSON.parse(text); } catch { return send(r, 400, fail(null, -32700, 'Parse error')); }
    const ok = (x: unknown): x is Rpc => !!x && typeof x === 'object' && !Array.isArray(x) && (x as Rpc).jsonrpc === '2.0' && (typeof (x as Rpc).method === 'string' || 'result' in x || 'error' in x) && (['string', 'number', 'undefined'].includes(typeof (x as Rpc).id));
    if (Array.isArray(m) ? !m.length || !m.every(ok) : !ok(m)) return send(r, 400, fail(null, -32600, 'Invalid Request')); if (!Array.isArray(m) && m.method === 'initialize') { if (m.id === undefined) return send(r, 400, fail(null, -32600, 'initialize needs an id')); const h = hello(m); r.setHeader('mcp-session-id', h.seat.id); return send(r, 200, fine(m.id, h.result)); }
    if (!sid) return send(r, 400, fail(Array.isArray(m) ? null : m.id, -32000, 'Send initialize first, then its Mcp-Session-Id with every request.')); if (!s) return send(r, 404, fail(Array.isArray(m) ? null : m.id, -32001, 'Session not found')); if (said && !VERSIONS.includes(String(said))) return send(r, 400, fail(Array.isArray(m) ? null : m.id, -32000, `Unsupported protocol version. Supported: ${VERSIONS.join(', ')}`)); if (Array.isArray(m) && s.version !== '2025-03-26') return send(r, 400, fail(null, -32600, 'Batches of messages are not part of this protocol version.'));
    back(s); const all = Array.isArray(m) ? m : [m], asks = all.filter(x => x.method !== undefined && x.id !== undefined && x.id !== null); for (const x of all) if (x.method === 'notifications/cancelled') s.busy.get(x.params?.requestId)?.(); if (!asks.length) return send(r, 202);
    /* What takes long is answered as a stream, so that progress shows and nothing times out. */
    const stream = !Array.isArray(m) && m.method === 'tools/call' && SLOW.has(m.params?.name) && /text\/event-stream/.test(q.headers.accept || ''); if (!stream) { const l = (await Promise.all(asks.map(x => reply(s, x, () => {})))).filter(Boolean) as object[]; return l.length ? send(r, 200, Array.isArray(m) ? l : l[0]) : send(r, 202); }
    r.writeHead(200, { 'content-type': 'text/event-stream', 'x-accel-buffering': 'no' }); r.write(': working\n\n'); const say = (x: object) => { if (!r.writableEnded && !r.destroyed) r.write(`event: message\ndata: ${JSON.stringify(x)}\n\n`); }, token = asks[0].params?._meta?.progressToken, beat = setInterval(() => { if (!r.destroyed) r.write(': still working\n\n'); }, 10000); let n = 0; try { const x = await reply(s, asks[0], line => { if (token !== undefined) say({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: ++n, message: line } }); }); if (x) say(x); } finally { clearInterval(beat); r.end(); }
  }
  return {
    handle: (q: IncomingMessage, r: ServerResponse) => { handle(q, r).catch(e => { console.error(e); if (!r.headersSent) send(r, 500, fail(null, -32603, 'Internal error')); else r.end(); }); },
    panel: (): Panel => ({ on: o.on(), play: env.may.play, stopped: env.may.stopped, command: `claude mcp add --transport http mohedit http://localhost:${o.port}/mcp`, browser: o.browser(), sessions: [...seats.values()].map(s => ({ name: s.who.name, since: s.since, seen: s.seen, map: s.room?.name || '' })) }),
    set(b: { on?: unknown; play?: unknown; stopped?: unknown }) { if (typeof b.on === 'boolean') { o.keep({ claude: b.on }); if (!b.on) for (const s of [...seats.values()]) end(s); } if (typeof b.play === 'boolean') { env.may.play = b.play; o.keep({ claudePlay: b.play }); } if (typeof b.stopped === 'boolean') { env.may.stopped = b.stopped; if (b.stopped) for (const s of seats.values()) for (const f of s.busy.values()) f(); } },
  };
}
