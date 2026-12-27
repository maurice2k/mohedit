/** Pictures that always face the viewer: the halos around lamps, flames. The game turns them to the camera in every frame. */
import * as THREE from 'three';
import type { ModelMesh } from '../core/model.ts';
import type { V3 } from '../core/vec.ts';
import type { Assets } from './assets.ts';
import { FOG, FRAG } from './lit.ts';
export interface Turn { key: string; mid: V3; half: number }
/** The parts of a model that face the viewer: their middle and half their side. */
export function turnsOf(m: ModelMesh, as: Assets): Turn[] {
  const r: Turn[] = []; for (const s of m.surfaces) { const key = '*' + s.shader.toLowerCase(), n = s.pos.length / 3; if (!n || !as.info.get(key)?.turn) continue; const mid: V3 = [0, 0, 0]; for (let i = 0; i < s.pos.length; i++) mid[i % 3] += s.pos[i] / n; r.push({ key, mid, half: Math.hypot(s.pos[0] - mid[0], s.pos[1] - mid[1], s.pos[2] - mid[2]) * Math.SQRT1_2 }); } return r;
}
/* The square is parallel to the screen. A halo comes towards the viewer by half its side, so that it does not stick in its lamp, but never nearer than 4 units. */
const VERT = `attribute vec4 spot; uniform float step1; varying vec2 vUv, vLm; varying vec3 vC; varying float vZ;
#include <clipping_planes_pars_vertex>
void main(){ vUv = vec2(uv.x, 1.0 - uv.y); vLm = vec2(0.5); vC = vec3(1.0); vec4 mvPosition = modelViewMatrix * vec4(spot.xyz, 1.0); float far = length(mvPosition.xyz); bool flatView = projectionMatrix[3][3] == 1.0;
vec3 to = flatView ? vec3(0.0, 0.0, 1.0) : -mvPosition.xyz / max(far, 0.001); mvPosition.xyz += to * step1 * (flatView ? spot.w : clamp(far - 4.0, 0.0, spot.w)); mvPosition.xy += position.xy * spot.w; vZ = -mvPosition.z; gl_Position = projectionMatrix * mvPosition;
#include <clipping_planes_vertex>
}`;
/** The game's brightness setting, 1 while no light is shown. */
export const GAMMA = { value: 1 };
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); black.needsUpdate = true;
/** `spots`: x, y, z and half the side for each. */
export function halo(key: string, spots: number[], as: Assets): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), src = as.mat(key, true), i = as.info.get(key), add = i?.blend === 'add'; g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from(spots), 4)); g.instanceCount = spots.length / 4;
  const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, clipping: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: src.blending, toneMapped: false, uniforms: { step1: { value: i?.turn === 'halo' ? 1 : 0 }, fog: FOG, fades: { value: add ? 0 : -1 }, map: { value: black }, lights: { value: white }, cut: { value: i?.mask ? 0.5 : 0 }, boost: { value: 1 }, gamma: GAMMA, tint: { value: new THREE.Vector3(...(i?.tint || [1, 1, 1])) }, solid: { value: false }, plain: { value: true } } });
  m.onBeforeRender = () => { m.uniforms.map.value = src.map || black; m.uniformsNeedUpdate = true; }; const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = 5; return x;
}
