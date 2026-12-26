<script lang="ts">
  import type { Editor } from './editor.ts';
  import { getBytes, getJson, post, q } from './api.ts';
  import { say, ui } from './state.svelte.ts';
  import { toLatin1 } from '../core/map.ts';
  let { ed, mapName }: { ed: Editor; mapName: () => string } = $props();
  interface Taken { done: { path: string; w: number; h: number }[]; left: string[]; later: { name: string; data: string }[]; count: number }
  let dlg: HTMLDialogElement, input: HTMLInputElement, count = $state(0), models = $state(true), busy = $state(''), error = $state(''), done = $state(-1), left = $state<string[]>([]), sure = $state(false);
  export async function show() { error = busy = ''; done = -1; left = []; sure = false; dlg.showModal(); try { count = (await getJson<{ count: number }>('pictures')).count; } catch (e) { error = (e as Error).message; } }
  const work = (what: string, f: () => Promise<unknown>) => async () => { if (busy) return; busy = what; error = ''; try { await f(); } catch (e) { error = (e as Error).message; } busy = ''; };
  const save = (b: BlobPart, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const out = work('Collecting the pictures', async () => { const n = mapName() + '_textures.zip', r = await post('pictures/export?' + q({ models: models ? '1' : '', pak: ui.pak }), toLatin1(ed.doc.text()) as BodyInit); save(await r.arrayBuffer(), n); say(`${n} is in your downloads. prompt.txt in it tells an image model what to do.`); });
  const pk3 = work('Packing', async () => save(await getBytes('pictures/pk3') as BlobPart, mapName() + '_textures.pk3'));
  const send = async (name: string, b: BodyInit): Promise<Taken> => (await post('pictures/import?' + q({ name }), b)).json();
  /** JPEG and WebP are read by the browser and go back as PNG. */
  async function png(data: string) { const m = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))])), c = new OffscreenCanvas(m.width, m.height); c.getContext('2d')!.drawImage(m, 0, 0); return c.convertToBlob({ type: 'image/png' }); }
  async function fresh() { await ed.as.again(); ed.world.reset(); ed.redraw(); if (ui.live) { ed.hideLive(); await ed.showLive(); } }
  const load = work('Loading the new pictures', async () => {
    const files = [...input.files || []]; input.value = ''; let n = 0; const no: string[] = [];
    for (const f of files) { const r = await send(f.name, f); n += r.done.length; no.push(...r.left); count = r.count; for (const x of r.later) try { const s = await send(x.name, await png(x.data)); n += s.done.length; no.push(...s.left); count = s.count; } catch { no.push(`${x.name.replace(/\.png$/, '')}: not a readable picture`); } }
    done = n; left = no; if (n) { await fresh(); await post('pictures/ready', ''); }
  });
  const forget = work('Going back', async () => { count = (await (await post('pictures/forget', '')).json()).count; done = -1; left = []; sure = false; await fresh(); });
</script>
<dialog bind:this={dlg} id="pictures">
  <div class="dh"><h2>Textures</h2><button onclick={() => dlg.close()}>Close</button></div>
  {#if error}<p class="err">{error}</p>{/if}
  <h3>1. Export</h3><p>All pictures this map uses as a .zip, with a list and a prompt for an image model.</p>
  <label class="check"><input type="checkbox" id="picmodels" bind:checked={models} />Also from furniture, vehicles and other objects</label>
  <button id="picout" disabled={!!busy} onclick={out}>Export .zip</button>
  <h3>2. Load the new ones</h3><p>The .zip or single pictures, with the same names. They show here and in the game when you start it from the editor. The game's files stay as they are.</p>
  <input bind:this={input} id="picfile" type="file" multiple hidden accept=".zip,.png,.jpg,.jpeg,.webp,.tga" onchange={load} />
  <button id="picin" disabled={!!busy} onclick={() => input.click()}>Load pictures…</button>
  {#if busy}<p>{busy}…</p>{:else if done >= 0}<p id="picdone">{done} {done === 1 ? 'picture' : 'pictures'} loaded.</p>{/if}
  {#if left.length}<details open><summary>{left.length} left out</summary><div class="need">{#each left as l}<div>{l}</div>{/each}</div></details>{/if}
  {#if count}<h3>{count} new {count === 1 ? 'texture is' : 'textures are'} in use, in every map</h3><div class="row"><button id="picpk3" disabled={!!busy} onclick={pk3}>Save as .pk3</button>{#if sure}<button class="hot" id="picforget" disabled={!!busy} onclick={forget}>Remove them all</button><button onclick={() => { sure = false; }}>Keep them</button>{:else}<button id="picback" disabled={!!busy} onclick={() => { sure = true; }}>Back to the originals…</button>{/if}</div>{/if}
</dialog>
<style>.dh,.row{display:flex;gap:6px;align-items:center;margin-bottom:10px}.dh h2{flex:1;margin:0}h3{margin:16px 0 4px}p{margin:4px 0 8px}.check{margin-bottom:8px}.err{color:var(--hot)}.need{max-height:24vh;overflow:auto;font-size:13px}.need div{overflow-wrap:anywhere}</style>
