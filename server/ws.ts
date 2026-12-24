/** The server side of a WebSocket (RFC 6455), as much of it as we need: text messages. Releases bring no packages, so it is written out here. */
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', OPEN = { /** Largest message. */ most: 64 << 20, /** Bytes that may wait for a tab that does not read. */ waiting: 96 << 20, /** Time between pings, in ms. */ ping: 20000 };
export type Limits = typeof OPEN;
/** Answers the request to change to a WebSocket. Null if it is not a proper one; then it has been refused already. */
export function accept(q: IncomingMessage, s: Duplex, head: Buffer, limits: Partial<Limits> = {}): Socket | null {
  const h = q.headers, key = String(h['sec-websocket-key'] || ''), no = (code: string, more = '') => { s.on('error', () => {}); s.end(`HTTP/1.1 ${code}\r\nConnection: close\r\nContent-Length: 0\r\n${more}\r\n`); return null; };
  if (q.method !== 'GET' || String(h.upgrade).toLowerCase() !== 'websocket' || !/(^|,)\s*upgrade\s*(,|$)/i.test(String(h.connection)) || !/^[A-Za-z0-9+/]{22}==$/.test(key)) return no('400 Bad Request'); if (h['sec-websocket-version'] !== '13') return no('426 Upgrade Required', 'Sec-WebSocket-Version: 13\r\n');
  s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + MAGIC).digest('base64')}\r\n\r\n`); return new Socket(s, head, limits);
}
export function frame(op: number, body: Uint8Array): Buffer { const n = body.length, h = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10); h[0] = 0x80 | op; if (n < 126) h[1] = n; else if (n < 65536) { h[1] = 126; h.writeUInt16BE(n, 2); } else { h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); } return Buffer.concat([h, body]); }
class Wrong extends Error { code: number; constructor(code: number, m: string) { super(m); this.code = code; } }

export class Socket {
  onmessage: (text: string) => void = () => {}; /** `code` is what the other side said, or 1006 if the line just broke. */ onclose: (code: number) => void = () => {};
  private s: Duplex; private lim: Limits; private parts: Buffer[] = []; private have = 0; private msg: Buffer[] = []; private inside = false; private size = 0; private over = false; private code = 1006; private heard = true; private beat: NodeJS.Timeout; private shut: NodeJS.Timeout | null = null;
  /** What is being waited for: the first two bytes of a frame, the rest of its header, or its contents. */
  private want: 'start' | 'header' | 'body' = 'start'; private need = 2; private first = 0; private len = 0; private mask = Buffer.alloc(4);
  constructor(s: Duplex, head: Buffer, lim: Partial<Limits> = {}) {
    this.s = s; this.lim = { ...OPEN, ...lim }; const net = s as { setNoDelay?: (on: boolean) => void; setTimeout?: (n: number) => void }; net.setNoDelay?.(true); net.setTimeout?.(0);
    s.on('data', (b: Buffer) => this.eat(b)); s.on('error', () => {}); s.on('end', () => s.end()); s.on('close', () => this.end()); this.beat = setInterval(() => { if (!this.heard) return void s.destroy(); this.heard = false; if (!this.over) this.write(frame(9, Buffer.alloc(0))); }, this.lim.ping); this.beat.unref(); if (head.length) queueMicrotask(() => this.eat(head));
  }
  /** Someone who does not read gets cut off. They get the whole state again when they are back. */
  send(text: string) { if (this.over) return; this.write(frame(1, Buffer.from(text))); if (this.s.writableLength > this.lim.waiting) this.s.destroy(); }
  close(code = 1000, why = '') { if (this.over) return; this.over = true; const b = Buffer.alloc(2 + Buffer.byteLength(why)); b.writeUInt16BE(code); b.write(why, 2); this.write(frame(8, b)); this.s.end(); this.shut = setTimeout(() => this.s.destroy(), 2000); this.shut.unref(); }
  destroy() { this.s.destroy(); }
  private write(b: Buffer) { if (this.s.writable) this.s.write(b); }
  private end() { this.over = true; clearInterval(this.beat); if (this.shut) clearTimeout(this.shut); const f = this.onclose; this.onclose = () => {}; f(this.code); }
  /** The first n bytes that wait, in one piece. */
  private take(n: number): Buffer { if (!n) return Buffer.alloc(0); if (this.parts[0].length < n) this.parts = [Buffer.concat(this.parts)]; const b = this.parts[0], r = b.subarray(0, n); if (b.length === n) this.parts.shift(); else this.parts[0] = b.subarray(n); this.have -= n; return r; }
  private eat(b: Buffer) {
    if (this.over || !b.length) return; this.heard = true; this.parts.push(b); this.have += b.length;
    try { while (!this.over && this.have >= this.need) { const p = this.take(this.need); if (this.want === 'start') this.start(p); else if (this.want === 'header') this.header(p); else { this.want = 'start'; this.need = 2; const body = Buffer.from(p), m = this.mask; for (let i = 0; i < body.length; i++) body[i] ^= m[i & 3]; this.got(body); } } }
    catch (e) { if (!(e instanceof Wrong)) throw e; this.close(e.code, e.message); }
  }
  private start(f: Buffer) {
    const op = f[0] & 15, n = f[1] & 127; if (f[0] & 0x70) throw new Wrong(1002, 'reserved bits'); if (!(f[1] & 0x80)) throw new Wrong(1002, 'not masked'); if (![0, 1, 2, 8, 9, 10].includes(op)) throw new Wrong(1002, 'unknown frame'); if (op === 2) throw new Wrong(1003, 'text only');
    if (op >= 8 && (n > 125 || !(f[0] & 0x80))) throw new Wrong(1002, 'control frame'); if (op === 0 && !this.inside) throw new Wrong(1002, 'nothing to continue'); if (op === 1 && this.inside) throw new Wrong(1002, 'message inside a message'); this.first = f[0]; this.len = n; this.want = 'header'; this.need = (n === 126 ? 2 : n === 127 ? 8 : 0) + 4;
  }
  private header(h: Buffer) {
    if (this.len === 126) { this.len = h.readUInt16BE(0); if (this.len < 126) throw new Wrong(1002, 'length'); } else if (this.len === 127) { const v = h.readBigUInt64BE(0); if (v < 65536n || v >> 63n) throw new Wrong(1002, 'length'); if (v > BigInt(this.lim.most)) throw new Wrong(1009, 'too large'); this.len = Number(v); }
    if ((this.first & 15) < 8 && this.size + this.len > this.lim.most) throw new Wrong(1009, 'too large'); this.mask = Buffer.from(h.subarray(h.length - 4)); this.want = 'body'; this.need = this.len;
  }
  private got(body: Buffer) {
    const op = this.first & 15; if (op === 9) return this.write(frame(10, body)); if (op === 10) return;
    if (op === 8) { if (body.length === 1) throw new Wrong(1002, 'close'); const c = body.length ? body.readUInt16BE(0) : 1005; if (body.length && (c < 1000 || c > 4999 || [1004, 1005, 1006].includes(c) || (c > 1014 && c < 3000))) throw new Wrong(1002, 'close'); if (body.length > 2) utf8(body.subarray(2)); this.code = c; this.over = true; this.write(frame(8, body.subarray(0, 2))); this.s.end(); return; }
    this.inside = true; this.msg.push(body); this.size += body.length; if (this.msg.length > 65536) throw new Wrong(1009, 'too many pieces'); if (!(this.first & 0x80)) return; const t = utf8(this.msg.length > 1 ? Buffer.concat(this.msg) : this.msg[0]); this.msg = []; this.inside = false; this.size = 0; this.onmessage(t);
  }
}
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), utf8 = (b: Uint8Array) => { try { return strict.decode(b); } catch { throw new Wrong(1007, 'not UTF-8'); } };
