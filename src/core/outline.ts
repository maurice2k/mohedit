/** Drawing an outline corner by corner: where the next corner lands. */
import type { V2 } from './vec.ts';
export interface Corner { p: V2; /** It is the first corner again, so the outline is complete. */ closes: boolean; /** The corners it lines up with. */ with: V2[] }
/**
 * `raw` is where the mouse is, `grid` the same on the grid, `near` says how far two places are apart on the screen, in pixels.
 * The first corner catches from farther away than anything else. After that the corner stays in line with the last one, which gives right angles, and with the first one, so that the last wall is straight too.
 */
export function nextCorner(pts: V2[], raw: V2, grid: V2, near: (a: V2, b: V2) => number, free = false): Corner {
  const first = pts[0], last = pts[pts.length - 1]; if (pts.length > 2 && near(raw, first) <= (free ? 6 : 18)) return { p: [...first], closes: true, with: [] }; if (free) return { p: [...grid], closes: false, with: [] };
  const p: V2 = [...grid], on: V2[] = [];
  for (const k of [0, 1] as const) { let best = 12; for (const c of pts.length > 1 ? [last, first] : [last]) { const q: V2 = [...raw]; q[k] = c[k]; const d = near(raw, q); if (d < best) { best = d; p[k] = c[k]; on[k] = c; } } }
  /* On the last corner itself there is no wall. */ if (p[0] === last[0] && p[1] === last[1]) return { p: [...grid], closes: false, with: [] };
  return { p, closes: false, with: [...new Set(on.filter(Boolean))] };
}
