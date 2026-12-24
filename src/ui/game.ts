/** The running game, as the editor sees it: where the player is, and going there or bringing them here. */
import * as THREE from 'three';
import type { Editor } from './editor.ts';
import type { V3 } from '../core/vec.ts';
import { getJson, post, q } from './api.ts';
export interface Place { p: V3; a: [number, number] }
export interface Status { state: 'off' | 'loading' | 'on' | 'menu'; name: string; place: Place | null; error: string }
const EYE = 82, DEG = 180 / Math.PI;
/** Where the camera is, as a player's position. The game counts looking down as positive. */
export const placeOf = (pos: V3, yaw: number, pitch: number): Place => ({ p: [pos[0], pos[1], pos[2] - EYE], a: [-pitch * DEG, ((yaw * DEG) % 360 + 360) % 360] });
export const viewOf = (g: Place): { pos: V3; yaw: number; pitch: number } => ({ pos: [g.p[0], g.p[1], g.p[2] + EYE], yaw: g.a[1] / DEG, pitch: Math.max(-1.55, Math.min(1.55, -(g.a[0] > 180 ? g.a[0] - 360 : g.a[0]) / DEG)) });

export class GameLink {
  private ed: Editor; private marks: THREE.Group[] = []; private key: () => string; constructor(ed: Editor, key: () => string) { this.ed = ed; this.key = key; }
  /** A player-sized box with an arrow, in the 3D view and the flat ones. */
  show(at: Place | null) {
    if (!this.marks.length) { if (!at) return; for (const s of [this.ed.scene, this.ed.flat]) { const g = new THREE.Group(), m = new THREE.LineBasicMaterial({ color: '#00a8ff', depthTest: false, transparent: true }), box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(32, 32, 94).translate(0, 0, 47)), m), arrow = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, EYE, 56, 0, EYE, 56, 0, EYE, 42, 12, EYE, 56, 0, EYE, 42, -12, EYE], 3)), m); for (const l of [box, arrow]) { l.renderOrder = 10; l.frustumCulled = false; } g.add(box, arrow); s.add(g); this.marks.push(g); } }
    /* not when the camera is in the player's head */ const near = !!at && Math.hypot(at.p[0] - this.ed.pos[0], at.p[1] - this.ed.pos[1], at.p[2] + EYE - this.ed.pos[2]) < 64; for (const [i, g] of this.marks.entries()) { g.visible = !!at && !(i === 0 && near); if (at) { g.position.set(...at.p); g.rotation.z = at.a[1] / DEG; } } this.ed.redraw();
  }
  status() { return getJson<Status>('game/status'); }
  /** The spot to stand on below the camera, so a player does not start with a fall. */
  here(stand: boolean): Place { const e = this.ed, a = placeOf(e.pos, e.yaw, e.pitch); if (stand) { const h = e.world.pick(e.pos, [0, 0, -1], { real: true }); if (h) a.p[2] = h.p[2] + 1; } return a; }
  play(name: string, dm: boolean, at: Place | null) { return post('play?' + q({ name, key: this.key(), dm: dm ? '1' : '0' }), at ? JSON.stringify(at) : ''); }
  bring() { return post('game/go?' + q({ fly: '1' }), JSON.stringify(this.here(false))); }
  visit(at: Place) { const v = viewOf(at), e = this.ed; if (this.marks[0]) this.marks[0].visible = false; e.setView('3d'); e.pos = v.pos; e.yaw = v.yaw; e.pitch = v.pitch; e.redraw(); }
  reload(name: string) { return post('game/reload?' + q({ name, key: this.key() })); }
}
