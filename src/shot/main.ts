/** /shot?map=m:name&from=0,-400,90&to=0,0,64 shows a map from one spot. The server drives this page through `shot`; people can open the address too. */
import { Stage, type View } from './stage.ts';
import type { V3 } from '../core/vec.ts';
const u = new URLSearchParams(location.search), out = document.getElementById('out') as HTMLCanvasElement, say = document.getElementById('say')!, stage = new Stage(out);
const list = (k: string, n: number) => { const s = u.get(k); if (!s) return undefined; const v = s.split(/[ ,]+/).map(Number); if (v.length !== n || !v.every(Number.isFinite)) throw new Error(`"${k}" needs ${n} numbers, such as ${Array(n).fill(0).join()}`); return v; }, one = (k: string, min: number, max: number) => { const s = u.get(k); if (s === null || s === '') return undefined; const v = Number(s); if (!(v >= min && v <= max)) throw new Error(`"${k}" must be a number from ${min} to ${max}`); return v; }, pick = <T extends string>(k: string, l: T[]): T => { const v = (u.get(k) || l[0]) as T; if (!l.includes(v)) throw new Error(`"${k}" must be one of ${l.join(', ')}`); return v; };
const mark = (state: 'loading' | 'ready' | 'error', why = '') => { document.documentElement.dataset.shot = state; say.textContent = why; (window as unknown as { shotReady: boolean }).shotReady = state === 'ready'; };
let now: View | null = null, busy: Promise<unknown> = Promise.resolve();
/** One after the other: two pictures at once would fight over the camera. */
const turn = <T>(f: () => Promise<T>): Promise<T> => { const p = busy.then(f, f); busy = p.catch(() => {}); return p; };
async function show(key: string, v: View, seq = 0) { mark('loading', 'Loading the map'); try { await stage.ready(key, v, seq); now = v; mark('ready'); } catch (e) { mark('error', (e as Error).message); throw e; } }
/** What server/shot.ts calls. */
(window as unknown as { shot: object }).shot = { take: (key: string, v: View, seq: number) => turn(async () => { try { await show(key, v, seq); const d = stage.picture(v.view !== '3d'); return { data: d.slice(d.indexOf(',') + 1), mime: d.slice(5, d.indexOf(';')), note: stage.note.trim(), gpu: stage.gpu }; } catch (e) { return { error: (e as Error).message }; } }) };
const key = u.get('map'); if (key) void turn(async () => {
  const view = pick('view', ['3d', 'top', 'front', 'side'] as View['view'][]), light = pick('light', ['none', 'live', 'compiled'] as View['light'][]), size = () => ({ width: Math.round(one('width', 64, 4096) ?? innerWidth), height: Math.round(one('height', 64, 4096) ?? innerHeight) });
  await show(key, { view, light, helpers: u.get('helpers') === '1', cut: one('cut', -65536, 65536), from: (list('from', 3) || [-900, -1100, 700]) as V3, to: (list('to', 3) || [0, 0, 64]) as V3, center: (list('center', 3) || [0, 0, 0]) as V3, size: one('size', 16, 65536) ?? 2000, ...size() });
  const loop = () => { if (now && stage.dirty) { if (!u.get('width')) Object.assign(now, size()); stage.draw(now); } requestAnimationFrame(loop); }; loop(); addEventListener('resize', () => { stage.dirty = true; });
}).catch(e => mark('error', (e as Error).message)); else mark('loading', '');
