<script lang="ts">
  /** A button that opens a small panel below it. A click elsewhere or Escape closes it. */
  import type { Snippet } from 'svelte';
  let { id, label = '', title = '', cls = '', right = false, width = 220, face, children }: { id: string; label?: string; title?: string; cls?: string; right?: boolean; width?: number; face: Snippet; children: Snippet<[() => void]> } = $props();
  let open = $state(false), box = $state<HTMLElement>(), knob = $state<HTMLButtonElement>();
  const close = () => { open = false; };
  function key(e: KeyboardEvent) {
    if (!open) return; if (e.key === 'Escape') { close(); knob?.focus(); e.preventDefault(); return e.stopPropagation(); } if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || (e.target as HTMLElement).matches('input,select')) return;
    const l = [...box!.querySelectorAll<HTMLButtonElement>('.mi:not(:disabled)')]; if (!l.length) return; e.preventDefault(); e.stopPropagation(); const i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + l.length) % l.length].focus();
  }
</script>
<svelte:window onpointerdowncapture={e => { if (open && !box?.contains(e.target as Node)) close(); }} onkeydowncapture={key} />
<div class="menu" bind:this={box}><button {id} class={cls} {title} aria-label={label || undefined} aria-expanded={open} bind:this={knob} onclick={() => { open = !open; }}>{@render face()}</button>
  {#if open}<div class="pop" style:width={width + 'px'} style:left={right ? 'auto' : '0'} style:right={right ? '0' : 'auto'}>{@render children(close)}</div>{/if}</div>
<style>.menu{position:relative;display:flex}.pop{position:absolute;top:calc(100% + 6px);z-index:30;max-height:calc(100vh - 60px);overflow:auto;background:var(--pane);border:1px solid var(--line);border-radius:6px;padding:4px;box-shadow:0 10px 28px #0007}</style>
