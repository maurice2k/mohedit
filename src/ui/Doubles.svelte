<script lang="ts">
  /** Says in the map settings that parts lie exactly on others, and takes them out. */
  import type { Editor } from './editor.ts';
  import { ui, say } from './state.svelte.ts';
  import { doubles } from '../core/doubles.ts';
  let { ed }: { ed: Editor } = $props();
  let l = $state.raw<number[]>([]);
  /* Looks once nothing has changed for a moment. */
  $effect(() => { void ui.rev; const t = setTimeout(() => { if (!ed.doc.open) l = doubles(ed.doc.objs, ed.doc.world); }, 300); return () => clearTimeout(t); });
  const one = $derived(l.length === 1);
  const remove = () => { const now = doubles(ed.doc.objs, ed.doc.world); if (ed.doc.edit('Remove doubled parts', t => ed.dropAll(t, now))) say(`${now.length} doubled part${now.length === 1 ? '' : 's'} removed. One of each is still there.`); l = []; };
</script>
{#if l.length}<section><p id="doubled">{one ? '1 part lies exactly on another. It flickers' : `${l.length} parts lie exactly on others. They flicker`} in the game.</p><div class="acts"><button id="pickdoubled" onclick={() => ed.select(l.filter(i => ed.doc.objs.has(i)))}>Select {one ? 'it' : 'them'}</button><button id="dropdoubled" title="Keeps one of each" onclick={remove}>Remove {one ? 'it' : 'them'}</button></div></section>{/if}
