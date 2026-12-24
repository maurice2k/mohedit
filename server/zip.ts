/** Writes and reads .pk3 files (zip) in memory. */
import { deflateRawSync, inflateRawSync, crc32 } from 'node:zlib';
/** No dates and no system fields: the file says nothing about the computer it was made on. */
export function writeZip(files: { name: string; data: Uint8Array }[], level = 9): Buffer {
  const parts: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'latin1'), packed = deflateRawSync(f.data, { level }), store = packed.length >= f.data.length, body = store ? Buffer.from(f.data) : packed, h = Buffer.alloc(30), c = Buffer.alloc(46), sum = crc32(f.data);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(store ? 0 : 8, 8); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(sum, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 10, 8, 30); c.writeUInt32LE(at, 42); parts.push(h, name, body); dir.push(c, name); at += 30 + name.length + body.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16); return Buffer.concat([...parts, d, e]);
}
export interface ZipEntry { name: string; size: number; read: () => Buffer }
/** Names are only looked at, never used as a place to write to. */
export function readZip(b: Buffer, limit = 256 << 20): ZipEntry[] {
  const broken = () => new Error('This is not a readable .pk3 file.'), e = b.subarray(Math.max(0, b.length - 65557)).lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), end = e + Math.max(0, b.length - 65557); if (e < 0 || end + 22 > b.length) throw broken();
  const n = b.readUInt16LE(end + 10), out: ZipEntry[] = []; let o = b.readUInt32LE(end + 16);
  for (let i = 0; i < n; i++) {
    if (o + 46 > b.length || b.readUInt32LE(o) !== 0x02014b50) throw broken(); const method = b.readUInt16LE(o + 10), csize = b.readUInt32LE(o + 20), size = b.readUInt32LE(o + 24), nl = b.readUInt16LE(o + 28), at = b.readUInt32LE(o + 42), name = b.toString('latin1', o + 46, o + 46 + nl).replace(/\\/g, '/'); o += 46 + nl + b.readUInt16LE(o + 30) + b.readUInt16LE(o + 32);
    if (!name.endsWith('/')) out.push({ name, size, read: () => { if (size > limit) throw new Error('A file in this .pk3 is too large.'); if (at + 30 > b.length) throw broken(); const from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28); if (from + csize > b.length) throw broken(); const raw = b.subarray(from, from + csize); try { return method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }); } catch { throw broken(); } } });
  }
  return out;
}
