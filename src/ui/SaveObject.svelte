<script lang="ts">
  /** Blocks become an object: what goes in, how it looks, its name, where it can be used and what players do at it. */
  import type { Editor } from './editor.ts';
  import { ui } from './state.svelte.ts';
  import { cleanName, STOPS, type Stop } from '../core/objects.ts';
  import { sortOut, tooMuch } from '../core/placed.ts';
  import { geo } from '../core/space.ts';
  import { DETAIL } from '../core/map.ts';
  import { clipText } from '../core/clip.ts';
  import { nameState } from './objects.ts';
  let { ed }: { ed: Editor } = $props();
  let dlg: HTMLDialogElement, pic = $state(''), name = $state(''), only = $state(true), stop = $state<Stop>('shape'), busy = $state(false), error = $state(''), turn = 0, url = '';
  const parts = $derived.by(() => { void ui.rev; return ui.saving ? sortOut(ed.doc, ed.doc.sel.ids) : null; }), n = $derived(parts?.blocks.length || 0), curves = $derived(parts?.blocks.filter(o => o.t === 'patch').length || 0), much = $derived(parts && n && !parts.whole.length ? tooMuch(parts.blocks, t => !ed.as.info.get(t)?.none) : '');
  /** Large blocks that are not detail may be what keeps the map closed. */ const outer = $derived(!!parts?.blocks.some(o => { const b = geo(o).box; return o.t === 'brush' && !o.faces.some(f => f.c & DETAIL || /\+surfaceparm detail/.test(f.ext)) && b.max.filter((v, i) => v - b.min[i] >= 192).length > 1; }));
  const clean = $derived(cleanName(name)), state = $derived.by(() => { void ui.rev; return nameState(ed, name); }), bad = $derived(state === 'empty' || state === 'taken' || !!much || !n || !!parts?.whole.length);
  const note = $derived(state === 'empty' ? 'It needs a name with letters.' : state === 'taken' ? 'The game or this map already uses this name. Choose another.' : state === 'mine' ? `You already have an object called ${clean}. This would change it everywhere.` : clean !== name ? `It will be called ${clean}.` : 'Small letters, numbers and _.');
  $effect(() => { if (ui.saving && !dlg.open) { const g = parts?.blocks[0]?.g; name = g && parts!.blocks.every(o => o.g?.id === g.id) && !/^group \d+$/i.test(g.name) ? cleanName(g.name) : ''; only = true; stop = 'shape'; error = ''; dlg.showModal(); } else if (!ui.saving && dlg.open) dlg.close(); });
  /* The real blocks, drawn as they are. */ $effect(() => { const l = parts?.blocks, me = ++turn; if (url) URL.revokeObjectURL(url); pic = url = ''; if (l?.length) void ed.find.photo(clipText(ed.doc, l.map(o => o.id))).then(b => { if (me === turn) pic = url = URL.createObjectURL(b); }).catch(() => {}); });
  const blocks = () => { const p = parts!, keep = [...ed.doc.sel.ids].filter(i => !p.whole.some(o => o.id === i)); ed.explode(); ed.select([...keep, ...ed.doc.sel.ids]); };
  async function go(e: SubmitEvent) { e.preventDefault(); if (bad || busy) return; busy = true; error = ''; try { await ed.saveAs({ name: clean, only, stop, over: state === 'mine' }); ui.saving = false; } catch (x) { error = (x as Error).message; } busy = false; }
</script>
<dialog bind:this={dlg} id="saveobject" aria-labelledby="sotitle" onclose={() => { ui.saving = false; }} oncancel={e => { if (busy) e.preventDefault(); }}>
  {#if parts}<form onsubmit={go}><h2 id="sotitle">Save as object</h2>
    <div class="top"><span class="pic">{#if pic}<img src={pic} alt="The blocks as they look now" />{/if}</span><div><b>{!n ? 'First it has to be plain blocks.' : n === 1 ? `1 ${curves ? 'curve' : 'block'} becomes one object.` : `${n} blocks become one object.`}</b><p>Your blocks are kept with it, so you can change it later.</p>
      {#if parts.beside.length}<p id="beside">{parts.beside.join(', ')} {parts.beside.length === 1 && parts.beside[0].startsWith('1 ') ? 'stays' : 'stay'} beside it: only blocks can go into an object.</p>{/if}
      {#if outer}<p id="outer">An object does not close the map to the outside. Keep its outer walls, floors and ceilings as blocks.</p>{/if}</div></div>
    {#if parts.whole.length}<p class="err" id="wholes">{parts.whole.some(o => o.t === 'smart') ? 'A building' : 'A garden wall'} has to be turned into plain blocks first. After that its size and floors can no longer be set by numbers.</p><button type="button" id="wholego" onclick={blocks}>Turn into blocks</button>{/if}
    <label class="ln"><span class="lb">Name</span><!-- svelte-ignore a11y_autofocus --><input id="soname" bind:value={name} maxlength="31" spellcheck="false" autocomplete="off" autofocus aria-describedby="sonote" /></label><p id="sonote" class={[(state === 'taken' || state === 'mine') && 'err']} role="status">{note}</p>
    <label class="check"><input type="radio" name="soscope" checked={only} onchange={() => { only = true; }} />Only for this map</label><label class="check"><input type="radio" name="soscope" checked={!only} onchange={() => { only = false; }} />For all my maps</label>
    <label class="ln"><span class="lb">Players</span><select id="sostop" bind:value={stop}>{#each STOPS as [k, t] (k)}<option value={k}>{t}</option>{/each}</select></label>
    {#if much || error}<p class="err" id="soerror" role="alert">{much || error}</p>{/if}
    <div class="end"><button type="button" disabled={busy} onclick={() => { ui.saving = false; }}>Cancel</button><button class="main" id="sogo" disabled={bad || busy}>{busy ? 'Saving…' : state === 'mine' ? 'Change the existing object' : 'Save as object'}</button></div></form>{/if}
</dialog>
<style>#saveobject{width:min(440px,94vw)}.top{display:flex;gap:12px;margin-bottom:10px}.top p{margin:4px 0 0}.pic{flex:none;width:132px;height:96px;border-radius:4px;background:#b7c8ce;overflow:hidden}.pic img{width:100%;height:100%;object-fit:cover;display:block}.ln{display:flex;gap:6px;align-items:center;margin-top:8px}.lb{width:70px;flex:none}.ln input,.ln select{flex:1;min-width:0}#sonote{margin:4px 0 8px 76px}.err{color:var(--hot)}.end{display:flex;justify-content:flex-end;gap:6px;margin-top:14px}input[type=radio]{width:14px;height:14px;flex:none}</style>
