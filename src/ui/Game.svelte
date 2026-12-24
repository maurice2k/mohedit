<script lang="ts">
  import { onMount } from 'svelte';
  import type { Editor } from './editor.ts';
  import { say, fail, ui } from './state.svelte.ts';
  import { GameLink, type Status } from './game.ts';
  let { ed, mapName }: { ed: Editor; mapName: () => string } = $props();
  const link = $derived(new GameLink(ed, () => ui.key)); let s = $state<Status | null>(null), busy = $state(false), told = '', quiet = 0;
  /** Looks after the game from now on. */
  export function watch() { quiet = 0; void tick(); }
  export const game = () => link; export const on = () => s?.state === 'on';
  async function tick() { if (document.hidden) return; try { s = await link.status(); link.show(s.state === 'on' && s.name === mapName() ? s.place : null); if (s.error && s.error !== told) fail(s.error); told = s.error; if (s.state === 'off') quiet++; else quiet = 0; } catch { s = null; quiet++; } }
  onMount(() => { void tick(); const t = setInterval(() => { if (quiet < 3) void tick(); }, 600); return () => clearInterval(t); });
  const run = (f: () => Promise<unknown>, done = '') => async () => { busy = true; try { await f(); if (done) say(done); } catch (e) { fail((e as Error).message); } busy = false; void tick(); };
</script>
{#if s && s.state !== 'off'}<div class="game" role="group" aria-label="Running game">
  <span>{s.state === 'on' ? 'Game: ' + s.name : s.state === 'loading' ? 'Game: loading' : 'Game: in its menu'}</span>
  {#if s.state === 'on'}<button id="gbring" disabled={busy} title="Puts the player where you are looking from, flying" onclick={run(() => link.bring(), 'The player is at your view now, flying. Type noclip in the console to walk again.')}>Player to my view</button><button id="gvisit" title="Looks at the map from where the player is" onclick={() => link.visit(s!.place!)}>My view to player</button><button id="greload" disabled={busy} title="Loads the last compile. The player stays in place." onclick={run(() => link.reload(mapName()), 'The game has loaded the last compile.')}>Reload map</button>{/if}
</div>{/if}
<style>.game{position:absolute;left:10px;bottom:10px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:#1e2018e0;color:#f4f1e4;padding:6px 8px 6px 11px;border-radius:5px}button{color:var(--ink)}</style>
