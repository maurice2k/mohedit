import { GAME, needsGame } from './game.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLit } from '../src/core/lit.ts';
import { Game } from '../server/paks.ts';
import { Assets } from '../server/assets.ts';
const g = needsGame.skip ? null! : new Game(GAME), a = g && new Assets(g);
for (const n of ['mohdm1', 'mohdm2', 'mohdm3', 'mohdm4', 'mohdm5', 'mohdm6', 'mohdm7']) test(`${n}: every surface and model has its light`, needsGame, () => {
  const l = readLit(g.read(`maps/dm/${n}.bsp`)!); assert.ok(l.pages > 5 && l.meshes.length > 20); for (const m of l.meshes) { const v = m.pos.length / 3; assert.equal(m.lm.length, v * 2); assert.equal(m.col.length, v * 3); assert.ok(m.idx.every(i => i < v)); assert.ok(m.lm.every(x => x > -0.01 && x < 1.01)); }
  for (const p of l.props) { const m = a.model(p.model); if (m) assert.equal(p.col.length, m.surfaces.reduce((s, x) => s + x.pos.length, 0), p.model); }
});
