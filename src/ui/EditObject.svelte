<script lang="ts">
  /** The bars over the map: for an object in hand, and for one whose blocks are being edited. */
  import type { Editor } from './editor.ts';
  import { fail, ui } from './state.svelte.ts';
  import { takeBack, times } from './objects.ts';
  let { ed }: { ed: Editor } = $props();
  const note = $derived(ui.edit ? [ui.edit.used > 1 ? `Done changes all ${ui.edit.used} places.` : '', ui.edit.only ? '' : 'Your other maps change too.'].filter(Boolean).join(' ') || 'Click a block to change it.' : '');
  const focus = (b: HTMLElement) => { b.focus(); };
</script>
{#if ui.edit}<div class="float edit" id="editbar" role="group" aria-label={`Editing ${ui.edit.name}`}>
  {#if ui.edit.ask}<b class="wide" role="alert">Drop your changes to {ui.edit.name}?</b><button id="keepedit" use:focus onclick={() => { ui.edit!.ask = false; }}>Keep editing</button><button id="dropedit" class="main" onclick={() => ed.dropEdit()}>Drop them</button>
  {:else}<b>Editing {ui.edit.name}, used {times(ui.edit.used)}</b><span class="mut wide">{ui.edit.busy ? 'Making the object…' : note}</span><button id="canceledit" disabled={ui.edit.busy} onclick={() => { if (ui.edit!.changed) ui.edit!.ask = true; else ed.dropEdit(); }}>Cancel</button><button id="doneedit" class="main" disabled={ui.edit.busy} onclick={() => void ed.doneEdit()}>Done</button>{/if}
</div>{#if ui.error || ui.hint}<div class={['note', ui.error && 'bad']} role="status">{ui.error || ui.hint}</div>{/if}
{:else if ui.held && ui.page === 'map'}<div class="float held" id="heldbar" role="group" aria-label="Object in hand">
  <b>{(void ui.rev, void ui.held.cls, ed.heldName())}</b><span>Click to place</span><span class="mut">Shift+click places several</span><span class="row"><button id="turnheld" title="Shift+R turns the other way" onclick={() => ed.turnHeld(ui.held!.turn + 45)}>Turn, R</button><button id="cancelheld" onclick={() => ed.letGo()}>Cancel, Esc</button></span>
</div>
{:else if ui.before && ui.page === 'map'}<div class="float held" id="changedbar" role="status"><b>{ui.before.text}</b><span class="row"><button id="takeback" title="Brings back how it was, in every place" onclick={() => takeBack(ed).catch(e => fail((e as Error).message))}>Undo this</button><button aria-label="Close" onclick={() => { ui.before = null; }}>×</button></span></div>{/if}
<style>.float{position:absolute;top:10px;z-index:6;display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;background:var(--bg);border:1px solid #55574a;border-radius:6px;box-shadow:0 6px 18px #0006;padding:7px 8px 7px 12px}.float button{white-space:nowrap}.held{left:50%;transform:translateX(-50%);max-width:94%;width:max-content}.edit{left:10px;right:10px;gap:8px;padding:8px 8px 8px 12px}.edit button{min-height:28px}.wide{flex:1 1 0;min-width:120px}.row{display:flex;gap:4px;margin:0}b{font-weight:600;overflow-wrap:anywhere}.note{position:absolute;left:12px;top:68px;z-index:5;max-width:min(520px,calc(100% - 24px));background:#1e2018e0;color:#f4f1e4;padding:7px 11px;border-radius:5px;pointer-events:none}.bad{background:#8c1f0a}</style>
