<script lang="ts">
  /** A list to choose a sound or an animation from, instead of typing its name. */
  import { onMount, tick } from 'svelte';
  import type { Editor } from './editor.ts';
  import { get, type Entity } from '../core/map.ts';
  import { findSounds, type Sound } from '../core/media.ts';
  import { getJson, q } from './api.ts';
  import { ui } from './state.svelte.ts';
  let { ed, ent, k, kind, close }: { ed: Editor; ent: Entity; k: string; kind: 'sound' | 'anim'; close: () => void } = $props();
  let find = $state(''), sounds = $state.raw<Sound[] | null>(null), anims = $state.raw<string[] | null>(null), error = $state(''), playing = $state(''), many = $state(150), box: HTMLInputElement, list = $state<HTMLElement>(), audio: HTMLAudioElement | null = null;
  const now = $derived(get(ent, k) || '');
  const rows = $derived.by(() => { if (kind === 'sound') return findSounds(sounds || [], find).map(s => ({ v: s.name, s })); const w = find.toLowerCase().split(/\s+/).filter(Boolean); return (anims || []).filter(a => w.every(x => a.toLowerCase().includes(x))).map(v => ({ v, s: null as Sound | null })); });
  const got = $derived(kind === 'sound' ? sounds : anims);
  onMount(() => { void (async () => { try { if (kind === 'sound') sounds = await getJson<Sound[]>('sounds?' + q({ pak: ui.pak })); else anims = await getJson<string[]>('anims?' + q({ model: get(ent, 'model') || '', pak: ui.pak })); await tick(); list?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' }); } catch (e) { error = (e as Error).message; } })(); box.focus(); return () => audio?.pause(); });
  function play(name: string) { audio?.pause(); if (playing === name) { playing = ''; return; } error = ''; const a = audio = new Audio('/api/sound?' + q({ name, pak: ui.pak })); playing = name; a.onended = () => { if (audio === a) playing = ''; }; const bad = () => { if (audio === a) { playing = ''; error = 'This browser cannot play that sound. The game can.'; } }; a.onerror = bad; a.play().catch(e => { if ((e as Error).name !== 'AbortError') bad(); }); }
  function choose(v: string) { if (kind === 'anim') ed.shape.pose(ent.id, k, v); else ed.setKey(ent.id, k, v); }
  /** Up and down go through the list, so poses can be looked at one after the other. */
  function keys(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); close(); return; } const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!d || !rows.length) return; e.preventDefault(); const i = rows.findIndex(r => r.v === now), n = rows[Math.max(0, Math.min(Math.min(rows.length, many) - 1, i + d))]; choose(n.v); void tick().then(() => list?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })); }
  const onlyFor = (s: Sound) => s.maps && !['dm', 'obj'].every(x => s.maps!.includes(x)) ? s.maps.join(' ') : '';
</script>
<div class="pick" role="group" aria-label={kind === 'sound' ? 'Choose a sound' : 'Choose an animation'}>
  <div class="ph"><strong>{k}</strong><button class="x" onclick={close}>Done</button></div>
  <input type="search" id="pickfind" placeholder={kind === 'sound' ? 'door wood, wind, radio' : 'sit, crouch, stand'} bind:value={find} bind:this={box} onkeydown={keys} oninput={() => { many = 150; list?.scrollTo(0, 0); }} />
  {#if error}<p class="err">{error}</p>{/if}
  {#if !got}{#if !error}<p>Reading the game's list</p>{/if}{:else}
    <p>{rows.length ? `${rows.length} ${kind === 'sound' ? 'sound' : 'animation'}${rows.length > 1 ? 's' : ''}${kind === 'anim' && rows.length > 1 ? '. The arrow keys go through them.' : ''}` : got.length ? 'Nothing has all these words.' : 'This object has no animations.'}</p>
    <div class="list" role="listbox" tabindex="-1" aria-label="Found" bind:this={list}>
      {#each rows.slice(0, many) as r (r.v)}<div class="one" class:on={r.v === now}>{#if r.s}<button class="play" aria-label={(playing === r.v ? 'Stop ' : 'Play ') + r.v} onclick={() => play(r.v)}><svg viewBox="0 0 16 16"><path d={playing === r.v ? 'M4 4h8v8H4z' : 'M5 3l8 5-8 5z'} /></svg></button>{/if}<button class="name" role="option" aria-selected={r.v === now} title={r.s ? r.s.file : r.v} onclick={() => choose(r.v)}>{r.v.replace(/^sound\//, '')}{#if r.s?.say}<small>{r.s.say}</small>{/if}{#if r.s?.any}<small>One of {r.s.any}, by chance</small>{/if}{#if r.s && onlyFor(r.s)}<small>Only in maps that begin with {onlyFor(r.s)}</small>{/if}</button></div>{/each}
      {#if rows.length > many}<button onclick={() => { many += 300; }}>Show more</button>{/if}
    </div>{/if}
</div>
<style>.pick{border:1px solid var(--line);border-radius:6px;padding:8px;margin:6px 0 10px;background:var(--bg)}.ph{display:flex;align-items:center;gap:8px;margin-bottom:6px}.ph strong{flex:1}.x{min-height:26px}p{margin:6px 0}.err{color:var(--hot)}.list{max-height:300px;overflow:auto}.one{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px;margin-bottom:2px}.one:not(:has(.play)){grid-template-columns:minmax(0,1fr)}.one.on .name{outline:2px solid var(--key);outline-offset:-2px}.play{width:28px;min-height:28px;padding:0}.play svg{width:14px;height:14px;fill:currentColor;display:block;margin:auto}.name{min-height:28px;text-align:left;padding:3px 8px;overflow-wrap:anywhere;font-size:13px}small{display:block;color:var(--dim)}</style>
