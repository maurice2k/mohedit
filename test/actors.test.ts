import { GAME } from './game.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Game } from '../server/paks.ts';
import { Assets } from '../server/assets.ts';
import { parseTik, expandTik, readSkd, withLooks, looksOf } from '../src/core/model.ts';
const root = GAME, skip = !existsSync(root + 'main/Pak0.pk3');
const looks = { weapon: 'Mauser KAR 98K' }, soldier = 'human//german_afrika_private.tik';
test('what an entity asks of its model survives as a key', () => { assert.deepEqual(looksOf(withLooks('a.tik', { weapon: 'A&B=C', anim: undefined })), ['a.tik', { weapon: 'A&B=C' }]); assert.equal(withLooks('a.tik', {}), 'a.tik'); });
test('case blocks choose the parts', () => {
  const t = (l = {}) => parseTik('setup\n{\npath models/x\nskelmodel body.skd\n//*** gear\ncase weapon "none"\n{\nskelmodel empty.skd\n}\ncase weapon "Big Gun" y\n{\nskelmodel belt.skd\n}\n}\ninit\n{\nserver\n{\nweapon "Big Gun"\n}\n}\nanimations\n{\nrun run.skc\nidle idle.skc\n}', l);
  assert.deepEqual(t().parts, ['models/x/body.skd', 'models/x/belt.skd']); assert.deepEqual(t({ weapon: 'none' }).parts, ['models/x/body.skd', 'models/x/empty.skd']); assert.equal(t().anim, 'models/x/idle.skc'); assert.equal(t({ anim: 'run' }).anim, 'models/x/run.skc');
});
test('soldiers stand, whole, with their feet where the animation says', { skip }, () => {
  const game = new Game(root), as = new Assets(game), read = (n: string) => game.read(n)?.toString('latin1') ?? null;
  const tik = parseTik(expandTik(read('models/human/german_afrika_private.tik')!, read), looks), skc = game.read(tik.anim!)!, at = new Map<string, number[]>(); console.log(tik.anim, tik.parts);
  readSkd(game.read(tik.parts[0])!, skc, tik, (n, b) => at.set(n, b.p)); const n = skc.readInt32LE(36), names = skc.readInt32LE(40), of = skc.readInt32LE(92);
  for (const foot of ['bip01 l foot', 'bip01 r foot']) for (let i = 0; i < n; i++) if (skc.toString('latin1', names + i * 32, names + i * 32 + 32).split('\0')[0].toLowerCase() === foot + ' pos') { const want = [0, 4, 8].map(k => skc.readFloatLE(of + i * 16 + k)), got = at.get(foot)!; console.log(foot, want.map(v => v.toFixed(1)).join(), got.map(v => v.toFixed(1)).join()); assert.ok(want.every((v, k) => Math.abs(v - got[k]) < 1), foot); }
  const eyes = at.get('eyes bone')!, head = at.get('bip01 head')!; console.log('eyes - head', eyes.map((v, k) => (v - head[k]).toFixed(1)).join()); 
  const m = as.model(withLooks(soldier, looks))!, h = (m.max[2] - m.min[2]) * m.scale; console.log('height', h, m.min.map(v => v * m.scale), m.max.map(v => v * m.scale), m.surfaces.map(s => s.shader).join()); assert.ok(h > 85 && h < 105, String(h)); assert.ok(m.surfaces.length >= 6);
  for (const f of ['2nd-ranger_private', 'german_wehrmact_soldier']) { const z = as.model(`human/${f}.tik`)!; console.log(f, z.min[2] * z.scale); assert.ok(Math.abs(z.min[2] * z.scale) < 2, f); }
});
