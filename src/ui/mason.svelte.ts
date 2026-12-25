/** What the Garden wall panel shows and what the next wall starts with. */
import type { Look, Style } from '../core/masonry.ts';
export type MasonMode = 'draw' | 'gate' | 'gap';
/** A chosen part of a wall: a corner by its place, an opening by its number. */
export interface Picked { k: 'corner' | 'gate' | 'gap'; n: number }
const KEEP = 'wallLooks', read = (): Look[] => { try { const l = JSON.parse(localStorage.getItem(KEEP) || '[]'), ok = (s: unknown) => typeof s === 'string' && /^[\w\/.+-]{1,120}$/.test(s); return Array.isArray(l) ? l.filter(x => x && typeof x.id === 'string' && typeof x.name === 'string' && [x.stone, x.cap].every(a => Array.isArray(a) && a.length && a.every(ok)) && ok(x.joint) && ok(x.side)) : []; } catch { return []; } };
export const mason = $state({ mode: 'draw' as MasonMode, style: null as Style | null, picked: null as Picked | null, gate: 64, gap: { w: 80, d: 0.6 }, looks: [] as Look[] });
if (typeof localStorage !== 'undefined') mason.looks = read();
const write = () => { try { localStorage.setItem(KEEP, JSON.stringify(mason.looks)); } catch { /* no storage */ } };
export const keepLook = (l: Look) => { mason.looks = [...mason.looks.filter(x => x.name !== l.name), l]; write(); };
export const dropLook = (id: string) => { mason.looks = mason.looks.filter(x => x.id !== id); write(); };
