<script lang="ts">
  /** For every selection: links, hiding, keeping it for later. */
  import type { Editor } from './editor.ts';
  import { ui, kb } from './state.svelte.ts';
  import { get } from '../core/map.ts';
  import { nameOf, targetOf } from '../core/find.ts';
  let { ed }: { ed: Editor } = $props();
  const l = $derived.by(() => { void ui.rev; return ed.find.chosen(); }), name = (e: typeof l[0]) => nameOf(e) || get(e, 'classname') || 'entity';
</script>
{#if l.length && l.length < 3}<section><h3>Link</h3>
  {#if l.length === 2}{#each [[l[0], l[1]], [l[1], l[0]]] as [a, b]}{@const on = !!targetOf(a) && targetOf(a).toLowerCase() === nameOf(b).toLowerCase()}<button class="wide" data-link={a.id} aria-pressed={on} title={on ? 'Click to take the link away' : 'The first one sets off the second one'} onclick={() => on ? ed.find.unlink(a.id) : ed.find.link(a.id, b.id)}>{name(a)} → {name(b)}</button>{/each}
  {:else}<div class="acts"><button id="draglink" aria-pressed={ui.linking} title="Drag from what sets something off to what it should set off" onclick={() => ed.find.dragLink()}>Draw a link</button>{#if targetOf(l[0])}<button id="unlink" onclick={() => ed.find.unlink(l[0].id)}>Unlink from {targetOf(l[0])}</button>{/if}</div>{/if}</section>{/if}
<section><details id="reuse"><summary>View and reuse</summary>
<div class="acts"><button id="hide" title="H. Shift+H shows everything" onclick={() => ed.find.hideSelected()}>Hide</button><button id="only" title="Hides everything else" onclick={() => ed.find.only()}>Show only this</button><button id="keep" title={kb('Keeps it under a name, to place it again later. Cmd+C copies it for once')} onclick={() => ed.find.panel('prefabs')}>Keep as prefab</button></div></details></section>
<style>.wide{width:100%;margin-bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.acts{margin-top:0}</style>
