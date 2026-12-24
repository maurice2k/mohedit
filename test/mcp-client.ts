/** A small MCP client, enough to test the server with. */
export interface Result { text: string; bad: boolean; image?: Buffer; mime?: string; ms: number }
export class Client {
  url: string; session = ''; n = 0; version = '2025-11-25'; notes: string[] = [];
  constructor(port: number) { this.url = `http://localhost:${port}/mcp`; }
  async post(body: unknown, headers: Record<string, string> = {}) { return fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(this.session ? { 'mcp-session-id': this.session, 'mcp-protocol-version': this.version } : {}), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }); }
  async ask(method: string, params: object = {}): Promise<any> {
    const id = ++this.n, r = await this.post({ jsonrpc: '2.0', id, method, params }), t = await r.text(); if (method === 'initialize') this.session = r.headers.get('mcp-session-id') || '';
    if (!/event-stream/.test(r.headers.get('content-type') || '')) return JSON.parse(t); let answer = null; for (const m of t.split('\n\n').flatMap(e => e.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))))) if (m.id === id) answer = m; else this.notes.push(m.params?.message); return answer;
  }
  async open() { const r = await this.ask('initialize', { protocolVersion: this.version, capabilities: {}, clientInfo: { name: 'test', version: '1' } }); await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }); return r.result; }
  async call(name: string, args: object = {}): Promise<Result> { const t = performance.now(), r = await this.ask('tools/call', { name, arguments: args, _meta: { progressToken: this.n } }); if (r.error) throw new Error(r.error.message); const l = r.result.content as { type: string; text?: string; data?: string; mimeType?: string }[], p = l.find(x => x.type === 'image'); return { text: l.filter(x => x.type === 'text').map(x => x.text).join('\n'), bad: r.result.isError, ms: Math.round(performance.now() - t), ...(p ? { image: Buffer.from(p.data!, 'base64'), mime: p.mimeType } : {}) }; }
  /** Like call, but mistakes are errors. */
  async must(name: string, args: object = {}) { const r = await this.call(name, args); if (r.bad) throw new Error(`${name}: ${r.text}`); return r; }
  close() { return fetch(this.url, { method: 'DELETE', headers: { 'mcp-session-id': this.session } }); }
}
