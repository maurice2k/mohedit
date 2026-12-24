import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyOf, scriptFog, colorOf } from '../src/core/sky.ts';
test('sky shaders name a box and clouds', () => {
  assert.deepEqual(skyOf('textures/sky/a\n{\nsurfaceparm sky\nskyParms env/night 512 -\n{\nmap textures/sky/clouds.tga\nblendFunc add\ntcMod scroll .005 .003\ntcMod scale 3 2\n}\n}'), { box: 'env/night', layers: [{ img: 'textures/sky/clouds.tga', add: true, scale: [3, 2] }] });
  assert.equal(skyOf('x\n{\nsurfaceparm sky\n}'), null);
});
test('scripts set fog in several ways', () => {
  assert.deepEqual(scriptFog('$world farplane 0\n// $world farplane 9\n$world farplane 6500\n$world farplane_color (0.675 0.663 0.651)', 'a'), { d: 6500, c: [0.675, 0.663, 0.651], from: 'a' });
  assert.deepEqual(scriptFog('level.farplane = 800\t//original 1600\nlevel.farplane_color = ".1 .1 .2"\n$world farplane level.farplane\n$world farplane_color level.farplane_color', 'b'), { d: 800, c: [0.1, 0.1, 0.2], from: 'b' });
  assert.deepEqual(scriptFog('//*** a\nif (getcvar(g_ddayfog) == "2")\n{\n$world farplane 2000\n}\nelse\n{\n$world farplane 3500\n}\n//*** b */\n$world farplane_color (.62 .62 .61)', 'd'), { d: 3500, c: [0.62, 0.62, 0.61], from: 'd' });
  assert.equal(scriptFog('main:\nend', 'c'), null); assert.equal(colorOf('1 2'), null);
});
