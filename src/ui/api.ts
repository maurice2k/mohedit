const call = async (path: string, o: RequestInit = {}) => { const r = await fetch('/api/' + path, { ...o, headers: { 'x-editor': '1' } }); if (!r.ok) throw new Error((await r.text()) || r.statusText); return r; };
export const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
export const getJson = async <T>(path: string): Promise<T> => (await call(path)).json();
export const getBytes = async (path: string) => new Uint8Array(await (await call(path)).arrayBuffer());
export const getLit = async (o: Record<string, string>) => { const r = await call('lit?' + q(o)); return { made: Number(r.headers.get('x-made')), gamma: Number(r.headers.get('x-gamma')) || 1, bytes: new Uint8Array(await r.arrayBuffer()) }; };
export const post = async (path: string, body: BodyInit = '', signal?: AbortSignal) => call(path, { method: 'POST', body, signal });
export interface TexInfo { path: string | null; w: number; h: number; mask: boolean; blend: string; trans: number; two: boolean; parms: string[]; pak: string; /** Always faces the viewer, see core/shader.ts. */ turn?: 'halo' | 'sprite'; none?: boolean; /** How strong its light is, red, green, blue. */ tint?: number[]; /** What a sky says about its sun and light, for q3map2. */ sun?: number[]; glow?: number[] }
export interface EntClass { name: string; color: [number, number, number]; min?: number[]; max?: number[]; flags: string[]; doc: string; model?: string; /** Brought in by the user. */ own?: boolean }
export interface FileInfo { path: string; size: number; time?: number; pak?: string; stock?: boolean }
