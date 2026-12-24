<script lang="ts">
  /** The map's script in a window of its own. The server keeps the file, see server/scripts.ts. */
  import { tick } from 'svelte';
  import type { Editor } from './editor.ts';
  import { getJson, post, q } from './api.ts';
  import { kb, say, ui } from './state.svelte.ts';
  import { firstScript, lookOver, paintScript } from '../core/script.ts';
  interface File { text: string | null; sum: string; file: string; stock?: { path: string; pak: string; text: string } | null; has?: boolean }
  type Part = 'main' | 'pre';
  let { ed }: { ed: Editor } = $props();
  let dlg: HTMLDialogElement, area = $state<HTMLTextAreaElement>(), back = $state<HTMLElement>(), gut = $state<HTMLElement>(), findBox = $state<HTMLInputElement>();
  let part = $state<Part>('main'), f = $state.raw<File | null>(null), text = $state(''), has = $state(false), error = $state(''), note = $state(''), find = $state(''), newer = $state.raw<File | null>(null), look = $state<'mine' | 'newer'>('mine'), key = '', timer = 0, busy = false, line = $state(1);
  const stock = $derived(f?.stock || null), dirty = $derived(has && !!f && text !== norm(f.text ?? '\0')), shown = $derived(look === 'newer' && newer ? norm(newer.text ?? '') : has ? text : stock ? norm(stock.text) : ''), locked = $derived(!has || look === 'newer'), lines = $derived(shown.split('\n').length), paint = $derived(paintScript(shown) + '\n');
  const finds = $derived.by(() => { void ui.rev; return has || stock ? lookOver(shown, ed.doc.objs.values(), part === 'pre') : []; }), hits = $derived.by(() => { const w = find.toLowerCase(), t = shown.toLowerCase(), r: number[] = []; if (w && !/^:\d+$/.test(w)) for (let i = t.indexOf(w); i >= 0 && r.length < 5000; i = t.indexOf(w, i + w.length)) r.push(i); return r; });
  /** The window works with plain line ends; a file that has the other kind gets them back. */
  function norm(s: string) { return s.replace(/\r\n?/g, '\n'); }
  const DRAFT = () => `script ${key} ${part}`, keepDraft = () => { try { if (dirty) localStorage.setItem(DRAFT(), JSON.stringify({ seen: f!.sum, text })); else localStorage.removeItem(DRAFT()); } catch { /* no storage */ } };
  /** What was typed and not saved when the page went away. */
  const draft = (): { seen: string; text: string } | null => { try { const d = JSON.parse(localStorage.getItem(DRAFT()) || 'null'); return d && typeof d.text === 'string' ? d : null; } catch { return null; } };
  export async function show() { error = ''; note = ''; find = ''; key = ui.key; if (!key) return say('The map has no connection to the editor yet.'); part = 'main'; dlg.showModal(); await load(); clearInterval(timer); timer = window.setInterval(() => void check(), 3000); }
  async function load() {
    f = null; newer = null; look = 'mine'; has = false; line = 1; try { const r = await getJson<File>('script?' + q({ key, part, stock: '1' })); f = r; has = r.text !== null; text = norm(r.text ?? ''); const d = draft(); if (d && d.text !== text) { has = true; text = d.text; if (d.seen !== r.sum) newer = r; else note = 'These changes were not saved last time. They are here again.'; } } catch (e) { error = (e as Error).message; } await tick(); scroll(); area?.focus(); area?.setSelectionRange(0, 0); }
  /** Has somebody else written it? Without changes of one's own the new text simply comes in. */
  async function check() { if (!f || busy || newer) return; const at = f, k = part; try { const r = await getJson<File>('script?' + q({ key, part, brief: '1' })); if (f !== at || part !== k || r.sum === at.sum || busy) return; const n = await getJson<File>('script?' + q({ key, part, stock: '1' })); if (f !== at || part !== k) return; if (dirty) newer = n; else { f = n; has = n.text !== null; text = norm(n.text ?? ''); note = 'Someone else changed the script. This is the new one.'; } } catch { /* the server comes back */ } }
  async function save(): Promise<boolean> {
    if (!f || !has || newer) return !newer; if (!dirty) return true; busy = true; error = ''; const crlf = /\r\n/.test(f.text ?? stock?.text ?? ''), t = crlf ? text.replace(/\n/g, '\r\n') : text;
    try { const r = await (await post('script', JSON.stringify({ key, part, text: t, seen: f.sum }))).json() as { sum: string; newer?: File }; if (r.newer) { newer = r.newer; return false; } f = { ...f, text: t, sum: r.sum }; keepDraft(); note = f.file ? `Saved as maps/${f.file}.` : 'Saved with this map. It goes next to it when you save the map.'; ed.scripted(); return true; } catch (e) { error = 'Not saved. ' + (e as Error).message; return false; } finally { busy = false; }
  }
  /** Mine over the newer one, which the server keeps in the backups, or the newer one instead of mine. */
  async function settle(mine: boolean) { const n = newer!; newer = null; look = 'mine'; f = { ...n, stock: f?.stock }; if (mine) { await save(); return; } has = n.text !== null; text = norm(n.text ?? ''); keepDraft(); note = 'This is the newer one now.'; }
  async function to(p: Part) { if (p === part || !(await save())) return; part = p; note = ''; await load(); }
  async function close() { if (await save()) dlg.close(); }
  function begin(t: string) { has = true; text = norm(t); void tick().then(() => { area?.focus(); area?.setSelectionRange(0, 0); scroll(); }); }
  async function remove() { if (!f || !confirm('Take the script away from this map? It stays in the backups.')) return; busy = true; try { const r = await (await post('script', JSON.stringify({ key, part, text: null, seen: f.sum }))).json(); if (r.newer) { newer = r.newer; return; } f = { ...f, text: null, sum: '' }; has = false; text = ''; keepDraft(); note = ''; ed.scripted(); } catch (e) { error = (e as Error).message; } finally { busy = false; } }
  function scroll() { if (!area) return; if (back) { back.scrollTop = area.scrollTop; back.scrollLeft = area.scrollLeft; } if (gut) gut.scrollTop = area.scrollTop; }
  const place = () => { if (area) line = shown.slice(0, area.selectionStart).split('\n').length; };
  function mark(a: number, b: number, focus = true) { if (!area) return; const row = shown.slice(0, a).split('\n').length - 1, h = area.scrollHeight / Math.max(1, lines); area.setSelectionRange(a, b); area.scrollTop = Math.max(0, row * 19 - area.clientHeight / 2); area.scrollLeft = 0; void h; if (focus) area.focus(); line = row + 1; scroll(); }
  const goLine = (n: number) => { const l = shown.split('\n'), i = Math.max(0, Math.min(l.length, n) - 1), a = l.slice(0, i).reduce((s, x) => s + x.length + 1, 0); mark(a, a + l[i].length); };
  function next(d: 1 | -1) { const m = /^:(\d+)$/.exec(find); if (m) return goLine(Number(m[1])); if (!hits.length || !area) return; const at = d > 0 ? area.selectionEnd : area.selectionStart, i = d > 0 ? hits.find(h => h >= at) ?? hits[0] : hits.findLast(h => h < at) ?? hits.at(-1)!; mark(i, i + find.length, false); }
  function keys(e: KeyboardEvent) {
    const c = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(); e.stopPropagation(); if (c && k === 's') { e.preventDefault(); void save(); } else if (c && k === 'f') { e.preventDefault(); findBox?.focus(); findBox?.select(); } else if (k === 'escape') { e.preventDefault(); if (e.target === findBox && find) { find = ''; area?.focus(); } else void close(); }
    else if (k === 'enter' && e.target === findBox) { e.preventDefault(); next(e.shiftKey ? -1 : 1); } else if (k === 'tab' && e.target === area && !locked && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '\t'); }
  }
</script>
<svelte:window onbeforeunload={() => { if (dlg?.open) keepDraft(); }} />
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dlg} id="script" onkeydown={keys} oncancel={e => { e.preventDefault(); void close(); }} onclose={() => clearInterval(timer)}>
  <div class="dh"><h2>Script of {ui.name || 'untitled'}</h2>
    <div class="seg" role="group" aria-label="Which script"><button aria-pressed={part === 'main'} onclick={() => to('main')}>Script</button><button id="scrpre" aria-pressed={part === 'pre'} title="Models and sounds to load before the map starts" onclick={() => to('pre')}>Precache</button></div>
    <input id="scrfind" type="search" bind:this={findBox} bind:value={find} placeholder="Find, or :120 for a line" /><span class="n">{find && !find.startsWith(':') ? hits.length : ''}</span><button aria-label="Next match" disabled={!hits.length} onclick={() => next(1)}>Next</button>
    <button id="scrsave" class:hot={dirty} disabled={!dirty || !!newer} title={kb('Cmd+S')} onclick={save}>Save</button><button id="scrclose" onclick={close}>Close</button></div>
  {#if error}<p class="err" role="alert">{error} <button onclick={() => { keepDraft(); dlg.close(); }}>Close, keep my text for later</button></p>{/if}
  {#if newer}<div class="newer" role="alert"><p>Someone else saved a newer version while you were writing. Nothing was overwritten.</p><div class="seg"><button aria-pressed={look === 'mine'} onclick={() => { look = 'mine'; }}>My text</button><button id="scrnewer" aria-pressed={look === 'newer'} onclick={() => { look = 'newer'; }}>The newer one</button></div><button id="scrtake" onclick={() => settle(false)}>Use the newer one</button><button id="scrover" title="The newer one stays in the backups" onclick={() => settle(true)}>Save mine over it</button></div>{/if}
  {#if !f}{#if !error}<p>Reading the script</p>{/if}{:else}
    {#if !has}<div class="none">{#if stock}<p>This is the game's own script, {stock.path}{stock.pak ? ` in ${stock.pak}` : ''}. Your map does not run it. With a copy it does, and you can change it.</p><button id="scrcopy" class="hot" onclick={() => begin(stock!.text)}>Use a copy</button>{:else}<p>{part === 'main' ? 'This map has no script. It works without one. A script adds goals, fog, sounds and things that happen.' : 'This map loads nothing beforehand. Only needed for models and sounds that the script brings in later.'}</p>{/if}<button id="scrbegin" class:hot={!stock} onclick={() => begin(part === 'main' ? firstScript(ui.name, ed.doc.objs.values()) : '// Loaded before the map starts. One line for each model or sound:\n//cache models/items/explosive.tik\n' + 'exec global/DMprecache.scr\n')}>Start with an example</button></div>{/if}
    {#if has || stock}<div class="ed"><div class="gut" aria-hidden="true" bind:this={gut}>{#each { length: lines } as _, i}<span class:at={i + 1 === line} class:warn={finds.some(x => x.line === i + 1)}>{i + 1}{'\n'}</span>{/each}</div>
      <div class="both"><pre aria-hidden="true" bind:this={back}>{@html paint}</pre><textarea id="scrtext" aria-label="Script text" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" readonly={locked} value={shown} oninput={e => { text = e.currentTarget.value; note = ''; place(); keepDraft(); }} onscroll={scroll} onclick={place} onkeyup={place} bind:this={area}></textarea></div></div>{/if}
    {#if finds.length}<div class="finds"><h3>Worth a look</h3>{#each finds as x}<button onclick={() => { if (x.line) goLine(x.line); }} disabled={!x.line}>{x.line ? `Line ${x.line}: ` : ''}{x.text}</button>{/each}</div>{/if}
    <div class="foot"><p role="status">{newer ? 'Choose which one stays before you go on.' : note || (dirty ? 'Not saved yet. Closing the window saves it.' : has ? 'It runs when you play the map, and goes along with Export. After a change, Reload map is enough.' : '')}</p>{#if has && f.text !== null}<button id="scrgone" onclick={remove}>Remove script</button>{/if}</div>{/if}
</dialog>
<style>
  dialog{width:min(1120px,95vw);max-height:92vh}.dh{display:flex;gap:6px;align-items:center;margin-bottom:10px}.dh h2{flex:1;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dh input{width:200px}.n{min-width:24px;text-align:right;color:var(--dim)}
  .err{color:var(--hot)}.newer,.none,.foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}.newer{border:1px solid var(--hot);border-radius:5px;padding:8px}.newer p,.none p,.foot p{flex:1;min-width:260px;margin:0}
  .ed{display:grid;grid-template-columns:auto minmax(0,1fr);height:min(56vh,640px);border:1px solid var(--line);border-radius:5px;background:var(--bg);overflow:hidden}
  .gut,pre,textarea{font:13px/19px ui-monospace,Menlo,Consolas,monospace;tab-size:4;padding:8px;margin:0;border:0}.gut{overflow:hidden;text-align:right;color:var(--dim);border-right:1px solid var(--line);white-space:pre;user-select:none;padding-bottom:40px}.gut span{display:block;height:19px}.gut .at{color:var(--ink);font-weight:600}.gut .warn{color:var(--hot);font-weight:600}
  .both{position:relative}pre,textarea{position:absolute;inset:0;width:100%;height:100%;white-space:pre;overflow:auto;border-radius:0}pre{pointer-events:none;overflow:hidden;padding-bottom:40px}textarea{background:none;color:transparent;caret-color:var(--ink);resize:none;outline:none}textarea::selection{background:#6d8fd066}
  pre :global(i){font-style:normal}pre :global(.note){color:light-dark(#6a7a5a,#93a37f)}pre :global(.text){color:light-dark(#9a4a12,#e5a56f)}pre :global(.name){color:light-dark(#1d5fb0,#8dbcf5);font-weight:600}pre :global(.label){color:light-dark(#8a1f6a,#eb94cf);font-weight:600}pre :global(.word){color:light-dark(#6a34a8,#c5a2f2)}pre :global(.cmd){color:light-dark(#146b62,#79cfc3)}pre :global(.var){color:light-dark(#5a5a20,#d3cf86)}pre :global(.num){color:light-dark(#8a4a00,#e8bd7c)}
  .finds{max-height:104px;overflow:auto;margin-top:8px}.finds h3{margin:0 0 4px}.finds button{display:block;width:100%;text-align:left;min-height:26px;margin-bottom:2px;opacity:1}.foot{margin:8px 0 0}
</style>
