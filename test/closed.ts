/** Is a set of curves the skin of one solid thing? Looked at as geometry only, without knowing how it was made. */
import { edges, spot, surfaceAt, type Net } from '../src/core/curves.ts';
import { cross, dot, len, mad, norm, sub, type V3 } from '../src/core/vec.ts';
const S = 4;
/** The drawn triangles of a net, each with a point in its middle. */
const triangles = (n: Net): [V3, V3, V3][] => { const W = (n.w - 1) / 2 * S, H = (n.h - 1) / 2 * S, P = (i: number, j: number) => surfaceAt(n, i / S, j / S), r: [V3, V3, V3][] = []; for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) { const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1); r.push([a, b, c], [a, c, d]); } return r.filter(([a, b, c]) => len(cross(sub(b, a), sub(c, a))) > 1e-4); };
/** How often the skin goes around a point: 1 inside, 0 outside, anything else is a fault. */
const around = (T: [V3, V3, V3][], p: V3) => { let s = 0; for (const t of T) { const [a, b, c] = t.map(q => sub(q, p)), A = len(a), B = len(b), C = len(c); s += 2 * Math.atan2(dot(a, cross(b, c)), A * B * C + dot(a, b) * C + dot(b, c) * A + dot(c, a) * B); } return s / (4 * Math.PI); };
/** What is wrong, in words. Empty if every edge has exactly two surfaces and every spot has the solid behind it and air in front of it. */
export function faults(l: Net[], inward = false): string[] {
  const out: string[] = [], seen = new Map<string, number>();
  l.forEach((n, k) => { if (!triangles(n).length) out.push(`${k} has no area`); for (const e of edges(n)) { const p = e.on.map(i => spot(n.pts[i].p)); for (let i = 0; i + 2 < p.length; i += 2) { if (p[i] === p[i + 2] && p[i] === p[i + 1]) continue; const s = p[i] < p[i + 2] ? [p[i], p[i + 1], p[i + 2]] : [p[i + 2], p[i + 1], p[i]]; seen.set(s.join(' '), (seen.get(s.join(' ')) || 0) + 1); } } });
  const odd = [...seen.values()].filter(v => v !== 2); if (odd.length) out.push(`${odd.length} of ${seen.size} edges have ${[...new Set(odd)].join('/')} surfaces`);
  const T = l.map(triangles), all = T.flat(); let bad = 0, sum = 0; const who = new Set<number>(); T.forEach((t, k) => { const step = Math.max(1, Math.floor(t.length / 14)); for (let i = 0; i < t.length; i += step) { const [a, b, c] = t[i], m = a.map((v, x) => (v + b[x] + c[x]) / 3) as V3, N = norm(cross(sub(b, a), sub(c, a))), size = Math.sqrt(len(cross(sub(b, a), sub(c, a)))); if (size < 0.5) continue; const e = Math.min(0.05, size * 0.05), f = around(all, mad(m, N, e)), g = around(all, mad(m, N, -e)); sum++; if (Math.abs(f - (inward ? -1 : 0)) > 0.05 || Math.abs(g - (inward ? 0 : 1)) > 0.05) { bad++; who.add(k); } } });
  if (bad) out.push(`${bad} of ${sum} spots have not air in front and the solid behind: ${[...who].join()}`); return out;
}
