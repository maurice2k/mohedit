<script lang="ts">
  let { label, value, step = 1, min = -1e6, max = 1e6, set }: { label: string; value: number; step?: number; min?: number; max?: number; set: (v: number) => void } = $props();
  const id = $props.id(), go = (v: number) => { if (Number.isFinite(v)) set(Math.max(min, Math.min(max, v))); }, r = (v: number) => Math.round(v * 1000) / 1000;
</script>
<div class="row"><label for={id}>{label}</label><div class="num"><button aria-label={'Less ' + label.toLowerCase()} onclick={() => go(r((Math.round(value / step) - 1) * step))}>−</button><input {id} value={r(value)} inputmode="decimal" onchange={e => { go(Number(e.currentTarget.value)); e.currentTarget.value = String(r(value)); }} /><button aria-label={'More ' + label.toLowerCase()} onclick={() => go(r((Math.round(value / step) + 1) * step))}>+</button></div></div>
