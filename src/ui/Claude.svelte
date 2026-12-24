<script lang="ts">
  import { getJson, post } from './api.ts';
  import { say } from './state.svelte.ts';
  interface State { on: boolean; play: boolean; stopped: boolean; command: string; browser: string; sessions: { name: string; since: number; seen: number; map: string }[] }
  let dlg: HTMLDialogElement, s = $state<State | null>(null), error = $state(''), copied = $state(false), timer = 0;
  const load = async () => { try { s = await getJson<State>('claude'); error = ''; } catch (e) { error = (e as Error).message; } };
  export async function show() { copied = false; dlg.showModal(); await load(); clearInterval(timer); timer = window.setInterval(load, 2000); }
  const set = async (o: Partial<Record<'on' | 'play' | 'stopped', boolean>>) => { try { s = await (await post('claude', JSON.stringify(o))).json(); error = ''; } catch (e) { error = (e as Error).message; } };
  async function copy() { try { await navigator.clipboard.writeText(s!.command); copied = true; } catch { say('Mark the command and copy it by hand.'); } }
  const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`; };
</script>
<dialog bind:this={dlg} id="claude" onclose={() => clearInterval(timer)}>
  <div class="dh"><h2>Claude</h2><button onclick={() => dlg.close()}>Close</button></div>
  {#if error}<p class="err">{error}</p>{/if}
  {#if s}
    <p>Claude Code can build in your maps while you watch or work in another one. Its changes appear at once and stand in the history, so you can undo them.</p>
    <label class="check"><input type="checkbox" id="claudeon" checked={s.on} onchange={e => set({ on: e.currentTarget.checked })} />Let Claude Code connect to this editor</label>
    {#if s.on}
      <h3>Connect once</h3><p>Run this in a terminal, then start <code>claude</code> and say what to build.</p>
      <div class="cmd"><code id="claudecmd">{s.command}</code><button onclick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
      <h3>Connected now</h3>{#each s.sessions as c}<p class="who"><strong>{c.name}</strong> {c.map ? `in ${c.map}` : 'in no map'}, last active {ago(c.seen)}</p>{:else}<p>Nobody.</p>{/each}
      <div class="acts">{#if s.stopped}<button class="hot" id="claudego" onclick={() => set({ stopped: false })}>Allow changes again</button>{:else}<button id="claudestop" onclick={() => set({ stopped: true })}>Stop</button>{/if}</div>
      <p>{s.stopped ? 'Stopped. Claude can look, but not change, save or compile anything.' : 'Stop keeps Claude from changing anything until you allow it again.'}</p>
      <label class="check"><input type="checkbox" id="claudeplay" checked={s.play} onchange={e => set({ play: e.currentTarget.checked })} />Claude may start the game</label>
      {#if s.browser}<p class="err">{s.browser}</p>{/if}
      <p>Claude never replaces your saved maps unless you ask it to, and has no other access to your files through this connection.</p>
    {/if}
  {:else if !error}<p>Asking the editor</p>{/if}
</dialog>
<style>.dh{display:flex;gap:6px;align-items:center;margin-bottom:10px}.dh h2{flex:1;margin:0}.err{color:var(--hot)}.cmd{display:flex;gap:8px;align-items:center}.cmd code{flex:1;background:var(--bg);padding:8px 10px;border-radius:5px;overflow-wrap:anywhere;user-select:all}.who{margin:0 0 4px}</style>
