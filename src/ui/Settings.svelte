<script lang="ts">
  /** What belongs to the person and not to the map. */
  import { ui, kb, setSwap } from './state.svelte.ts';
  import { getJson, post } from './api.ts';
  let dlg: HTMLDialogElement, folder = $state(''), fixed = $state(false), told = $state(''), bad = $state(false), version = $state('');
  export async function show() { told = ''; bad = false; dlg.showModal(); getJson<{ shown: string }>('version').then(r => { version = r.shown; }, () => {}); try { const r = await getJson<{ folder: string; next: string; fixed: boolean }>('folder'); folder = r.next || r.folder; fixed = r.fixed; if (r.next && r.next !== r.folder) told = 'Used the next time the editor starts.'; } catch (e) { told = (e as Error).message; bad = true; } }
  async function keep() { try { const r = await (await post('folder', folder)).json() as { folder: string; now: boolean }; folder = r.folder; bad = false; told = r.now ? 'This folder is in use.' : 'Used the next time the editor starts.'; } catch (e) { told = (e as Error).message; bad = true; } }
</script>
<dialog bind:this={dlg} id="settings" class="small" aria-label="Settings">
  <section class="top"><h2>Settings</h2><small id="setversion">{version && 'mohedit ' + version}</small><button class="sq" aria-label="Close settings" onclick={() => dlg.close()}><svg viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8" /></svg></button></section>
  <section><h3>Getting around</h3><label class="check"><input type="checkbox" id="swap" checked={ui.swap} onchange={e => setSwap(e.currentTarget.checked)} />Swap the left and right mouse button in the map</label>
    <p>{ui.swap ? 'The right button selects and draws, dragging with the left' : 'Dragging with the right button'} looks around, W A S D moves (a quick tap on S picks Select), Q and E go down and up, Shift is faster. The wheel moves toward the cursor, the middle button slides the view. F goes to the selection.</p>
    <p>With something selected, the wheel moves it: Shift sideways, {kb('Option')} up and down, {kb('Cmd')} nearer and farther.</p></section>
  <section><h3>Game</h3><form class="ln" onsubmit={e => { e.preventDefault(); void keep(); }}><label class="lb" for="gamepath">MOHAA folder</label><input id="gamepath" bind:value={folder} disabled={fixed} spellcheck="false" /><button id="gamekeep" disabled={fixed || !folder.trim()}>Use</button></form>
    {#if fixed}<p>Set by MOH_DIR when the editor was started.</p>{:else if told}<p class={bad ? 'err' : ''} role="status">{told}</p>{/if}</section>
</dialog>
<style>dialog{width:min(400px,92vw)}.top{display:flex;align-items:center}h2{flex:1;margin:0}small{margin-right:10px;color:var(--dim)}.lb{width:88px}form button{flex:none!important;padding:0 10px!important}.err{color:var(--hot)}p{margin:6px 0 0}</style>
