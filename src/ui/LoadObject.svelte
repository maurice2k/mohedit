<script lang="ts">
  /** A .glb becomes an object of the user's own, or gives one that is there a new shape. Nothing is kept before the button is pressed. */
  import type { Editor } from './editor.ts';
  import type { Report } from '../../server/models.ts';
  import { readGlb, writeGlb, type Glb } from '../core/glb.ts';
  import { cleanName, STOPS, type Own, type Stop } from '../core/objects.ts';
  import { importGlb, nameState } from './objects.ts';
  import { say, ui } from './state.svelte.ts';
  let { ed }: { ed: Editor } = $props();
  let dlg: HTMLDialogElement, input: HTMLInputElement, cv = $state<HTMLCanvasElement>(), of = $state<Own | null>(null), busy = $state(''), error = $state(''), file = $state.raw<{ name: string; data: Uint8Array; glb: Glb } | null>(null), name = $state(''), only = $state(true), stop = $state<Stop>('none'), front = $state('+z'), height = $state(0), most = $state(0), keep = $state(false), report = $state.raw<Report | null>(null), turn = 0;
  const clean = $derived(cleanName(name)), is = $derived.by(() => { void ui.rev; return of ? 'free' : nameState(ed, clean); }), over = $derived(!of && is === 'mine'), n = (v: number) => v.toLocaleString('en'), fine = $derived(!!file && !!report && !busy && !report.wrong.length && (is === 'free' || is === 'mine'));
  const told = $derived(of ? 'Its places in the map stay. Change the name on the Objects page.' : is === 'empty' ? 'It needs a name with at least two letters or numbers, beginning with a letter.' : is === 'taken' ? 'The game or this map already uses this name. Choose another.' : over ? `You already have an object called ${clean}. This would change it everywhere.` : clean !== name ? `It will be called ${clean}.` : 'Small letters, numbers and _.');
  export function show(o?: Own) { of = o || null; file = report = null; error = busy = ''; name = o?.name || ''; only = o?.only ?? true; stop = o?.stop || 'none'; front = '+z'; height = most = 0; keep = false; dlg.showModal(); input.click(); }
  /** The server reads PNG; JPEG and WebP are turned into it here. */
  async function pick() {
    const f = input.files?.[0]; input.value = ''; if (!f || busy) return; busy = 'Reading the file'; error = ''; report = file = null;
    try {
      let data: Uint8Array = new Uint8Array(await f.arrayBuffer()); const g = readGlb(data);
      if (g.images.some(i => i.data.length && i.mime !== 'image/png')) { for (const i of g.images) if (i.data.length && i.mime !== 'image/png') { const m = await createImageBitmap(new Blob([i.data as BlobPart])), c = new OffscreenCanvas(m.width, m.height); c.getContext('2d')!.drawImage(m, 0, 0); i.data = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); i.mime = 'image/png'; } data = writeGlb({ ...g, name: f.name }); }
      file = { name: f.name, data, glb: g }; if (!of) name = cleanName(f.name.replace(/\.glb$/i, '')); front = '+z'; height = most = 0; keep = !!g.extras?.model;
    } catch (e) { error = (e as Error).message; } busy = ''; if (file) await check();
  }
  $effect(() => { if (file && cv) void ed.thumbs.glb(file.glb, front, cv).catch(() => {}); });
  const opts = (k: boolean) => ({ name: k ? of?.name || clean : 'check', front, origin: keep ? 'keep' : '', only: only ? '1' : '0', stop, ...(height ? { height: String(height) } : {}), ...(most ? { triangles: String(most) } : {}), ...(k ? { over: of || over ? '1' : '' } : {}) });
  /** What would come out with these settings. */
  async function check() { if (!file) return; const me = ++turn; error = ''; try { const r = await importGlb<Report>(ed, file.data, opts(false), false); if (me === turn) report = r; } catch (e) { if (me === turn) { error = (e as Error).message; report = null; } } }
  async function add() {
    if (!fine) return; const old = of || over; busy = 'Making the object'; error = ''; try { const r = await importGlb<Report>(ed, file!.data, opts(true), true); report = r; if (r.wrong.length) return; ui.pick = r.model.toLowerCase(); ui.page = 'objects'; dlg.close(); say(old ? `${r.name} is changed everywhere.` : `${r.name} is in My objects. Place it in the map.`); } catch (e) { error = (e as Error).message; } finally { busy = ''; }
  }
  const number = (s: string, lo: number, hi: number) => { const v = Math.round(Number(s.replace(/[^\d.]/g, ''))); return v > 0 ? Math.min(hi, Math.max(lo, v)) : 0; };
</script>
<dialog bind:this={dlg} id="loadglb" class="small" aria-label={of ? `Load a new .glb for ${of.name}` : 'Load a .glb'}>
  <section><h2>{of ? `Load a new .glb for ${of.name}` : 'Load a .glb'}</h2></section>
  <section class="top">{#if file}<canvas bind:this={cv} width="264" height="264" aria-label="Preview"></canvas>{:else}<span class="blank"></span>{/if}
    <div><b>{file?.name || 'Furniture, a prop, a parked vehicle'}</b>
      {#if report}<p id="glbreport">{report.size.map(v => Math.round(v)).join(' × ')} units, {n(report.triangles)} triangles{report.before > report.triangles ? `, simplified from ${n(report.before)}. No point is off by more than ${report.off} units` : ''}. {report.pictures.length} {report.pictures.length === 1 ? 'texture' : 'textures'}. It stands still: no moving parts.</p>{:else if !file}<p>Blender and most other 3D programs save this kind of file. It stands still in the game: no moving parts.</p>{/if}
      {#if busy}<p role="status">{busy}…</p>{/if}
      <input bind:this={input} id="glbfile" type="file" hidden accept=".glb" onchange={pick} /><button id="glbpick" class={file ? '' : 'main'} disabled={!!busy} onclick={() => input.click()}>{file ? 'Choose another file…' : 'Choose a file…'}</button></div></section>
  {#if error || report?.wrong.length || report?.hints.length || file?.glb.notes.length}<section class="notes">{#if error}<p class="err" role="alert">{error}</p>{/if}{#each report?.wrong || [] as w}<p class="err" role="alert">{w}</p>{/each}{#each [...new Set([...file?.glb.notes || [], ...report?.hints || []])] as h}<p>{h}</p>{/each}</section>{/if}
  {#if file}<section>
    <div class="ln"><label class="lb" for="gfront">Its front is</label><select id="gfront" bind:value={front} onchange={check}><option value="+z">+Z in the file (usual)</option><option value="-z">−Z in the file</option><option value="+x">+X in the file</option><option value="-x">−X in the file</option></select><span class="mut side">where the arrow points</span></div>
    <div class="ln"><label class="lb" for="ghigh">Height</label><input id="ghigh" inputmode="decimal" value={height || Math.round(report?.size[2] || 0) || ''} onchange={e => { height = number(e.currentTarget.value, 1, 4096); void check(); }} /><span class="mut side">units, a player is 94 tall</span></div>
    <div class="ln"><label class="lb" for="gmost">At most</label><input id="gmost" inputmode="numeric" value={most || report?.triangles || ''} onchange={e => { most = number(e.currentTarget.value, 4, 100000); void check(); }} /><span class="mut side">triangles, more get simplified</span></div>
    <label class="check"><input type="checkbox" id="gkeep" bind:checked={keep} onchange={check} />Keep its middle where the file has it</label></section>
  <section>
    <div class="ln"><label class="lb" for="gname">Name</label><input id="gname" maxlength="31" spellcheck="false" autocomplete="off" bind:value={name} disabled={!!of} aria-describedby="gnameinfo" onkeydown={e => { if (e.key === 'Enter') void add(); }} /></div><p id="gnameinfo" class={['under', (is === 'taken' || is === 'empty' || over) && 'err']}>{told}</p>
    <div class="ln use" role="radiogroup" aria-label="Use it"><span class="lb">Use it</span><div><label class="check"><input type="radio" name="guse" checked={only} onchange={() => { only = true; }} />Only for this map</label><label class="check"><input type="radio" name="guse" checked={!only} onchange={() => { only = false; }} />For all my maps</label></div></div>
    <div class="ln"><label class="lb" for="gstop">Players</label><select id="gstop" bind:value={stop}>{#each STOPS as [k, t]}<option value={k}>{t}</option>{/each}</select></div></section>{/if}
  <section class="end"><button onclick={() => dlg.close()}>Cancel</button><button class="main" id="glbadd" disabled={!fine} onclick={add}>{of || over ? 'Change the existing object' : 'Add to My objects'}</button></section>
</dialog>
<style>
  dialog{width:min(460px,92vw)}h2{margin:0}p{margin:0}.top{display:flex;gap:14px;align-items:center}.top>div{flex:1;display:flex;flex-direction:column;gap:6px;align-items:flex-start}b{font-weight:600;overflow-wrap:anywhere}canvas,.blank{width:132px;height:132px;flex:none;border-radius:3px;background:var(--sky)}
  .notes{max-height:22vh;overflow:auto}.notes p+p{margin-top:5px}.side{width:180px;flex:none}.err{color:var(--bad)}.under{margin:5px 0 0 74px}.use{align-items:flex-start;margin-top:8px}.use .lb{padding-top:3px}.use div{display:block}.check{margin-top:4px}.use .check{margin:0}
  .end{display:flex;justify-content:flex-end;gap:6px}.end button{min-height:28px}.end .main{padding:0 14px}
</style>
