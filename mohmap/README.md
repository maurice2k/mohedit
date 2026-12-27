# mohmap
Compiles Medal of Honor: Allied Assault maps (`.map`) to `.bsp`: geometry, visibility and light. It works by the rules of EA's own
programs (Q3map and MOHlight), with their clear mistakes put right. On request it does exactly what they do.

    make                 this computer; make win for Windows, with clang and mingw-w64
    mohmap [-gamedir DIR] [-maptime "Tue Dec 22 16:47:10 2026"] [-leaktest] [-onlyents] maps/name.map
    mohmap -vis [-fast] [-gamedir DIR] maps/name.map       visibility, after the first step; also writes name.vis
    mohmap -light [-fast|-extra|-final] [-bounce N] [-gamedir DIR] maps/name.map      light, after visibility

`-stockdir DIR` also reads EA's own paks (`Pak0.pk3` and so on) from `DIR/main`, so that `-gamedir` can be a small folder of its own.

The game folder is needed for shaders, textures and the collision maps of static models. `-maptime` sets the `map_time` that is
written to the worldspawn; without it, two runs differ in this one line, as with EA's program. `-threads N` works with every step and
never changes the result.

## Without a native program: WebAssembly
`make wasm` compiles the same C code for Node and puts two files into `wasm/`, `mohmap.mjs` and `mohmap.wasm`. They need nothing but
Node, on Mac, Linux and Windows: `node wasm/mohmap.mjs` takes the same arguments, reads and writes the same files and ends with the same
codes. The maps are the same byte for byte. The build runs in a container (Docker) that sees only this folder and has no network;
where Emscripten is installed, `make wasm-emcc` does without. `node src/wasm/test.mjs [native mohmap]` checks the result.
- Node 26 is best. Node 24 works too, with a detour, see `src/wasm/memory.js`.
- Light takes about 1.2 to 1.5 times as long as natively, geometry 1.4 to 1.9 times; each start costs 0.1 s more. It takes 120 to
  220 MB more memory, full visibility up to 600 MB more. WebAssembly has 4 GB at most.
- Thread stacks are 16 MB instead of 64. If one were too small, the program would stop with "stack overflow".
- These two files are GPL like the rest and a program of their own. What they contain of Emscripten, musl, compiler-rt and dlmalloc has
  its own free licences, see `wasm-licenses.txt`.

## Two modes
Every step takes `--use-legacy-ea-logic` (or with one dash). Give it to all three steps or to none. Which rules are used is printed at the start.

| | default | `--use-legacy-ea-logic` |
|---|---|---|
| Aim | a better map | the same bytes as EA's programs |
| Joining surfaces | compares how the texture really runs in the plane; whole repeats do not matter | compares slopes taken from the two closest corners, so many pairs that fit are refused |
| Different density of light points | never joined | joined, one density is lost |
| Needless corners | removed from all surfaces first; a surface keeps at least three | only on the first 16, as EA's program does with 16 threads |
| Unused light map coordinates | 0 | numbers left over from the work on edges |
| Bounced light | shared out by what a patch gives; no more leaves it than it has, nothing gets more than what it sees could give | shared out by what a patch gets: some give nothing, some many times too much, and large numbers wrap round at 65536 |
| Bounced light on a wall of many pieces | the pieces share their light, so the wall looks like one | each piece on its own: a piece whose first three corners are in line, as beside windows, gets none and stays a dark stripe |
| Shadows on a wall of many pieces | every light point takes the light of all points around it on the wall, so shadows are smooth and go on across the seams | each piece measures at places of its own: blotches, and steps at the seams |
| Sky with `-extra` and `-final` | the four places in a light point share the directions: a quarter of the rays | each place looks in all directions |
| Bounced light of terrain | patches lie on the ground | patches lie at a wrong height |
| Glowing faces | shine in all directions | often dark when they point down, west or south |
| Light points at the edge | pushed back onto the face along its plain outline | tiny kinks from rounding the corners can push them through the wall, which leaves dark stripes |
| Static models | number of light points counted from 0 | the counter starts with an old value |

Full visibility (`-vis` without `-fast`) and the constants that make the look (light strength, reflection, fading, limits) are the same in both modes.
Rays to the sky skip what the place cannot see, as EA's do; `-light -fullsky` lets everything on their way block. On ten of EA's maps this
changes the mean brightness by less than 1%.

## Licence and credits
GPL-2.0-or-later, see COPYING.txt.
- Based on q3map from id Software's Quake III Arena source release, Copyright (C) 1999-2005 Id Software, Inc.
- The MOHAA file structures and several MOHAA rules (static models, flood fill, terrain) were learned from OpenMapCompiler (GPL),
  https://github.com/JotaJazz/OpenMapCompiler
- File formats of models and light records were learned from OpenMoHAA (GPL), https://github.com/openmoh/openmohaa
- The light step follows id's light.c and light_trace.c. Where MOHlight differs, mohmap follows its behaviour. The structure of the bounced light was
  learned from id's Quake 2 tools (qrad3, GPL), lamp lists and light grid also from OpenMapCompiler. The colours of the light grid are chosen
  with Xiaolin Wu's quantiser (Graphics Gems II, public domain). The result does not depend on the number of threads.
- `src/jpeg` is the Independent JPEG Group's library, release 6b, as shipped with id's source; it has its own free licence, see
  `src/jpeg/README`. "This software is based in part on the work of the Independent JPEG Group." Changed: file names, a type name,
  the memory reader, which stops at the end of the data, and the order of two float operations in `jidctflt.c`.
- All other differences from id's program follow the behaviour of EA's tools. No EA files are included.
