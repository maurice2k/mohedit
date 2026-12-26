# Maps that live in the server

**Aim:** Claude Code builds in one map while the user works in another. Whoever opens the same map sees every change at once.

```
Claude Code --MCP over HTTP (/mcp)--> server: rooms <--WebSocket (/live)--> tabs
                                        |
                                        +--> invisible Chrome or Edge --> /shot?map=... --> picture
```

- A **room** is an open map (`server/rooms.ts`, interface in `src/core/rooms.ts`). The server holds its `Doc`, puts changes in order and writes each one to the history (`server/project.ts`) before anybody hears of it.
- **Tabs** show a change at once and send it; the server's order counts. **Claude** edits through the same `Room.edit`.
- `/shot` is a page of its own that only shows. The server moves its camera and takes the picture once the page says it is ready.

## Rooms and files

- `m:name` is a saved map with its history next to it, `w:name~time` a working copy in `projects/`. `create()` always gives a `w:` key and writes the file at once, so `open()` finds it again after everybody left and after a restart.
- An empty room closes after a minute. Everything is on disk by then. One exception: a map a tab opened without changing anything leaves no file behind.
- `open()` shows the map where its history stands. Only the Open dialog of a tab goes to the last saved state, and only if nobody is in the room; later steps stay ahead for Redo.
- A `.map` is written only by `Rooms.save()`. A working copy becomes `m:name` for everybody in it; the old key keeps working while the room is open. "Save as" on a saved map makes a new room that only the one who saves moves to.
- A `.map` changed by another program becomes a step after the saved one, when the map is opened and again before it is saved over.

## Who may change what

- **Numbers.** Everybody gets a range of 2^20 numbers for new objects, walls and groups (`Doc.nextId`, `Doc.nextOrd`, `Doc.fresh()`); the server hands out ranges and none twice. `nextId` in the file is the end of the last range while a room is open, so ranges stay taken even if the server is killed. A room that closes in order gives back what was not used, so numbers stay small.
- **At the same time.** The first change that reaches the server wins. A tab whose own change touched the same objects, made before it had heard of the other one, takes it back and says so.
- **Held.** While somebody drags an object, others cannot change it.
- **Undo** takes back only one's own steps. If the last step is one's own, the map just moves back and Redo works as always. Otherwise a new step does the opposite; it is refused, with the reason, if later steps changed the same objects. Steps of those who have left, and all from before the room was opened, can be undone by any tab, never by Claude. "Undo only this step" in the history also works on steps of others, for tabs.
- **Going back in the history** moves the map if you are alone in it, as before. With others in the room it becomes a new step, "Back to step 12", which everybody can see and undo.

## The line to the tabs

- `server/ws.ts` is a small WebSocket server (RFC 6455): text only, strict, 64 MB per message, a ping every 20 seconds. A release has no packages, so there is none for this. `/live` checks Host and Origin like every other request (`mine()` in `server/setup.ts`).
- `src/core/wire.ts` lists all messages, `server/live.ts` answers one tab, `src/core/sync.ts` keeps the tab's copy, `src/ui/room-client.ts` holds the line. `watch()` there is for pages that only show a map: nobody sees them, and the server refuses changes from them.
- **A change of a tab** is in its map at once and goes out as `step` with the last change it had seen. The answer is `ok` with the step's number, or `no` with the reason. After a `no` the server ignores that tab until it says `again`, because its next steps may build on the refused one; the tab takes back what cannot stay and sends the rest anew.
- **Others get `change`**, numbered by `seq`. If a number is missing, the tab asks for the whole state.
- **The line breaks** (server restarted, computer slept): the tab goes on working and keeps its steps. When it is back it gets the whole state, finds out which steps had arrived, puts the others on top and sends them. What others changed meanwhile wins, and the tab says what it dropped. Unsent steps are only in the page, so closing it then loses them; it asks first.
- If the server no longer has the map, the tab hands it in again and a new history begins.
- Undo, redo and going back are decided by the server; they need a connection.
- What others change lights up for 1.6 seconds. The line at the upper right says who is here and what they do. **Follow** moves the camera there, never during a drag of one's own.

## Claude

- **`server/mcp.ts`** speaks MCP over "Streamable HTTP" at `/mcp`: `initialize`, sessions, `tools/list`, `tools/call`, `ping`, cancelling, progress.
  It is written by hand, since a release has no `node_modules`. Versions 2025-03-26, 2025-06-18 and 2025-11-25. The newer 2026-07-28 has neither
  sessions nor `initialize`; its clients may fall back to the older way when a server answers 400 as this one does, but one that only knows the new way cannot connect.
- It is off until `"claude": true` stands in `settings.json` (the switch in the panel). Only this computer: Host and Origin are checked as everywhere, and the
  content type must be JSON. Any program on this computer can connect while it is on; there is no password.
- **`server/mcp-tools.ts`** holds the tools. Arguments are checked against the same schema that Claude gets, and every error says how to call it right.
  Editing tools run in one `Room.edit`, `batch` puts many into one step. After each edit `src/core/check.ts` looks at what was touched: things in walls or in the
  air, stuck player starts, overlaps. Texts from maps and paks are cut to one short line and marked as data.
- **`server/mcp-shape.ts`** holds mirror, scale, hollow, merge, sounds, animations and scripts. `write_script` needs what `read_script` said last (`seen`), and `replace` for a script the user wrote.
- **`server/mcp-models.ts`** holds objects and models. `save_object` turns blocks into an object in one step, `object_to_blocks` puts them back; with `edit` it remembers where the
  object stood, and `save_object` with `replace` puts it back there. `my_objects` lists, copies, changes and removes; what it does to the kept objects is not in the
  map's history, so it gives a number for `bring_back`.
- What the editor's tools do to a map is in `src/core/build-tools.ts`, and what a line hits in `src/core/space.ts`. The editor and Claude use the same code.
  `test/parity.test.ts` lists every action of the editor with its tool. **A new action in the editor needs a line there.**
- **Ids:** `12` an object, `12/o3` an opening of building 12, `12/i4` an inner wall, `12/s5` stairs, `wall:5` an ordinary wall with openings, `wall:5/2` one of them,
  `group:3`, `$name` a name Claude gave. Names last as long as the session.
- After 10 quiet minutes a session leaves its map and comes back with the next call. After a day it is forgotten.
- **Stop** refuses edits, saving, compiling, exporting and going back in the history, and ends a compile of Claude's. It holds until it is lifted or the server starts again.

## Objects

The user's own objects (`server/models.ts`, types in `src/core/objects.ts`) come from a `.glb`, from blocks or from a copy of another model. They lie in the data folder:

- `models/<name>/` for all maps, `models/~maps/<m or w>-<map>/<name>/` for one map only. Inside: `model.json`, `game/` with the files for the game, `source.glb` or `blocks.map`.
- `models/~trash/` keeps the last 100 that were removed or replaced. `objects/remove`, `save` and `set` answer with `undo`, `objects/restore` brings that one back.

**Which map sees what.** `scope(pak, key)` names the package a map came with and the map itself; `Room.look` is that of a room, and every search for files takes it (`Game.find`, `Assets`).
First come the objects of the map, then its package, then the game, then objects for all maps. So two maps can have an object of the same name.
A working copy that is saved takes its objects along, "Save as" copies them, and a map that is saved over keeps its own under its new `-replaced` key. A map opened from a backup gets those
of the map with the same name. An object that becomes "only for this map" is copied first for every other map that uses it. A new name leaves the old one behind as a second `.tik`, so other maps and older steps still find it.

**Blocks** become one surface per texture (`src/core/blockmesh.ts`): sides that are not drawn or lie fully against another solid block are left out, and every point keeps its texel. The shader points at
the picture of the game and copies see-through, blending, movement and two sides from the texture's own shader, with `rgbGen static` instead of a light map. More than 24 surfaces of 990 points are refused.

**Players** are stopped by `models/static/<name>.map`, clip brushes next to the model as the game's own furniture has. The compilers put them wherever the model stands, turned and scaled. A change of it counts from the next compile.

**Into the game.** `buildFolder()` gives the compiler the files the map sees. Before playing, `zzz_mohedit_models.pk3` is written for that map. An export renames every object to `<map>_<name>` in the package,
in the `.bsp` (`server/bspnames.ts`) and in the history that goes along, and adds pictures the shaders use that did not come with the game. The open map stays as it is.

When objects change, every window whose map may use them hears `{t:'objects'}` and asks again.

## Pictures

- `/shot` (`shot.html`, `src/shot/`) shows one map from one spot: `map`, then `from` and `to`, or `view=top|front|side` with `center` and `size`; also `cut`,
  `light=none|live|compiled`, `helpers=1`, `width`, `height`. It joins as a viewer, so nobody sees it. `<html data-shot>` is `loading`, `ready` or `error`, and `shotReady` is true when all is there.
- `server/shot.ts` starts Chrome, Edge or Chromium when the first picture is asked for, with a profile of its own in the temporary folder. It talks through two pipes, so no port is open,
  and name lookups other than localhost are blocked. `MOHEDIT_BROWSER` or `"browser"` in `settings.json` name another program.
- The browser stays for the next picture and closes after 5 idle minutes. If the server dies, the pipes break and the browser ends by itself; the next start removes its folder.
- On the Mac `--use-angle=metal` is needed for the graphics card. Live light then runs on WebGPU as in the editor.
