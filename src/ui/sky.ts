/** The sky as the game draws it: a box of six pictures around the eye, with clouds on a dome before it. The clouds stand still. */
import * as THREE from 'three';
import { getJson, q } from './api.ts';
import { image } from './assets.ts';
interface Found { sides: ({ path: string; pak: string } | null)[]; layers: { path: string; pak: string; add: boolean; scale: [number, number] }[] }
const VERT = 'varying vec2 vUv; varying vec3 vD; void main(){ vUv = uv; vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/* rt, lf, bk, ft, up, dn: where a picture's right and top point */
const SIDES: [number[], number[], number[]][] = [[[1, 0, 0], [0, -1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [-1, 0, 0], [0, 0, 1]], [[0, 0, 1], [0, -1, 0], [-1, 0, 0]], [[0, 0, -1], [0, -1, 0], [1, 0, 0]]], R = 2000;
export class Sky {
  group = new THREE.Group(); private key = ''; private redraw: () => void; private gamma = { value: 1 };
  constructor(redraw: () => void) { this.redraw = redraw; }
  /** Tries the given shaders in order; the first with a sky is shown. */
  async load(names: string[], pak: string, gamma: number) {
    this.gamma.value = 1 / gamma; const key = pak + '|' + names.join(); if (key === this.key) return; this.key = key; this.clear(); let f: Found | null = null; for (const name of names) if ((f = await getJson<Found | null>('sky?' + q({ name, pak })).catch(() => null))) break; if (!f || key !== this.key) return;
    const tex = async (p: { path: string; pak: string }, wrap: THREE.Wrapping) => { const i = await image(p.path, p.pak), t = new THREE.DataTexture(i.data, i.w, i.h, THREE.RGBAFormat); t.wrapS = t.wrapT = wrap; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
    const quad = ([n, r, u]: (typeof SIDES)[0], m: THREE.Material, order: number) => { const g = new THREE.BufferGeometry(), p: number[] = []; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let k = 0; k < 3; k++) p.push((n[k] + r[k] * x + u[k] * y) * R); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = order; return x; };
    const base = { vertexShader: VERT, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }, made: THREE.Mesh[] = [];
    await Promise.all(f.sides.map(async (s, i) => { if (!s) return; const map = await tex(s, THREE.ClampToEdgeWrapping); made.push(quad(SIDES[i], new THREE.ShaderMaterial({ ...base, uniforms: { map: { value: map }, gamma: this.gamma }, fragmentShader: 'uniform sampler2D map; uniform float gamma; varying vec2 vUv; void main(){ gl_FragColor = vec4(pow(texture2D(map, vUv).rgb, vec3(gamma)), 1.0); }' }), -100)); }));
    for (const [i, l] of f.layers.entries()) { const map = await tex(l, THREE.RepeatWrapping), m = new THREE.ShaderMaterial({ ...base, transparent: false, blending: l.add ? THREE.CustomBlending : THREE.NoBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { map: { value: map }, gamma: this.gamma, scale: { value: new THREE.Vector2(...l.scale) } },
      /* a dome 512 above the eye on a ball of radius 4096 */
      fragmentShader: `uniform sampler2D map; uniform float gamma; uniform vec2 scale; varying vec3 vD;
void main(){ vec3 d = normalize(vD); float r = 4096.0, h = 512.0; vec3 p = d * (sqrt(d.z * d.z * r * r + 2.0 * r * h + h * h) - d.z * r); p.z += r; p = normalize(p); vec2 st = acos(clamp(p.xy, -1.0, 1.0)) * scale; gl_FragColor = vec4(pow(texture2D(map, st).rgb, vec3(gamma)), 1.0); }` }); for (const s of SIDES) made.push(quad(s, m, -99 + i)); }
    if (key !== this.key) { made.forEach(drop); return; } this.group.add(...made); this.redraw();
  }
  private clear() { for (const m of [...this.group.children] as THREE.Mesh[]) { this.group.remove(m); drop(m); } }
}
const drop = (m: THREE.Mesh) => { const k = m.material as THREE.ShaderMaterial; (k.uniforms.map.value as THREE.Texture).dispose(); k.dispose(); m.geometry.dispose(); };
