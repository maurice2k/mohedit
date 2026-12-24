<script lang="ts">
  import type { Editor } from './editor.ts';
  import { ui, kb } from './state.svelte.ts';
  import { land } from './terrain.svelte.ts';
  import { MODES } from './terrain.ts';
  import Num from './Num.svelte';
  let { ed }: { ed: Editor } = $props();
  let file: HTMLInputElement, deep = $state(256);
  const brush = $derived(['raise', 'smooth', 'flatten', 'roughen'].includes(land.mode)), P = $derived(land.picked);
</script>
<section><h2>Terrain</h2>
<div class="modes" role="group" aria-label="What the terrain tool does">{#each MODES as [k, n] (k)}<button data-land={k} aria-pressed={land.mode === k} disabled={k !== 'new' && !land.any} onclick={() => ed.land.setMode(k)}>{n}</button>{/each}</div>
{#if brush}
  <label class="slide">Radius <input id="landr" type="range" min="64" max="2048" step="32" bind:value={land.r} /><output>{land.r}</output></label>
  <label class="slide">Strength <input id="landpower" type="range" min="1" max="100" bind:value={land.power} /><output>{land.power}</output></label>
  {#if land.mode === 'raise'}<p>Shift lowers the ground.</p>{/if}
  {#if land.mode === 'roughen'}<label class="slide">Bumps <input id="landbump" type="range" min="64" max="1024" step="32" bind:value={land.bump} /><output>{land.bump}</output></label>{/if}
  {#if land.mode === 'flatten'}<label class="check"><input id="landto" type="checkbox" checked={land.to !== null} onchange={e => { land.to = e.currentTarget.checked ? 0 : null; }} />To one height</label>{#if land.to !== null}<Num label="Height" value={land.to} step={8} set={v => { land.to = v; }} />{/if}<p>{kb('Option')}+click takes the height from the ground.</p>{/if}
{:else if land.mode === 'new'}
  <p>Drag an area on the ground, or set its size here. One patch is 512 × 512 units.</p>
  <Num label="Patches wide" value={land.wide} min={1} max={32} set={v => { land.wide = Math.round(v); }} /><Num label="Patches deep" value={land.deep} min={1} max={32} set={v => { land.deep = Math.round(v); }} />
  <label class="check"><input id="landz" type="checkbox" checked={land.z !== null} onchange={e => { land.z = e.currentTarget.checked ? 0 : null; }} />At a set height</label>{#if land.z !== null}<Num label="Height" value={land.z} step={8} set={v => { land.z = Math.round(v); }} />{/if}
  <div class="acts"><button id="landadd" onclick={() => ed.landHere()}>Add where I look</button></div><p>Beside other terrain it takes over the heights at the seam. The texture is the one chosen below.</p>
{:else if land.mode === 'points'}
  {#if P}<p>{P.n} point{P.n > 1 ? 's' : ''}{P.lo === P.hi ? '' : `, from ${P.lo} to ${P.hi}`}</p><Num label="Height" value={P.lo === P.hi ? P.lo : Math.round((P.lo + P.hi) / 2)} step={land.snap ? ui.grid : 2} set={v => ed.land.setPoints(v)} /><div class="acts"><button onclick={() => ed.land.setPoints(-8, true)}>8 down</button><button onclick={() => ed.land.setPoints(8, true)}>8 up</button><button onclick={() => ed.land.smoothPoints()}>Smooth</button></div>{:else}<p>Click a point near the cursor, or Shift+drag a frame.</p>{/if}
  <div class="acts"><button onclick={() => ed.land.pickAll()}>Pick all</button></div>
{:else if land.mode === 'hole'}
  <div class="seg" role="group" aria-label="Size of the hole"><button aria-pressed={!land.patch} onclick={() => { land.patch = false; }}>Squares</button><button aria-pressed={land.patch} onclick={() => { land.patch = true; }}>Whole patches</button></div><p>Shift closes holes, and brings hidden patches back.</p>
{:else}<p>{kb('Option')}+click takes the texture from the ground.</p>{/if}
{#if land.any && (brush || land.mode === 'points')}<label class="check"><input id="landsnap" type="checkbox" bind:checked={land.snap} />Heights only on the grid ({ui.grid})</label>{/if}
</section>
{#if land.any}
  <section><details><summary>Heights as a picture</summary><p>Black is the lowest, white the highest. North is up, one point for each 64 units; other sizes are stretched.</p><Num label="Black" value={land.lo} step={8} set={v => { land.lo = v; }} /><Num label="White" value={land.hi} step={8} set={v => { land.hi = v; }} /><div class="acts"><button id="landload" onclick={() => file.click()}>Load picture</button><button id="landsave" onclick={() => void ed.land.save(ui.name || 'untitled')}>Save picture</button></div><input id="landfile" type="file" accept="image/*" hidden bind:this={file} onchange={async () => { const f = file.files?.[0]; file.value = ''; if (f) try { await ed.land.load(f); } catch { ui.error = 'That picture cannot be read.'; } }} /></details>
  <details><summary>Room for valleys</summary><p>Terrain closes nothing, so a map has a solid block below it. This moves that block down, and makes the walls around it longer.</p><Num label="Units" value={deep} step={64} min={16} max={4096} set={v => { deep = Math.round(v); }} /><div class="acts"><button id="landdig" onclick={() => ed.land.dig(deep)}>Lower the block</button></div></details></section>
{/if}
<style>.modes{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:10px}.modes button{padding:4px 2px}.slide{display:grid;grid-template-columns:70px minmax(0,1fr) 44px;gap:8px;align-items:center;margin:6px 0}.slide input{min-width:0}.slide output{text-align:right}</style>
