<script lang="ts">
  /** What to look at before the map is given to others. */
  import { ui } from './state.svelte.ts';
  import type { Checker } from './check.svelte.ts';
  import { LEVELS, type Hint } from '../core/hints.ts';
  let { check, mapName }: { check: Checker; mapName: () => string } = $props();
  const SIGN = { must: 'M8 2 15 14H1zM8 6.500v3.500M8 12v.1', wrong: 'M8 1.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM8 4.500v4.500M8 11.500v.1', slow: 'M9 1.500 3.500 9H8l-1 5.500L12.500 7H8z' };
  const FIX = { coarser: 'Make them coarser', undouble: 'Remove them' };
  /** Which place of each hint was shown last. */
  let at = $state<Record<string, number>>({});
  const hints = $derived(check.now.hints), hidden = $derived(check.now.hidden);
  const go = (h: Hint, by: number) => { const n = h.places.length, i = h.key in at ? (Math.min(at[h.key], n - 1) + by + n) % n : 0; at[h.key] = i; check.show(h, h.places[i]); };
  const spot = (h: Hint) => h.places[Math.min(at[h.key] ?? 0, h.places.length - 1)];
  const whole = (h: Hint) => !h.places[0].ids.length && !h.places[0].from && h.key !== 'leak';
  const ignore = (h: Hint, one: boolean) => { check.ignore(h, one ? [spot(h)] : h.places); };
</script>
<div class="top"><h2>Check map</h2><button id="checkagain" disabled={check.running} onclick={() => void check.run(mapName())}>{check.running ? 'Checking' : 'Check again'}</button><button class="x" aria-label="Close" onclick={() => { ui.check = false; }}>×</button></div>
<div role="status">
  {#if check.running}<p id="checkstate">{hints.length ? 'Still looking for leaks and heavy places.' : 'Looking at the map.'} You can go on working.</p>
  {:else if check.error}<p class="warn">{check.error}</p>
  {:else if check.old}<p id="checkstate">The map has changed since this check.</p>{/if}
  {#if check.skipped}<p class="warn">{check.skipped}</p>{/if}
  {#if check.done && !hints.length && !check.running}<p id="allfine"><b>Nothing found.</b> {hidden ? 'Except for what you ignore.' : check.skipped ? '' : 'No leaks, nothing missing, nothing too heavy.'}</p>{/if}
</div>
{#each LEVELS as [level, name] (level)}{@const l = hints.filter(h => h.level === level)}{#if l.length}
  <h3 class={level}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={SIGN[level]} /></svg>{name} <span>{l.length}</span></h3>
  {#each l as h (h.key)}{@const n = h.places.length}{@const p = spot(h)}<article class={level} data-hint={h.key}>
    <b>{h.title}</b><p>{h.why}</p>
    {#if h.key === 'missing'}<ul>{#each h.places.slice(0, 12) as f}<li>{f.text}</li>{/each}</ul>{#if n > 12}<p>and {n - 12} more</p>{/if}
    {:else if p.text && (h.key in at || n === 1)}<p class="this">{p.text}</p>{/if}
    <div class="do">
      {#if h.key === 'missing' || h.key === 'name'}{:else if whole(h)}<button onclick={() => go(h, 0)}>Map settings</button>
      {:else if n === 1}<button data-do="show" onclick={() => go(h, 0)}>Show</button>
      {:else}<button class="step" aria-label="Previous place" onclick={() => go(h, -1)}>‹</button><button data-do="show" onclick={() => go(h, h.key in at ? 1 : 0)}>{h.key in at ? `${Math.min(at[h.key], n - 1) + 1} of ${n}` : `Show ${n} places`}</button><button class="step" aria-label="Next place" onclick={() => go(h, 1)}>›</button>{/if}
      {#if h.fix}<button data-do="fix" onclick={() => check.fix(h)}>{FIX[h.fix]}</button>{/if}
      {#if h.key !== 'leak'}{#if n > 1 && h.key in at}<button data-do="ignore1" title="Hides only the place shown" onclick={() => ignore(h, true)}>Ignore this</button>{/if}<button data-do="ignore" title="Hides this for this map" onclick={() => ignore(h, false)}>Ignore{n > 1 ? ' all' : ''}</button>{/if}
    </div>
  </article>{/each}{/if}{/each}
{#if hidden}<p class="gone">Ignored: {hidden} <button id="unignore" onclick={() => check.unignore()}>Show again</button></p>{/if}
<style>
  .top{display:flex;gap:6px;align-items:center;margin-bottom:8px}.top h2{flex:1;margin:0;font-size:13px}.x{width:28px;padding:0}.warn{color:var(--hot)}
  h3{display:flex;gap:6px;align-items:center;margin:14px 0 6px}h3 span{color:var(--dim);font-weight:400}svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.500;stroke-linejoin:round;stroke-linecap:round;flex:none}
  article{border-left:3px solid var(--line);padding:2px 0 2px 9px;margin-bottom:12px}article p{margin:2px 0 6px}article .this{color:var(--ink)}ul{margin:0 0 6px;padding:0 0 0 14px;overflow-wrap:anywhere}
  .must svg{color:var(--must)}.wrong svg{color:var(--wrong)}.slow svg{color:var(--slow)}article.must{border-color:var(--must)}article.wrong{border-color:var(--wrong)}article.slow{border-color:var(--slow)}
  h3,article{--must:#c8321a;--wrong:#c08a00;--slow:#3f7fb5}.do{display:flex;flex-wrap:wrap;gap:4px}.do .step{width:24px;padding:0}.gone{display:flex;align-items:center;gap:8px;margin-top:14px}
</style>
