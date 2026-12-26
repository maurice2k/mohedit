<script lang="ts">
  import type { Editor } from './editor.ts';
  import { ui } from './state.svelte.ts';
  import { getJson } from './api.ts';
  import { texturesOf } from './scene.ts';
  import { catalog, findIn, kindsIn, type Thing } from '../core/catalog.ts';
  import { signOf } from './thumbs.ts';
  let { ed, all: open }: { ed: Editor; /** Opens the page with all objects. */ all: () => void } = $props();
  let all = $state.raw<[string, number][]>([]), find = $state(''), used = $state(false), max = $state(60);
  const words = $derived(find.toLowerCase().split(/\s+/).filter(Boolean)), hit = (s: string) => words.every(w => s.toLowerCase().includes(w));
  const inMap = $derived.by(() => { if (!used) return null; void ui.rev; const s = new Set<string>(); for (const o of ed.doc.objs.values()) for (const t of texturesOf(o)) s.add(t.toLowerCase()); return s; });
  const tex = $derived(all.filter(([n, stock]) => (inMap ? inMap.has(n) : stock || words.length) && hit(n)));
  /* While the blocks of an object are edited, the strip is for painting them. */
  const ents = $derived(ui.tool === 'entity' && !ui.edit), known = $derived.by((): Thing[] => { if (!ents) return []; void ui.rev; return catalog(ed.map.objs.values(), ed.as.classes, ui.own, ui.brought); }), kinds = $derived(kindsIn(known).map(k => k[0]));
  /* What the map uses most, then things without a shape, such as light and player starts, then real lamps. */
  const rank = (t: Thing) => !t.model && !/^trigger_/.test(t.cls) ? 0 : /lamp/.test(t.cls) ? 1 : 2;
  const cls = $derived(findIn(ui.chapter === 'In this map' ? known.filter(t => t.ids.length) : ui.chapter === 'My objects' ? known.filter(t => t.own) : kinds.includes(ui.chapter) ? known.filter(t => t.kind === ui.chapter) : known, find).sort((a, b) => b.ids.length - a.ids.length || rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { numeric: true })));
  $effect(() => { void ents; find = ''; });
  $effect(() => { void find; void used; void ui.chapter; max = 60; list?.scrollTo(0, 0); });
  let list = $state<HTMLDivElement>();
  getJson<[string, number][]>('textures').then(r => { all = r; }).catch(() => {});
  /* A search looks through all kinds. */ const typed = () => { if (find && kinds.includes(ui.chapter)) ui.chapter = 'All kinds'; };
  const model = (c: HTMLCanvasElement, m: string) => ({ destroy: ed.thumbs.show(m, c) });
  const thumb = (c: HTMLCanvasElement, n: string) => { ed.as.thumb(n, c); };
</script>
<section>
  <div class="side">{#if ents}<input id="striphunt" type="search" aria-label="Search objects" placeholder="Search objects" bind:value={find} oninput={typed} /><select id="chapter" aria-label="Which objects" value={kinds.includes(ui.chapter) || /^(In this map|My objects)$/.test(ui.chapter) ? ui.chapter : 'All kinds'} onchange={e => { ui.chapter = e.currentTarget.value; }}>{#each ['All kinds', 'In this map', 'My objects', ...kinds] as c (c)}<option>{c}</option>{/each}</select><button id="allobjects" onclick={open}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z" /></svg>Open all objects</button>
    {:else}<input id="striphunt" type="search" aria-label="Search textures" placeholder="Search textures" bind:value={find} /><label class="check"><input id="usedonly" type="checkbox" bind:checked={used} />In this map</label><div class="seg" role="group" aria-label="What a texture goes on">{#each [['face', 'Face'], ['object', 'Object'], ['group', 'Group']] as [k, n]}<button data-scope={k} aria-pressed={ui.scope === k} title={k === 'group' ? 'The whole group, or everything selected' : ''} onclick={() => { ui.scope = k as 'face'; }}>{n}</button>{/each}</div>{/if}</div>
  <div class="list" bind:this={list} onscroll={e => { const t = e.currentTarget; if (t.scrollLeft + t.clientWidth > t.scrollWidth - 400) max += 60; }}>
    {#if ents}{#if ui.chapter === 'Lamps and lights'}<p class="tip">Lamps give no light. Place a Light next to them.</p>{/if}{#each cls.slice(0, max) as t (t.key)}<button class="t" data-cls={t.cls} aria-pressed={!!ui.held && ui.held.cls === t.cls && (ui.held.model || '') === t.model} title={`${t.name}, placed ${t.ids.length === 1 ? 'once' : t.ids.length + ' times'}`} onclick={() => ed.hold(t.cls, t.model || undefined)}>{#if t.model}<canvas width="124" height="120" use:model={t.model}></canvas>{:else}<svg viewBox="0 0 32 32" aria-hidden="true"><path d={signOf(t.cls)} /></svg>{/if}<span>{t.name}</span></button>{:else}<p class="tip">{ui.chapter === 'My objects' && !find ? 'You have no objects yet. Select blocks and press “Save as object…”.' : 'Nothing found. Try another word or kind.'}</p>{/each}
    {:else}{#each tex.slice(0, max) as [n] (n)}<button class="t" aria-pressed={ui.tex.toLowerCase() === n} title={n} onclick={() => ed.useTexture(n)}><canvas width="72" height="72" use:thumb={n}></canvas><span>{n.replace(/^.*\//, '')}</span></button>{/each}{/if}
  </div>
</section>
<style>
  section{grid-area:strip;display:grid;grid-template-columns:170px minmax(0,1fr);gap:10px;padding:7px 8px;border-top:1px solid var(--line)}.side{display:grid;align-content:start;gap:4px;height:94px;overflow:hidden}.seg button{flex:1;padding:0 4px}.list{display:flex;gap:3px;overflow:auto hidden;height:94px;padding:1px;scrollbar-width:thin}.t{flex:none;width:68px;height:80px;padding:2px;border-color:transparent;background:none;display:grid;grid-template-rows:60px 14px}.t canvas{width:62px;height:60px;background:#8d8a80;border-radius:2px;object-fit:cover}.t span{font-size:11px;line-height:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.t svg{width:62px;height:60px;padding:10px;box-sizing:border-box;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
  .t[aria-pressed=true]{background:var(--key);border-color:var(--key)}.tip{flex:none;width:150px;margin:0;padding:14px 8px}#allobjects{display:flex;align-items:center;justify-content:center;gap:6px}#allobjects svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linejoin:round}.t>svg{background:var(--sign);color:var(--signink);border-radius:2px}
</style>
