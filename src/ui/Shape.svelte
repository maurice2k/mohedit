<script lang="ts">
  import type { Editor } from './editor.ts';
  import { ui } from './state.svelte.ts';
  import { bodyBox, type Hold } from '../core/shape.ts';
  import type { V3 } from '../core/vec.ts';
  let { ed, upright = false }: { ed: Editor; /** Only turns around the vertical, as a building does. */ upright?: boolean } = $props();
  const AXES: [string, string, string, string][] = [['x', 'West–east', 'West side stays', 'East side stays'], ['y', 'South–north', 'South side stays', 'North side stays'], ['z', 'Height', 'Bottom stays', 'Top stays']];
  const sel = $derived((void ui.rev, ed.doc.selected())), box = $derived(bodyBox(sel)), size = $derived(box ? box.max.map((v, i) => Math.round((v - box.min[i]) * 1000) / 1000) : []), brushes = $derived(sel.filter(o => o.t === 'brush').length);
  let hold = $state<[Hold, Hold, Hold]>([0, 0, -1]), along = $state(true), by = $state(2), thick = $state(16), out = $state(false);
  const left = $derived((void ui.rev, void ui.view, ed.shape.sideways()));
  const one = (i: number, el: HTMLInputElement) => { const v = Number(el.value), w: (number | null)[] = [null, null, null]; w[i] = v; if (el.value.trim() && Number.isFinite(v)) ed.shape.scale({ size: w }, hold, along); el.value = String(size[i]); };
</script>
{#snippet flip(i: number)}<button data-mirror={AXES[i][0]} title={i === left ? 'What you see as left and right now' : ''} onclick={() => ed.shape.mirror(i)}>{AXES[i][1]}</button>{/snippet}
<section><h3>Turn and mirror</h3>
  <div class="ln"><label class="lb" for="angle">Turn by °</label><input id="angle" type="number" step="any" value={ui.angle} onchange={e => { const v = Number(e.currentTarget.value); if (Number.isFinite(v)) ui.angle = v; e.currentTarget.value = String(ui.angle); }} /><button id="turn" title="Around the vertical. R turns by 90°" onclick={() => ed.rotate('turn', ui.angle)}>Turn</button>{#if !upright}<button id="tip" title="Towards you or away. Shift+R tips by 90°" onclick={() => ed.rotate('tip', ui.angle)}>Tip</button><button id="roll" title="To the side, as you see it" onclick={() => ed.rotate('roll', ui.angle)}>Roll</button>{/if}</div>
  <div class="ln"><span class="lb">Mirror</span><button id="mirror" title="M" onclick={() => ed.shape.mirror()}>Left and right</button>{@render flip(2)}</div><div class="ln"><span class="lb"></span>{@render flip(0)}{@render flip(1)}</div>
</section>
{#if box && (brushes || !(sel.length === 1 && sel[0].t === 'ent'))}<section>
{#if box && !(sel.length === 1 && sel[0].t === 'ent')}
  <details id="scale"><summary>Size and scale</summary>
    {#each AXES as [k, n, lo, hi], i}<div class="ax"><label for={'size-' + k}>{n}</label><input id={'size-' + k} inputmode="decimal" value={size[i]} onchange={e => one(i, e.currentTarget)} /><select aria-label={n + ': what stays'} bind:value={hold[i]}><option value={0}>Middle stays</option><option value={-1}>{lo}</option><option value={1}>{hi}</option></select></div>{/each}
    <div class="ax"><label for="scaleby">All by</label><input id="scaleby" inputmode="decimal" value={by} onchange={e => { const v = Number(e.currentTarget.value); if (v > 0) by = v; e.currentTarget.value = String(by); }} /><button id="doscale" onclick={() => ed.shape.scale({ by: [by, by, by] as V3 }, hold, along)}>Scale</button></div>
    <label class="check"><input id="along" type="checkbox" bind:checked={along} />Textures grow along</label>
  </details>
{/if}
{#if brushes}
  <details id="hollow"><summary>Hollow, make a room</summary>
    <div class="ax"><label for="thick">Walls</label><input id="thick" inputmode="decimal" value={thick} onchange={e => { const v = Number(e.currentTarget.value); if (v >= 1) thick = v; e.currentTarget.value = String(thick); }} /><button id="dohollow" onclick={() => ed.shape.hollow(thick, out)}>Hollow</button></div>
    <label class="check"><input id="outward" type="checkbox" bind:checked={out} />Walls outside, the block is the room</label>
  </details>
{/if}
{#if brushes > 1 && brushes === sel.length}<div class="acts"><button id="merge" title="Only if they have no dents together" onclick={() => ed.shape.merge()}>Merge into one</button></div>{/if}
</section>{/if}
<style>details+details{margin-top:4px}.ax{display:grid;grid-template-columns:74px 56px minmax(0,1fr);gap:4px;align-items:center;margin-bottom:4px}.ax select{padding:0 4px}#angle{min-width:44px}#mirror{white-space:nowrap}</style>
