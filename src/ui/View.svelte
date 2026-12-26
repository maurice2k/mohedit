<script lang="ts">
  /** The Display menu: the light, how high, and which kinds are shown. */
  import type { Editor } from './editor.ts';
  import { ui, fail } from './state.svelte.ts';
  import { HELPERS, KINDS } from '../core/find.ts';
  import Menu from './Menu.svelte';
  let { ed, floors, cut }: { ed: Editor; floors: number[]; cut: (v: number | null) => void } = $props();
  const at = $derived(floors.indexOf(ui.cut ?? NaN)), plain = KINDS.filter(k => !HELPERS.has(k[0])), helpers = KINDS.filter(k => HELPERS.has(k[0]));
  /** Reads what the state says; `ui.off` and the two old switches decide. */
  const on = (k: typeof KINDS[number][0]) => ed.find.isOn(k), run = (f: () => Promise<unknown> | void) => async () => { try { ui.error = ''; await f(); } catch (e) { ui.busy = ''; fail((e as Error).message); } };
  /** What is not as usual stands on the button, since the menu hides it. */
  const now = $derived([ui.live ? 'Live' + (ui.lightLeft ? ' …' : '') : ui.lit ? 'Compiled' : '', ui.cut === null ? '' : at >= 0 ? `Floor ${at + 1}` : `Cut at ${ui.cut}`].filter(Boolean).join(', '));
</script>
<Menu id="viewmenu" title="Light, height and what the view shows" width={236} cls={ui.cut !== null || ui.hidden.length ? 'dd marked' : 'dd'}>
  {#snippet face()}Display{now ? `: ${now}` : ''}{/snippet}
  {#snippet children()}<div class="in">
    <h3>Light</h3><div class="seg" role="group" aria-label="Light"><button id="plain" aria-pressed={!ui.live && !ui.lit} onclick={() => { if (ui.live) ed.hideLive(); if (ui.lit) ed.hideLit(); }}>Plain</button><button id="live" aria-pressed={ui.live} title="Calculates lamps, sun, sky and shadows while you build" onclick={run(async () => { if (!ui.live) await ed.showLive(); })}>Live</button><button id="lit" aria-pressed={ui.lit} title="Shows the map with the light from the last compile, as in the game" onclick={run(async () => { if (!ui.lit) await ed.showLit(); })}>Compiled</button></div>
    {#if ui.live}<label class="check" title="Light that walls and floors pass on. Quick and sky compiles leave it out."><input id="bounces" type="checkbox" checked={ui.bounces} onchange={e => ed.setBounces(e.currentTarget.checked)} />Bounces</label>{/if}{#if ui.fog && (ui.live || ui.lit)}<label class="check" title="Fog as in the game. It also hides everything farther away."><input id="fog" type="checkbox" checked={ui.showFog} onchange={e => { ui.showFog = e.currentTarget.checked; ed.fogged(); }} />Fog</label>{/if}
    <h3>Height</h3><div class="floors" role="group" aria-label="Height shown"><button id="whole" aria-pressed={ui.cut === null} onclick={() => cut(null)}>Whole</button>{#each floors as z, i}<button aria-pressed={ui.cut === z} onclick={() => cut(z)}>Floor {i + 1}</button>{/each}</div>
    <div class="ln" title="Hides everything above this height"><label class="lb" for="cutz">Cut at</label><input id="cutz" type="number" step={ui.grid} value={ui.cut ?? ''} onchange={e => cut(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></div>
    <h3>Show</h3><div class="two"><button id="helpers" aria-pressed={ui.helpers} title="Clip, trigger, hint and sky brushes, path nodes" onclick={() => ed.find.helpers(!ui.helpers)}>Helpers</button><button id="models" aria-pressed={ui.models} onclick={() => ed.find.setKind('models', !ui.models)}>Objects</button><button id="colors" aria-pressed={ui.brushes} title="Gives every brush its own color" onclick={() => { ui.brushes = !ui.brushes; ed.setShow(); }}>Colors</button><button id="links" aria-pressed={ui.links} title="Arrows between all things that set each other off. Without it only those of the selection" onclick={() => { ui.links = !ui.links; ed.refreshSel(); }}>Links</button></div>
    {#each plain as [k, n]}<label class="check"><input type="checkbox" data-kind={k} checked={on(k)} onchange={e => ed.find.setKind(k, e.currentTarget.checked)} />{n}</label>{/each}
    <h3>Helpers</h3>{#each helpers as [k, n]}<label class="check"><input type="checkbox" data-kind={k} checked={on(k)} onchange={e => ed.find.setKind(k, e.currentTarget.checked)} />{n}</label>{/each}
    <button id="all" disabled={!ui.hidden.length} onclick={() => ed.find.showAll()}>Show everything</button><p>Only this view changes, never the map.{ui.lit ? ' Compiled light always shows everything.' : ''}</p>
  </div>{/snippet}
</Menu>
<style>
  .in{padding:6px 8px}h3{margin:12px 0 6px}h3:first-child{margin-top:0}.seg button{flex:1;padding:0 4px}.floors{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px}.two{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:4px}#all{width:100%;margin-top:8px}p{margin:6px 0 0}
</style>
