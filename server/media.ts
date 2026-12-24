/** Sounds to choose and to listen to, and the animations of models, out of the game's files. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listDir, readEntry, type Game } from './paks.ts';
import { animNames, families, soundNames, type Sound } from '../src/core/media.ts';
export class Media {
  game: Game; private lists = new Map<string, Sound[]>(); private moves = new Map<string, string[]>();
  constructor(game: Game) { this.game = game; }
  /** Most of what is spoken lies in main/sound as single files. */
  private open: Map<string, string> | null = null; private loose() { if (this.open) return this.open; const dir = join(this.game.dir, 'main/sound'); return this.open = new Map(listDir(dir, /\.(wav|mp3)$/i).map(f => ['sound/' + f.path.toLowerCase(), 'sound/' + f.path])); }
  /** All names of the game, then the sound files themselves. A pak a map came from may have more. */
  sounds(pak = ''): Sound[] {
    const had = this.lists.get(pak); if (had) return had; const by = new Map<string, Sound>(), from = pak ? this.game.paks.find(p => p.name === pak) : null, texts = [...(from ? [...from.files].filter(([k]) => /^ubersound\/.*\.scr$/.test(k)).map(([, e]) => readEntry(e)) : []), ...['ubersound/ubersound.scr', 'ubersound/uberdialog.scr'].map(n => this.game.read(n))];
    for (const t of texts) if (t) for (const s of soundNames(t.toString('latin1'))) if (!by.has(s.name.toLowerCase())) by.set(s.name.toLowerCase(), s); const raw = new Map<string, Sound>(); for (const p of this.game.paks) if (p.stock || p === from) for (const [k, e] of p.files) if (/^sound\/.*\.(wav|mp3)$/.test(k)) raw.set(k, { name: e.name, file: e.name, raw: true }); for (const [k, f] of this.loose()) if (!raw.has(k)) raw.set(k, { name: f, file: f, raw: true });
    for (const s of families([...by.values()])) by.set(s.name.toLowerCase(), s); const l = [...by.values(), ...raw.values()].map(s => ({ s, k: (s.raw ? '2' : /dialog/i.test(s.file) ? '1' : '0') + s.name.toLowerCase() })).sort((a, b) => a.k < b.k ? -1 : 1).map(x => x.s); this.lists.set(pak, l); return l;
  }
  /** The bytes of a sound, by one of the names above or its file. */
  play(name: string, pak = ''): { data: Buffer; type: string } | null { const k = name.toLowerCase().replace(/\\/g, '/'), s = this.sounds(pak).find(x => x.name.toLowerCase() === k), f = s ? s.file : k; if (!/^sound\/[^\0]*\.(wav|mp3)$/i.test(f)) return null; const own = this.loose().get(f.toLowerCase()), b = this.game.read(f, pak) || (own ? readFileSync(join(this.game.dir, 'main', own)) : null); return b && { data: b, type: /\.mp3$/i.test(f) ? 'audio/mpeg' : 'audio/wav' }; }
  /** `model` as entities have it, such as human/german_wehrmact_soldier.tik. */
  anims(model: string, pak = ''): string[] { const k = ('models/' + model.replace(/\?.*$/, '').replace(/^models\//i, '')).replace(/\/+/g, '/'), key = pak + '|' + k.toLowerCase(), had = this.moves.get(key); if (had) return had; const read = (n: string) => this.game.read(n, pak)?.toString('latin1') ?? null, t = /\.tik$/i.test(k) ? read(k) : null, l = t ? animNames(t, read) : []; this.moves.set(key, l); return l; }
}
