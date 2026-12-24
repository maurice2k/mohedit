<script lang="ts">
  import type { Editor } from './editor.ts';
  import { ui } from './state.svelte.ts';
  import { getJson } from './api.ts';
  import { texturesOf } from './scene.ts';
  import { CHAPTERS, nice } from './thumbs.ts';
  let { ed }: { ed: Editor } = $props();
  let all = $state.raw<[string, number][]>([]), find = $state(''), used = $state(false), max = $state(60);
  const words = $derived(find.toLowerCase().split(/\s+/).filter(Boolean)), hit = (s: string) => words.every(w => s.toLowerCase().includes(w));
  const inMap = $derived.by(() => { if (!used) return null; void ui.rev; const s = new Set<string>(); for (const o of ed.doc.objs.values()) for (const t of texturesOf(o)) s.add(t.toLowerCase()); return s; });
  const tex = $derived(all.filter(([n, stock]) => (inMap ? inMap.has(n) : stock || words.length) && hit(n))), known = $derived.by(() => { void ui.rev; return [...ed.as.classes.values()].filter(c => c.min).map(c => ({ c, name: nice(c.name), at: CHAPTERS.find(x => x[1].test(c.name))![0] })).sort((a, b) => rank(a.c) - rank(b.c)); });
  /* Things without a model first, such as light sources and player starts, then real lamps. */
  const rank = (c: { name: string; model?: string }) => !c.model ? 0 : /^(static_)?lamp_/.test(c.name) ? 1 : 2;
  /* A search looks through all chapters. */
  const cls = $derived(known.filter(k => words.length ? words.every(w => (k.c.name + ' ' + k.name + ' ' + k.at).toLowerCase().includes(w)) : k.at === ui.chapter)), chapters = $derived(CHAPTERS.map(x => x[0]).filter(n => known.some(k => k.at === n)));
  const ents = $derived(ui.tool === 'entity');
  $effect(() => { void ents; find = ''; });
  $effect(() => { void find; void used; void ui.chapter; max = 60; list?.scrollTo(0, 0); });
  let list = $state<HTMLDivElement>();
  getJson<[string, number][]>('textures').then(r => { all = r; }).catch(() => {});
  const model = (c: HTMLCanvasElement, m: string) => ({ destroy: ed.thumbs.show(m, c) });
  const thumb = (c: HTMLCanvasElement, n: string) => { ed.as.thumb(n, c); };
</script>
<section>
  <div class="side"><input id="striphunt" type="search" placeholder={ui.tool === 'entity' ? 'Search entities and models' : 'Search textures'} bind:value={find} />{#if ui.tool === 'entity'}<select id="chapter" aria-label="Kind of entity" value={words.length ? '' : ui.chapter} onchange={e => { ui.chapter = e.currentTarget.value; find = ''; }}>{#if words.length}<option value="">All kinds</option>{/if}{#each chapters as c (c)}<option>{c}</option>{/each}</select>{#if !words.length && ui.chapter === 'Lights'}<small>Lamp models give no light. Add a Light source to them.</small>{:else}<span>{cls.length} {words.length ? 'found' : 'to choose from'}</span>{/if}{:else}<label class="check"><input id="usedonly" type="checkbox" bind:checked={used} />In this map</label><div class="seg" role="group" aria-label="What a texture goes on">{#each [['face', 'Face'], ['object', 'Object'], ['group', 'Group']] as [k, n]}<button data-scope={k} aria-pressed={ui.scope === k} title={k === 'group' ? 'The whole group, or everything selected' : ''} onclick={() => { ui.scope = k as 'face'; }}>{n}</button>{/each}</div>{/if}</div>
  <div class="list" bind:this={list} onscroll={e => { const t = e.currentTarget; if (t.scrollLeft + t.clientWidth > t.scrollWidth - 400) max += 60; }}>
    {#if ui.tool === 'entity'}{#each cls.slice(0, max) as { c, name } (c.name)}<button class="t" aria-pressed={ui.cls === c.name} title={c.name} onclick={() => { ui.cls = c.name; }}>{#if c.model}<canvas width="144" height="144" use:model={c.model}></canvas>{:else}<svg viewBox="0 0 32 32" aria-hidden="true" style:color={`rgb(${c.color.map(v => v * 190).join()})`}><path d={c.name === 'light' ? 'M16 4A8 8 0 0 0 11 18V22H21V18A8 8 0 0 0 16 4ZM12 25H20M14 28H18' : /^(info_player|ai_)/.test(c.name) ? 'M16 4A4 4 0 1 0 16 12 4 4 0 1 0 16 4ZM10 28V18A4 4 0 0 1 14 14H18A4 4 0 0 1 22 18V28' : /^sound/.test(c.name) ? 'M6 12H11L18 6V26L11 20H6ZM22 11A7 7 0 0 1 22 21' : 'M6 11 16 6 26 11V22L16 27 6 22ZM6 11 16 16 26 11M16 16V27'} /></svg>{/if}<span>{name}</span></button>{/each}
    {:else}{#each tex.slice(0, max) as [n] (n)}<button class="t" aria-pressed={ui.tex.toLowerCase() === n} title={n} onclick={() => ed.useTexture(n)}><canvas width="72" height="72" use:thumb={n}></canvas><span>{n.replace(/^.*\//, '')}</span></button>{/each}{/if}
  </div>
</section>
<style>
  section{grid-area:strip;display:grid;grid-template-columns:170px minmax(0,1fr);gap:10px;padding:7px 8px;border-top:1px solid var(--line)}.side{display:grid;align-content:start;gap:4px;height:94px;overflow:hidden}.seg button{flex:1;padding:0 4px}.list{display:flex;gap:3px;overflow:auto hidden;height:94px;padding:1px;scrollbar-width:thin}.t{flex:none;width:68px;height:80px;padding:2px;border-color:transparent;background:none;display:grid;grid-template-rows:60px 14px}.t canvas{width:62px;height:60px;background:#8d8a80;border-radius:2px;object-fit:cover}.t span{font-size:11px;line-height:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.t svg{width:62px;height:60px;padding:10px;box-sizing:border-box;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}small{font-size:11px;line-height:13px}.t[aria-pressed=true] svg{color:#fff!important}
</style>
