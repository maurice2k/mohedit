<script lang="ts">
  import type { Editor } from './editor.ts';
  import type { Report } from '../../server/models.ts';
  import { getBytes, getJson, post, q } from './api.ts';
  import { readGlb, writeGlb } from '../core/glb.ts';
  import { get, type Entity } from '../core/map.ts';
  import { modelOf } from '../core/space.ts';
  import { say, ui } from './state.svelte.ts';
  import Num from './Num.svelte';
  let { ed }: { ed: Editor } = $props();
  let dlg: HTMLDialogElement, input: HTMLInputElement, list = $state<Report[]>([]), busy = $state(''), error = $state(''), file = $state<{ name: string; data: Uint8Array; notes: string[] } | null>(null), name = $state(''), front = $state('+z'), height = $state(0), most = $state(0), keep = $state(false), solid = $state(true), report = $state<Report | null>(null), gone = $state(''), turn = 0;
  const ent = $derived.by(() => { void ui.rev; const l = ed.doc.selected().filter((o): o is Entity => o.t === 'ent' && !!modelOf(o)); return l.length === 1 ? l[0] : null; }), there = $derived(list.some(r => r.name === name));
  export async function show() { error = busy = gone = ''; dlg.showModal(); try { list = (await getJson<{ models: Report[] }>('models')).models; } catch (e) { error = (e as Error).message; } }
  const work = (what: string, f: () => Promise<unknown>) => async () => { if (busy) return; busy = what; error = ''; try { await f(); } catch (e) { error = (e as Error).message; } busy = ''; };
  const save = (b: BlobPart, n: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b])); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const out = work('Collecting the model', async () => { const m = modelOf(ent!)!.replace(/\?.*/, ''), n = m.replace(/^.*\/|\.tik$/gi, '') + '.glb'; save(await getBytes('models/export?' + q({ model: m, pak: ui.pak })) as BlobPart, n); say(`${n} is in your downloads.`); });
  /** The server reads PNG; JPEG and WebP are turned into it here. */
  async function pick() { const f = input.files?.[0]; input.value = ''; if (!f || busy) return; busy = 'Reading the file'; error = ''; report = file = null; try {
    let data: Uint8Array = new Uint8Array(await f.arrayBuffer()); const g = readGlb(data); if (g.images.some(i => i.data.length && i.mime !== 'image/png')) { for (const i of g.images) if (i.data.length && i.mime !== 'image/png') { const m = await createImageBitmap(new Blob([i.data as BlobPart])), c = new OffscreenCanvas(m.width, m.height); c.getContext('2d')!.drawImage(m, 0, 0); i.data = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); i.mime = 'image/png'; } data = writeGlb({ ...g, name: f.name }); }
    file = { name: f.name, data, notes: g.notes }; name = f.name.replace(/\.glb$/i, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 31); front = '+z'; height = most = 0; keep = !!g.extras?.model; } catch (e) { error = (e as Error).message; } busy = ''; if (file) await check(); }
  const send = async (k: boolean): Promise<Report> => (await post('models/import?' + q({ name: k ? name : 'check', front, origin: keep ? 'keep' : '', ...(height ? { height: String(height) } : {}), ...(most ? { triangles: String(most) } : {}), ...(k ? { keep: '1', over: there ? '1' : '' } : {}) }), file!.data as BodyInit)).json();
  async function check() { const me = ++turn; error = ''; try { const r = await send(false); if (me === turn) report = r; } catch (e) { if (me === turn) { error = (e as Error).message; report = null; } } }
  const add = (place: boolean) => work('Making the model', async () => { const r = await send(true); report = r; if (r.wrong.length) return; await ed.as.loadClasses(); await ed.as.again(); ed.world.reset(); ed.redraw(); list = (await getJson<{ models: Report[] }>('models')).models; if (place && ent) await ed.replaceModel(ent.id, r.class, r.model, solid ? r.blocks : []); else ui.rev++; if (ui.live) { ed.hideLive(); await ed.showLive(); } say(place ? 'The model is in its place.' : `${r.name} is under Entity, in My models.`); file = report = null; if (place) dlg.close(); });
  const pk3 = work('Packing', async () => save(await getBytes('models/pk3') as BlobPart, 'my_models.pk3'));
  const drop = (n: string) => work('Removing', async () => { list = (await (await post('models/remove?' + q({ name: n }), '')).json()).models; ed.as.classes.delete('static_' + n); gone = ''; await ed.as.again(); ed.world.reset(); ui.rev++; });
</script>
<dialog bind:this={dlg} id="models">
  <div class="dh"><h2>Models</h2><button onclick={() => dlg.close()}>Close</button></div>
  {#if error}<p class="err">{error}</p>{/if}
  <h3>Take one out</h3><p>{ent ? `Selected: ${get(ent, 'classname')}. As a .glb it opens in Blender and most other 3D programs.` : 'Select one thing with a model in the map to save it as a .glb.'}</p>
  <button id="modelout" disabled={!ent || !!busy} onclick={out}>Save as .glb</button>
  <h3>Bring one in</h3><p>A .glb becomes a model for the game: furniture, props, parked vehicles. It cannot move or play animations.</p>
  <input bind:this={input} id="modelfile" type="file" hidden accept=".glb" onchange={pick} />
  <button id="modelin" disabled={!!busy} onclick={() => input.click()}>Choose a .glb…</button>
  {#if file}<div class="form"><label>Name<input id="modelname" bind:value={name} maxlength="31" spellcheck="false" /></label>
    <label>In the file it looks along<select id="modelfront" bind:value={front} onchange={check}><option value="+z">+Z (usual)</option><option value="-z">−Z</option><option value="+x">+X</option><option value="-x">−X</option></select></label>
    </div>
    <Num label="Height in units" value={height || Math.round(report?.size[2] || 0)} min={1} max={4096} set={v => { height = v; void check(); }} />
    <Num label="Triangles at most" value={most || report?.triangles || 0} step={100} min={4} max={100000} set={v => { most = Math.round(v); void check(); }} />
    <label class="check"><input type="checkbox" bind:checked={keep} onchange={check} />Keep its middle where the file has it</label>
    {#if report}<div id="modelreport"><p>{report.size.map(v => Math.round(v)).join(' × ')} units, {report.triangles.toLocaleString('en')} triangles{report.before > report.triangles ? `, simplified from ${report.before.toLocaleString('en')}. No point is off by more than ${report.off} units` : ''}.</p>{#each report.wrong as w}<p class="err">{w}</p>{/each}{#each [...new Set([...file.notes, ...report.hints])] as h}<p>{h}</p>{/each}</div>
      <label class="check"><input type="checkbox" id="modelsolid" bind:checked={solid} />Stop players with invisible blocks when it replaces something</label>
      <div class="row"><button class="hot" id="modeladd" disabled={!!busy || !!report.wrong.length || !name} onclick={add(false)}>{there ? 'Replace my model' : 'Add to the list'}</button><button id="modelswap" disabled={!!busy || !!report.wrong.length || !name || !ent} title={ent ? '' : 'Select one thing with a model first'} onclick={add(true)}>Put it in place of the selected one</button></div>{/if}{/if}
  {#if busy}<p>{busy}…</p>{/if}
  {#if list.length}<h3>My models</h3><div class="need">{#each list as r (r.name)}<div class="row"><span>{r.name}</span><small>{r.triangles.toLocaleString('en')} triangles</small>{#if gone === r.name}<button class="hot" onclick={drop(r.name)}>Remove from all maps</button><button onclick={() => { gone = ''; }}>Keep</button>{:else}<button aria-label={`Remove ${r.name}`} onclick={() => { gone = r.name; }}>Remove…</button>{/if}</div>{/each}</div><button id="modelpk3" disabled={!!busy} onclick={pk3}>Save all as .pk3</button>{/if}
</dialog>
<style>.dh,.row{display:flex;gap:6px;align-items:center;margin-bottom:10px}.dh h2{flex:1;margin:0}h3{margin:16px 0 4px}p{margin:4px 0 8px}.check{margin-bottom:8px}.err{color:var(--hot)}.need{max-height:24vh;overflow:auto}.need .row{margin:0 0 4px}.need span{flex:1;overflow-wrap:anywhere}.form{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.form label{display:flex;flex-direction:column;gap:3px;font-size:12px}</style>
