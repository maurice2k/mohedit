# How the editor works

A map editor for Medal of Honor: Allied Assault that runs in the browser. It opens and saves
MOHRadiant `.map` files, reads compiled `.bsp` files, and compiles with mohmap or EA's own tools.

## The running game

`server/remote.ts` starts the game and controls it over the remote console (rcon) every version of the engine has.
No DLL or patch is needed. **Play from here** starts at the camera, and while the game runs the bar at the lower
left offers **Player to my view**, **My view to player** and **Reload map**. A blue box shows the player.

- The game gets `net_ip 127.0.0.1`, a free port and a new random password for each start, so nobody else can reach it.
- The engine takes at most two commands a second and answers only while it runs a map itself.
- The original `MOHAA.exe` is started with `fs_basepath` set to our folder and `fs_cdpath` to the game's. Maps,
  settings and saves of test runs stay out of the game's folder. All other settings go into our `autoexec.cfg`,
  because `MOHAA.exe` cuts its command line off after 511 characters. Set `MOHAA` to the program and `MOHAA_DIR` to its folder.

## Start from a checkout

    npm ci
    make -C mohmap     # the map compiler; "make win" builds mohmap.exe
    npm start          # http://localhost:5180

Needs Node 24 or newer. A checkout looks for the game (the folder with `main/`) one folder up and asks for it otherwise.
`MOH_DIR`, `MOHTOOLS`, `WINE`, `MOHAA`, `MOHMAP`, `MOHEDIT_DATA` and `PORT` override what it finds.

## Where things go

`server/setup.ts` decides. A checkout uses `maps/` and `work/` in its own folder. An installed release has `app.json` and uses:

| | Windows | Mac |
| --- | --- | --- |
| Your maps (`.map`) and their history (`.mohedit`) | `Documents\MOH Editor` | `~/Documents/MOH Editor` |
| Settings, backups, compiled maps | `%LOCALAPPDATA%\mohedit-data` | `~/Library/Application Support/mohedit` |
| The program | `%LOCALAPPDATA%\Programs\mohedit` | `~/Library/Application Support/mohedit-app` |

Inside the settings folder: `autosave/` (unsaved work), `projects/` (histories of unsaved maps), `game/` (what the compilers see),
`user/` (the game's own folder for test runs; compiled maps go there, never into `main/`), `settings.json`.

## Releases

`node scripts/pack.ts --repo owner/name` on a Mac packs Windows and Mac versions into `release/`; it needs clang and mingw-w64, not Wine.
A release holds the finished pages, the server as TypeScript (Node runs it as it is), Node itself and mohmap with its source,
native and as WebAssembly. `pack.ts` builds the WebAssembly files if they are missing or older than the source, and stops if that fails.
Pushing a tag such as `v0.2.0` does the same on GitHub and publishes the result. `server/install.ts` installs versions side by side,
so `mohedit update` replaces nothing that is running and `mohedit rollback` can go back.

## How it is built

- `src/core`: no dependencies, no browser. `map.ts` reads and writes `.map` files and keeps the exact
  text of everything that was not edited. `geom.ts` is brush, patch and terrain geometry. `building.ts`
  turns buildings into brushes. `walls.ts` cuts doors and windows into ordinary walls and trims them. `bsp.ts` turns a `.bsp` back into a map. `shader.ts`, `model.ts`: game files.
- `src/ui`: Three.js view, tools and Svelte panels. The map lives in `core/doc.ts`, as a copy of the one the server holds; the view only shows it.
- `server`: reads the paks, saves maps, runs the compiler and the game. Listens on this computer only.

Buildings are saved as ordinary brushes behind a `// @building` comment. MOHRadiant and the compiler see
only the brushes. If another program changes them, they stay plain brushes when the map is opened again.

## Tools worth knowing

- **The bar** (`src/ui/App.svelte`): files, Find, History, Claude, Script and Settings are in the menu at the left; light, height and what is shown in **Display** (`View.svelte`).
  **Compile and play** uses what was last set in the compile window (arrow, "Quality, log, export…") and starts the game only if the compile worked; otherwise that window opens with the log.
  Cmd+Enter compiles and plays, Cmd+B only compiles, Shift+Cmd+Enter plays the last compile, Cmd+, opens the settings. New has no shortcut, since browsers keep Cmd+N to themselves.
- **Outlines** (Building, and Block with the shape Outline): from the third corner on, the first one catches the mouse within 18 pixels and turns green. Corners stay in line with the last and the first one,
  so walls get right angles; Alt keeps to the grid only. An outline that does not work keeps its corners (`src/core/outline.ts`).
- **Inner wall** ends snap to other walls. **Trim** cuts off what sticks out, on inner walls and on brushes.
- **Door** and **Window** work on any upright wall up to 128 units thick, in 3D. Every brush lying flat in the
  wall is cut: plaster, brick, skirting, clip. Patches are not cut.
- **Objects**: click places, drag moves. Things follow the surface under the cursor, and green shows where they
  touch. Alt ignores the grid and sticks them to walls. Shift+drag lifts them.
- **Select**: Shift+drag a frame selects what lies completely inside it and is in sight. Alt adds hidden things.

- **Find** (Cmd+F, `core/find.ts`, `ui/find.ts`, `ui/Find.svelte`) goes by class, key, value, group, texture or number. `entity 3 brush 12` counts
  as MOHRadiant does: in the order of the file, a building as all its brushes, the doors of buildings at the end.
- **Replace textures** (`core/retexture.ts`) also changes what a building or a wall with openings remembers, or the old picture would come back with the next change.
- **Hide** (H, Shift+H, the menu **Display**) is a matter of one tab: not in the map, its history, or what others see. `World.hide` decides what is drawn, clicked,
  framed and caught on. `Build` still sees everything, so a door does not depend on what is hidden. In Live light hidden walls keep their shadows and
  hidden lamps their light: the light stays as the game will show it, and nothing has to be calculated again. Compiled light comes from the `.bsp` and shows everything.
- **Copy and paste** (`core/clip.ts`) put plain `.map` text on the system's clipboard. What comes in is untrusted: `readClip` checks every number, name and
  building description and builds the objects anew. Names of targets that are taken get the next free number, and links inside the copy follow; Duplicate does the same.
- **Prefabs** are `prefabs/name.map` next to the maps, with a picture beside them that a tab draws (`server/prefabs.ts`). Names have only letters, digits, spaces, `-` and `_`.
- **Vehicles** whose `.tik` says `drivablevehicle` or `vehicletank` stand on their wheels in the game, whatever `angles` say. The panel says so when one is tilted and
  swaps it for its `static_` twin, which keeps the angle and never drives (`src/core/vehicles.ts`).
- **Links**: `target` and `targetname`, with arrows for the selection, or for all with **Links** in the menu Display.

- **Dragging inside the box** of the selection moves the selection, also where the mouse is on something behind it. Things in front of the box or wholly inside it come first, and a plain click still
  picks what is under the mouse (`boxed()` in `editor.ts`).
- **Moving** brushes, patches and buildings snaps to nearby surfaces even between grid steps, on each axis by itself.
  Blue shows the match. Alt keeps to the grid.
- **Push face** catches on nearby surfaces, shown in blue. Alt lets it pass.
- **Live light** calculates lamps, sun, sky and shadows while you build, by the rules of EA's MOHlight 1.48. `src/core/light.ts` holds lamps, sun, sky and rays,
  `sheets.ts` the light points, `cast.ts` what throws a shadow. Against EA's own `-fast` files (mohdm1, 2, 6, obj_team1, m4l0)
  95 to 97% of the points on faces are within one step of 127 without light from the sky, 85 to 97% with it. What is missing is mostly
  what an edited map does not have: EA leaves out sky and shadows that its visibility data does not show, and cuts faces at walls first.
  **Bounced light** follows at once (`src/core/net.ts`): patches of 48 to 96 units, 8 bounces, every pair that sees each other. EA's tool
  shares light out wrongly, which leaves some faces dark or far too bright; here a patch never gives more than it has.
  Against mohmap, which does the same, 62 to 79% of the points on faces are within one step, on average 1.8 to 3.8 off.
  MOHlight itself only adds bounced light with the "final" quality. Not included: glowing textures and coronas.
  "Bounces" in the menu Display switches it off, to compare with maps compiled without it, such as EA's own mohdm6 in pak6.
  Maps made with q3map2 keep their own rules, the older ones in `bounce.ts` among them.
  All of it runs on the graphics card through WebGPU (`src/ui/gpu.worker.ts`, `light.wgsl.ts`): about 0.7 s for mohdm6
  with bounces, 1.1 s for mohdm2. Without WebGPU, `light.worker.ts` does the same on the processor in 4 to 12 s. The rules
  exist twice, in `src/core` and in the shaders: change both. Over 99.9% of the points agree within one step.
  Light points are 16 units apart, or closer where a face has `surfaceDensity` ("Shadow edges" in the panel). Opening a
  `.bsp` works that value out again from the size of its light maps.
- **Compiled light** shows what is really baked into the last compile, or into the finished map if there is none.
- **Doors and windows** in any wall. The wall remembers its uncut brushes (`src/core/cutwall.ts`), so an opening can be
  dragged, resized or removed, and the wall closes exactly as it was. Paint put on the pieces stays. Saved in the `.map`
  as `// @wall {...}` in front of the pieces. "Make ordinary brushes" drops the memory.
- **Doors that open** are `func_rotatingdoor` entities with a `common/origin` brush at the hinge, as in EA's maps. They
  open away from the player. Doors of a smart building are marked `// @leaf` and come back out of the building.
- **Corners** (V) drags corners and edges of brushes (`src/core/corners.ts`). Sides that are no longer flat split in two; what would
  make a dent is refused. Selected brushes that share a corner move it together. It catches on the grid and on corners of other brushes.
- **Turn** (T) shows three rings around the selection; dragging the thing itself moves it, as with Select. The rings catch every 5 degrees, Alt turns freely, and the panel takes exact
  angles (`src/core/spin.ts`). Buildings turn only about the vertical, and only by 90 degrees if they have stairs.
- **Groups** (Cmd+G, Shift+Cmd+G): the first click takes the group, the next one a part. Dragging moves the group,
  Alt+drag only the part. Saved in the `.map` as `// @group {"id":1,"name":"Stairs"}` in front of each part,
  which compilers and other editors skip.
- **Texture on** Face, Object or Group says what painting, fitting, lining up and Reset reach. Shift+click adds faces.
  Sides with caulk are painted where they can be seen; only covered ones stay caulk.
- **Block** draws boxes, free outlines, ramps, cylinders, cones, pyramids and arches (`src/core/shapes.ts`). What needs
  several brushes comes as a group.
- **Curves** (C) draws round shapes from curved patches and drags their points (`src/core/curves.ts`, `src/ui/curves.ts`). A circle has 2 pieces for each quarter,
  which is round to 0.3%; a net has at most 15 points each way, as in MOHRadiant, so a full ring is two halves in a group. Adding rows divides a piece exactly.
  Thickening moves each point square to all sides that meet there, and points in the same place move together, so no cracks open. Bending can be changed until something else happens to the curve.
  What is thick already is recognised by its points alone (`src/core/thick.ts`: a front is thickened anew and must give the back and edges that are there), so Thicken changes its thickness instead of adding a second back.
  Lines that only divide a piece are taken out first (`plain`). What is not evenly thick, such as after scaling in one direction, says so and becomes even with the next change.
  A round opening with filled corners (`src/core/arches.ts`) has no even thickness, since its corners reach the top of the arch. It becomes a solid piece of wall: opening, front and back up to a straight outline, outside and feet.
  The number is how thick it is at the top. Versions before this one made a shell with gaps out of it; the same steps repeated must give the same parts, and then **Rebuild** makes it anew.
  Curves never close a map. Most of EA's are solid; the ones only bullets hit say `-surfaceparm solid +surfaceparm weaponclip`, which is what the box "Stops players" writes.
- **Doubled parts** (`src/core/doubles.ts`, `src/ui/Doubles.svelte`): curves and brushes in the same place that face the same side flicker. The panel says so when nothing is selected, 0.3 s after the last change, and `check_map` does too.
  Parts of different entities do not count, since scripts show one and hide the other. The second set of a curve that was thickened twice goes as a whole: it is found by repeating what the tool did.
- **Check map** (`src/core/hints.ts` the words and fixes, `src/core/check.ts` the finding, `src/core/views.ts` what is visible from where, `server/check.ts` and its thread, `src/ui/check.svelte.ts` and `Check.svelte`): `POST check` streams `@hints` as they are found.
  Leaks and views come from a compile without light and with quick visibility under the name `zz_check`; it stays in the build folder and is deleted. A real compile stops the check. Heavy places are measured only where something stands, since hills made of curves are not solid. EA's multiplayer maps reach about 90,000 triangles by this count, so 100,000 is the limit.
  Ignored places are kept in the browser, by object number. `check_map` gives Claude the mistakes, the objects with too many parts and the curves, but not the views.
- **Mirror** (M: left and right as you see them; buttons for all axes), **Size and scale**, **Hollow** and **Merge** are in the panel (`src/core/shape.ts`, buttons in
  `src/ui/Shape.svelte`). Mirrored faces keep whole numbers and get exactly mirrored pictures. Buildings mirror and scale by their data, and walls, doors and stairs keep their
  size when they scale. Hollow cuts the walls along the same three points on both sides of each joint. Merge fills the shape between all outer sides and refuses if something is missing in it.
- **Sounds and poses** are chosen from lists (`src/core/media.ts`, `server/media.ts`): names from `ubersound/*.scr`, files from the paks and from `main/sound`, animations from the model's `.tik`.
- **Script** edits the map's `.scr` and `_precache.scr` (`src/core/script.ts`, `server/scripts.ts`, `src/ui/Script.svelte`). They lie next to the `.map`, for unsaved maps next to the history in
  `projects/`. Whoever writes names the text seen last; if there is a newer one, nothing is written. The last 20 versions of each are in `autosave/scripts/`. Compile and Play copy them
  next to the compiled map in `user/`, Export .pk3 takes them along. Without a script of its own a recompiled EA map runs none; the window shows the game's and offers a copy.
- **Terrain** (G) makes ground in patches of 512 units and shapes it with brushes, by points, or from a grey picture (`src/core/terrain.ts`: format, `Land`, `Stroke`;
  `terrain-tools.ts`: what goes into the map; `src/ui/terrain.ts`: mouse and drawing). `Land` joins all fields: points on the edges of two fields in the same place and
  at the same height are one node, so no cracks open. Heights are even and a patch rises 510 at most, as a `.bsp` stores them; what goes further is held back.
  While the button is down only the drawn meshes bend; the map changes once at the end, and meshes and Live light are made anew after 0.7 s of rest.
  Terrain turns by 90 degrees and stays on its grid of 64. Patches switched off in the map (first flag 1) are not shown, as in the game.
- **Objects**, the strip and the page (`src/ui/Objects.svelte`): `src/core/catalog.ts` lists everything that can be placed once, by its model or, without one,
  by its class, with the entities that are it. Kinds and names come from the class names (`src/core/chapters.ts`). Pictures are drawn only for what
  is on the screen, with textures of their own that are let go again (`src/ui/thumbs.ts`); sizes and triangles are asked for in portions.

## mohmap

Maps are compiled with **mohmap**, a program of its own in `mohmap/` (GPL). It works like EA's tools, step by step
and with the same qualities, but runs without Wine and reads the stock paks where they are (`-stockdir`). Build it once with `make` in the `mohmap` folder. The editor looks for
`mohmap/mohmap` (`mohmap.exe` on Windows); set `MOHMAP` if it is somewhere else. `server/mohmap.ts` only starts it as a
separate program and reads its files and printed lines; none of its code is in the editor, and it must stay that way. It
works in `game/` like EA's tools, but gets the real pictures and model shapes from other paks, because its light uses
them. JPEGs it cannot read are replaced by grey pictures of the same size. EA's original tools stay in the compile dialog for comparisons;
it remembers if you chose them. With mohmap it offers one more quality, sky light with 8 bounces (`-fast -bounce 8`), and starts with it.
"Exactly like EA" adds `--use-legacy-ea-logic` to every step.

The same program also exists as WebAssembly: `mohmap/wasm/mohmap.mjs` and `mohmap.wasm`, built with `make -C mohmap wasm`. The editor starts it with its
own Node, as a separate process with the same arguments, when the native mohmap is missing or will not start: blocked by the system or a virus scanner, made for
another processor, a DLL missing. "Will not start" means that the system refuses it, or that it ends without a word and says nothing without arguments either.
Then the log says so once, and WebAssembly is used until the server starts again. Any other failure is a failure of the compile and nothing is tried twice.
`MOHMAP` decides alone, without a second choice; set it to the `mohmap.mjs` to try the WebAssembly version. The first line of each log says which one runs,
and the compile dialog has a line about it.

Both compilers write to `user/main/maps/editor`. `src/build/props.ts` holds the surface and contents numbers that Live light, terrain and Claude's tools need.

Garden walls (`core/masonry.ts`, `ui/mason.ts`, `ui/Mason.svelte`, `server/mcp-mason.ts`) are objects of type `stones`: a line with settings, from
which the stones are laid, always the same ones for the same numbers. `// @stones` in front of their brushes keeps the plan in the `.map`. The type
of wall gives the shapes; the textures of `stone`, `cap` and `joint` show plain rock, and only `side` a whole painted wall. At a corner the rows
take turns, so that they interlock; flat bends and plain pieces are mitred.

A `.pk3` opened from a file (`server/packs.ts`) is kept whole in `packs/` of the data folder and joins the list of the game's files. The game
gets it as `zzy_mohedit_map.pk3`, only while a map from it is played.

Own objects (`server/models.ts`, more in [LIVE.md](LIVE.md#objects)) made from a .glb go the same way: `src/core/glb.ts` reads the file, `src/core/remodel.ts` turns axes and size,
puts plain colours on one chart and simplifies with meshoptimizer, `src/core/skd.ts` writes `.skd`, `.skc` and `.tik`. They are kept in `models/`
of the data folder and packed into `user/main/zzz_mohedit_models.pk3`. No surface of the game has more than 990 points and no model more than 24 surfaces,
so ours stop there: with 27 surfaces the game overwrites its own memory and crashes. The importer simplifies until a model fits.
The files say "full detail at every distance"; EA's models drop points from afar. Light on them is baked per point, so shaders use `rgbGen static`.

New textures (`server/textures.ts`, `server/png.ts`, Menu > Textures) are kept in `textures/` of the data folder and packed into
`user/main/zzz_mohedit_textures.pk3`, which only a game started from the editor reads. The 3D view shows them; sizes on walls and both
compilers still use the originals. The game looks for a .jpg before a .tga, so new pictures are .jpg, or .tga with see-through
parts. A picture in a folder of `textures/` that no pak has is an entirely new texture: those form a pak of their own (`OWN`) in `Game.paks`, so the
editor, both compilers and the map export find them by name. "Back to the originals" keeps them. The Mac version does not list .pk3 files in our folder, so it starts from `play/`, a folder of links. The game's .dds files are switched off then.
Tests of what comes back out of a `.bsp` compile small maps with mohmap (`test/compile.ts`) and are skipped if it is not built.

## Where a map leaks

A compiler's line leads from the void to some thing, with the hole somewhere on the way. After a leak `server/hole.ts` looks for the spot in a thread of its own
(`src/build/hole.ts`, with the rooms of `tree.ts`) and sends `@hole` after `@leak`: a sentence, the spot, and the blocks around it. The hole is the smallest set of openings
that cuts the things in the map off from the void. Closing it closes the map, but behind a double wall the narrowest place need not be the last thing somebody changed.
Detail walls the line goes through are tried as structural first. Things that stand outside are told from holes by how few they are.
Gaps up to 64 units are found nearly always; where a whole sky or ground of thousands of units is missing, the text says so and the spot is only rough.

## History

Every step goes into a SQLite file (`server/project.ts`): the state the map began with, each step with the objects before
and after, a full snapshot every 100 steps, named versions, compiles, and all doors and windows with their uncut walls.
Steps form a tree, so undoing and then doing something else keeps both branches. Object numbers in the file are the ones the
editor uses, not the order in the `.map`. The `.map` always wins: if another program changed it, the difference becomes a
step. Open maps live in the server, and any number of windows and Claude can change the same one: see [LIVE.md](LIVE.md).

**Export .pk3** packs the compiled map, a small `.min` file and, if wanted, the history. The game ignores the history file.
Files from others are untrusted: `adopt()` reads their database in memory, checks its tables and builds every object anew
(`clean` in `src/core/history.ts`) into a file of our own.

## Claude and other people in a map

See [LIVE.md](LIVE.md). `node test/farmhouse.ts 5180 pictures/` builds a farmhouse through the MCP server, as Claude would, compiles it and puts pictures into a folder.

## Tests

    npm test           # what needs the game or EA's .map sources is skipped without them
    npm run check      # types

They check EA's 11 sources (saved byte for byte), every `.bsp` in the paks, texture alignment, terrain
holes and model bounds.

## Known limits

- Terrain cannot be tipped, and turns only by 90 degrees: the format has no other way. Its detail marks (`maxdetail` and so on) are kept but cannot be changed.
- A `.bsp` does not store groups, hint brushes or manual vis blocks, so those cannot come back.
- Sloped roofs only on buildings without inward corners.
- The game crashes on maps so small that nothing loads slowly (its own bug: an empty `.min` file).
  The editor writes a valid one before each test run. A map you publish may need one too.

## Actors, sky and fog

- **Actors** stand in the pose their `testanim` names, wear the parts their `.tik` picks for their `gun`, and hold that weapon (`global/weapon.scr` lists the names). The helper bones of elbows, hips and ankles were worked out from the seams of EA's meshes: see `follow` in `src/core/model.ts`.
- **Sky:** the six pictures and clouds of the sky shader most faces use, in both light views. The clouds stand still.
- **Fog:** `farplane` and `farplane_color` of the map, or else the first values its script sets. A surface is hidden by depth / `farplane`; the sky never is. Checked against pictures from the game.

## Placing things

- Lamps, switches, clocks and the like turn their back to whatever surface is under the cursor (`src/core/facing.ts`). In EA's maps the back is nearly always the model's -x side. Everything else drops to the floor in front of a wall unless Option is held.
- **Wheel** with a selection: Shift sideways, Option up and down, Cmd (or Ctrl) nearer and farther; one click is one grid step, at most 8 for things. **R** turns, **Shift+R** tips.
- **Backups:** opening a map starts a new automatic backup and keeps the ones before it, ten for each name.
- **Push face** only ever moves the selected brushes: the face under the cursor, or the side nearest to it, even where something covers it. A click without dragging selects something else.
- **Keys and mouse:** texts name Mac keys and go through `kb()`, which turns them into Alt and Ctrl elsewhere (`src/core/keynames.ts`). "Swap the left and right
  mouse button" in the Settings is kept in the browser. A quick tap on **S** picks Select; held, it walks back.
