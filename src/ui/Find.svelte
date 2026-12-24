<script lang="ts">
  import { onMount } from 'svelte';
  import type { Editor } from './editor.ts';
  import type { Prefab } from './find.ts';
  import { ui, kb, fail } from './state.svelte.ts';
  import { search, numbersOf, numberText, type Hit } from '../core/find.ts';
  import type { Fit } from '../core/retexture.ts';
  let { ed }: { ed: Editor } = $props();
  let text = $state(''), max = $state(100), whole = $state(true), from = $state(''), fit = $state<Fit>('keep'), few = $state(''), list = $state.raw<Prefab[] | null>(null), name = $state(''), taken = $state(false), input = $state<HTMLInputElement>();
  /* Searching waits a moment, so that typing stays quick in large maps. */
  let query = $state(''), timer = 0; const type = () => { clearTimeout(timer); timer = window.setTimeout(() => { query = text; max = 100; }, 120); };
  const hits = $derived.by(() => { void ui.rev; return query.trim() ? search(ed.doc, query) : []; }), ids = $derived([...new Set(hits.flatMap(h => h.ids))]), nums = $derived.by(() => hits.length ? numbersOf(ed.doc) : null), sel = $derived.by(() => { void ui.rev; return new Set(ed.doc.sel.ids); });
  const chosen = $derived(sel.size), faces = $derived.by(() => { void ui.rev; return ed.doc.sel.faces.length; }), all = $derived(whole || !chosen), tex = $derived.by(() => { void ui.rev; return ui.panel === 'replace' ? ed.find.textures(all) : []; }), n = $derived(tex.find(t => t.tex.toLowerCase() === from.toLowerCase())), words = $derived(few.toLowerCase().split(/\s+/).filter(Boolean)), shown = $derived(tex.filter(t => words.every(w => t.tex.toLowerCase().includes(w)))), s = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const pic = (c: HTMLCanvasElement, n: string) => { if (n) ed.as.thumb(n, c); }, run = (f: () => Promise<unknown>) => async () => { try { ui.error = ''; await f(); } catch (e) { fail((e as Error).message); } };
  const load = run(async () => { list = await ed.find.list(); /* What Claude made has no picture yet. */ const bare = list.filter(p => !p.pic); for (const p of bare) await ed.find.picture(p.name).catch(() => {}); if (bare.length) list = await ed.find.list(); });
  const keep = (over: boolean) => run(async () => { taken = false; try { await ed.find.keep(name, over); name = ''; } catch (e) { taken = /exists/.test((e as Error).message); throw e; } await load(); });
  $effect(() => { if (ui.panel === 'prefabs') void load(); }); $effect(() => { if (ui.panel === 'find') input?.focus(); });
  onMount(() => { const f = ed.doc.sel.face, o = f && ed.doc.objs.get(f.id); if (o?.t === 'brush') from = o.faces[f!.face].tex; whole = !chosen; return () => clearTimeout(timer); });
  const title = (h: Hit) => { const o = nums?.of(h.id); return [`Object ${h.id}`, o ? 'in the file ' + numberText(o) : ''].filter(Boolean).join(', '); };
</script>
<div class="head"><div class="seg" role="group" aria-label="What to do">{#each [['find', 'Find'], ['replace', 'Textures'], ['prefabs', 'Prefabs']] as [k, t]}<button data-panel={k} aria-pressed={ui.panel === k} onclick={() => { ui.panel = k as 'find'; }}>{t}</button>{/each}</div><button aria-label="Close" onclick={() => { ui.panel = ''; }}>×</button></div>
{#if ui.panel === 'find'}
  <input id="findtext" type="search" placeholder="Class, key, texture or number" bind:value={text} bind:this={input} oninput={type} onkeydown={e => { if (e.key === 'Enter' && text === query && hits[0]) ed.find.go(hits[0]); }} />
  {#if query.trim()}<div class="sum"><span role="status">{hits.length ? `${hits.length} found` : 'Nothing found'}</span>{#if hits.length}<button id="findall" onclick={() => ed.find.show(ids)}>Select all</button>{/if}</div>
    <div class="list">{#each hits.slice(0, max) as h (h.id)}<button class="hit" title={title(h)} aria-pressed={h.ids.length > 0 && h.ids.every(i => sel.has(i))} onclick={() => ed.find.go(h)}><b>{h.title}</b><small>{h.why}</small></button>{/each}{#if hits.length > max}<button id="findmore" onclick={() => { max += 300; }}>Show more</button>{/if}</div>
  {:else}<p>Words look through classes, keys, values, group names and textures. <code>targetname=door</code> looks at one key only.</p><p>Numbers find an object. <code>entity 3 brush 12</code> goes by the numbers MOHRadiant and the compilers use.</p>{/if}
{:else if ui.panel === 'replace'}
  <div class="seg wide" role="group" aria-label="Where"><button id="inmap" aria-pressed={all} onclick={() => { whole = true; }}>Whole map</button><button id="insel" aria-pressed={!all} disabled={!chosen} onclick={() => { whole = false; }}>{faces ? s(faces, 'face') : 'Selection'}</button></div>
  <div class="swap"><div>{#key from}<canvas width="72" height="72" use:pic={from}></canvas>{/key}<small title={from}>{from ? from.replace(/^.*\//, '') : 'Pick one below'}</small></div><span aria-hidden="true">→</span><div>{#key ui.tex}<canvas width="72" height="72" use:pic={ui.tex}></canvas>{/key}<small title={ui.tex}>{ui.tex.replace(/^.*\//, '')}</small></div></div>
  <p>The new one is picked in the strip at the bottom.</p>
  <label class="fit">Picture <select id="fitmode" bind:value={fit}><option value="keep">Keep scale and place</option><option value="area">Cover the same area</option><option value="reset">Normal size and place</option></select></label>
  <button id="replace" class="hot" disabled={!n || from.toLowerCase() === ui.tex.toLowerCase()} onclick={run(() => ed.find.replace(all, from, ui.tex, fit))}>{n ? `Replace on ${s(n.sides, 'surface')}, ${s(n.objects, 'object')}` : 'Replace'}</button>
  <h3>{all ? 'In this map' : 'In the selection'}</h3><input type="search" id="texfew" placeholder="Search these" bind:value={few} />
  <div class="list tex">{#each shown.slice(0, 200) as t (t.tex.toLowerCase())}<button class="hit" title={t.tex} data-tex={t.tex.toLowerCase()} aria-pressed={from.toLowerCase() === t.tex.toLowerCase()} onclick={() => { from = t.tex; }}><canvas width="40" height="40" use:pic={t.tex}></canvas><span><b>{t.tex.replace(/^.*\//, '')}</b><small>{s(t.sides, 'surface')}, {s(t.objects, 'object')}</small></span></button>{/each}</div>
{:else}
  <form onsubmit={e => { e.preventDefault(); void keep(false)(); }}><label for="prefabname">Keep the selection as</label><div class="new"><input id="prefabname" placeholder="Name" bind:value={name} oninput={() => { taken = false; }} disabled={!chosen} /><button id="prefabsave" disabled={!chosen || !name.trim()}>Keep</button></div>{#if taken}<button id="prefabover" type="button" onclick={keep(true)}>Replace the old one</button>{/if}</form>
  <p>{chosen ? `${s(chosen, 'object')} selected.` : 'Select something first.'} {kb('To copy only once, Cmd+C and Cmd+V do it, also into another map or tab.')}</p>
  {#if list}{#each list as p (p.name)}<div class="pre"><button data-prefab={p.name} title="Click, then click in the map. R turns it" onclick={run(() => ed.find.place(p.name))}>{#if p.pic}<img src={`/api/prefabpic?name=${encodeURIComponent(p.name)}&t=${p.pic}`} alt="" width="88" height="64" />{:else}<span class="nopic"></span>{/if}<b>{p.name}</b></button><button aria-label={`Delete ${p.name}`} title="Delete" onclick={run(async () => { if (!confirm(`Delete the prefab "${p.name}"? Maps that use it keep what is in them.`)) return; await ed.find.forget(p.name); await load(); })}>×</button></div>{:else}<p>No prefabs yet.</p>{/each}{/if}
{/if}
<style>
  .head{display:grid;grid-template-columns:minmax(0,1fr) 32px;gap:6px;margin-bottom:10px}.head>button{padding:0}.seg button{flex:1;padding:0 6px}.wide{margin-bottom:10px}.sum{display:flex;align-items:center;justify-content:space-between;margin:8px 0}
  .list{display:grid;gap:3px}.hit{display:grid;text-align:left;padding:4px 8px;line-height:1.25;height:auto}.hit b,.hit small,.swap small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.hit small{font-weight:400;opacity:.8}.tex{margin-top:6px}.tex .hit{grid-template-columns:40px minmax(0,1fr);gap:8px;align-items:center;padding:3px}.tex span{display:grid}
  .swap{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:8px;align-items:center;margin-bottom:8px}.swap div{display:grid;justify-items:center}.swap small{max-width:100%}.swap canvas{background:#8d8a80;border-radius:3px}.fit{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:center}#replace{width:100%;margin:10px 0 0}
  .new{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;margin:4px 0 6px}form{margin-bottom:8px}.pre{display:grid;grid-template-columns:minmax(0,1fr) 30px;gap:4px;margin-bottom:4px}.pre button{padding:0;height:auto}.pre button:first-child{display:grid;grid-template-columns:88px minmax(0,1fr);gap:10px;align-items:center;text-align:left;overflow:hidden}.pre img,.nopic{display:block;width:88px;height:64px;background:#b7c8ce}.pre b{overflow-wrap:anywhere}code{font-size:12.500px}
</style>
