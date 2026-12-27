<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Editor, TOOLS } from './editor.ts';
  import { ui, short, say, fail, type Tool as Kind, type ViewKind } from './state.svelte.ts';
  import { getJson, post, q, type FileInfo } from './api.ts';
  import { toLatin1, get as key } from '../core/map.ts';
  import { keyOf as thingOf } from '../core/catalog.ts';
  import type { RoomInfo } from '../core/rooms.ts';
  import { FLOOR } from '../core/building.ts';
  import Panel from './Panel.svelte';
  import Strip from './Strip.svelte';
  import Game from './Game.svelte';
  import History from './History.svelte';
  import Share from './Share.svelte';
  import Pictures from './Pictures.svelte';
  import Objects from './Objects.svelte';
  import LoadObject from './LoadObject.svelte';
  import EditObject from './EditObject.svelte';
  import SaveObject from './SaveObject.svelte';
  import Claude from './Claude.svelte';
  import Find from './Find.svelte';
  import View from './View.svelte';
  import Script from './Script.svelte';
  import Menu from './Menu.svelte';
  import Settings from './Settings.svelte';
  import Check from './Check.svelte';
  import { Checker } from './check.svelte.ts';
  import { importFile, lastKey } from './history.ts';
  const ed = new Editor();
  (window as unknown as { ed: Editor }).ed = ed; const check = new Checker(ed);
  $effect(() => { void ui.key; untrack(() => check.forget()); });
  function checkMap() { if (!page('map')) return; ui.panel = ''; ui.history = ''; ui.check = true; if (!check.done || check.old) void check.run(fileName()); }
  let view: HTMLElement, cv: HTMLCanvasElement, inset: HTMLElement, tag: HTMLElement, openDlg: HTMLDialogElement, saveDlg: HTMLDialogElement, runDlg: HTMLDialogElement, fileIn: HTMLInputElement;
  type Tool = 'ea' | 'mohmap';
  type List = { maps: FileInfo[]; sources: FileInfo[]; autosave: FileInfo[]; work: FileInfo[]; compiled: FileInfo[]; rooms: RoomInfo[] };
  let list = $state<List | null>(null), find = $state(''), saveName = $state(''), saveError = $state(''), log = $state<string[]>([]), step = $state(''), pct = $state(''), running = $state(false), done = $state(false), quality = $state('fast'), chosen = false, legacy = $state(false), tool = $state<Tool>('mohmap'), noMohmap = $state(''), slow = $state(''), noEA = $state(''), wine = $state(true), update = $state({ tag: '', page: '', shown: '' }), stock = $state(true), logEl = $state<HTMLElement>();
  /** The tools as they stand in the bar; true starts a new group. Their keys go by TOOLS. */
  const RAIL: [Kind, string, boolean?][] = [['select', 'M4 2l10 6-5 1.5-2 5z'], ['push', 'M3 3h6v12H3zM9 9h6M12.5 6.5 15 9l-2.5 2.5'], ['turn', 'M14 9a5 5 0 1 1-2-4M12 2v3.5H8.5'], ['corners', 'M4 4h10v10H4zM2.5 2.5h3v3h-3zM12.5 2.5h3v3h-3zM2.5 12.5h3v3h-3zM12.5 12.5h3v3h-3z'],
    ['build', 'M2 9l7-6 7 6M4 8v7h10V8M7.5 15v-4h3v4', true], ['inner', 'M2.5 3h13v12h-13zM9 3v4M9 11v4'], ['door', 'M5 2.5h8v13H5zM2.5 15.5h13M10.5 9v1'], ['window', 'M3 3h12v12H3zM9 3v12M3 9h12'], ['stairs', 'M2 15h3.5v-4H9V7h3.5V3H16'],
    ['block', 'M9 2l6 3.5v7L9 16l-6-3.5v-7zM3 5.5 9 9l6-3.5M9 9v7', true], ['cut', 'M15 3 3 15M3 9V3h6M15 9v6H9'], ['trim', 'M4 3v12M14 3v12M4 9h10M11.5 6.5 14 9l-2.5 2.5'], ['curve', 'M3 15C3 8 8 3 15 3v4c-5 0-8 3-8 8z'], ['terrain', 'M2 15l5-7 3 4 2-2.5 4 5.5zM12 4.5h.1'], ['mason', 'M2 5h14v9H2zM2 8h14M2 11h14M7 5v3M12 5v3M5 8v3M10 8v3M14 8v3M7 11v3M12 11v3'],
    ['paint', 'M3 3h10v4H3zM13 5h2.5v4H9v2M7.5 11h3v5h-3z', true], ['entity', 'M6.5 12c0-2-2-2.5-2-5a4.5 4.5 0 0 1 9 0c0 2.5-2 3-2 5zM7 15h4']];
  const nameOf = (k: Kind) => TOOLS.find(t => t[0] === k)![1], keyOf = (k: Kind) => k === 'select' ? '1 or tap S' : '12TV34567890-=CGB'[TOOLS.findIndex(t => t[0] === k)];
  const run = (f: () => Promise<unknown> | void) => async () => { try { ui.error = ''; await f(); } catch (e) { ui.busy = ''; fail((e as Error).message); } };
  onMount(() => { void getJson<{ update: string; page: string; shown: string }>('version').then(v => { update = { tag: v.update.replace(/^v/, ''), page: v.page, shown: v.shown }; }).catch(() => {}); ed.mount(view, cv, inset, tag); void run(async () => { ui.busy = 'Starting'; const k = lastKey(), r = k ? await ed.hist.join(k).catch(() => null) : null; if (!r) return ed.newMap(); await ed.openOld(r, 'Everything is as you left it.'); })(); });
  let pictures: Pictures, glb: LoadObject, share: Share, claude: Claude, script: Script, settings: Settings;
  const safe = () => ed.leave() && (!ui.dirty || !ui.undo || confirm('This map has changes you have not saved. Leave it anyway? Its steps stay in its history.'));
  async function showOpen() { list = null; openDlg.showModal(); try { list = await getJson<List>('list'); } catch (e) { openDlg.close(); fail((e as Error).message); } }
  const load = (f: () => Promise<void>) => run(async () => { if (!safe()) return; openDlg.close(); await f(); });
  const match = (l: FileInfo[]) => { const w = find.toLowerCase().split(/\s+/).filter(Boolean); return l.filter(f => w.every(x => (f.path + ' ' + (f.pak || '')).toLowerCase().includes(x))); };
  /** Maps somebody else is in, such as Claude. */
  const rooms = $derived((list?.rooms || []).filter(r => r.key !== ui.key && r.people.length && find.toLowerCase().split(/\s+/).every(w => r.name.toLowerCase().includes(w))));
  async function pickFile() { const f = fileIn.files?.[0]; fileIn.value = ''; if (!f) return; const b = new Uint8Array(await f.arrayBuffer()), n = f.name.replace(/\.\w+$/, '').replace(/[^\w-]/g, '_'); await load(async () => { if (/\.(pk3|mohedit)$/i.test(f.name)) { const r = await importFile(b, f.name); if (r.key !== undefined) await ed.openOld(await ed.hist.join(r.key), r.note); else if (!r.bsp) { await ed.openBsp(r.pak, r.path); say(r.note); } else { await ed.open(r.bsp.text, r.name.replace(/[^\w-]/g, '_'), '', { kind: 'file', name: f.name }); say(r.note); } } else if (/\.bsp$/i.test(f.name)) await ed.openBsp('', f.name, b); else { const { latin1 } = await import('../core/map.ts'); await ed.open(latin1(b), n); } })(); }
  function save(as: boolean) { if (!as && ui.key === 'm:' + ui.name) return void run(() => ed.save(ui.name))(); saveName = (ui.name || 'untitled').replace(/[^\w-]/g, '_'); saveError = ''; saveDlg.showModal(); }
  async function doSave(over: boolean) { try { await ed.save(saveName, !over); saveDlg.close(); } catch (e) { saveError = (e as Error).message; } }
  let hasScript = $state('');
  async function lookScript() { hasScript = ''; try { const r = await getJson<{ has: boolean; stock: { path: string } | null }>('script?' + q({ key: ui.key, part: 'main', brief: '1', stock: '1' })); hasScript = r.has ? 'Your script runs with the map.' : r.stock ? 'The game has a script for this map, but it does not run with your version.' : ''; } catch { /* only a hint */ } }
  function showRun() { runDlg.showModal(); void lookScript(); if (!running) void ready(); }
  async function look() { try { const t = await getJson<{ mohmap: string; slow: string; ea: string; wine: boolean }>('tools'); noMohmap = t.mohmap; slow = t.slow; noEA = t.ea; wine = t.wine; } catch (e) { noMohmap = (e as Error).message; } }
  /** mohmap, unless EA's tools were chosen last time. If one of them is not there, the other stands in, but the choice is kept. */
  async function ready() { let last = ''; try { last = localStorage.getItem('compiler') || ''; } catch { /* no storage */ } if (last === 'own') { last = 'mohmap'; keep(last); } await look(); tool = last === 'ea' ? (noEA ? 'mohmap' : 'ea') : noMohmap && !noEA ? 'ea' : 'mohmap'; fitQuality(); }
  /** mohmap is fast enough for bounced light, so it starts with that. EA's tools do not offer it. */
  const fitQuality = () => { if (tool !== 'mohmap' && quality === 'bounce') quality = chosen ? 'sky' : 'fast'; else if (tool === 'mohmap' && !chosen) quality = 'bounce'; };
  const keep = (t: string) => { try { localStorage.setItem('compiler', t); } catch { /* no storage */ } }, keepTool = () => { fitQuality(); keep(tool); };
  let leaks = $state(false), stopped = false, hole = $state.raw<{ text: string; at: [number, number, number]; into: [number, number, number]; ids: number[]; outside: boolean } | null>(null);
  /* Another map has other holes. */ $effect(() => { void ui.key; hole = null; });
  const toHole = () => { if (!page('map')) return; runDlg.close(); ed.showHole(hole!); };
  async function compile() {
    if (!ed.leave()) return; void check.halt(); log = []; step = 'Starting'; pct = ''; running = true; done = leaks = stopped = false; hole = null; ed.showLeak([]); await ed.hist.flush().catch(() => {}); const at = ed.map.head, name = (ui.name || 'untitled').replace(/[^\w-]/g, '_').slice(0, 60);
    try { const r = await post('compile?' + q({ name, key: ui.key, quality, tool, ...(tool === 'mohmap' && legacy ? { legacy: '1' } : {}) }), toLatin1(ed.map.text()) as BodyInit), rd = r.body!.getReader(), dec = new TextDecoder(); let rest = ''; for (;;) { const { value, done: end } = await rd.read(); if (end) break; const l = (rest + dec.decode(value, { stream: true })).split('\n'); rest = l.pop()!; const keep: string[] = []; for (const s of l) { if (s.startsWith('@step ')) { step = s.slice(6); pct = ''; keep.push('', step); } else if (s.startsWith('@pct ')) pct = s.slice(5); else if (s.startsWith('@note ')) keep.push(s.slice(6)); else if (s.startsWith('@done')) { done = true; step = `Finished in ${s.slice(6)} seconds`; } else if (s.startsWith('@fail ')) step = s.slice(6); else if (s.startsWith('@leak ')) { leaks = true; ed.showLeak(JSON.parse(s.slice(6))); keep.push('The map leaks: something inside can see the void. The red line leads to the hole.'); } else if (s.startsWith('@hole ')) { hole = JSON.parse(s.slice(6)); keep.push(hole!.text); } else keep.push(s); } log = [...log, ...keep].slice(-1500); queueMicrotask(() => logEl?.scrollTo(0, 1e9)); } }
    catch (e) { step = (e as Error).message; } if (done) await ed.hist.compiled(at, quality, name).catch(() => {}); await look(); running = false;
    /* Whoever looks at the compiled light wants to see the new one. */ if (done && ui.lit && name === fileName()) await ed.showLit().catch(e => { ui.error = (e as Error).message; });
  }
  const stop = () => { stopped = true; void post('stop').catch(() => {}); };
  /** Compiles as set in the compile window, and starts the game if that worked. What went wrong opens the window with the log. */
  async function go(play: boolean) {
    if (running || document.querySelector('dialog[open]') || !ed.leave()) return; (document.activeElement as HTMLElement)?.blur?.(); running = true; step = 'Starting'; pct = ''; ui.error = ''; await ready(); await compile();
    if (!done) { if (stopped) say('Stopped. Nothing was compiled.'); else { runDlg.showModal(); void lookScript(); } return; }
    if (play) await playAt(false)(); if (!ui.error) say((play ? `Compiled. ${ui.hint}` : `Compiled. ${step}.`) + (leaks ? hole ? ' It leaks.' : ' It leaks: the red line leads to the hole.' : ''));
  }
  const again = () => { if (!ed.leave()) return; if (!running && !document.querySelector('dialog[open]')) void playAt(false)(); };
  let bar: Game; const fileName = () => (ui.name || 'untitled').replace(/[^\w-]/g, '_').slice(0, 60);
  const playAt = (here: boolean) => run(async () => { if (here && ui.view !== '3d') ed.setView('3d'); const dm = ![...ed.map.objs.values()].some(o => o.t === 'ent' && key(o, 'classname') === 'info_player_start') || [...ed.map.objs.values()].some(o => o.t === 'ent' && key(o, 'classname') === 'info_player_deathmatch'); if (bar.on()) { await bar.game().reload(fileName()); runDlg.close(); return say('The game has loaded the new version.'); } await bar.game().play(fileName(), dm, here ? bar.game().here(true) : null); bar.watch(); runDlg.close(); say('The game is starting.'); });
  const floors = $derived.by(() => { void ui.rev; const s = new Set<number>(); for (const o of ed.map.objs.values()) if (o.t === 'smart') for (let i = 1; i <= o.data.st; i++) s.add(o.data.z + i * (o.data.h + FLOOR)); return [...s].sort((a, b) => a - b).slice(0, 5); });
  function cut(v: number | null) { ui.cut = v; ed.setShow(); }
  function keys(e: KeyboardEvent) { if ((e.metaKey || e.ctrlKey) && !e.altKey) { const k = e.key.toLowerCase(); if (k === 's') { e.preventDefault(); save(e.shiftKey); } else if (k === 'o') { e.preventDefault(); void showOpen(); } else if (document.querySelector('dialog[open]')) return; else if (k === 'enter') { e.preventDefault(); if (e.repeat) return; if (e.shiftKey) again(); else void go(true); } else if (k === 'b' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) void go(false); } else if (k === ',') { e.preventDefault(); void settings.show(); } } }
  /** The map, or all objects. The map stays as it is behind the page. */
  function page(to: 'map' | 'objects'): boolean {
    if (ui.page === to) return true; if (!ed.leave()) return false;
    if (to === 'objects') { ed.cancel(); ui.pick = picked() || ui.pick; } ui.page = to; return true;
  }
  /** What is selected in the map is what the page begins with. */
  const picked = () => { const d = ed.map, l = new Set(d.selected().map(o => o.t === 'ent' ? o.id : o.ent)), o = l.size === 1 && d.objs.get([...l][0]); return o && o.t === 'ent' ? thingOf(o, ed.as.classes) : ''; };
  let note = $state(''), noteTimer = 0;
  /* The page has no room for lasting hints: a new one shows for a while. */
  $effect(() => { const h = ui.hint; if (untrack(() => ui.page) !== 'objects') return; clearTimeout(noteTimer); note = h; noteTimer = window.setTimeout(() => { note = ''; }, 5000); });
  $effect(() => { note = ''; if (ui.page === 'map') requestAnimationFrame(() => { if (document.activeElement === document.body) cv.focus(); }); });
  /* Another map: other objects under the same names. */
  $effect(() => { void ui.key; untrack(() => { ed.thumbs.forget(); ui.pick = ''; }); });
  const size = (n: number) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1000) + ' KB';
  const VIEWS: [ViewKind, string][] = [['3d', '3D'], ['top', 'Top'], ['front', 'Front'], ['side', 'Side']];
</script>
<svelte:window onkeydown={keys} />
{#if update.tag}<p class="update">Version {update.tag} is out. Close the editor and run <code>mohedit update</code>. <a href={update.page} target="_blank" rel="noreferrer">What is new</a> <button onclick={() => { update.tag = ''; }}>Later</button></p>{/if}
{#snippet item(id: string, name: string, keys: string, f: () => void, close: () => void, on = false)}<button {id} class="mi" aria-pressed={on || undefined} onclick={() => { close(); f(); }}><span>{name}</span><kbd>{keys ? short(keys) : ''}</kbd></button>{/snippet}
{#snippet down()}<svg class="s" viewBox="0 0 16 16"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>{/snippet}
{#snippet states()}{#if running}<div class="work" role="status"><span>{step}{pct ? `, ${pct}%` : ''}</span><button id="stop" onclick={stop}>Stop</button></div>{/if}
  {#if hole && !running}<div class="leak" role="status"><span>{hole.text}</span><button id="tohole" title="Flies there and selects what is around it" onclick={toHole}>Show it</button><button aria-label="Close" onclick={() => { hole = null; }}>×</button></div>{/if}{/snippet}
<header>
  <Menu id="mainmenu" label="Menu" cls="ib gh">{#snippet face()}<svg viewBox="0 0 16 16"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>{/snippet}{#snippet children(close)}
    {@render item('new', 'New', '', run(async () => { if (safe()) await ed.newMap(); }), close)}{@render item('open', 'Open…', 'Cmd+O', showOpen, close)}{@render item('save', 'Save', 'Cmd+S', () => save(false), close)}{@render item('saveas', 'Save as…', 'Shift+Cmd+S', () => save(true), close)}<hr />
    {@render item('findbtn', 'Find…', 'Cmd+F', () => { page('map'); ed.find.panel(ui.panel ? '' : 'find'); }, close, !!ui.panel)}{@render item('history', 'History', '', () => { page('map'); ui.panel = ''; ui.check = false; ui.history = ui.history ? '' : 'steps'; }, close, !!ui.history)}<hr />
    {@render item('claudebtn', 'Claude', '', () => void claude.show(), close)}{@render item('scriptbtn', 'Script', '', () => void script.show(), close)}{@render item('texturesbtn', 'Textures…', '', () => void pictures.show(), close)}{@render item('objectsbtn', 'Objects', '', () => page('objects'), close, ui.page === 'objects')}<hr />
    {@render item('settingsbtn', 'Settings…', 'Cmd+,', () => void settings.show(), close)}{#if update.shown}<p class="ver" id="version">mohedit {update.shown}</p>{/if}{/snippet}</Menu>
  <h1 title={ui.pak}>{ui.name || 'untitled'}</h1>{#if ui.dirty}<span class="mut">Unsaved</span>{/if}
  <button id="undo" class="ib gh" disabled={!ui.undo} title={ui.undo ? `Undo: ${ui.undo}` : 'Undo'} aria-label="Undo" onclick={() => ed.undo()}><svg viewBox="0 0 16 16"><path d="M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6" /></svg></button><button id="redo" class="ib gh" disabled={!ui.redo} title={ui.redo ? `Redo: ${ui.redo}` : 'Redo'} aria-label="Redo" onclick={() => ed.redo()}><svg viewBox="0 0 16 16"><path d="m10.5 3 3 3-3 3M13.5 6H6a3.500 3.500 0 0 0 0 7h4" /></svg></button>
  <div class="seg" role="group" aria-label="Page"><button id="tomap" aria-pressed={ui.page === 'map'} onclick={() => page('map')}>Map</button><button id="toobjects" aria-pressed={ui.page === 'objects'} onclick={() => page('objects')}>Objects</button></div>
  <span class="gap"></span>
  {#if ui.page === 'objects'}<button id="objload" onclick={() => glb.show()}>Load a .glb…</button><button id="objsave" onclick={() => ed.startSave()}>Save as object…</button>{:else}
  <div class="seg" role="group" aria-label="View">{#each VIEWS as [v, n]}<button aria-pressed={ui.view === v} onclick={() => ed.setView(v)}>{n}</button>{/each}</div>
  <View {ed} {floors} {cut} />
  <label class="grid">Grid <select id="grid" aria-label="Grid" bind:value={ui.grid} onchange={() => ed.redraw()}>{#each [1, 2, 4, 8, 16, 32, 64, 128, 256] as g}<option value={g}>{g}</option>{/each}</select></label>{/if}
  <span class="gap"></span>
  <div class="go"><button class="hot" id="run" disabled={running} title={`Compiles the map and starts the game with it. ${short('Cmd+Enter')}`} onclick={() => void go(true)}><svg class="s" viewBox="0 0 16 16"><path d="M4.5 2.8v10.4l8.5-5.2z" fill="currentColor" /></svg>{running ? 'Compiling' : 'Compile and play'}</button>
    <Menu id="runmore" label="More ways to compile and play" cls="hot" right width={230}>{#snippet face()}{@render down()}{/snippet}{#snippet children(close)}
      {#if !running}{@render item('runplay', 'Compile and play', 'Cmd+Enter', () => void go(true), close)}{@render item('runonly', 'Compile only', 'Cmd+B', () => void go(false), close)}{@render item('runlast', 'Play last compile', 'Shift+Cmd+Enter', again, close)}<hr />{/if}
      {@render item('checkbtn', 'Check map', '', checkMap, close, ui.check)}
      {@render item('runset', 'Quality, log, export…', '', showRun, close)}{/snippet}</Menu></div>
</header>
<div class="map" inert={ui.page !== 'map'}>
<nav aria-label="Tools">{#each RAIL as [k, d, first] (k)}<button data-t={k} class={first ? 'first' : ''} aria-pressed={ui.tool === k} title={`${nameOf(k)} (${keyOf(k)})`} onclick={() => ed.setTool(k)}><svg viewBox="0 0 18 18"><path {d} /></svg>{nameOf(k)}</button>{/each}</nav>
<main bind:this={view}>
  <canvas bind:this={cv} tabindex="0" aria-label="Map view" style:cursor={ui.grab ? 'grab' : ui.tool === 'select' ? 'default' : 'crosshair'}></canvas>
  <div class={['hint', ui.error && 'bad']} role="status">{ui.edit ? '' : ui.error || (ui.held ? '' : ui.busy || ui.hint)}</div>
  <div class="tag" bind:this={tag} hidden></div>
  {#if ui.page === 'map'}{@render states()}{/if}
  <EditObject {ed} />
  {#if ui.unrecorded}<div class="who bad" role="status">{ui.unrecorded}</div>{:else if ui.people.length && !ui.edit}<div class="who"><div role="status">{#each ui.people as p}<div><b>{p.name}</b>: {p.text}</div>{/each}</div><label class="check" title="The view goes where they work"><input id="follow" type="checkbox" bind:checked={ui.follow} />Follow</label></div>{/if}
  <Game {ed} mapName={fileName} bind:this={bar} />
  {#if ui.hidden.length}<div class="hidden" role="status"><span>Hidden: {ui.hidden.slice(0, 4).join(', ')}{ui.hidden.length > 4 ? ` and ${ui.hidden.length - 4} more` : ''}</span><button id="showall" title="Shift+H" onclick={() => ed.find.showAll()}>Show everything</button></div>{/if}
  <button class="inset" bind:this={inset} onclick={() => ed.setView(ui.view === '3d' ? 'top' : '3d')}><span>{ui.view === '3d' ? 'Top' : '3D'}</span></button>
</main>
<aside aria-label="Properties">{#if ui.check}<section><Check {check} mapName={fileName} /></section>{:else if ui.panel}<section><Find {ed} /></section>{:else if ui.history}<section><History {ed} /></section>{:else}<Panel {ed} />{/if}</aside>
<Strip {ed} all={() => page('objects')} />
</div>
{#if ui.page === 'objects'}<div class="notes">{#if ui.error}<div class="hint bad" role="alert">{ui.error}<button aria-label="Close" onclick={() => { ui.error = ''; }}>×</button></div>{:else if ui.busy || note}<div class="hint" role="status">{ui.busy || note}</div>{/if}{@render states()}</div>{/if}

<dialog bind:this={openDlg}>
  <div class="dh"><h2>Open a map</h2><button onclick={() => fileIn.click()}>From a file</button><button onclick={() => openDlg.close()}>Close</button></div>
  <input type="search" id="find" placeholder="Search maps" bind:value={find} />
  <input type="file" accept=".map,.bsp,.pk3,.mohedit" hidden bind:this={fileIn} onchange={pickFile} />
  <div class="files">{#if !list}<p>Reading the folders</p>{:else}
    {#if rooms.length}<h3>Open right now</h3>{#each rooms as r}<button class="openroom" onclick={load(async () => { await ed.openOld(await ed.hist.join(r.key), 'Opened.'); })}><span>{r.name}</span><small>{r.people.map(p => p.name).join(', ')}</small></button>{/each}{/if}
    <h3>Your maps</h3>{#each match(list.maps) as f}<button onclick={load(async () => { await ed.openFile('maps', f.path); })}><span>{f.path}</span><small>{size(f.size)}</small></button>{:else}<p>None yet. Saved maps appear here.</p>{/each}
    {#if match(list.work).length}<details id="work"><summary>Unsaved work with its history ({match(list.work).length})</summary>{#each match(list.work).toSorted((a, b) => b.time! - a.time!) as f}<button onclick={load(async () => { await ed.openOld(await ed.hist.join('w:' + f.path), 'Opened where you left it.'); })}><span>{f.path.replace(/~[\d-]+$/, '')}</span><small>{new Date(f.time!).toLocaleString()}</small></button>{/each}</details>{/if}
    {#if match(list.autosave).length}<details id="backups"><summary>Automatic backups with your changes ({match(list.autosave).length})</summary>{#each match(list.autosave).toSorted((a, b) => b.time! - a.time!) as f}<button onclick={load(async () => { await ed.openFile('autosave', f.path); })}><span>{f.path.replace(/(~[\d-]+)?\.map$/, '')}, your changes</span><small>{new Date(f.time!).toLocaleString()}</small></button>{/each}</details>{/if}
    <h3>EA's originals, unchanged</h3>{#each match(list.sources) as f}<button onclick={load(async () => { await ed.openFile('sources', f.path); })}><span>{f.path}</span><small>{size(f.size)}</small></button>{/each}
    <h3>Compiled maps, unchanged</h3><p>Turned back into brushes. <label class="check"><input type="checkbox" bind:checked={stock} />Only the game's own maps</label></p>{#each match(list.compiled).filter(f => !stock || f.stock || find) as f}<button onclick={load(async () => { await ed.openBsp(f.pak || '', f.path); })}><span>{f.path}</span><small>{f.pak || 'main folder'}</small></button>{/each}{/if}</div>
</dialog>
<dialog bind:this={saveDlg}><h2>Save as</h2><form onsubmit={e => { e.preventDefault(); void doSave(false); }}><label>Name <input id="savename" bind:value={saveName} /></label><p>Goes into editor/maps as a .map file.</p>{#if saveError}<p class="err">{saveError}</p>{/if}<div class="acts"><button class="hot">Save</button>{#if /exists/.test(saveError)}<button type="button" onclick={() => doSave(true)}>Replace it</button>{/if}<button type="button" onclick={() => saveDlg.close()}>Cancel</button></div></form></dialog>
<dialog bind:this={runDlg}>
  <div class="dh"><h2>Compile and play</h2><button onclick={() => runDlg.close()}>Close</button></div>
  <label>Compiler <select id="tool" bind:value={tool} onchange={keepTool} disabled={running}><option value="mohmap" disabled={!!noMohmap}>mohmap (recommended)</option><option value="ea" disabled={!!noEA}>EA's original tools (slow)</option></select></label>{#if noMohmap}<p id="nomohmap">{noMohmap}</p>{:else if slow && tool === 'mohmap'}<p id="slow">The slower WebAssembly version of mohmap is in use: {slow}.</p>{/if}{#if noEA}<p id="noea">{noEA}</p>{:else if wine && tool === 'ea'}<p id="wine">EA's tools are Windows programs and run through Wine here.</p>{/if}{#if tool === 'mohmap'}<label class="check"><input type="checkbox" id="legacy" bind:checked={legacy} disabled={running} />Exactly like EA, with its mistakes in the light</label>{/if}
  <label>Quality <select id="quality" bind:value={quality} onchange={() => { chosen = true; }} disabled={running}><option value="geometry">Geometry only, to look for leaks</option><option value="fast">Quick light: sun, lamps and shadows</option><option value="sky">With sky light{tool === 'ea' ? ', takes minutes on large maps' : ''}</option>{#if tool === 'mohmap'}<option value="bounce">With sky light and bounces, for everyday use</option>{/if}<option value="final">Final light with bounces{tool === 'ea' ? ', can take hours' : ', can take a long time on open maps'}</option></select></label>
  <div class="acts">{#if running}<button onclick={stop}>Stop</button>{:else}<button class="hot" id="compile" onclick={compile}>Compile</button>{/if}<button id="play" disabled={running} title="Starts the last compile" onclick={playAt(false)}>Play</button><button id="playhere" disabled={running} title="Starts at the spot you are looking from" onclick={playAt(true)}>Play from here</button><button id="topk3" disabled={running} onclick={() => { runDlg.close(); void share.show(); }}>Export .pk3</button>{#if done && quality !== 'geometry'}<button onclick={run(async () => { runDlg.close(); await ed.showLit(); })}>Show the light</button>{/if}</div>
  {#if hasScript}<p id="scrhint">{hasScript} <button onclick={() => { runDlg.close(); void script.show(); }}>Show script</button></p>{/if}
  {#if step}<p class="step" role="status">{step}{running && pct ? `, ${pct}%` : ''}</p>{/if}{#if ui.error}<p class="err">{ui.error}</p>{/if}{#if hole && !running}<p id="holetext">{hole.text} <button onclick={toHole}>Show it</button></p>{/if}
  {#if log.length}<pre bind:this={logEl}>{log.join('\n')}</pre>{/if}
</dialog>
<Claude bind:this={claude} />
<Settings bind:this={settings} />
<Script {ed} bind:this={script} />
<Objects {ed} load={o => glb.show(o)} />
<LoadObject {ed} bind:this={glb} />
<SaveObject {ed} />
<Pictures {ed} bind:this={pictures} mapName={() => (ui.name || 'untitled').replace(/[^\w-]/g, '_').slice(0, 60)} />
<Share {ed} {check} showCheck={checkMap} bind:this={share} mapName={() => (ui.name || 'untitled').replace(/[^\w-]/g, '_').slice(0, 60)} />
<style>.ver{margin:4px 10px 6px;font-size:11px;color:var(--dim)}
  header{grid-area:top;--h:28px;position:relative;z-index:20;display:flex;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid var(--line)}header>:global(*){flex:none}header button{white-space:nowrap}h1{font-size:13px;font-weight:600;margin:0 2px;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}header .gap{flex:1 1 0}#tomap{margin-left:6px}#toobjects{margin-right:4px}.grid{display:flex;gap:6px;align-items:center}.grid select{width:58px;padding:0 4px}
  header :global(.ib){display:inline-flex;align-items:center;justify-content:center;width:28px;padding:0}header :global(.gh){border-color:transparent;background:none}header :global(.gh:hover:not(:disabled)){background:var(--over)}header :global(.dd::after){content:'';display:inline-block;margin:0 0 2px 7px;border:4px solid transparent;border-top-color:currentColor;transform:translateY(3px)}header :global(.marked){border-color:var(--hot)}
  .go{display:flex}#run{display:inline-flex;align-items:center;gap:6px;border-radius:4px 0 0 4px;padding:0 12px}.go :global(#runmore){border-radius:0 4px 4px 0;border-left-color:color-mix(in srgb,var(--hot) 60%,#000);width:26px;padding:0;display:grid;place-items:center}
  .mi{display:flex;width:100%;min-height:28px;align-items:center;justify-content:space-between;gap:20px;border:0;background:none;text-align:left}.mi:hover:not(:disabled){background:var(--over)}.mi kbd{font:inherit;color:var(--dim)}.mi[aria-pressed]{background:var(--key);color:var(--keyink)}.mi[aria-pressed] kbd{color:inherit}header hr{border:0;border-top:1px solid var(--line);margin:4px 0}
  nav{grid-area:rail;display:flex;flex-direction:column;padding:4px;overflow:hidden auto;border-right:1px solid var(--line)}nav button{flex:0 1 41px;min-height:32px;border:0;padding:0;font-size:11px;line-height:13px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;background:none}nav button:hover:not([aria-pressed=true]){background:var(--over)}nav button[aria-pressed=true]{background:var(--key)}nav .first{margin-top:8px}@media(max-height:850px){nav .first{margin-top:3px}nav button{gap:0}}
  svg{width:16px;height:16px;flex:none;display:block;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linejoin:round;stroke-linecap:round}svg.s{width:12px;height:12px}nav svg{width:18px;height:18px;stroke-width:1.5}
  main{grid-area:view;position:relative;overflow:hidden;background:#b9c7cc}canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
  .hint{position:absolute;left:10px;top:10px;max-width:min(520px,calc(100% - 20px));background:#1e2018e0;color:#f4f1e4;padding:7px 11px;border-radius:5px;pointer-events:none}.hint:global(.bad){background:#8c1f0a}.hint:empty{display:none}
  .who{position:absolute;right:10px;top:10px;max-width:min(340px,calc(100% - 20px));display:flex;gap:14px;align-items:center;background:#1e2018e0;color:#f4f1e4;padding:4px 11px;border-radius:5px}.who.bad{background:#8c1f0a}
  .hidden{position:absolute;left:10px;right:230px;bottom:56px;width:fit-content;display:flex;gap:10px;align-items:center;background:var(--hot);color:var(--hotink);padding:4px 5px 4px 11px;border-radius:5px;font-weight:600}.hidden button{min-height:26px;color:var(--ink);flex:none}
  .leak{position:absolute;left:10px;bottom:102px;width:max-content;max-width:min(520px,calc(100% - 240px));display:flex;gap:8px;align-items:center;background:#8c1f0a;color:#f4f1e4;padding:6px 6px 6px 11px;border-radius:5px}.leak button{color:var(--ink);flex:none}
  .work{position:absolute;left:50%;top:10px;transform:translateX(-50%);display:flex;gap:10px;align-items:center;background:var(--hot);color:var(--hotink);font-weight:600;padding:4px 5px 4px 11px;border-radius:5px;white-space:nowrap}.work button{color:var(--ink)}
  .map{display:contents}.map[inert]{visibility:hidden}.notes{grid-row:2/4;grid-column:1/-1;z-index:7;pointer-events:none;position:relative}.notes>:global(*){pointer-events:auto}  .notes .work{top:auto;bottom:64px}.notes .hint{left:50%;top:auto;bottom:20px;transform:translateX(-50%)}.notes .hint.bad{display:flex;gap:10px;align-items:center;pointer-events:auto}.notes .hint button{border:0;background:none;color:inherit;font-size:16px}
  .tag{position:absolute;pointer-events:none;background:#1e2018;color:#fff;padding:2px 8px;border-radius:4px;font-weight:600;white-space:nowrap;transform:translate(16px,-34px)}
  .inset{position:absolute;right:10px;bottom:10px;width:208px;height:176px;border:1px solid #1e2018;border-radius:4px;background:none;padding:0;display:flex;align-items:flex-start}.inset span{background:#1e2018;color:#fff;padding:1px 8px 3px}
  aside{grid-area:side;overflow:auto;border-left:1px solid var(--line);background:var(--pane)}
  .dh{display:flex;gap:6px;align-items:center;margin-bottom:10px}.dh h2{flex:1;margin:0}.files{max-height:58vh;overflow:auto;margin-top:8px}.files button{display:flex;width:100%;justify-content:space-between;gap:12px;align-items:center;margin-bottom:3px;text-align:left}.files span{overflow-wrap:anywhere}small{color:var(--dim);flex:none}
  pre{height:38vh;overflow:auto;background:var(--bg);padding:10px;border-radius:5px;font-size:12px;white-space:pre-wrap;margin:8px 0 0}.step{font-weight:600;color:var(--ink);margin:12px 0 0}.err{color:var(--hot)}
</style>
