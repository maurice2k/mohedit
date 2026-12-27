/** Local server of the editor: game files, saved maps, the compilers and the game itself. */
import { skyOf, scriptFog } from '../src/core/sky.ts';
import { createServer as http, type IncomingMessage, type ServerResponse } from 'node:http';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, symlinkSync, unlinkSync, linkSync, lstatSync, rmSync, readdirSync, copyFileSync, cpSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve, sep, extname } from 'node:path';
import { here, app as release, DATA, PORT, keep, mapsDir, settings, gameFolder, gameExe, gameRoot, gameTrouble, latest, mine } from './setup.ts';
import { homedir } from 'node:os';
import { Game, listDir, readEntry, scope } from './paks.ts'; import { Project } from './project.ts';
import { Assets } from './assets.ts';
import { readBsp } from '../src/core/bsp.ts';
import { parseMap, writeMap, latin1, toLatin1, type Obj } from '../src/core/map.ts';
import { brushesOf, doorsOf } from '../src/core/building.ts';
import { texturesOf } from '../src/core/space.ts';
import { history } from './history.ts'; import { Refused } from '../src/core/rooms.ts';
import { MapRooms, type OpenMap } from './rooms.ts';
import { Scripts, type Part } from './scripts.ts';
import { Media } from './media.ts';
import { mcp } from './mcp.ts';
import { prefabs, FOLDER } from './prefabs.ts';
import { Shots, findBrowser } from './shot.ts';
import { attach } from './live.ts';
import { accept } from './ws.ts';
import { Game as Running, checkPlace } from './remote.ts';
import { holeIn } from './hole.ts';
import { Check, CHECK } from './check.ts';
import { findMohmap, geometryStep, lightSteps, runMohmap, saysWhich, leakPath, plainJpeg } from './mohmap.ts';
import { expandTik, parseTik } from '../src/core/model.ts';
import { NEW, Textures } from './textures.ts';
import { FRONTS, Models } from './models.ts'; import { STOPS, type Stop } from '../src/core/objects.ts'; import { modelOf } from '../src/core/space.ts';
import { Packs } from './packs.ts';
import { renew } from './mcp-tools.ts';
import type { Front, How } from '../src/core/remodel.ts';

const root = await gameFolder(), WIN = process.platform === 'win32';
const MAPS = mapsDir(), AUTO = join(DATA, 'autosave'), BUILD = join(DATA, 'game'), USER = join(DATA, 'user'), TOOLS = process.env.MOHTOOLS || settings().tools || join(root, 'MOHTools'), SOURCES = join(TOOLS, 'maps');
for (const d of [MAPS, AUTO, join(BUILD, 'main/maps'), join(USER, 'main/maps/editor')]) mkdirSync(d, { recursive: true });
const kept = prefabs(MAPS), own = () => listDir(MAPS, /\.map$/i).filter(f => !f.path.startsWith(FOLDER));
const t0 = Date.now(), game = new Game(root), assets = new Assets(game); console.log(`${game.paks.length} paks, ${assets.all.size} shaders read in ${Date.now() - t0} ms`);
const pictures = new Textures(assets, join(DATA, 'textures'), join(USER, 'main/zzz_mohedit_textures.pk3')), own3d = new Models(assets, join(DATA, 'models'), join(USER, 'main/zzz_mohedit_models.pk3')), packs = new Packs(assets, join(DATA, 'packs'));

/** How a model is to be taken over, from words. */
function howOf(g: (k: string) => string): How { const n = (k: string, lo: number, hi: number) => { const t = g(k); if (!t) return undefined; const v = Number(t); if (!(v >= lo && v <= hi)) throw new Error(`${k} must be between ${lo} and ${hi}.`); return v; }, front = g('front') || '+z'; if (!FRONTS.includes(front as Front)) throw new Error('front must be +z, -z, +x or -x.'); return { front: front as Front, scale: n('scale', 1e-5, 1e5), height: n('height', 1, 4096), keep: g('origin') === 'keep', triangles: n('triangles', 4, 100000) }; }
const stopOf = (s: string): Stop | undefined => { if (s && !STOPS.some(x => x[0] === s)) throw new Bad('stop must be none, box or shape.'); return s as Stop || undefined; };
class Bad extends Error { code: number; constructor(m: string, code = 400) { super(m); this.code = code; } }
const inDir = (dir: string, p: string) => { const f = resolve(dir, p); if (!f.startsWith(dir + sep)) throw new Bad('That path is outside the folder.'); return f; };
const mapName = (n: string | null) => { if (!n || !/^[a-z0-9_-]{1,60}$/i.test(n)) throw new Bad('Use only letters, digits, - and _ in the map name.'); return n; };
const readBody = (q: IncomingMessage, most = 128 << 20) => new Promise<Buffer>((ok, no) => { const a: Buffer[] = []; let n = 0; q.on('data', (c: Buffer) => { n += c.length; if (n > most) { no(new Bad('Too large', 413)); q.destroy(); } else a.push(c); }); q.on('end', () => ok(Buffer.concat(a))); q.on('error', no); });
const json = (r: ServerResponse, v: unknown) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(v)); };
const bytes = (r: ServerResponse, b: Uint8Array) => { r.setHeader('content-type', 'application/octet-stream'); r.end(b); };
const put = (f: string, b: Uint8Array) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f + '.tmp', b); renameSync(f + '.tmp', f); };

function openBsp(b: Uint8Array, pak = '') {
  const names = new Map<string, string>(); for (const c of assets.classes(pak)) if (c.model && !names.has(c.model.toLowerCase().replace(/\/+/g, '/'))) names.set(c.model.toLowerCase().replace(/\/+/g, '/'), c.name);
  const r = readBsp(b, { size: n => { const t = assets.tex(n, pak); return [t.w, t.h]; }, props: m => assets.props(m, pak), className: m => names.get(m.toLowerCase().replace(/\/+/g, '/')) });
  return { text: writeMap(r.map, brushesOf), notes: r.notes, stats: r.stats };
}

/* ---- ROOMS: the open maps, see docs/LIVE.md. Tabs come in through /live, Claude through server/mcp.ts. ---- */
const rooms = new MapRooms({ maps: MAPS, work: join(DATA, 'projects'), mapName, moved: (a, b) => { scripts.moved(a, b); own3d.moved(a, b); }, replaced: (a, b) => own3d.kept(a, b), opened: r => own3d.heal(modelsIn(r), r.look, r.name) });
game.now = k => rooms.now(k); own3d.usedBy = usedBy; own3d.changed = key => { other3d(); rooms.objects(key); };
const scripts: Scripts = new Scripts({ rooms, maps: MAPS, work: join(DATA, 'projects'), backups: AUTO, built: join(USER, 'main/maps/editor'), game, list: join(DATA, 'scripts.json') }), media = new Media(game), part = (p: string): Part => p === 'pre' ? 'pre' : 'main';
const hist = history({ rooms, work: join(DATA, 'projects'), built: join(USER, 'main/maps/editor'), game, assets, openBsp, mapName, scripts, models: (l, look, map) => own3d.packed(l, look, map), pack: (n, b) => { const p = packs.add(n, b).name; renew(); return p; }, Bad });
/* ---- compiling and playing ---- */
interface Job { proc: ChildProcess | null; name: string; stop: boolean }
let job: Job | null = null;
const WINE = process.env.WINE || join(root, 'wine/Wine Stable.app/Contents/Resources/wine/bin/wine'), PREFIX = join(root, 'wine/prefix'), drive = existsSync(join(PREFIX, 'dosdevices/m:')), win = (p: string) => WIN ? p : drive && !relative(dirname(root), p).startsWith('..') ? 'M:/' + relative(dirname(root), p).split(sep).join('/') : 'Z:' + p;
const noEA = () => !existsSync(join(TOOLS, 'Q3map.exe')) ? 'EA\'s compilers were not found. They belong in a folder named MOHTools inside the game folder.' : !WIN && !existsSync(WINE) ? 'EA\'s compilers need Wine here. Set WINE to its path.' : '';
/** A pak where a tool looks for it, without a copy if the system allows. Windows allows only some kinds of links. */
function link(from: string, to: string) { try { symlinkSync(from, to); return; } catch { /* needs a special right on Windows */ } try { linkSync(from, to); } catch { copyFileSync(from, to); } }
/** EA's compiler stops at the first broken third-party shader, so it gets the stock paks plus only the few extra files this map needs.
 * mohmap gets the same, but with real pictures and the shapes of the models, because its light uses them. */
function buildFolder(text: string, real = false, look = '') {
  const main = join(BUILD, 'main'), there = (n: string) => { const p = game.paks.find(x => x.stock && x.name === n); if (!p || real) return false; const s = lstatSync(join(main, n)); return s.isFile() && s.size === statSync(p.path).size; }; for (const f of readdirSync(main)) if (f !== 'maps' && !there(f)) rmSync(join(main, f), { recursive: true });
  if (!real) for (const p of game.paks) if (p.stock && !existsSync(join(main, p.name))) link(p.path, join(main, p.name)); /* mohmap reads them where they are */ const extra: string[] = [], m = parseMap(text), tex = new Set<string>(), models = new Set<string>();
  for (const o of m.objs) { if (o.t === 'brush' || o.t === 'stones') texturesOf(o).forEach(t => tex.add(t)); else if (o.t === 'smart') { brushesOf(o.data).forEach(b => b.faces.forEach(f => tex.add(f.tex))); doorsOf(o.data).forEach(d => d.leaf.forEach(f => tex.add(f.tex))); } else if (o.t === 'patch') tex.add(o.tex); else if (o.t === 'terrain') o.cells.forEach(c => tex.add(c.tex)); else if (o.t === 'ent') { const v = o.kv.find(k => k[0] === 'model')?.[1]; if (v && /\.tik$/i.test(v)) models.add(v); } }
  const files = new Set<string>(), bad: string[] = [], add = (n: string) => { const e = game.find(n, look); if (e && !e.pak.stock && !files.has(e.name.toLowerCase())) { const f = e.name.toLowerCase(); if (real && /(^|\/)\.\.(\/|$)/.test(f)) return; files.add(f); if (real) { let b: Buffer; try { b = readEntry(e); } catch { bad.push(f); return; } if (!/\.jpe?g$/.test(f) || plainJpeg(b)) return put(join(main, f), b); } if (/\.jpe?g$/.test(f)) put(join(main, f.replace(/\.jpe?g$/, '.tga')), greyTga(...assets.size(f, e.pak.name))); else put(join(main, f), readEntry(e)); } };
  const shade = (full: string) => { const s = assets.shader(full, look), stock = s && game.paks.find(p => p.name === s.pak)?.stock; if (s && !stock) { const own = s.sh.text!.replace(/^\S+/, s.sh.name); extra.push(real ? own : own.replace(/\.jpe?g\b/gi, '.tga')); for (const w of s.sh.text!.match(/[\w\/\\.-]+\.(tga|jpg)/gi) || []) { const i = assets.image(w, look); if (i) add(i.name); } } const i = assets.image(full, look); if (i) add(i.name); };
  const shape = (k: string) => { try { const see = (n: string) => { add(n); return game.read(n, look)?.toString('latin1') ?? null; }, t = see(k); if (!t) return; const m = parseTik(expandTik(t, see)); for (const p of m.parts) for (const n of [p, p.replace(/\.skb$/i, '.skd')]) add(n); if (m.anim) add(m.anim); } catch { bad.push(k); } };
  for (const t of tex) shade('textures/' + t); for (const t of models) { const k = ('models/' + t.replace(/^models\//i, '')).replace(/\/+/g, '/'); add(k); add(k.replace(/\.tik$/i, '.map')); shape(k); if (!game.find(k, look)?.pak.stock) for (const x of assets.model(t, look)?.surfaces || []) shade(x.shader); }
  if (extra.length) { const list = game.read('scripts/shaderlist.txt'); put(join(main, 'scripts/editor_map.shader'), Buffer.from(extra.join('\n\n') + '\n', 'latin1')); if (list) put(join(main, 'scripts/shaderlist.txt'), Buffer.concat([list, Buffer.from('\neditor_map\n')])); }
  return { shaders: extra.length, files: files.size, bad };
}
/** A map opened afresh starts a new backup. The one before it stays, up to ten for each map. */
function keepOld(n: string, f: string) { const t = statSync(f).mtime, z = (v: number) => String(v).padStart(2, '0'); renameSync(f, join(AUTO, `${n}~${t.getFullYear()}${z(t.getMonth() + 1)}${z(t.getDate())}-${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}.map`)); const old = readdirSync(AUTO).filter(x => x.startsWith(n + '~')).sort(); for (const x of old.slice(0, -10)) rmSync(join(AUTO, x)); }
/** EA's compiler hangs on some newer JPEGs. It only needs their size, so it gets a plain grey picture instead. */
function greyTga(w: number, h: number) { const head = Buffer.alloc(18); head[2] = 10; head.writeUInt16LE(w, 12); head.writeUInt16LE(h, 14); head[16] = 24; head[17] = 0x20; const row: number[] = []; for (let x = 0; x < w; x += 128) row.push(127 + Math.min(128, w - x), 110, 110, 110); return Buffer.concat([head, ...Array(h).fill(Buffer.from(row))]); }
function tool(exe: string, args: string[], out: (s: string) => void) {
  return new Promise<number>((ok, no) => {
    const p = spawn(WIN ? join(TOOLS, exe) : WINE, WIN ? args : [exe, ...args], { cwd: TOOLS, windowsHide: true, env: { ...process.env, WINEPREFIX: PREFIX, WINEDEBUG: '-all', WINEDLLOVERRIDES: 'mscoree,mshtml=' } }); job!.proc = p; let rest = '';
    let pct = ''; const eat = (b: Buffer) => { const l = (rest + b.toString('latin1')).split(/\r\n|\n|\r/); rest = l.pop()!; for (const s of l) { const n = /^\s*(\d+)% complete/.exec(s)?.[1]; if (n) { if (n !== pct) out('@pct ' + (pct = n)); } else if (s.trim() && !/^\s*(VK_|\[mvk|entering |The following)|^\t+(GPU|vendor|device|Metal|supports|GPU Family|Read|Metal)/.test(s)) out(s); } };
    p.stdout.on('data', eat); p.stderr.on('data', eat); p.on('error', no); p.on('close', c => { if (rest.trim()) out(rest); ok(c ?? 1); });
  });
}
/** The line of a leak, and where on it the hole is. The numbers are those of the open map, so without its key there is only the line. */
async function tellLeak(say: (s: string) => void, line: number[][], objs: Obj[] | null) {
  say('@leak ' + JSON.stringify(line)); if (!objs) return; const h = await holeIn(objs, assets, line).catch(() => null); if (h) say('@hole ' + JSON.stringify({ text: h.text, at: h.at, into: h.into, ids: h.ids, outside: h.outside }));
}
/** The open map as it is now. Objects are swapped, never changed, so this stays as it is while others work on. */
const lookOf = (key: string) => { try { return key ? rooms.at(key).look : ''; } catch { return ''; } };
const objsOf = (key: string): Obj[] | null => { try { return key ? [...rooms.at(key).doc.objs.values()] : null; } catch { return null; } };
async function compile(r: ServerResponse, name: string, text: string, quality: string, objs: Obj[] | null = null, look = '') {
  await noCheck();
  if (job) throw new Bad('Another map is being compiled.', 409); const no = noEA(); if (no) throw new Bad(no);
  job = { proc: null, name, stop: false }; const me = job, began = Date.now(); r.setHeader('content-type', 'text/plain; charset=utf-8'); const say = (s: string) => { if (!r.writableEnded) r.write(s + '\n'); }; r.on('close', () => { if (!r.writableEnded) stopJob(); });
  try {
    const f = join(BUILD, 'main/maps', name + '.map'), base = f.slice(0, -4), g = ['-gamedir', win(BUILD) + '/']; for (const e of ['bsp', 'vis', 'prt', 'lin']) rmSync(`${base}.${e}`, { force: true }); put(f, toLatin1(text)); const x = buildFolder(text, false, look); if (x.files || x.shaders) say(`@note Added ${x.shaders} shaders and ${x.files} files from other paks`);
    let failed = '', leak = false; const watch = (s: string) => { if (s[0] === '@') return say(s); if (/\*+ leaked \*+|\bleaked\b/i.test(s)) leak = true; if (/ERROR/.test(s)) failed ||= 'error'; else if (failed === 'error') failed = s.trim(); say(s); }, need = (ok: boolean, what: string) => { if (me.stop) throw new Error('Stopped.'); if (failed || !ok) throw new Error(`${what} failed${failed && failed !== 'error' ? ': ' + failed : '.'}`); };
    say('@step Building geometry'); /* A light point every 16 units, as in mohdm1 and in the live light. The tool's default is 32; single faces may ask for less. */ await tool('Q3map.exe', [...(quality === 'sky' || quality === 'final') && !/"lightmapdensity"/i.test(text) ? ['-lightmapdensity', '16'] : [], ...g, win(f)], watch); need(existsSync(base + '.bsp'), 'Q3map');
    if (leak && existsSync(base + '.lin')) await tellLeak(say, leakPath(readFileSync(base + '.lin', 'latin1')), objs);
    else if (quality !== 'geometry') { say('@step Working out visibility'); const c = await tool('Q3map.exe', ['-vis', ...(quality === 'final' ? [] : ['-fast']), ...g, win(f)], watch); need(c === 0, 'Vis'); }
    if (quality !== 'geometry') { say('@step Calculating light'); const c = await tool('MOHlight.exe', [...(quality === 'final' ? ['-final'] : quality === 'sky' ? ['-fast', '-bounce', '0'] : ['-fast', '-bounce', '0', '-nodiffusesun']), '-v', ...g, win(f)], watch); need(c === 0, 'MOHlight'); }
    const to = join(USER, 'main/maps/editor', name + '.bsp'); copyFileSync(base + '.bsp', to + '.tmp'); renameSync(to + '.tmp', to); say(`@done ${Math.round((Date.now() - began) / 1000)}`);
  } catch (e) { say('@fail ' + (e as Error).message); } finally { job = null; r.end(); }
}
/** mohmap: a program of its own that works like EA's tools, without Wine. */
async function compileMohmap(r: ServerResponse, name: string, text: string, quality: string, legacy = false, objs: Obj[] | null = null, look = '') {
  await noCheck();
  if (job) throw new Bad('Another map is being compiled.', 409); const exe = findMohmap(here); if (!exe.path) throw new Bad(exe.hint);
  const me: Job = job = { proc: null, name, stop: false }, began = Date.now(); r.setHeader('content-type', 'text/plain; charset=utf-8'); const say = (s: string) => { if (!r.writableEnded) r.write(s + '\n'); }; r.on('close', () => { if (!r.writableEnded) stopJob(); });
  try {
    const f = join(BUILD, 'main/maps', name + '.map'), base = f.slice(0, -4); for (const e of ['bsp', 'vis', 'prt', 'lin']) rmSync(`${base}.${e}`, { force: true }); put(f, toLatin1(text)); say('@note Compiler: ' + saysWhich(exe)); const x = buildFolder(text, true, look); if (x.files || x.shaders) say(`@note Added ${x.shaders} shaders and ${x.files} files from other paks`); if (x.bad.length) say(`@note Unreadable and left out: ${x.bad.slice(0, 8).join(', ')}`);
    const go = async (s: ReturnType<typeof geometryStep>) => { if (me.stop) throw new Error('Stopped.'); say('@step ' + s.say); try { return await runMohmap(here, s, { game: BUILD, stock: root, map: f, out: say, started: p => { me.proc = p; if (me.stop) p.kill(); }, stopped: () => me.stop }); } catch (e) { throw me.stop ? new Error('Stopped.') : e; } };
    const { leak } = await go(geometryStep(quality, text, legacy)); if (!existsSync(base + '.bsp')) throw new Error('Geometry failed: mohmap wrote no file.'); if (leak && existsSync(base + '.lin')) await tellLeak(say, leakPath(readFileSync(base + '.lin', 'latin1')), objs); for (const s of lightSteps(quality, leak, legacy)) await go(s); if (me.stop) throw new Error('Stopped.');
    const to = join(USER, 'main/maps/editor', name + '.bsp'); copyFileSync(base + '.bsp', to + '.tmp'); renameSync(to + '.tmp', to); say(`@done ${Math.max(1, Math.round((Date.now() - began) / 1000))}`);
  } catch (e) { say('@fail ' + (e as Error).message); } finally { job = null; r.end(); }
}
/** The check of a map, see check.ts. A real compile does not wait for it. */
let checking: Check | null = null;
async function noCheck() { while (checking) { const c = checking; c.stop(); await c.over; if (checking === c) checking = null; } }
async function check(r: ServerResponse, key: string, name: string) {
  await noCheck(); const room = rooms.at(key), look = lookOf(key), say = (l: string) => { if (!r.writableEnded) r.write(l + '\n'); }; r.setHeader('content-type', 'text/plain; charset=utf-8');
  const c = checking = new Check({ objs: [...room.doc.objs.values()], text: room.doc.text(), look, name, world: room.doc.world }, { assets, classes: l => assets.classes(l), here, root, build: BUILD, missing: hist.missing, taken: n => game.paks.some(p => p.stock && [...p.files.keys()].some(f => f.startsWith('maps/') && f.endsWith(`/${n.toLowerCase()}.bsp`))), put: (text, l) => { put(join(BUILD, 'main/maps', CHECK + '.map'), toLatin1(text)); buildFolder(text, true, l); } }, say, !job);
  r.on('close', () => { if (!r.writableEnded) c.stop(); }); try { await c.over; } finally { if (checking === c) checking = null; if (!r.writableEnded) r.end(); }
}
function stopJob() { if (!job) return; job.stop = true; job.proc?.kill(); if (!WIN) execFile('pkill', ['-f', `${win(BUILD)}/main/maps/${job.name}.map`], () => {}); }
const runner = new Running(); runner.ended = log => writeFileSync(join(DATA, 'play.log'), log);
const placeIn = (t: string) => { try { return checkPlace(JSON.parse(t)); } catch { throw new Bad('That position is not valid.'); } };
async function play(name: string, dm: boolean, at: string, key = '') {
  if (key) scripts.place(name, key);
  const exe = gameExe(root), bsp = join(USER, 'main/maps/editor', name + '.bsp'); if (!exe || !existsSync(exe)) throw new Bad(exe ? `The game was not found at ${exe}.` : 'No game program was found in the game folder. Set "exe" in ' + join(DATA, 'settings.json') + '.'); if (!existsSync(bsp)) throw new Bad('Compile the map first.'); if (runner.running) throw new Bad('The game is already running.', 409); ready(name);
  const cfg = join(homedir(), 'Library/Application Support/MOHAARecomp/main/configs'), mine = join(USER, 'main/configs'); if (existsSync(cfg) && !existsSync(mine)) cpSync(cfg, mine, { recursive: true });
  const port = !/\.exe$/i.test(exe) || /recomp/i.test(exe), dir = process.env.MOHAA_DIR || root;
  /* The textures of a map from elsewhere: only while that map is played, because such packages may change what other maps look like. */
  const own = key ? packs.file(rooms.at(key).pak) : null, there = join(USER, 'main', PACK); rmSync(there, { force: true }); if (own) link(own, there);
  /* The user's objects: those of this map and those for all maps. */ const look = lookOf(key), things = own3d.any(look); try { own3d.publish(look); } catch (e) { throw new Bad((e as Error).message, 409); }
  await runner.start({ exe, root: port && (pictures.count || things || own) && !WIN ? linked(dir) : dir, user: USER, plain: pictures.count > 0 || things || !!own, ...(/\.exe$/i.test(exe) && process.platform !== 'win32' ? { wine: { path: WINE, prefix: PREFIX, name: win } } : {}) }, name, dm, at ? placeIn(at) : null);
}
const PACK = 'zzy_mohedit_map.pk3';
/** The Mac version lists .pk3 files only in the game's folder. With new textures or models it gets a folder of links to the game's files and to them. */
function linked(dir: string): string {
  const to = join(DATA, 'play'); mkdirSync(join(to, 'main'), { recursive: true }); for (const d of [to, join(to, 'main')]) for (const f of readdirSync(d)) if (lstatSync(join(d, f)).isSymbolicLink()) unlinkSync(join(d, f));
  for (const [a, b] of [[dir, to], [join(dir, 'main'), join(to, 'main')]]) for (const f of readdirSync(a)) if (!existsSync(join(b, f)) && f !== 'main') symlinkSync(join(a, f), join(b, f)); for (const n of [PACK, 'zzz_mohedit_models.pk3', 'zzz_mohedit_textures.pk3']) { const f = join(USER, 'main', n); if (existsSync(f)) symlinkSync(f, join(to, 'main/zzzzzzzzzzzzzzzzz' + n)); } return to;
}
/** The game writes a list of slow files for its loading bar and crashes on its own empty list, which small maps produce. One entry prevents that. */
function ready(name: string) { const slow = 'ntextures/mohmenu/black.tga'; writeFileSync(join(USER, 'main/maps/editor', name + '.min'), `3\n1 ${slow.length + 1}\n${slow}\n1\n`); }

/** The brightness the game is set to: from the latest settings file that names one. */
function gamma(): number { const l = [join(homedir(), 'Library/Application Support/MOHAARecomp/main/configs'), join(USER, 'main/configs'), join(root, 'main/configs')].flatMap(d => listDir(d, /\.cfg$/i).map(f => ({ t: f.time, p: join(d, f.path) }))).sort((a, b) => b.t - a.t); for (const f of l) { const v = Number(/^\s*seta? r_gamma "?([\d.]+)/m.exec(readFileSync(f.p, 'latin1'))?.[1]); if (v >= 0.5 && v <= 3) return v; } return 1; }
/* ---- CLAUDE: tools at /mcp (mcp.ts, mcp-tools.ts) and the invisible browser for its pictures (shot.ts) ---- */
/** Compiles without a page: what would be written to it goes to `out`. */
const quietly = (out: (s: string) => void) => { const r = { writableEnded: false, setHeader() {}, on() {}, write(s: string) { for (const l of s.split('\n')) if (l.trim()) out(l); return true; }, end() { r.writableEnded = true; } }; return r as unknown as ServerResponse; };
const shots = new Shots(`http://localhost:${PORT}/shot`, () => findBrowser(settings().browser)), claude = mcp({
  rooms, assets, scripts, media, classes: look => assets.classes(look), may: { stopped: false, play: !!settings().claudePlay }, shoot: (room, v) => shots.take(room, v), compile: (name, text, o, out) => { const n = mapName(name), r = quietly(out); scripts.place(n, o.key); return o.compiler === 'ea' ? compile(r, n, text, o.quality, objsOf(o.key), lookOf(o.key)) : compileMohmap(r, n, text, o.quality, o.exact, objsOf(o.key), lookOf(o.key)); },
  check: async (key, name, out) => { while (checking) await checking.over.then(() => new Promise(ok => setTimeout(ok, 20))); await check(quietly(out), key, mapName(name)); },
  compiled1: async (key, step, quality, name) => { await hist.handle('POST compiled', async () => Buffer.from(JSON.stringify({ key, step, quality, name }))); },
  async pack(key, name, o) { const f = join(MAPS, mapName(name) + '.pk3'); if (existsSync(f)) throw new Bad(`${name}.pk3 exists already. Save the map under another name first.`, 409); const ask = (what: string, b: object) => hist.handle(what, async () => Buffer.from(JSON.stringify({ key, name, ...b }))), ready = await ask('POST ready', {}) as { needs: unknown }, b = await ask('POST export', { mode: o.history, dir: o.type, anyway: o.old }) as Buffer; writeFileSync(f, b, { flag: 'wx' }); return { file: name + '.pk3', size: b.length, needs: ready.needs }; },
  game: { start: (name, dm, at, key) => play(mapName(name), dm, at, key), go: (at, fly) => runner.go(placeIn(at), fly).catch(e => { throw new Bad(e.message); }), reload: async (name, key) => { if (!existsSync(join(USER, 'main/maps/editor', mapName(name) + '.bsp'))) throw new Bad('Compile the map first.'); scripts.place(name, key); ready(name); await runner.reload(name).catch(e => { throw new Bad(e.message); }); }, status: () => { const { state, name } = runner.status(); return { state, name }; } },
  files: () => ({ work: hist.list().map(f => 'w:' + f.path), backups: listDir(AUTO, /\.map$/i).map(f => f.path), maps: own().map(f => f.path.replace(/\.map$/i, '')), sources: listDir(SOURCES, /\.map$/i).map(f => f.path), compiled: [...listDir(join(root, 'main/maps'), /\.bsp$/i).map(f => ({ pak: '', path: 'maps/' + f.path })), ...[...game.paks].sort((a, b) => Number(b.stock) - Number(a.stock)).flatMap(p => [...p.files.values()].filter(e => /\.bsp$/i.test(e.name)).map(e => ({ pak: p.name, path: e.name })))] }),
  textures: {
    export(objs, name, o) { const l = pictures.used(objs, o), f = mapName(name) + '_textures.zip'; if (!l.length) throw new Bad('This map uses no textures yet.'); if (existsSync(join(MAPS, f))) throw new Bad(`${f} exists already. Move it away or rename it first.`, 409); const b = pictures.pack(l, o.pak); writeFileSync(join(MAPS, f), b, { flag: 'wx' }); return { file: join(MAPS, f), size: b.length, list: l }; },
    import(name) { const f = inDir(MAPS, name); if (!/\.zip$/i.test(f) || !existsSync(f)) throw new Bad('There is no such .zip in the map folder.', 404); if (statSync(f).size > 512 << 20) throw new Bad('The file is too large.'); const r = pictures.take(name, readFileSync(f)); return { done: r.done, left: [...r.left, ...r.later.map(x => `${x.name.replace(/\.png$/, '')}: save it as PNG`)] }; },
  },
  models: {
    export(model, pak, name) { const n = mapName(name || model.replace(/^.*\/|\.tik.*$/gi, '')), f = join(MAPS, n + '.glb'); if (existsSync(f)) throw new Bad(`${n}.glb exists already. Choose another "name".`, 409); const x = own3d.export(model, pak); if (!x) throw new Bad('The game has no such model.', 404); writeFileSync(f, x.data, { flag: 'wx' }); return { file: f, size: x.data.length, units: x.size, triangles: x.triangles, pictures: x.pictures }; },
    async take(name, as, how, keep, over, o) { const f = inDir(MAPS, name); if (!/\.glb$/i.test(f) || !existsSync(f)) throw new Bad('There is no such .glb in the map folder.', 404); if (statSync(f).size > 256 << 20) throw new Bad('The file is too large.'); try { const r = await own3d.take(as, readFileSync(f), how, keep, over, o); return r; } catch (e) { throw new Bad((e as Error).message); } },
    own: own3d
  },
  prefabs: { list: () => kept.list(), read: n => kept.read(n), save: (n, t) => kept.save(n, t) },
  source(p, backup) { const f = inDir(backup ? AUTO : SOURCES, p); if (!/\.map$/i.test(f) || !existsSync(f)) throw new Bad('There is no such map. list_maps shows them.', 404); return latin1(readFileSync(f)); },
  compiled(p, path) { const x = p ? game.paks.find(q => q.name === p) : null, e = x?.files.get(path.toLowerCase()), f = p ? '' : inDir(join(root, 'main/maps'), path.replace(/^maps\//i, '')); if (!/\.bsp$/i.test(path) || (p ? !e : !existsSync(f))) throw new Bad('There is no such compiled map. list_maps shows them.', 404); const pak = x && !x.stock ? p : ''; return { ...openBsp(e ? readEntry(e) : readFileSync(f), pak), pak }; },
}, { port: PORT, version: release?.version || 'dev', on: () => settings().claude === true, keep, browser: () => findBrowser(settings().browser).hint, stop: () => stopJob() });
/** Own models have changed: whoever keeps a list or a model has to look again. */
function other3d() { renew(); shots.close(); }
const modelsIn = (r: OpenMap) => [...r.doc.objs.values()].flatMap(o => o.t === 'ent' && modelOf(o) || []);
/** The other maps that use an object: open ones, saved ones and working files. */
function usedBy(names: string[], key: string): string[] {
  const out: string[] = [], file = new RegExp(`"(models/)?static/+(${names.join('|')})\\.tik"`, 'i'), seen = new Set([key]), test = (l: Iterable<string>) => { for (const m of l) if (file.test(`"${m.replace(/\?.*/, '')}"`)) return true; return false; };
  for (const i of rooms.list()) if (!seen.has(i.key)) { seen.add(i.key); if (test(modelsIn(rooms.at(i.key)))) out.push(i.key); }
  for (const f of own()) { const k = 'm:' + f.path.replace(/\.map$/i, ''); if (seen.has(k) || !/^m:[\w~-]+$/.test(k)) continue; seen.add(k); if (file.test(latin1(readFileSync(join(MAPS, f.path))))) out.push(k); }
  for (const f of hist.list()) { const k = 'w:' + f.path; if (seen.has(k) || !/^w:[\w~-]+$/.test(k)) continue; try { const p = Project.open(rooms.fileOf(k)); try { if (test(p.stateAt(p.meta.head).flatMap(o => o.t === 'ent' && modelOf(o) || []))) out.push(k); } finally { p.close(); } } catch { /* cannot be opened anyway */ } }
  return out;
}
/* ---- requests ---- */
async function api(q: IncomingMessage, r: ServerResponse, u: URL) {
  const g = (k: string) => u.searchParams.get(k) || '', post = q.method === 'POST' || q.method === 'PUT', k = u.pathname.slice(5), at = () => { const k = g('key'); return scope(g('pak') || (k ? rooms.at(k).pak : ''), k && rooms.now(k)); }; r.setHeader('cache-control', 'no-store');
  if (post && q.headers['x-editor'] !== '1') throw new Bad('Refused', 403);
  if (k.startsWith('hist/')) { const v = await hist.handle(`${post ? 'POST' : 'GET'} ${k.slice(5)}`, () => readBody(q, k === 'hist/import' ? 1 << 30 : undefined), g('name')); return Buffer.isBuffer(v) ? bytes(r, v) : json(r, v); }
  switch (`${post ? 'POST' : 'GET'} ${k}`) {
    case 'GET list': return json(r, { maps: own(), sources: listDir(SOURCES, /\.map$/i), autosave: listDir(AUTO, /\.map$/i), work: hist.list(), rooms: rooms.list(), compiled: [...listDir(join(root, 'main/maps'), /\.bsp$/i).map(f => ({ pak: '', path: 'maps/' + f.path, size: f.size })), ...game.paks.flatMap(p => [...p.files.values()].filter(e => /\.bsp$/i.test(e.name)).map(e => ({ pak: p.name, path: e.name, size: e.size, stock: p.stock })))] });
    case 'GET map': { const d = { maps: MAPS, sources: SOURCES, autosave: AUTO }[g('from')]; if (!d) throw new Bad('Unknown folder'); const f = inDir(d, g('path')); if (!/\.map$/i.test(f) || !existsSync(f)) throw new Bad('No such map', 404); return bytes(r, readFileSync(f)); }
    case 'GET bsp': { const p = g('pak'), e = p ? game.paks.find(x => x.name === p)?.files.get(g('path').toLowerCase()) : null; if (p) { if (!e || !/\.bsp$/i.test(e.name)) throw new Bad('No such map', 404); return json(r, openBsp(readEntry(e), e.pak.stock ? '' : p)); } const f = inDir(join(root, 'main/maps'), g('path').replace(/^maps\//i, '')); if (!/\.bsp$/i.test(f) || !existsSync(f)) throw new Bad('No such map', 404); return json(r, openBsp(readFileSync(f))); }
    case 'GET sky': { const p = g('pak'), t = assets.shader('textures/' + g('name'), p)?.sh.text, s = t && skyOf(t); if (!s) return json(r, null); const pic = (n: string) => { const f = assets.image(n, p); return f ? { path: f.name, pak: f.pak.name } : null; }; const sides = ['rt', 'lf', 'bk', 'ft', 'up', 'dn'].map(x => pic(`${s.box}_${x}`)); return json(r, sides.some(Boolean) || s.layers.length ? { sides, layers: s.layers.flatMap(l => { const f = pic(l.img); return f ? [{ ...f, add: l.add, scale: l.scale }] : []; }) } : null); }
    case 'GET fog': { const own = g('key') ? scripts.read(g('key'), 'main').text : null, f = own && scriptFog(own, ''); if (f) return json(r, f); const n = g('name').replace(/[^\w-]/g, ''), p = g('pak'), l = g('path') ? [g('path').replace(/\.bsp$/i, '.scr')] : ['', 'dm/', 'obj/'].map(d => `maps/${d}${n}.scr`); for (const f of l) { const b = game.read(f, p), x = b && scriptFog(b.toString('latin1'), f); if (x) return json(r, x); } return json(r, null); }
    case 'GET script': { const p = part(g('part')); return json(r, { ...scripts.read(g('key'), p), ...(g('brief') ? { text: null, has: scripts.read(g('key'), p).text !== null } : {}), stock: g('stock') ? scripts.stock(g('key'), p) : null }); }
    case 'POST script': { const b = JSON.parse((await readBody(q)).toString('utf8')) as { key: string; part: string; text: string | null; seen: string }; return json(r, scripts.write(String(b.key), part(b.part), b.text === null ? null : String(b.text), String(b.seen))); }
    case 'GET sounds': return json(r, media.sounds(g('pak')));
    case 'GET sound': { const s = media.play(g('name'), g('pak')); if (!s) throw new Bad('This sound is not in the game.', 404); r.setHeader('content-type', s.type); return void r.end(s.data); }
    case 'GET anims': return json(r, media.anims(g('model'), g('pak')));
    case 'GET gamma': return json(r, { gamma: gamma() });
    /* The lit version of a map: our last compile of it, or the finished map it came from. */
    case 'GET lit': { r.setHeader('x-gamma', String(gamma())); const n = mapName(g('name')), own = join(USER, 'main/maps/editor', n + '.bsp'), p = g('pak'), e = p ? game.paks.find(x => x.name === p)?.files.get(g('path').toLowerCase()) : [...game.paks].reverse().filter(x => x.stock).map(x => [...x.files.values()].find(f => f.name.toLowerCase().endsWith('/' + n.toLowerCase() + '.bsp'))).find(Boolean); if (existsSync(own)) { r.setHeader('x-made', String(Math.round(statSync(own).mtimeMs))); return bytes(r, readFileSync(own)); } if (!e || !/\.bsp$/i.test(e.name)) throw new Bad('There is no light for this map yet. Compile it with quick light first.', 404); r.setHeader('x-made', '0'); return bytes(r, readEntry(e)); }
    case 'POST bsp': return json(r, openBsp(await readBody(q)));
    /* Only backups. Maps themselves are written by rooms.save(). */
    case 'POST backup': { const n = mapName(g('name')), b = await readBody(q); parseMap(latin1(b)); const f = join(AUTO, n + '.map'); if (g('first') && existsSync(f) && !readFileSync(f).equals(b)) keepOld(n, f); put(f, b); return json(r, { ok: true }); }
    case 'POST tex': { const { names, pak, full, key } = JSON.parse((await readBody(q)).toString()) as { names: string[]; pak: string; full?: boolean; key?: string }, look = scope(pak || '', String(key || '')); return json(r, Object.fromEntries(names.slice(0, 20000).map(n => [n, pictures.shown(assets.tex(String(n), look, full))]))); }
    case 'GET image': { const p = g('path'), own = /^mohedit_/.test(g('pak')); if (g('pak').startsWith(NEW)) { const b = pictures.read(p); if (!b) throw new Bad('No such image', 404); return bytes(r, b); } const e = /\.(tga|jpe?g)$/i.test(p) ? (g('pak') ? game.pak(g('pak'))?.files.get(p.toLowerCase()) : game.find(p)) : undefined; if (!e) throw new Bad('No such image', 404); if (!own) r.setHeader('cache-control', 'max-age=3600'); return bytes(r, readEntry(e)); }
    case 'GET prefabs': return json(r, kept.list());
    case 'GET prefab': return bytes(r, toLatin1(kept.read(g('name'))));
    case 'GET prefabpic': r.setHeader('content-type', 'image/png'); return void r.end(kept.picture(g('name')));
    case 'POST prefab': kept.save(g('name'), latin1(await readBody(q)), g('over') === '1'); return json(r, { ok: true });
    case 'POST prefabpic': kept.keepPicture(g('name'), await readBody(q)); return json(r, { ok: true });
    case 'POST prefabgone': kept.remove(g('name')); return json(r, { ok: true });
    case 'GET textures': return json(r, assets.names());
    case 'GET models': return json(r, { models: own3d.reports });
    /* Objects of the user's own, see src/core/objects.ts. `key` says for which map. */
    case 'GET objects': { const stock = (n: string) => game.paks.some(p => p.stock && p.files.has(n)), p = g('pak') || rooms.at(g('key')).pak; return json(r, { objects: own3d.owns(at()), map: p ? [...game.pak(p)?.files.values() || []].filter(e => /^models\/.*\.tik$/i.test(e.name) && !stock(e.name.toLowerCase())).map(e => e.name.slice(7)) : [] }); }
    case 'POST objects/save': return json(r, own3d.save(g('name'), latin1(await readBody(q)), at(), { only: g('only') !== '0', stop: stopOf(g('stop')) || 'none', over: g('over') === '1' }));
    case 'POST objects/set': { const b = JSON.parse((await readBody(q)).toString('utf8')) as Parameters<Models['set']>[2]; return json(r, own3d.set(g('name'), at(), { ...b, stop: stopOf(b.stop || '') })); }
    case 'POST objects/copy': return json(r, own3d.copy(g('model'), g('name'), at()));
    case 'GET objects/blocks': { const t = own3d.blocks(g('name'), at()); if (t === null) throw new Bad('No blocks are kept with this object.', 404); return bytes(r, toLatin1(t)); }
    case 'POST objects/remove': { const undo = own3d.remove(g('name'), at()); return json(r, { objects: own3d.owns(at()), undo }); }
    case 'POST objects/restore': { const x = own3d.restore(g('id')); return json(r, { objects: own3d.owns(at()), ...x }); }
    /* Things pasted from another map: their objects come along. */ case 'POST objects/bring': { const m = rooms.at(g('key')); own3d.heal(u.searchParams.getAll('model'), m.look, m.name, true); return json(r, { objects: own3d.owns(m.look) }); }
    case 'GET objects/facts': case 'POST objects/facts': { const l = post ? JSON.parse((await readBody(q)).toString('utf8')) as string[] : u.searchParams.getAll('model'); return json(r, { facts: Object.fromEntries(l.slice(0, 2000).map(n => { const m = assets.model(String(n), at()); return [n, m && { size: [0, 1, 2].map(i => Math.round((m.max[i] - m.min[i]) * m.scale * 10) / 10), triangles: m.surfaces.reduce((k, s) => k + s.idx.length / 3, 0), surfaces: m.surfaces.length, materials: [...new Set(m.surfaces.map(s => s.shader))] }]; })) }); }
    case 'POST models/import': { const b = await readBody(q, 256 << 20), name = g('name'); try { const x = await own3d.take(name, b, howOf(k => g(k)), g('keep') === '1', g('over') === '1', { prefer: at(), ...(g('only') ? { only: g('only') === '1' } : {}), stop: stopOf(g('stop')) }); return json(r, x); } catch (e) { throw new Bad((e as Error).message); } }
    case 'GET models/source': { const b = own3d.source(g('name'), at()); if (!b) throw new Bad('There is no such model.', 404); return bytes(r, b); }
    case 'GET models/export': { const x = own3d.export(g('model'), at()); if (!x) throw new Bad('The game has no such model.', 404); return bytes(r, x.data); }
    case 'GET models/pk3': if (!own3d.any(at())) throw new Bad('There are no objects of your own yet.', 404); return bytes(r, own3d.pk3(at()));
    case 'POST models/remove': try { own3d.remove(g('name'), at()); } catch (e) { throw new Bad((e as Error).message); } return json(r, { models: own3d.reports });
    case 'GET pictures': return json(r, { count: pictures.count });
    case 'POST pictures/export': { const l = pictures.used(parseMap((await readBody(q)).toString('latin1')).objs, { models: g('models') === '1', pak: g('pak') }); if (!l.length) throw new Bad('This map uses no textures yet.'); return bytes(r, pictures.pack(l, g('pak'))); }
    case 'POST pictures/import': { const b = await readBody(q, 2 ** 30); try { return json(r, { ...pictures.take(g('name'), b, true), count: pictures.count }); } catch (e) { throw new Bad((e as Error).message); } }
    case 'POST pictures/ready': try { pictures.publish(); } catch (e) { throw new Bad((e as Error).message); } return json(r, { ok: true });
    case 'GET pictures/pk3': if (!pictures.count) throw new Bad('There are no new textures yet.', 404); return bytes(r, pictures.pk3());
    case 'POST pictures/forget': try { pictures.forget(); } catch (e) { throw new Bad((e as Error).message); } return json(r, { count: pictures.count });
    case 'GET model': return json(r, assets.model(g('name'), at()));
    case 'GET classes': return json(r, assets.classes(at()));
    case 'POST compile': { const n = mapName(g('name')); if (g('key')) scripts.place(n, g('key')); const text = latin1(await readBody(q)), objs = objsOf(g('key')), look = lookOf(g('key')); return g('tool') === 'ea' ? compile(r, n, text, g('quality'), objs, look) : compileMohmap(r, n, text, g('quality'), g('legacy') === '1', objs, look); }
    case 'GET claude': return json(r, claude.panel()); /* CLAUDE */
    case 'POST claude': claude.set(JSON.parse((await readBody(q)).toString())); return json(r, claude.panel());
    case 'GET tools': return json(r, { mohmap: findMohmap(here).hint, slow: findMohmap(here).slow, ea: noEA(), wine: !WIN });
    case 'GET version': return json(r, { app: 'mohedit', ready: true, version: release?.version || 'dev', shown: release?.version || `${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version} (from source)`, update: await latest(), page: release?.repo ? `https://github.com/${release.repo}/releases/latest` : '' });
    case 'GET folder': return json(r, { folder: root, next: settings().game || '', fixed: !!process.env.MOH_DIR });
    case 'POST folder': { if (process.env.MOH_DIR) throw new Bad('MOH_DIR decides which folder is used.'); const d = gameRoot((await readBody(q)).toString('utf8', 0, 4096)), no = gameTrouble(d); if (no) throw new Bad(no); keep({ game: d }); return json(r, { folder: d, now: d === resolve(root) }); }
    case 'POST check': return check(r, g('key'), mapName(g('name')));
    case 'POST stop': stopJob(); return json(r, { ok: true });
    case 'POST play': await play(mapName(g('name')), g('dm') === '1', (await readBody(q)).toString('latin1', 0, 400), g('key')); return json(r, { ok: true });
    case 'GET game/status': return json(r, runner.status());
    case 'POST game/go': await runner.go(placeIn((await readBody(q)).toString('latin1', 0, 400)), g('fly') === '1').catch(e => { throw new Bad(e.message); }); return json(r, { ok: true });
    case 'POST game/reload': { const n = mapName(g('name')); if (!existsSync(join(USER, 'main/maps/editor', n + '.bsp'))) throw new Bad('Compile the map first.'); if (g('key')) scripts.place(n, g('key')); ready(n); await runner.reload(n).catch(e => { throw new Bad(e.message); }); return json(r, { ok: true }); }
    default: throw new Bad('Not found', 404);
  }
}
/** A release brings the finished pages in dist/. A checkout builds them as they are asked for. */
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
function serve(q: IncomingMessage, r: ServerResponse) {
  let p: string; try { p = decodeURIComponent(new URL(q.url || '/', 'http://x').pathname); } catch { r.statusCode = 400; return r.end(); } const dist = join(here, 'dist'), f = resolve(dist, '.' + (p === '/' ? '/index.html' : p));
  if (!f.startsWith(dist + sep) || !existsSync(f) || !statSync(f).isFile()) { r.statusCode = 404; return r.end('Not found'); } r.setHeader('content-type', TYPES[extname(f)] || 'application/octet-stream'); r.setHeader('cache-control', p.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache'); r.end(readFileSync(f));
}
const pages = release ? serve : (await (await import('vite')).createServer({ root: here, server: { middlewareMode: true, hmr: process.env.DEV ? { port: PORT + 1, host: '127.0.0.1' } : false, ws: process.env.DEV ? undefined : false, watch: process.env.DEV ? undefined : null, fs: { allow: [here] } }, appType: 'spa' })).middlewares;
const web = http((q, r) => {
  if (!mine(q)) { r.statusCode = 403; return r.end('Refused'); }
  const u = new URL(q.url || '/', 'http://localhost'); if (u.pathname === '/mcp') return claude.handle(q, r); /* CLAUDE */ if (u.pathname === '/shot') q.url = '/shot.html' + u.search; if (!u.pathname.startsWith('/api/')) return pages(q, r);
  api(q, r, u).catch(e => { if (r.headersSent) return r.end(); if (!(e instanceof Bad) && (typeof e.code === 'number' || (u.pathname.startsWith('/api/objects') && e.constructor === Error) || e instanceof Refused)) e = new Bad(e.message, e.code); r.statusCode = e instanceof Bad ? e.code : 500; if (!(e instanceof Bad)) console.error(e); r.setHeader('content-type', 'text/plain; charset=utf-8'); r.end((e as Error).message); });
});
/* Tabs, live. The same rule as for everything else: only this computer, and only pages of our own. */
web.on('upgrade', (q, s, head) => { const no = (t: string) => { s.on('error', () => {}); s.end(`HTTP/1.1 ${t}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); }; if (!mine(q)) return no('403 Forbidden'); if (q.url?.replace(/\?.*/, '') !== '/live') return no('404 Not Found'); const w = accept(q, s, head); if (w) attach(rooms, w); });
web.listen(PORT, '127.0.0.1', () => console.log(`Editor: http://localhost:${PORT}`));
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => { stopJob(); rooms.stop(); process.exit(0); });
