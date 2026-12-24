<script lang="ts">
  import type { Editor } from './editor.ts';
  import { ui } from './state.svelte.ts';
  import { get, type Entity } from '../core/map.ts';
  import Choose from './Choose.svelte';
  let { ed, ent }: { ed: Editor; ent: Entity } = $props();
  let k = $state(''), v = $state('');
  const c = $derived.by(() => { void ui.rev; return ed.as.classes.get(get(ent, 'classname') || ''); }), flags = $derived(Number(get(ent, 'spawnflags') || 0));
</script>
{#each ent.kv as [a, val] (a)}<div class="kv"><label for={'kv-' + a} title={a}>{a}</label><input id={'kv-' + a} value={val} onchange={e => ed.setKey(ent.id, a, e.currentTarget.value)} />{#if a !== 'classname'}<button aria-label={'Remove ' + a} onclick={() => ed.setKey(ent.id, a, null)}>×</button>{/if}</div>{/each}
<form class="kv" onsubmit={e => { e.preventDefault(); if (k.trim()) { ed.setKey(ent.id, k.trim(), v); k = v = ''; } }}><input id="newkey" placeholder="key" aria-label="New key" bind:value={k} /><input id="newval" placeholder="value" aria-label="New value" bind:value={v} /><button aria-label="Add key" disabled={!k.trim()}>+</button></form>
<Choose {ed} {ent} />
{#if c?.flags.some(f => f !== 'x' && f !== '-')}<h3>Options</h3>{#each c.flags as f, i}{#if f !== 'x' && f !== '-' && i < 24}<label class="check"><input type="checkbox" checked={!!(flags & 1 << i)} onchange={() => { const n = flags ^ 1 << i; ed.setKey(ent.id, 'spawnflags', n ? String(n) : null); }} />{f}</label>{/if}{/each}{/if}
{#if c?.doc}<details><summary>What the keys mean</summary><pre>{c.doc}</pre></details>{/if}
<style>.kv{display:grid;grid-template-columns:92px minmax(0,1fr) 24px;gap:4px;align-items:center;margin-bottom:4px}.kv label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kv button{padding:0}pre{white-space:pre-wrap;font:11px/1.45 ui-monospace,Menlo,monospace;color:var(--dim)}summary{margin-top:4px}</style>
