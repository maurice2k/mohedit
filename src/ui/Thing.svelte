<script lang="ts">
  /** The panel for objects: the one in hand, the one selected, or how to begin. */
  import type { Snippet } from 'svelte';
  import type { Editor } from './editor.ts';
  import { fail, say, ui } from './state.svelte.ts';
  import { copyObject, facts, freeName, ownOf, sourceText, times, whyFixed } from './objects.ts';
  import { nice, signOf } from './thumbs.ts';
  import { catalog, keyOf, type Facts } from '../core/catalog.ts';
  import { modelOf } from '../core/space.ts';
  import { placesOf } from '../core/placed.ts';
  import { anglesOf } from '../core/facing.ts';
  import { originOf } from '../core/doc.ts';
  import { get, num, type Entity } from '../core/map.ts';
  import Keys from './Keys.svelte';
  let { ed, ent = null, group }: { ed: Editor; ent?: Entity | null; group?: Snippet } = $props();
  const AT = ['West–east', 'South–north', 'Height'], LEFT = 'M4 3v4h4M4.3 6.5A5 5 0 1 1 3.5 10', RIGHT = 'M12 3v4H8M11.7 6.5A5 5 0 1 0 12.5 10', COPY = 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3', GONE = 'M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9';
  /** Its own name stays as the user wrote it. */ const title = (n: string, own: boolean) => own ? n : big(n);
  let busy = $state(false);
  const t = $derived.by(() => {
    void ui.rev; void ui.own; if (!ent) return null; const cls = get(ent, 'classname') || '', model = (get(ent, 'model') || ed.as.classes.get(cls)?.model || '').replace(/\?.*/, ''), shape = modelOf(ent) || (/\.tik$/i.test(model) ? model : null), own = ownOf(model || cls), p = originOf(ent) || [0, 0, 0], a = anglesOf(ent), n = placesOf(ed.doc, cls, model || undefined, ed.as.classes).length;
    return { id: ent.id, cls, model, shape, own, p, turn: a[1], tilted: !!(a[0] || a[2]), n, name: own?.name || nice(cls), from: shape ? sourceText(ed, model) : ed.as.classes.get(cls) ? 'From the game' : 'Unknown to this game', fixed: shape ? whyFixed(ed, model) : '', scale: Number(get(ent, 'scale')) || 1, up: ed.upright(ent) };
  });
  const held = $derived.by(() => { void ui.rev; const h = ui.held; return h && { ...h, name: ed.heldName(), from: h.model ? sourceText(ed, h.model) : 'From the game' }; });
  /** What the page counts too. */
  const here = $derived.by(() => { void ui.rev; return ent || ui.held ? [] : catalog(ed.map.objs.values(), ed.as.classes, ui.own, ui.brought).filter(x => x.ids.length); }), n = (v: number) => v.toLocaleString('en-US');
  let sizes = $state.raw(new Map<string, Facts | null>()); $effect(() => { const l = here.map(x => x.model).filter(m => m && !sizes.has(m)); if (l.length) void facts(ed, l).then(m => { sizes = new Map([...sizes, ...l.map(x => [x, m.get(x) ?? null] as const)]); }).catch(() => {}); });
  const placed = $derived(here.reduce((a, x) => a + x.ids.length, 0)), sum = $derived(here.every(x => !x.model || sizes.has(x.model)) ? here.reduce((a, x) => a + (sizes.get(x.model)?.triangles || 0) * x.ids.length, 0) : -1);
  const pic = (c: HTMLCanvasElement, m: string) => ({ destroy: ed.thumbs.show(m, c) });
  const turnBy = (d: number) => ed.rotate('turn', d), deg = (v: number) => ((v % 360) + 360) % 360, big = (s: string) => s && s[0].toUpperCase() + s.slice(1);
  const val = (e: Event) => { const v = (e.currentTarget as HTMLInputElement).value; return v.trim() ? Number(v.replace(/°/, '')) : NaN; };
  const work = (f: () => Promise<unknown>) => async () => { if (busy) return; busy = true; try { ui.error = ''; await f(); } catch (e) { fail((e as Error).message); } busy = false; };
  const mine = work(async () => { const x = t!, key = ui.key, o = await copyObject(ed, x.model, freeName(ed, x.model)); if (key !== ui.key) return; ed.becomes(x.id, o, 'Make my own copy'); say(`This one is now ${o.name}. You can change it without touching the others.`); });
  const edit = work(async () => { const o = t!.own!; if (o.blocks) await ed.editBlocks(o.name, t!.id); else see(); });
  const see = () => { ui.pick = keyOf(ent!, ed.as.classes) || t!.cls; ui.page = 'objects'; };
</script>
{#snippet icon(d: string)}<svg viewBox="0 0 16 16" aria-hidden="true"><path {d} /></svg>{/snippet}
{#snippet look(model: string, cls: string, size: number)}{#if model}{#key model}<canvas width="144" height="144" style:width={size + 'px'} style:height={size + 'px'} use:pic={model}></canvas>{/key}{:else}<svg class="sign" viewBox="0 0 32 32" aria-hidden="true" style:width={size * 0.6 + 'px'}><path d={signOf(cls)} /></svg>{/if}{/snippet}
{#if held}
  <section id="heldpanel"><span class={['pic large', !held.model && 'plain']}>{@render look(held.model, held.cls, 190)}</span><h2>{title(held.name, !!ownOf(held.model))}</h2><span class="mut">{held.from}</span></section>
  <section>{#if held.model || !/^trigger_/.test(held.cls)}<div class="ln"><label class="lb" for="heldturn">Turn °</label><input id="heldturn" value={num(held.turn)} inputmode="decimal" onchange={e => { const v = val(e); if (Number.isFinite(v)) ed.turnHeld(v); e.currentTarget.value = num(ui.held!.turn); }} /><button class="sq" aria-label="Turn left by 45°" title="Turn left by 45° (R)" onclick={() => ed.turnHeld(held.turn + 45)}>{@render icon(LEFT)}</button><button class="sq" aria-label="Turn right by 45°" title="Turn right by 45° (Shift+R)" onclick={() => ed.turnHeld(held.turn - 45)}>{@render icon(RIGHT)}</button></div>{/if}
    <label class="check"><input id="several" type="checkbox" checked={held.several} onchange={e => { ui.held!.several = e.currentTarget.checked; }} />Place several, one click each</label></section>
  <section><div class="ln"><button id="heldcancel" onclick={() => ed.letGo()}>Cancel</button><button id="another" onclick={() => { ed.letGo(); ui.page = 'objects'; }}>Choose another…</button></div></section>
{:else if t && ent}
  <section id="thing"><div class="head"><span class={['pic small', !t.shape && 'plain']}>{@render look(t.shape || '', t.cls, 44)}</span><div class="who"><h2>{title(t.name, !!t.own)}</h2><span class="mut">{t.from}</span></div><button id="copy" class="sq" aria-label="Duplicate" title="Duplicate" onclick={() => ed.duplicate()}>{@render icon(COPY)}</button><button id="gone" class="sq" aria-label="Delete" title="Delete" onclick={() => ed.remove()}>{@render icon(GONE)}</button></div>
    <p class="tiny" id="gamename">Name in the game: {t.cls}</p>{@render group?.()}</section>
  <section><h3>Position</h3>{#each AT as l, k}<div class="ln"><label class="lb" for={'at' + k}>{l}</label><input id={'at' + k} value={num(t.p[k])} inputmode="decimal" onchange={e => { const v = val(e); if (Number.isFinite(v)) ed.putAt(t.id, k, v); e.currentTarget.value = num(t.p[k]); }} /></div>{/each}
    <div class="ln"><label class="lb" for="atturn">Turn °</label><input id="atturn" value={num(t.turn)} inputmode="decimal" onchange={e => { const v = val(e); if (Number.isFinite(v) && deg(v) !== deg(t.turn)) turnBy(v - t.turn); e.currentTarget.value = num(t.turn); }} /><button class="sq" id="turnleft" aria-label="Turn left by 45°" title="Turn left by 45°" onclick={() => turnBy(45)}>{@render icon(LEFT)}</button><button class="sq" id="turnright" aria-label="Turn right by 45°" title="Turn right by 45°" onclick={() => turnBy(-45)}>{@render icon(RIGHT)}</button></div></section>
  <section><h3>Settings</h3><p>Only for this one.</p>
    {#if t.up !== null}<p id="upright">The game puts this vehicle on its wheels, whatever its angle, because it can drive.</p>{#if t.up}<div class="acts gap"><button id="scenery" title={t.up} onclick={() => ed.toScenery(t.id)}>Keep this angle, never drives</button></div>{/if}{/if}
    {#if t.shape}<div class="ln gap"><label class="lb" for="size1">Size</label><input id="size1" value={num(t.scale)} inputmode="decimal" title="1 is as it was made" onchange={e => { const v = val(e); if (v > 0 && v <= 100) ed.setKey(t.id, 'scale', v === 1 ? null : num(v)); e.currentTarget.value = num(t.scale); }} /></div>{/if}
    <Keys {ed} {ent} />{#each ed.links(ent) as l (l.id + l.text)}<button class="link" onclick={() => ed.goTo(l.id)}>{l.text}</button>{/each}</section>
  <section id="theobject"><h3>The object</h3>
    {#if t.own}<div class="ln"><button id="editobject" class="main" disabled={busy} onclick={edit}>Edit object</button></div><p>It is used {times(t.n)}. {t.n === 1 ? '' : 'Every one changes.'}</p>
      <div class="ln"><button id="owncopy" disabled={busy} onclick={mine}>Make my own copy</button></div><p>Then only this one changes.</p>
      {#if t.own.blocks}<div class="ln"><button id="unblock" disabled={busy} onclick={work(() => ed.toBlocks(t.own!.name, [t.id]))}>Turn this one back into blocks</button></div>{/if}
    {:else if t.shape}<div class="ln"><button disabled title={t.fixed}>Edit object</button><button id="owncopy" class="main" disabled={busy} onclick={mine}>Make my own copy</button></div><p>{t.fixed}</p>{/if}
    <div class="ln last"><button id="showall1" onclick={() => ed.showAll(t.cls, t.model)}>{t.n === 1 ? 'Show in the map' : `Show all ${t.n}`}</button><button id="seein" onclick={see}>See in Objects</button></div></section>
{:else}
  <section><h2>Objects</h2><p>Everything you can place: furniture, vehicles, plants, soldiers, weapons, lights, player starts, sounds and triggers.</p></section>
  <section><p>Choose one in the strip below, then click in the map where it should go.</p><div class="ln"><button id="openall" onclick={() => { ui.page = 'objects'; }}>Open all objects</button></div></section>
  <section id="heresum"><h3>In this map</h3><div class="ln"><span class="lb">Placed</span><span>{n(placed)} {placed === 1 ? 'object' : 'objects'}</span></div><div class="ln"><span class="lb">Triangles</span><span>{sum < 0 ? 'Counting…' : `${n(sum)} in all`}</span></div></section>
{/if}
<style>.head{display:flex;gap:4px;align-items:flex-start}.head h2{margin:0}.who{flex:1}.pic{display:grid;place-items:center;border-radius:3px;overflow:hidden;background:#a9b5b0;color:#24251e}.plain{background:var(--sign);color:var(--signink)}.small{width:44px;height:44px;flex:none;margin-right:6px}.large{height:190px;margin-bottom:10px}.sign{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}canvas{display:block}.tiny{font-size:11px;margin:7px 0 0;overflow-wrap:anywhere}section p{margin:4px 0 8px}section h3+p{margin-top:-2px}.gap{margin-bottom:8px}.link{margin:0 4px 4px 0}.last{margin-top:8px}.check{margin-top:6px}</style>
