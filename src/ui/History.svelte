<script lang="ts">
  import type { Editor } from './editor.ts';
  import { ui, fail } from './state.svelte.ts';
  import { openingsOf } from '../core/history.ts';
  let { ed }: { ed: Editor } = $props();
  let max = $state(200), more = $state(-1), name = $state('');
  const h = $derived(ed.hist), steps = $derived.by(() => { void ui.rev; return ui.history === 'steps' ? h.list() : []; }), head = $derived.by(() => { void ui.rev; return ed.doc.head; }), names = $derived.by(() => { void ui.rev; return h.versions; }), holes = $derived.by(() => { void ui.rev; return ui.history === 'openings' ? openingsOf(ed.doc.objs.values()) : []; });
  const chosen = $derived.by(() => { void ui.rev; const g = ed.gapSelected(), p = ed.doc.sel.part; return g ? `w${g.w.id}.${g.g.i}` : p?.ref.o !== undefined ? `b${p.id}.${p.ref.o}` : ''; });
  const run = (f: () => Promise<unknown> | void) => async () => { try { ui.error = ''; await f(); } catch (e) { ui.busy = ''; fail((e as Error).message); } };
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }), clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const WHERE = { done: '', undone: 'undone', aside: 'other branch' };
</script>
<div class="top"><div class="seg" role="group" aria-label="History"><button aria-pressed={ui.history === 'steps'} onclick={() => { ui.history = 'steps'; }}>Steps</button><button id="openings" aria-pressed={ui.history === 'openings'} onclick={() => { ui.history = 'openings'; }}>Doors, windows</button></div><button onclick={() => { ui.history = ''; }}>Close</button></div>
{#if ui.unrecorded}<p class="warn">{ui.unrecorded}</p>{/if}
{#if ui.history === 'steps'}
  <p>Click a step to see the map as it was then. Nothing after it is lost.</p>
  {#if names.length}<h3>Versions</h3>{#each names as v (v.id)}<button class="step" class:now={v.step === head} onclick={run(() => h.jump(v.step))}><b>{v.name}</b><small>step {v.step}</small></button>{/each}{/if}
  {#each steps.slice(0, max) as s, i (s.id)}
    {#if i === 0 || day(steps[i - 1].time) !== day(s.time)}<h3>{day(s.time)}</h3>{/if}
    <div class="row"><button class={['step', s.state, s.id === head && 'now']} data-step={s.id} aria-current={s.id === head ? 'step' : undefined} onclick={run(() => h.jump(s.id))}><span>{s.id}</span><b>{s.label}{#if names.find(v => v.step === s.id)}, {names.find(v => v.step === s.id)!.name}{/if}</b><small>{WHERE[s.state] || clock(s.time)}</small></button><button class="dots" aria-label={`More for step ${s.id}`} aria-expanded={more === s.id} onclick={() => { more = more === s.id ? -1 : s.id; name = names.find(v => v.step === s.id)?.name || ''; }}>…</button></div>
    {#if more === s.id}<div class="more"><form onsubmit={e => { e.preventDefault(); void run(async () => { await h.name(s.id, name); more = -1; })(); }}><input aria-label="Version name" placeholder="Name, for example Beta 1" bind:value={name} /><button>Save name</button></form>{#if s.id && s.state === 'done'}<button onclick={run(async () => { await h.onlyThis(s.id); more = -1; })}>Undo only this step</button>{/if}</div>{/if}
  {/each}
  {#if steps.length > max}<button onclick={() => { max += 400; }}>Show older steps</button>{/if}
{:else}
  <p>Every door and window whose wall is remembered. Restoring puts the wall back as it was before.</p>
  {#each holes as o (o.key)}<div class={['hole', chosen === o.key && 'now']}><button class="step" onclick={() => h.show(o)}><b>{o.kind === 'door' ? (o.opens ? 'Door that opens' : 'Door') : 'Window'}</b><small>{Math.round(o.w)} × {Math.round(o.h)}{o.smart ? ', building' : ''}</small></button><button onclick={run(() => h.restore(o))}>Restore wall</button></div>{:else}<p>There are none in this map yet. Openings that came with an old map are ordinary brushes and cannot be listed.</p>{/each}
{/if}
<style>
  .top{display:flex;justify-content:space-between;gap:6px;margin-bottom:10px}.row,.hole{display:flex;gap:4px;margin-bottom:3px}.step{flex:1;display:flex;gap:8px;align-items:baseline;text-align:left;min-height:30px}.step span{color:var(--dim);min-width:22px;font-variant-numeric:tabular-nums}.step b{flex:1;font-weight:500;overflow-wrap:anywhere}.step small{color:var(--dim);flex:none}
  .hole .step{flex-wrap:wrap;gap:0 8px;padding:4px 10px}.hole b{flex:1 0 100%}
  .undone b,.aside b{color:var(--dim)}.aside b{font-style:italic}.step.now,.hole.now .step{border-color:var(--key);box-shadow:inset 4px 0 0 var(--key)}.step.now b{font-weight:700}.dots{padding:0 8px;min-height:30px}.more{margin:0 0 8px;display:grid;gap:4px}.more form{display:flex;gap:4px}.more input{flex:1}.warn{color:var(--hot)}
</style>
