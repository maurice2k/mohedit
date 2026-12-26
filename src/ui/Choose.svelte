<script lang="ts">
  /** Buttons that open a list for the keys of an entity that take a sound or an animation. */
  import type { Editor } from './editor.ts';
  import { ui } from './state.svelte.ts';
  import { get, type Entity } from '../core/map.ts';
  import { takesAnim, takesSound } from '../core/media.ts';
  import Pick from './Pick.svelte';
  let { ed, ent }: { ed: Editor; ent: Entity } = $props();
  let open = $state(''), of = $state(0);
  /** The keys it has, and those its class knows. */
  const keys = $derived.by(() => { void ui.rev; const cls = get(ent, 'classname') || '', doc = ed.as.classes.get(cls)?.doc || '', l = [...ent.kv.map(x => x[0]), ...[...doc.matchAll(/^\s*"(\w+)"/gm)].map(m => m[1])].filter(takesSound), model = /\.tik$/i.test(get(ent, 'model') || '') && !/^static_/i.test(cls); return [...new Set(l), ...(model ? [ent.kv.find(x => takesAnim(x[0]))?.[0] || 'testanim'] : [])]; });
  const shown = $derived(of === ent.id && keys.includes(open) ? open : '');
</script>
{#if keys.length}<div class="acts">{#each keys as k}<button data-choose={k} aria-pressed={shown === k} title={takesAnim(k) ? 'Choose a pose from the object\'s animations' : 'Choose a sound and listen to it'} onclick={() => { const was = shown === k; open = was ? '' : k; of = ent.id; }}>{takesAnim(k) ? 'Choose a pose' : `Choose ${k}`}</button>{/each}</div>
  {#if shown}{#key shown + ent.id}<Pick {ed} {ent} k={shown} kind={takesAnim(shown) ? 'anim' : 'sound'} close={() => { open = ''; }} />{/key}{/if}{/if}
<style>.acts{margin:6px 0}</style>
