<script lang="ts">
  import { texturesOf } from '../core/space.ts';
  import type { Editor } from './editor.ts';
  import { ui, kb } from './state.svelte.ts';
  import { broken } from '../core/space.ts';
  import Num from './Num.svelte';
  import Keys from './Keys.svelte';
  import Curves from './Curves.svelte';
  import Doubles from './Doubles.svelte';
  import More from './More.svelte';
  import Shape from './Shape.svelte';
  import Terrain from './Terrain.svelte';
  import Mason from './Mason.svelte';
  import Thing from './Thing.svelte';
  import { isThing, sortOut } from '../core/placed.ts';
  import type { Gap } from '../core/cutwall.ts';
  import { SHAPES, type Shape as Form } from '../core/shapes.ts';
  import { get, touched, DETAIL, type Brush, type Entity, type Smart } from '../core/map.ts';
  import * as B from '../core/building.ts';
  import { solid } from '../core/geom.ts';
  let { ed }: { ed: Editor } = $props();
  let cls = $state('');
  const s = $derived.by(() => { void ui.rev; const d = ed.doc, sel = d.selected(), one = sel.length === 1 ? sel[0] : null, ents = new Set(sel.filter(o => o.t !== 'ent').map(o => (o as Brush).ent)); return { sel, one, face: d.sel.face, faces: d.sel.faces.length, part: d.sel.part?.ref || null, ent: one?.t === 'ent' ? one : ents.size === 1 && !ents.has(d.world) ? d.objs.get([...ents][0]) as Entity : null, brushes: sel.filter((o): o is Brush => o.t === 'brush'), world: d.objs.get(d.world) as Entity | undefined, box: ed.world.selBox(d.sel), group: sel.length && sel[0].g && sel.every(o => o.g?.id === sel[0].g!.id) ? sel[0].g : null, gap: ed.gapSelected(), wall: sel[0]?.cut && sel.every(o => o.cut?.w.id === sel[0].cut!.w.id) ? sel[0].cut.w : null, inner: !!sel[0]?.g && ed.inside(sel[0].g.id) }; });
  const b = $derived(s.one?.t === 'smart' ? s.one as Smart : null), face = $derived.by(() => { const o = s.face && ed.doc.objs.get(s.face.id); return o?.t === 'brush' ? o.faces[s.face!.face] : null; });
  const set = (label: string, fn: (d: B.Building) => void) => ed.smart(b!.id, label, x => { fn(x); });
  const op = $derived(b && s.part?.o !== undefined ? b.data.open.find(o => o.id === s.part!.o) : null), fr = $derived(b && s.part?.k ? B.frame(b.data, s.part.k) : null), stair = $derived(b && s.part?.stair !== undefined ? b.data.stairs.find(x => x.id === s.part!.stair) : null);
  const opening = (k: 'w' | 'h' | 'sill', v: number) => set('Change opening', d => { const o = d.open.find(x => x.id === op!.id)!, f = B.frame(d, o.k)!, t = B.fitOpening(d, { ...o, [k]: v }, f); if (B.clash(d, t, f)) ui.error = 'Another opening is in the way.'; else Object.assign(o, t); });
  const addOpening = (kind: 'door' | 'window') => { let id = 0; ed.smart(b!.id, 'Add ' + kind, d => { const k = s.part!.k!, f = B.frame(d, k)!, win = kind === 'window'; for (let i = 0; i < 200; i++) { const u = (f.lo + f.hi) / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 8, t = B.fitOpening(d, { id: 0, k, kind, u: Math.round(u / 8) * 8, w: win ? 64 : 56, h: win ? 64 : 104, sill: win ? 40 : 0, ...(!win && ui.leaf.on ? { leaf: { tex: ui.leaf.tex } } : {}) }, f); if (t.w >= 24 && !B.clash(d, t, f)) { id = d.n++; d.open.push({ ...t, id }); return { k, o: id }; } } ui.error = 'No room left on this wall.'; }); };
  const size = $derived(s.box ? s.box.max.map((v, i) => Math.round((v - s.box!.min[i]) * 8) / 8) : []), detail = $derived(s.brushes.length > 0 && s.brushes.every(o => o.faces.some(f => f.c & DETAIL || /\+surfaceparm detail/.test(f.ext))));
  const groups = $derived.by(() => { void ui.rev; return [...ed.as.classes.values()].filter(c => !c.min).map(c => c.name); });
  const thing = $derived(isThing(s.one) ? s.one : null), can = $derived((void ui.rev, !ui.edit && sortOut(ed.doc, ed.doc.sel.ids).blocks.length));
  /** What blocks can do in the game, in plain words. Any other kind goes by its name. */
  const DOES: [string, string][] = [['func_rotatingdoor', 'Door that turns'], ['func_door', 'Door that slides'], ['func_window', 'Window that breaks']]; let other = $state(false);
  const does = (v: string) => { other = v === '?'; if (other) return; if (!v) return ed.toWorld(); if (s.ent) ed.setKey(s.ent.id, 'classname', v); else ed.makeEntity(v); };
  const pic = (c: HTMLCanvasElement, n: string) => { ed.as.thumb(n, c); };
  /** The textures of what is selected, the most used first and those nobody sees last. */
  const wears = $derived.by((): [string, number][] => { void ui.rev; const d = ed.doc, m = new Map<string, number>(), names = d.sel.faces.length ? d.sel.faces.flatMap(f => { const o = d.objs.get(f.id); return o?.t === 'brush' && o.faces[f.face] ? [o.faces[f.face].tex] : []; }) : d.selected().slice(0, 2000).flatMap(o => texturesOf(o)); for (const t of names) m.set(t, (m.get(t) || 0) + 1); const plain = (t: string) => +/^common\//i.test(t); return [...m].sort((a, b) => plain(a[0]) - plain(b[0]) || b[1] - a[1]); });
  const ICON: Record<Form, string> = { box: 'M6 11 16 6 26 11V22L16 27 6 22ZM6 11 16 16 26 11M16 16V27', free: 'M5 8H18V15H27V26H5Z', ramp: 'M4 25H28V8ZM4 25', round: 'M7 9A9 3.5 0 0 0 25 9 9 3.5 0 0 0 7 9V23A9 3.5 0 0 0 25 23V9', cone: 'M16 5 7 23A9 3.5 0 0 0 25 23Z', pyramid: 'M16 5 5 22 16 27 27 22ZM16 5V27', arch: 'M4 26V7H28V26H24A8 9 0 0 0 8 26Z' };
  void touched; void solid;
  const PIC = { copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3', carve: 'M2.5 2.5h11v11h-11zM8 13.5V8h5.5', gone: 'M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9' };
  const on = $derived(ui.scope === 'face' ? s.faces > 1 || (!s.faces && s.sel.length) ? 'faces' : 'face' : ui.scope === 'object' ? 'object' : s.group || s.sel.length < 2 ? 'group' : 'selection');
</script>
{#snippet leaf(l: B.Leaf | null, put: (l: B.Leaf | null) => void)}
  <label class="check"><input data-leaf type="checkbox" checked={!!l} onchange={e => put(e.currentTarget.checked ? { tex: ui.leaf.tex, double: ui.leaf.double, right: ui.leaf.right } : null)} />Door that opens</label>
  {#if l}<div class="leafs">{#each [...new Set([l.tex, ...B.DOORS])] as t (t)}<button title={t} aria-label={t} aria-pressed={l.tex === t} onclick={() => put({ ...l, tex: t })}><canvas width="40" height="80" use:pic={t}></canvas></button>{/each}</div>
    <label class="check"><input type="checkbox" checked={!!l.double} onchange={e => put({ ...l, double: e.currentTarget.checked })} />Two doors that open together</label>{#if !l.double}<label class="check"><input type="checkbox" checked={!!l.right} onchange={e => put({ ...l, right: e.currentTarget.checked })} />Hinges on the other side</label>{/if}{/if}
{/snippet}
{#snippet tool(id: string, name: string, d: string, go: () => void)}<button {id} class="sq" aria-label={name} title={name} onclick={go}><svg viewBox="0 0 16 16"><path {d} /></svg></button>{/snippet}
{#snippet grp()}
  {#if s.group}{#key s.group.id + s.group.name}<label class="gname">Group <input id="groupname" value={s.group.name} onchange={e => ed.rename(s.group!.id, e.currentTarget.value)} /></label>{/key}
    <p>{#if s.inner}One part of the group. Dragging moves the whole group; {kb('Option+drag')} moves only this part.{:else}{s.sel.length} parts. Click again to pick one part.{/if}</p>
    <div class="acts">{#if s.inner}<button onclick={() => ed.select(ed.members(s.group!.id))}>Whole group</button>{/if}<button id="ungroup" onclick={() => ed.ungroup()}>Ungroup</button></div>
  {:else if s.sel.length > 1}<div class="acts"><button id="group" class="main" onclick={() => ed.group()}>Group these</button></div>{/if}
{/snippet}
{#snippet worn()}{#if wears.length}<div class="worn">{#each wears.slice(0, 12) as [t, n] (t)}<button data-worn={t} title={`${t}\nClick to paint with it`} aria-pressed={ui.tex === t} onclick={() => { ui.tex = t; }}><canvas width="64" height="64" use:pic={t}></canvas><span><b>{t.replace(/^.*\//, '')}</b><small>{t.replace(/\/[^/]*$/, '')}{n > 1 ? `, ${n} sides` : ''}</small></span></button>{/each}{#if wears.length > 12}<p>and {wears.length - 12} more</p>{/if}</div>{/if}{/snippet}
{#snippet tex(list = true)}
  {@const fine = (void ui.rev, ed.sharpness())}
<section>
  <h3>Texture <span class="mut">on the {on}</span></h3>
  {#if list}{@render worn()}{/if}
  <div class="ln"><span class="lb">Repeat</span><input aria-label="Repeat across" inputmode="decimal" value={ui.repeat[0]} onchange={e => { const v = Number(e.currentTarget.value); if (v > 0) ui.repeat[0] = v; }} />×<input aria-label="Repeat down" inputmode="decimal" value={ui.repeat[1]} onchange={e => { const v = Number(e.currentTarget.value); if (v > 0) ui.repeat[1] = v; }} /></div>
  <div class="ln"><span class="lb">Align</span><button id="fit" title={`Stretches the picture over the ${on}`} onclick={() => ed.fitFace()}>Fit</button><button id="align" title="Same size everywhere, running on from part to part" onclick={() => ed.alignFaces()}>Line up</button><button id="retex" title="Normal size and position again" onclick={() => ed.resetTexture()}>Reset</button></div>
  {#if fine !== null}<div class="ln" title="More light points on these faces. Compiling takes longer."><label class="lb" for="sharp">Shadows</label><select id="sharp" aria-label="Shadow edges" value={String(fine)} onchange={e => ed.sharpen(Number(e.currentTarget.value))}><option value="0">Normal</option><option value="8">Sharp</option><option value="4">Very sharp</option>{#if ![0, 4, 8].includes(fine)}<option value={String(fine)}>Every {fine} units</option>{/if}</select></div>{/if}
</section>{/snippet}
{#if ui.held || (ui.tool === 'entity' && !s.sel.length)}<Thing {ed} />{:else}
{#if ui.tool === 'block'}<section>
  <h2>New block</h2><div class="shapes">{#each SHAPES as [k, n] (k)}<button data-shape={k} aria-pressed={ui.shape === k} onclick={() => { ui.shape = k; }}><svg viewBox="0 0 32 32" aria-hidden="true"><path d={ICON[k]} /></svg>{n}</button>{/each}</div>
  {#if ui.shape === 'round' || ui.shape === 'cone' || ui.shape === 'arch'}<Num label="Sides" value={ui.sides} step={2} min={4} max={32} set={v => { ui.sides = Math.round(v); }} />{/if}
  <p>{ui.shape === 'free' ? 'Click corner by corner. Walls catch on right angles. The first corner catches the mouse: click there to close the outline.' : ui.shape === 'ramp' ? 'Drag its area. Press R to turn it while you set the height.' : ui.shape === 'arch' ? 'Drag its width and depth. It is open below, so it fits over a passage.' : 'Drag its area, then set the height.'}</p>
  <p>To reshape any block later: Push face moves a side, Cut slices off a corner.</p>
</section>{/if}
{#if ui.tool === 'door' || ui.tool === 'window'}
  {@const k = ui.tool as 'door' | 'window'}
  <section>
  <h2>New {k}</h2><Num label="Width" value={ui.hole[k].w} step={8} min={24} max={512} set={v => { ui.hole[k].w = v; }} /><Num label="Height" value={ui.hole[k].h} step={8} min={24} max={512} set={v => { ui.hole[k].h = v; }} />{#if k === 'window'}<Num label="Sill height" value={ui.hole.window.sill} step={4} min={4} max={256} set={v => { ui.hole.window.sill = v; }} />{/if}
  <label class="check"><input id="frame" type="checkbox" bind:checked={ui.frame} />Frame, when the wall is not part of a building</label>
  {#if ui.frame}<p>Frame texture: {ui.frameTex}</p><div class="acts"><button disabled={ui.frameTex === ui.tex} onclick={() => { ui.frameTex = ui.tex; }}>Use the chosen texture</button></div>{/if}
  {#if k === 'door'}{@render leaf(ui.leaf.on ? ui.leaf : null, l => { if (l) Object.assign(ui.leaf, { on: true, tex: l.tex, double: !!l.double, right: !!l.right }); else ui.leaf.on = false; })}{/if}
</section>{/if}
{#if ui.tool === 'curve'}<Curves {ed} />{/if}
{#if ui.tool === 'mason' || s.one?.t === 'stones'}<Mason {ed} />{#if s.group}<section>{@render grp()}</section>{/if}{#if s.one?.t === 'stones'}<section><div class="acts" style="margin-top:0"><button onclick={() => ed.startSave()}>Save as object…</button></div></section>{/if}{#if s.one}<Shape {ed} upright />{/if}
{:else if ui.tool === 'terrain'}<Terrain {ed} />
{:else if !s.sel.length && ui.edit}
  <section><h2>{ui.edit.name}</h2><span class="mut">Nothing selected</span></section><section><p>Click a block to change it, or draw new ones with the tools on the left. Textures work too.</p><p>The dimmed map around it is only there to look at.</p></section>
{:else if !s.sel.length}
  <section><h2>Map settings</h2><span class="mut">Nothing selected</span></section>
  {#if s.world}<section><Keys {ed} ent={s.world} /></section>{/if}
  {@const bad = (void ui.rev, [...ed.doc.objs.values()].filter(broken).map(o => o.id))}
  {#if bad.length}<section><p id="broken">{bad.length === 1 ? '1 block in this map is' : `${bad.length} blocks in this map are`} not closed on all sides. The game leaves {bad.length === 1 ? 'it' : 'them'} out, and so does this view.</p><div class="acts"><button id="pickbroken" onclick={() => ed.select(bad)}>Select {bad.length === 1 ? 'it' : 'them'}</button></div></section>{/if}
  <Doubles {ed} />
  {@const hex = (c: number[]) => '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}
  <section><h3>Fog</h3>
  <Num label="Hides beyond" value={ui.fog?.d ?? 0} step={250} min={0} max={60000} set={v => ed.setFog(v, ui.fog?.c ?? null)} />
  {#if ui.fog}<div class="row"><label for="fogc">Color</label><input id="fogc" type="color" value={hex(ui.fog.c)} onchange={e => { const h = e.currentTarget.value; ed.setFog(ui.fog!.d, [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]); }} /></div>{/if}
  {#if ui.fog?.from}<p>This fog comes from {ui.fog.from}. Your own compiled map does not run that script.</p><div class="acts"><button id="keepfog" onclick={() => ed.setFog(ui.fog!.d, ui.fog!.c)}>Keep this fog in the map</button></div>{:else if !ui.fog}<p>0 means no fog. Shows in Live and Compiled light.</p>{/if}</section>
{:else if thing}<Thing {ed} ent={thing} group={s.group ? grp : undefined} /><Shape {ed} />
{:else if face && s.face}
  <section><h2>{s.faces > 1 ? `${s.faces} faces` : 'Face'}</h2>{@render worn()}
  <Num label="Move sideways" value={face.shift[0]} step={ui.grid} set={v => ed.editFace(f => ({ ...f, shift: [v, f.shift[1]] }))} /><Num label="Move up" value={face.shift[1]} step={ui.grid} set={v => ed.editFace(f => ({ ...f, shift: [f.shift[0], v] }))} />
  <Num label="Turn" value={face.rot} step={15} set={v => ed.editFace(f => ({ ...f, rot: ((v % 360) + 360) % 360 }))} /><Num label="Width scale" value={face.scale[0]} step={0.125} min={-64} max={64} set={v => v && ed.editFace(f => ({ ...f, scale: [v, f.scale[1]] }))} /><Num label="Height scale" value={face.scale[1]} step={0.125} min={-64} max={64} set={v => v && ed.editFace(f => ({ ...f, scale: [f.scale[0], v] }))} />
  </section>
  {@render tex(false)}
{:else if s.gap}
  {@const { w, g } = s.gap}
  {@const change = (fn: (g: Gap) => Gap) => ed.editGap(w.id, g.i, fn)}
  <section><h2>{g.kind === 'door' ? 'Door' : 'Window'}</h2><p>Drag it along the wall. Removing it closes the wall as it was.</p>
  <Num label="Width" value={g.w} step={8} min={24} max={512} set={v => change(x => ({ ...x, w: v }))} /><Num label="Height" value={g.h} step={8} min={24} max={512} set={v => change(x => ({ ...x, h: v }))} />{#if g.kind === 'window'}<Num label="Lower edge" value={g.z} step={4} set={v => change(x => ({ ...x, z: v, p: [x.p[0], x.p[1], x.p[2] + v - x.z] }))} />{/if}
  <label class="check"><input type="checkbox" checked={g.frame} onchange={e => { const on = e.currentTarget.checked; change(x => ({ ...x, frame: on })); }} />Frame</label>
  {#if g.kind === 'door'}{@render leaf(g.leaf || null, l => change(x => { const n = { ...x }; if (l) n.leaf = { tex: l.tex, ...(l.double ? { double: true } : {}), ...(l.right ? { right: true } : {}) }; else delete n.leaf; return n; }))}{/if}
  <div class="acts"><button id="ungap" onclick={() => ed.editGap(w.id, g.i, () => null)}>Remove {g.kind}, close the wall</button></div></section>
{:else if b && op}
  {@const c = fr ? B.fitOpening(b.data, op, fr) : op}
  <section><h2>{op.kind === 'door' ? 'Door' : 'Window'}</h2><p>Drag it along the wall. The wall around it is rebuilt.</p>
  <Num label="Width" value={c.w} step={8} min={24} max={512} set={v => opening('w', v)} /><Num label="Height" value={c.h} step={8} min={24} max={512} set={v => opening('h', v)} />{#if op.kind === 'window'}<Num label="Sill height" value={c.sill} step={4} min={4} max={256} set={v => opening('sill', v)} />{/if}
  {#if op.kind === 'door'}{@render leaf(op.leaf || null, l => set('Change door', d => { const o = d.open.find(x => x.id === op!.id)!; if (l) o.leaf = { tex: l.tex, ...(l.double ? { double: true } : {}), ...(l.right ? { right: true } : {}) }; else delete o.leaf; }))}{/if}
  <div class="acts"><button onclick={() => ed.remove()}>Remove {op.kind}, close the wall</button><button onclick={() => ed.select([b!.id])}>Whole building</button></div></section>
{:else if b && stair}
  <section><h2>Stairs</h2><p>{Math.ceil((b.data.h + 8) / 8)} steps of 8 units. The opening above follows.</p>
  <Num label="Width" value={stair.w} step={8} min={32} max={256} set={v => set('Stair width', d => { const x = d.stairs.find(x => x.id === stair!.id)!, w = x.w; x.w = v; if (!B.stairsOk(d, x)) { x.w = w; ui.error = 'There is no room for wider stairs.'; } })} />
  <div class="acts"><button onclick={() => ed.remove()}>Delete</button><button onclick={() => ed.select([b!.id])}>Whole building</button></div></section>
{:else if b && s.part?.k && fr}
  <section><h2>{s.part.k[0] === 'i' ? 'Inner wall' : `Wall, floor ${fr.s + 1}`}</h2><p>{Math.round(fr.L)} units long. Drag it to push it in or out.</p>
  <div class="acts"><button onclick={() => addOpening('door')}>Add door</button><button onclick={() => addOpening('window')}>Add window</button>{#if s.part.k[0] === 'i'}<button onclick={() => ed.remove()}>Delete</button>{/if}<button onclick={() => ed.select([b!.id])}>Whole building</button></div></section>
{:else if b}
  {@const d = b.data}
  <section><div class="head"><h2>Building</h2>{@render tool('copy', 'Duplicate', PIC.copy, () => ed.duplicate())}{@render tool('gone', 'Delete', PIC.gone, () => ed.remove())}</div>{@render grp()}<p>{d.pts.length} outer walls, {B.brushesOf(d).length} blocks. Drag the roof or a floor to move it.</p></section><section><h3>Textures</h3>{@render worn()}</section>
  <section>  <Num label="Floors" value={d.st} min={1} max={8} set={v => set('Floors', x => { x.st = Math.round(v); })} /><Num label="Room height" value={d.h} step={8} min={96} max={256} set={v => set('Room height', x => { x.h = v; })} /><Num label="Wall thickness" value={d.t} step={4} min={8} max={48} set={v => set('Wall thickness', x => { if (B.outlineOk(x.pts, v)) x.t = v; })} /><Num label="Base height" value={d.z} step={ui.grid} set={v => set('Base height', x => { x.z = v; })} />
  </section><section><h3>Roof</h3><div class="seg">{#each [['flat', 'Flat'], ['gable', 'Gable'], ['hip', 'Hip']] as [k, n]}<button aria-pressed={d.roof === k} disabled={!B.roofOk(d, k)} onclick={() => set('Roof', x => { x.roof = k as 'flat'; })}>{n}</button>{/each}</div>
  {#if d.roof !== 'flat'}<div style="margin-top:8px"><Num label="Roof height" value={d.rh} step={16} min={32} max={512} set={v => set('Roof height', x => { x.rh = v; })} /></div>{/if}{#if !B.roofOk(d, 'hip')}<p>Sloped roofs need a shape without inward corners.</p>{/if}
  <div class="acts"><button onclick={() => ed.explode()}>Turn into blocks</button><button onclick={() => ed.startSave()}>Save as object…</button></div></section>
  <Shape {ed} upright />
{:else}
  <section><div class="head"><div><h2>{s.ent ? get(s.ent, 'classname') : s.sel.length === 1 ? { brush: 'Block', patch: 'Curve', terrain: 'Terrain', smart: 'Building', stones: 'Garden wall', unknown: 'Unknown object', ent: '' }[s.one!.t] : s.brushes.length === s.sel.length ? `${s.sel.length} blocks` : `${s.sel.length} things`}</h2><span class="mut">{size.join(' × ')} units</span></div>{@render tool('copy', 'Duplicate', PIC.copy, () => ed.duplicate())}{#if s.brushes.length}{@render tool('carve', 'Cut out of others', PIC.carve, () => ed.carve())}{/if}{@render tool('gone', 'Delete', PIC.gone, () => ed.remove())}</div>
  {@render grp()}{#if s.brushes.some(broken)}<p>Not closed on all sides: the game leaves this out. It can only be deleted.</p>{/if}
  {#if s.wall}<p>Wall with {s.wall.open.length} opening{s.wall.open.length > 1 ? 's' : ''}. Click again to pick one block.</p><div class="acts"><button onclick={() => ed.forgetWall(s.wall!.id)}>Make ordinary blocks</button></div>{/if}
  {#if s.brushes.length && !ui.edit}<label class="check"><input type="checkbox" checked={detail} onchange={e => ed.setDetail(e.currentTarget.checked)} />Detail, does not split the map</label>{/if}
  {#if can}<div class="acts"><button id="saveobj" onclick={() => ed.startSave()}>Save as object…</button></div><p class="then">Then you can place it again and again.</p>{/if}</section>
  {@const up = s.ent ? (void ui.rev, ed.upright(s.ent)) : null}
  {#if s.ent && up !== null}<section><p id="upright">The game puts this vehicle on its wheels, whatever its angle, because it can drive.</p>{#if up}<div class="acts"><button id="scenery" title={up} onclick={() => ed.toScenery(s.ent!.id)}>Keep this angle, never drives</button></div>{/if}</section>{/if}
  {#if s.ent}<section><Keys {ed} ent={s.ent} />{#each ed.links(s.ent) as l (l.id + l.text)}<button class="link" onclick={() => ed.goTo(l.id)}>{l.text}</button>{/each}</section>{/if}
  <Shape {ed} />
  {#if s.brushes.length || s.sel.some(o => o.t === 'patch')}{@render tex()}{/if}
  {#if ui.tool !== 'curve' && s.sel.some(o => o.t === 'patch')}<Curves {ed} />{/if}
  {#if s.sel.some(o => o.t === 'brush' || o.t === 'patch')}<section><h3>What it does</h3>{#if !ui.edit}{@const now = s.ent ? get(s.ent, 'classname') || '' : ''}<select id="does" aria-label="What it does" value={other ? '?' : now} onchange={e => does(e.currentTarget.value)}><option value="">Nothing special</option>{#each DOES.filter(d => groups.includes(d[0]) || d[0] === now) as [v, n] (v)}<option value={v}>{n}</option>{/each}{#if now && !DOES.some(d => d[0] === now)}<option value={now}>{now}</option>{/if}<option value="?">Something else…</option></select><p class="then">{now ? `Name in the game: ${now}` : 'A plain part of the map.'}</p>{:else}<p>In an object, blocks have no task of their own.</p>{/if}{#if other && !ui.edit}<form class="mk" onsubmit={e => { e.preventDefault(); does(cls.trim()); }}><input id="mkent" list="brushclasses" placeholder="func_rotatingdoor" bind:value={cls} /><button disabled={!cls.trim()}>Use</button></form><datalist id="brushclasses">{#each groups as g}<option value={g}></option>{/each}</datalist>{/if}</section>{/if}
{/if}
{#if s.sel.length && ui.tool !== 'block'}<More {ed} />{/if}{/if}
<style>.worn{display:grid;gap:4px;margin-bottom:8px}.worn button{display:grid;grid-template-columns:44px minmax(0,1fr);gap:8px;align-items:center;height:auto;padding:3px;text-align:left}.worn canvas{width:44px;height:44px;border-radius:2px;background:#8d8a80}.worn span{display:grid;line-height:1.3}.worn b,.worn small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.worn b{font-weight:600}.worn small{color:inherit;opacity:.75}.head{display:flex;gap:4px;align-items:flex-start;margin-bottom:4px}.head>:first-child{flex:1}.head h2{margin:0}.shapes{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-bottom:6px}.shapes button{display:grid;justify-items:center;height:auto;padding:4px 2px}.shapes svg{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round}.leafs{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}.leafs button{padding:2px;height:auto;line-height:0}.leafs button[aria-pressed=true]{outline:2px solid var(--key);outline-offset:0}.leafs canvas{width:28px;height:56px}.gname{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:center;margin:6px 0}.link{margin:0 4px 4px 0}.mk{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px}.seg button{flex:1}.then{margin-top:4px}#does{width:100%}</style>
