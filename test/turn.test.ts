import { test } from 'node:test'; import assert from 'node:assert/strict'; import { parseShaders } from '../src/core/shader.ts';
test('halos and sprites are told apart from other deformations', () => {
  const s = parseShaders('a\n{\ndeformVertexes lightglow\n{\nmap x.tga\nblendfunc add\n}\n}\nb\n{\ndeformVertexes autosprite\n}\nc\n{\ndeformVertexes autosprite2\n}\nd\n{\ndeformVertexes flap s 32 sin 0 4 0 .3\n}\n');
  assert.deepEqual(s.map(x => x.turn), ['halo', 'sprite', undefined, undefined]); assert.equal(s[0].blend, 'add');
});
