<script lang="ts">
  import type { Editor } from './editor.ts';
  import type { Ready } from './history.ts';
  import { say } from './state.svelte.ts';
  import type { Checker } from './check.svelte.ts';
  let { ed, mapName, check, showCheck }: { ed: Editor; mapName: () => string; check: Checker; showCheck: () => void } = $props();
  let dlg: HTMLDialogElement, r = $state<Ready | null>(null), error = $state(''), mode = $state('full'), dir = $state('dm'), busy = $state(false);
  export async function show() { r = null; error = ''; dlg.showModal(); try { r = await ed.hist.ready(mapName()); dir = r.dm ? 'dm' : ''; if (r.compile && (!check.done || check.old)) void check.run(mapName()); } catch (e) { error = (e as Error).message; } }
  async function go(anyway: boolean) { busy = true; error = ''; try { const n = mapName(), b = await ed.hist.export(n, mode, dir, anyway), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b as BlobPart])); a.download = n + '.pk3'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); dlg.close(); say(`${n}.pk3 is in your downloads. Put it into the game's main folder to play it.`); } catch (e) { error = (e as Error).message; } busy = false; }
</script>
<dialog bind:this={dlg} id="share">
  <div class="dh"><h2>Export as .pk3</h2><button onclick={() => dlg.close()}>Close</button></div>
  {#if error}<p class="err">{error}</p>{/if}
  {#if !r}{#if !error}<p>Looking at the map</p>{/if}
  {:else if !r.compile}<p class="err">Compile the map first. The file needs the finished map.</p>
  {:else}
    <label>History <select id="sharemode" bind:value={mode}><option value="full">Full history: every step, also what you undid</option><option value="openings">Doors and windows only: walls can be restored</option><option value="none">None: only the finished map</option></select></label>
    <p>{mode === 'none' ? 'Others can only open the compiled map.' : 'Anyone who opens the file in this editor can go on building. The game does not use this part.'}</p>
    <label>Game type <select id="sharedir" bind:value={dir}><option value="dm">Multiplayer</option><option value="obj">Multiplayer with objectives</option><option value="">Single player</option></select></label>
    {#if r.compile.quality === 'geometry'}<p class="err">The last compile has no light. Compile with light before you share it.</p>{/if}
    {#if !r.current}<p class="err">The map has changed since it was compiled. The finished map in the file would be older than the history.</p>{/if}
    {#if r.needs.from.length}<h3>Others also need</h3><p>These files did not come with the game and are not put into the .pk3. Ask their authors before you add them.</p><div class="need">{#each r.needs.from as p}<details><summary>{p.pak} ({p.files.length})</summary>{#each p.files as f}<div>{f}</div>{/each}</details>{/each}</div>{/if}
    {#if r.needs.missing.length && !check.must.some(h => h.key === 'missing')}<h3>Not found anywhere</h3><div class="need">{#each r.needs.missing as f}<div>{f}</div>{/each}</div>{/if}
    <div role="status">{#if check.must.length}<h3>Fix this first</h3><ul id="musts">{#each check.must as h}<li>{h.title}{h.places.length > 1 ? `, ${h.places.length} places` : ''}</li>{/each}</ul>{:else if check.running}<p id="checking">Still checking the map for mistakes.</p>{:else if check.error}<p class="err">The map was not checked: {check.error}</p>{:else if check.now.hints.length}<p>The check found nothing serious, but {check.now.hints.length} hint{check.now.hints.length === 1 ? '' : 's'}.</p>{/if}</div>
    <div class="acts">{#if check.must.length || check.now.hints.length}<button id="showmusts" class={check.must.length ? 'hot' : ''} onclick={() => { dlg.close(); showCheck(); }}>Show {check.must.length ? 'problems' : 'hints'}</button>{/if}{#if r.current}<button class={check.must.length ? '' : 'hot'} id="export" disabled={busy} onclick={() => go(false)}>{check.must.length ? 'Export anyway' : 'Export'}</button>{:else}<button id="exportold" disabled={busy} onclick={() => go(true)}>Export the older compile anyway</button>{/if}</div>
  {/if}
</dialog>
<style>.dh{display:flex;gap:6px;align-items:center;margin-bottom:10px}.dh h2{flex:1;margin:0}.err{color:var(--hot)}.need{max-height:24vh;overflow:auto;font-size:13px}.need div{overflow-wrap:anywhere}</style>
