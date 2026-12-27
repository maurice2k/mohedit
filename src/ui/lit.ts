/** Draws a compiled map with the light the compiler baked into it. */
import * as THREE from 'three';
import type { Lit } from '../core/lit.ts';
import type { Assets } from './assets.ts';
import { anglesToMatrix } from '../core/vec.ts';
import { isTool } from '../core/map.ts';
const VERT = `attribute vec2 lm; attribute vec3 light; varying vec2 vUv, vLm; varying vec3 vC; varying float vZ;
#include <clipping_planes_pars_vertex>
void main(){ vUv = uv; vLm = lm; vC = light; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vZ = -mvPosition.z; gl_Position = projectionMatrix * mvPosition;
#include <clipping_planes_vertex>
}`;
/* Measured against the game: picture^(1/gamma) * light * 2, in plain bytes. Its brightness setting only touches the picture. */
export const FRAG = `uniform sampler2D map, lights; uniform float cut, boost, gamma; uniform bool plain, solid; uniform vec3 tint; uniform vec4 fog; uniform float fades; varying vec2 vUv, vLm; varying vec3 vC; varying float vZ;
#include <clipping_planes_pars_fragment>
vec3 bytes(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(0.41666)) - 0.055, step(0.0031308, c)); }
void main(){
#include <clipping_planes_fragment>
if (fog.w > 0.0 && vZ > fog.w) discard; vec4 t = texture2D(map, vUv); if (t.a < cut) discard; vec3 l = texture2D(lights, vLm).rgb * vC * boost; l /= max(1.0, max(l.r, max(l.g, l.b))); gl_FragColor = vec4(pow(bytes(t.rgb), vec3(gamma)) * (plain ? tint : l), solid ? 1.0 : t.a);
if (fog.w > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, fades < 0.0 ? fog.rgb : vec3(fades), clamp(vZ / fog.w, 0.0, 1.0)); }`;
/** Colour and distance, 0 for none. Shared by every material. */
export const FOG = { value: new THREE.Vector4() };
/** Materials that show a picture in the light of a light map. Models carry the doubled light already, so their boost is 1. */
export function litMaterials(as: Assets, atlas: THREE.Texture, gamma: number) {
  const white = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1), mats = new Map<string, THREE.ShaderMaterial>(); white.needsUpdate = true;
  return {
    get(key: string, two: boolean, boost = 2) { const id = key + two + boost; let m = mats.get(id); if (m) return m; const src = as.mat(key, two), i = as.info.get(key), see = i?.blend === 'blend' || i?.blend === 'add' || i?.blend === 'filter'; m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, clipping: true, uniforms: { fog: FOG, /* what adds light fades to black, what takes light away to white */ fades: { value: i?.blend === 'add' ? 0 : i?.blend === 'filter' ? 1 : -1 }, map: { value: white }, lights: { value: atlas }, tint: { value: new THREE.Vector3(...(i?.tint || [1, 1, 1])) }, cut: { value: i?.mask ? 0.5 : 0 }, boost: { value: boost }, gamma: { value: 1 / gamma }, /* Shaders keep other things than transparency in there, such as shine. */ solid: { value: !see }, plain: { value: i?.blend === 'add' || i?.blend === 'filter' } }, side: src.side, transparent: see, depthWrite: !see, blending: src.blending, toneMapped: false }); const k = m; m.onBeforeRender = () => { k.uniforms.map.value = src.map || white; k.uniformsNeedUpdate = true; }; mats.set(id, m); return m; },
    free() { mats.forEach(m => m.dispose()); white.dispose(); }
  };
}
export function litGroup(lit: Lit, as: Assets, gamma = 1): THREE.Group {
  const g = new THREE.Group(), atlas = new THREE.DataTexture(lit.atlas.data, lit.atlas.w, lit.atlas.h, THREE.RGBAFormat); atlas.magFilter = atlas.minFilter = THREE.LinearFilter; atlas.needsUpdate = true; const mats = litMaterials(as, atlas, gamma), mat = mats.get;
  const add = (pos: ArrayLike<number>, uv: ArrayLike<number>, lm: Float32Array, col: Uint8Array, idx: ArrayLike<number>, m: THREE.Material) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pos), 3)); b.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(uv), 2)); b.setAttribute('lm', new THREE.BufferAttribute(lm, 2)); b.setAttribute('light', new THREE.BufferAttribute(col, 3, true)); b.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1)); const x = new THREE.Mesh(b, m); g.add(x); return x; };
  for (const m of lit.meshes) if (m.idx.length && !isTool(m.tex) && !as.helper(m.tex)) add(m.pos, m.uv, Float32Array.from(m.lm), Uint8Array.from(m.col), m.idx, mat(m.tex, m.two));
  const spot = [(lit.pages % (lit.atlas.w / 128) + 0.5) * 128 / lit.atlas.w, (Math.floor(lit.pages / (lit.atlas.w / 128)) + 0.5) * 128 / lit.atlas.h];
  for (const p of lit.props) { const mm = as.models.get(p.model); if (!mm) continue; const r = anglesToMatrix(p.angles), k = p.scale * mm.scale, M = new THREE.Matrix4().set(r[0][0] * k, r[0][1] * k, r[0][2] * k, p.origin[0], r[1][0] * k, r[1][1] * k, r[1][2] * k, p.origin[1], r[2][0] * k, r[2][1] * k, r[2][2] * k, p.origin[2], 0, 0, 0, 1); let at = 0; for (const s of mm.surfaces) { const n = s.pos.length / 3, lm = new Float32Array(n * 2), c = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { lm[i * 2] = spot[0]; lm[i * 2 + 1] = spot[1]; } c.set(p.col.subarray(at, at + n * 3)); at += n * 3; if (as.apart(s.shader)) continue; const x = add(s.pos, s.uv, lm, c, s.idx, mat('*' + s.shader.toLowerCase(), true, 1)); x.matrixAutoUpdate = false; x.matrix.copy(M); } }
  g.userData.free = () => { g.traverse(o => (o as THREE.Mesh).geometry?.dispose()); mats.free(); atlas.dispose(); }; return g;
}
