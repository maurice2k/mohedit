# mohedit

**Open any Medal of Honor: Allied Assault map, change it, and play it.**

mohedit is a map editor that runs in your browser, on your own computer. Open one of the game's own maps, a map you downloaded, or
start with an empty one. Move walls, add doors and windows, place lamps and furniture, and see the light change as you build.
Then press **Compile and play** and walk through your map in the game a few seconds later.

![A cottage with a yard, open in the editor](docs/images/house.jpg)

- **Opens every kind of map file:** finished maps (`.bsp`), map packages (`.pk3`, with their own textures and models) and map sources (`.map`)
- **Builds like a drawing program:** draw a house, drag in doors and windows, turn and reshape anything
- **Makes round things too:** pipes, arches, vaults and spheres, which you can bend, thicken and pull into shape
- **Lays garden walls stone by stone:** draw a line, choose the kind of wall and stone, add gates and collapsed spots
- **Reuses what you have:** copy between maps, keep prefabs, replace a texture everywhere
- **Edits the map script** (`.scr`), with sounds and poses to choose from lists
- **Shapes landscapes:** raise hills, dig valleys, smooth and flatten the ground, or load it from a picture
- **Shows the real light while you work:** sun, lamps, shadows and bounced light
- **Compiles in seconds**, with its own map compiler
- **Lets you renew the textures:** export all pictures of a map with a prompt for an image model, and load the new ones back in
- **Shows everything you can place on one page:** what is in the map and how many triangles it costs, what came with it, and about
  1,000 objects of the game
- **Makes objects of your own:** save blocks as an object and place it again and again, or load a `.glb` from Blender, simplified for the game
- **Never loses a step:** go back to any earlier state, even after closing the editor
- **Lets an AI build with you:** Claude Code, Codex and others can work in your maps while you watch, or in another one meanwhile

![A furnished room in live light](docs/images/room.jpg)

You need your own copy of the game. Nothing of it is included here.

> **This is an early test version.** It is developed and tested on a Mac with Apple chip. On Windows and on Macs with Intel chip it has
> hardly been tried, and Safari and Firefox are untested. Building with an AI, new textures and own objects are experimental. Keep copies of maps you care about, and
> please [report what goes wrong](https://github.com/maurice2k/mohedit/issues).

## Install

**Windows 10 or 11**, in PowerShell:

    irm https://raw.githubusercontent.com/maurice2k/mohedit/main/install.ps1 | iex

**Mac** (macOS 13.5 or newer), in the Terminal:

    curl -fsSL https://raw.githubusercontent.com/maurice2k/mohedit/main/install.sh | sh

No administrator rights are needed. Then type `mohedit`, or use **MOH Editor** in the Start menu on Windows. The first time, it asks for
your game folder. Use Chrome or Edge: they can use the graphics card for the light.

| | |
| --- | --- |
| `mohedit` | start the editor |
| `mohedit update` | install the newest version |
| `mohedit rollback` | go back to the version before |
| `mohedit game FOLDER` | use another game folder |
| `mohedit where` | show where your maps and settings are |

Your maps are in `Documents/MOH Editor`. Updates never touch them.

**Without the installer:** download the archive for your system from [Releases](https://github.com/maurice2k/mohedit/releases), unpack it and run
`node.exe bin\mohedit.ts` in it (Mac: `./node bin/mohedit.ts`).

**Remove it:** delete `%LOCALAPPDATA%\Programs\mohedit` and `%LOCALAPPDATA%\mohedit-data` (Mac: `mohedit-app` and `mohedit` in
`~/Library/Application Support`, and `~/.local/bin/mohedit`). Your maps stay.

## Your first map

1. **Menu > New** gives you a closed yard with sky, sun and player starts.
2. Pick **Building** on the left and drag a rectangle on the ground. Move the mouse up for the height, then click.
3. Pick **Door** or **Window** and click a wall. Doors open in the game.
4. Pick **Objects**, choose a lamp below, and click where it should go. Lamps give no light: place a **Light** next to it.
5. Open **Display** at the top and switch to live light.
6. Press **Compile and play**.

If the compile window reports a hole, the map is not closed to the outside. **Show it** takes you there.

To change a map you already have, use **Menu > Open** and choose one of the game's maps or a file. The original is never changed.

## Let Claude or Codex build

Click **Claude** in the menu at the top left, tick **Let Claude Code connect to this editor**, and run the command shown there once in a terminal:

    claude mcp add --transport http mohedit http://localhost:5180/mcp

For Codex it is the same switch and this command. Other programs that speak MCP over HTTP can use the same address:

    codex mcp add mohedit --url http://localhost:5180/mcp

Then start `claude` and say what you want, for example "Make a new map with a farmhouse: two rooms, furniture, lamps, a yard with a
wall". Open the same map in the editor to see every change as it happens. Everything Claude does stands in the history, so you can
undo it. It takes its own pictures with an invisible Chrome, Edge or Chromium; no tab has to be open. **Stop** in the same window
keeps it from changing anything. It never replaces a saved map unless you ask for that, and starts the game only if you allow it.

## Garden walls

The **Wall** tool (B) lays walls of real stones. Drag a line or click corner by corner, then choose the type (field stones, rubble, flat slabs,
cut stone, brick, plaster) and the stone on the right. A wall stays one object: drag its corners, add gates and collapsed spots, change
height, stone size or how crooked it is, and the stones are laid again. **Medium** and **Simple** save blocks in walls that are long or far away.

## New textures for a map

1. **Menu > Textures > Export .zip** collects every picture the open map uses, with a list of what each one is for (`textures.csv`) and
   a prompt with the rules (`prompt.txt`).
2. Give them to an image model or edit them yourself. Keep names and folders. Start with a few walls and floors: pictures of furniture and
   vehicles are wrapped around a shape, so nothing in them may move.
3. **Load pictures** takes the `.zip` or single files: PNG, JPEG or WebP, in any size. The editor brings them into the right shape and puts lost
   transparent parts back. Nothing moves on the walls.

You see them right away, and in the game when you start it from the editor. They count for every map. The game's files stay as they are, and
**Back to the originals** removes the new ones. **Save as .pk3** gives you a file for the game's `main` folder. If the game still shows some
old textures there, set `r_ext_compressed_textures 0`. The sky is not included. Claude and Codex can do steps 1 and 3 too.

**Entirely new textures** work the same way: put a picture into a folder the game does not have, such as
`textures/myhouse/stone.png`, and load the `.zip`. The texture is then called `myhouse/stone`. When you export a map as
`.pk3`, the new textures it uses go along.

New versions of the game's textures are still based on EA's pictures, so think twice before you share them.

## Objects

Blocks are for building, objects are for placing: furniture, vehicles, plants, soldiers, weapons, lights, player starts, sounds and triggers.

**Map | Objects** at the top switches between your map and the page with all objects. Choose where they are from (in this map, with the map
you opened, your own, the game), then a kind, or search. Pictures or a list, sorted by how often something is placed or how many triangles it
costs. **Place in the map** hangs it at the mouse: click to place, Shift+click for several, R turns it. **Show all** selects every one of
them in the map. The **Objects** tool has the same things in the strip below the map.

### Your own objects

- **From blocks:** select blocks, press **Save as object…** and give it a name. The blocks are kept with it: **Edit its blocks** changes every
  place it is used in, and **Turn back into blocks** makes plain blocks of it again. Doors, lamps and lights in the selection stay beside it.
- **From a file:** **Load a .glb…** on the Objects page. Blender and most other 3D programs save this kind of file. Say which way it looks and
  how high it is. It is simplified if it has too many triangles, and you see what comes out before you keep it. A model of 20,000 triangles
  usually still looks good with 6,000, the size of the largest vehicles in the game.
- **From another object:** **Make my own copy** of anything the game or a map has, then change its textures or shape. **Save as .glb** takes it
  into Blender, **Load a new .glb…** brings it back.

Each one is only for this map or for all your maps, as you choose, and players walk through it, are stopped by a box, or by its shape. The
game takes at most 24 surfaces in one object, about one for each texture; the editor says so before it saves something the game cannot
show. Objects stand still: skeletons and animations are left out. The game's files stay as they are, and an exported map takes its objects along.

Claude and Codex can do this too (`save_object`, `my_objects`, `object_to_blocks`, `export_model`, `import_model`, `replace_model`), with
files in your map folder.

## Check a map before you share it

**Check map**, in the arrow menu next to **Compile and play**, looks for mistakes and says what would make the map faster:

- **Must fix:** leaks, missing or stuck player starts, missing textures and models, objects the game cannot take.
- **Looks or plays wrong:** things in walls or in the air, lamps inside walls, parts that flicker, no light, a name that belongs to a map of the game.
- **Makes it faster:** places from which too much is drawn, no view distance, large curves that are finer than needed.

**Show** goes to the place, and some hints have a button that fixes them in one step you can undo. **Ignore** hides a hint for this map.
The check also runs when you export a `.pk3`, but it never stops you. It compiles without light in the background and leaves your last playable version alone.
Triangle counts are estimates and upper limits.

Claude and Codex can run the same check, and are told to do so before they compile a map for release.

## Good to know

- The programs are not signed, so Windows or your virus scanner may ask before running them. If the map compiler `mohmap` is blocked, the
  editor uses a second version of it (WebAssembly) that is slower but makes the same maps. The compile window says so.
- The editor only listens on your own computer. Installed versions ask GitHub twice a day at most whether there is a newer one; put
  `"updateCheck": false` into `settings.json` to stop that.
- To compile with EA's original tools, which are slow, put them into a folder named `MOHTools` inside the game folder. On a Mac they need Wine.
- Maps are saved as `.map` files, which EA's own editor MOHRadiant can open too. A finished map does not contain everything its
  source had: groups and hint blocks are missing when you open a `.bsp`.
- **Play** starts `MOHAA.exe` from the game folder. Name another program as `"exe"` in `settings.json`.

## mohmap, and what EA's compilers do differently

`mohmap` does the work of EA's `Q3map.exe` and `MOHlight.exe`: geometry, visibility and light. We compared it with EA's own programs,
using the map sources EA published.

- **Same maps, much faster.** `mohdm6` with light and 8 bounces takes about 2 seconds on a recent Mac. EA's light tool alone took almost
  10 minutes there.
- **EA's bounced light has a mistake.** It shares light out by what a surface receives instead of what it gives. Some surfaces stay dark,
  others get far too bright. mohmap does it right.
- **EA's bounced light can differ from run to run.** The tool cuts surfaces into small patches, on several threads at once. All of them
  seem to use the same scratch memory without waiting for each other, so now and then one overwrites the corners another is working on.
  The patch then has a wrong size or floats in mid-air, and some spots get wrong light. Which ones depends on timing. With `-threads 1`
  this does not happen, but it takes much longer. In mohmap every thread has its own memory, so the result is always the same.
- **EA's compiler often fails to join surfaces that belong together.** mohmap needs 2.3% fewer on average.
- **Want EA's result anyway?** Tick **Exactly like EA**, or use `--use-legacy-ea-logic` on the command line. The geometry of 7 of the
  10 maps we could compare is then identical byte for byte, apart from the time stamp. In the other three, a few bytes of leftover
  memory differ.

### Why `mohdm6` looks darker than your own version of it

EA compiled its finished `mohdm6` **without bounced light**. The seven other EA maps we checked have it. So if you open `mohdm6` and
compile it, or look at it in Live light, it gets brighter than the original. Nothing is wrong with your map. For the original look:

- turn off **Bounces** at the top while Live light is on
- compile with the quality **With sky light**, which leaves bounced light out

More in [mohmap's README](mohmap/README.md).

How it works inside: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Licence

The editor is under the [MIT licence](LICENSE). `mohmap/` is a separate program under the GPL, version 2 or later
([COPYING.txt](mohmap/COPYING.txt)), based on q3map from id Software's Quake III Arena source release; see [its README](mohmap/README.md).

Medal of Honor: Allied Assault is a trademark of Electronic Arts. This project has nothing to do with EA.
