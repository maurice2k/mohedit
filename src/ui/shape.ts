/** What the buttons for Mirror, Scale, Hollow and Merge do. The sums are in core/shape.ts. */
import type { Editor } from './editor.ts';
import type { Build } from '../core/build-tools.ts';
import type { Tx } from '../core/doc.ts';
import { get, withKey, type Entity } from '../core/map.ts';
import { fail, say, ui } from './state.svelte.ts';
import { hollowAll, mergeAll, mirrorBy, scaleBy, stretch, type Done, type Hold } from '../core/shape.ts';
import type { V3 } from '../core/vec.ts';
export const NAMES = ['left and right', 'front and back', 'up and down'];
export class Shaper {
  private ed: Editor; private b: Build;
  constructor(ed: Editor, b: Build) { this.ed = ed; this.b = b; }
  private run(label: string, fn: (t: Tx) => Done): Done | null {
    const d = this.ed.doc; let r: Done = { why: '', notes: [], ids: [] }; class Back extends Error {} try { if (!d.edit(label, t => { r = fn(t); if (r.why) throw new Back(); })) return null; } catch (e) { if (!(e instanceof Back)) throw e; fail(r.why); return null; } this.ed.settled(); return r;
  }
  /** The axis that runs from left to right as one looks now. */
  sideways(): number { if (ui.view !== '3d') return ui.view === 'side' ? 1 : 0; const y = this.ed.yaw; return Math.abs(Math.sin(y)) >= Math.abs(Math.cos(y)) ? 0 : 1; }
  mirror(k = this.sideways()) {
    const l = this.ed.doc.selected(), gap = this.ed.gapSelected(); if (!l.length) return say('Select something to mirror first.');
    if (gap) { if (k === 2) return say('A door or window cannot stand on its head.'); if (!gap.g.leaf || gap.g.leaf.double) return say('This opening looks the same in the mirror.'); this.ed.editGap(gap.w.id, gap.g.i, g => ({ ...g, leaf: { ...g.leaf!, right: !g.leaf!.right } })); return say('The hinges are on the other side now.'); }
    const s = mirrorBy(l, k); if (!s) return; const r = this.run('Mirror', t => stretch(this.b, t, l, s)); if (r) { this.ed.select(r.ids); say(`Mirrored, ${['west and east', 'south and north', 'top and bottom'][k]} changed places. ${r.notes.join(' ')}`.trim()); }
  }
  scale(want: { size?: (number | null)[]; by?: V3 }, hold: [Hold, Hold, Hold], along: boolean) { const l = this.ed.doc.selected(), s = scaleBy(l, want, hold); if (typeof s === 'string') return fail(s); if (s.f.every(v => v === 1)) return; const r = this.run('Scale', t => stretch(this.b, t, l, s, along)); if (r) { this.ed.select(r.ids); say(`Scaled. ${r.notes.join(' ')}`.trim()); } }
  /** One animation after the other stays one step, so looking through them does not fill the history. */
  private posed: unknown = null;
  pose(id: number, k: string, v: string) {
    const d = this.ed.doc, had = d.undo.at(-1), o = d.objs.get(id) as Entity; if (get(o, k) === v || /["\n\r{}]/.test(v)) return; if (!d.edit('Change ' + k, t => t.set(withKey(o, k, v)))) return; const u = d.undo, last = u.at(-1)!;
    if (had && had === this.posed && u.at(-2) === had && had.swaps.length === 1 && had.swaps[0][0] === id) { u.pop(); had.swaps = [[id, had.swaps[0][1], last.swaps[0][2]]]; d.merged(had, last); } this.posed = u.at(-1); this.ed.settled();
  }
  hollow(thick: number, out: boolean) { const l = this.ed.doc.selected(), r = this.run('Hollow', t => hollowAll(this.b, t, l, thick, out)); if (r) { this.ed.select(r.ids); say(`${r.ids.length} walls, as a group. Put doors and windows into them with the tools on the left.`); } }
  merge() { const l = this.ed.doc.selected(), r = this.run('Merge', t => mergeAll(this.b, t, l)); if (r) { this.ed.select(r.ids); say(`${l.length} brushes are one now. ${r.notes.join(' ')}`.trim()); } }
}
