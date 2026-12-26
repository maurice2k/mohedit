/** Other names for models in a compiled map. */
import { latin1, toLatin1 } from '../src/core/map.ts';
const STATIC = 164, NAME = 128;
/** `text` changes names in any text. The file stays as it is but for the names of its static models and its entities. */
export function renameInBsp(b: Uint8Array, text: (s: string) => string): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), old = v.getInt32(4, true) <= 18 ? 1 : 0, lump = (i: number) => { const at = 12 + (i > 12 ? i + old : i) * 8; return { at, o: v.getInt32(at, true), n: v.getInt32(at + 4, true) }; }, S = lump(25), E = lump(14), ents = latin1(b.subarray(E.o, E.o + E.n)), now = text(ents), pad = b.length + 3 & ~3, out = new Uint8Array(now === ents ? b.length : pad + now.length); out.set(b);
  for (let o = S.o; o + STATIC <= S.o + S.n; o += STATIC) { const s = latin1(b.subarray(o, o + NAME)).replace(/\0[\s\S]*$/, ''), n = text(s); if (n === s) continue; if (n.length >= NAME) throw new Error(`The name ${n} is too long.`); out.fill(0, o, o + NAME); out.set(toLatin1(n), o); }
  if (now !== ents) { /* The entities grow, so they move to the end. */ out.set(toLatin1(now), pad); const d = new DataView(out.buffer); d.setInt32(E.at, pad, true); d.setInt32(E.at + 4, now.length, true); } return out;
}
