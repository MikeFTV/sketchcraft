# Big-model benchmark (#35)

`tools/bench/big-models.mjs` measures how SketchCraft copes with big models, one stage at a time, so a change to
one stage (opening, building the scene, sending it, drawing it) shows up as its own number. The models are made from
code (`core/src/bigfix.rs`): nothing large lives in the repo, and the same name and `--seed` give the same file on
every machine.

```sh
cargo build --release -p sketchcraft-core --example big_models --bin sketchcraft
node tools/bench/big-models.mjs                    # default set, best of 3 runs
node tools/bench/big-models.mjs --runs 1 --models house,nested-1m
node tools/bench/big-models.mjs --no-browser       # engine, bridge and transfer only
```

It starts its own bridge and dev page on 5185 / 8092 (never 5174/5175, the live app) and removes its scratch folder at
the end. `sketchcraft fixture NAME --out FILE` writes any of the models on its own.

## The models

| name | what it is | expanded edges + faces |
|---|---|---|
| `house` | 6 x 5 rooms on 2 floors: rooms as groups, windows and a dining set as components | 33 k |
| `flat-150k` | one welded terrain-like mesh, no placements (the size #332 measured) | 376 k |
| `nested-1m` | a box part x10 in an assembly x10 in an assembly, placed 500 times | 983 k |
| `nested-2m` | the same, placed 1,000 times: just under the size limit | 1.97 M |
| `nested-8m` | placed 4,100 times: the size of #296, over the limit | 8.06 M |

## The columns

- **open ms / peak MB**: the engine alone (`examples/big_models.rs`) opening the file, and its peak memory.
- **scene build ms / json ms**: building the scene (every placement expanded to triangles) and writing it as JSON.
- **tris / verts / scene MB**: what the scene holds.
- **bridge 1st byte / download ms**: the page's `/scene` request through the bridge: the engine builds and writes the
  whole JSON before the first byte, so the first number is mostly build + JSON.
- **page parse ms**: parsing that JSON.
- **bin build ms / bin MB / bridge bin 1st byte / bridge bin download ms** (since #332): the same scene the way the page
  now asks for it (`/scene.bin`, see "After #332"). **scene ready ms**: from loading the page to the first moment it
  holds all the model's triangles.
- **1st frame ms**: from loading the page to the first frame that draws all of the model's triangles.
- **longest stall ms**: the longest task on the page's thread while it loaded.
- **menu ms**: a click on the File menu once the model is up, until the menu shows: whether the app still answers.

## Baseline (2026-12-02, before #332, #34, #33, #32, #31)

Apple M1, 8 GB, one run, headless Chromium drawing WebGL in software (no GPU, so the browser columns are slower than
the desktop app on the same machine). The machine was busy (load 8 to 18).

| model | open ms | peak MB | scene build ms | json ms | tris | scene MB | page parse ms | 1st frame ms | longest stall ms | menu ms |
|---|---|---|---|---|---|---|---|---|---|---|
| house | 4 | 63 | 32 | 30 | 22 k | 3.8 | 34 | 2,656 | 698 | 98 |
| flat-150k | 281 | 1,417 | 1,086 | 708 | 150 k | 108 | 1,113 | 6,643 | 1,203 | 109 |
| nested-1m | 6 | 1,258 | 543 | 720 | 611 k | 96 | 1,100 | 9,100 | 3,323 | 18,716 |
| nested-2m | 7 | 2,512 | 1,190 | 1,517 | 1.22 M | 195 | 2,753 | drawn | — | no answer in 30 s |
| nested-8m | refused at open in 11 ms, naming "Part" (410,000 copies) and what to do | | | | | | | | | |

What it says:

- **#296 is fixed at the door**: the model of its size is refused in milliseconds with a message that names what
  multiplies, instead of leaving the window not responding. If the limit is raised in a local build, the scene is
  capped at `scene::MAX_SCENE_TRIANGLES` (2 M): the model stays open and editable but is not drawn, with a notice.
- **Nested files are tiny and open instantly; the cost is all in expanding the copies.** nested-1m is a 94 KB file
  that opens in 6 ms, then becomes 611 k triangles and 96 MB of JSON. Sending one copy of each component and its
  placements (#33, instancing) removes most of that.
- **Past about half a million triangles the page stops answering** for many seconds after the model is drawn (the
  menu at 18.7 s for nested-1m, no answer for nested-2m). That is #34 (an incremental viewport) and #33.
- **Scene building and JSON are each about a second per million triangles**, single-threaded: #31 (multithreading,
  through `crate::par` so the browser engine still works) and a binary scene format for #332.

The desktop app now runs engine calls off the window's thread (`#[tauri::command(async)]`), one at a time in the order
they were asked (`inOrder` in `app/src/engine.ts`), so a long open no longer freezes the window itself.

## After #332 (the scene goes to the viewport as bytes)

The viewport used to get one JSON text: every big list (`positions`, `colors`, `triFace`, `edges`, ...) as decimal
numbers, and the model's `faces` and `edgeList` as one object per face or edge. Now the page asks for `/scene.bin`
(the bridge), `scene_bin` (the desktop app, as an `ArrayBuffer`) or `scene_bin` in the worker (the browser engine,
a transferred `ArrayBuffer`): a small JSON header, then the lists as little-endian `Float32Array`, `Uint32Array`,
`Int32Array`, `Uint16Array`, `Uint8Array` and (for the faces and edges, kept exact) `Float64Array`, each on a multiple
of 8 bytes. The faces and edges travel as columns and the page makes the same objects from them. The format is written
out in `scene::Bulk::encode` (core/src/scene.rs) and read in `decodeScene` (app/src/engine.ts). The JSON scene
(`scene`, `/scene`) stays, for tests, the MCP server and the command line. On the binary road the big lists are
never made as JSON values, and the header is written without copying the scene.

Same machine and way of measuring as the baseline (Apple M1, 8 GB, one run, headless Chromium in software GL, load 3
to 8). "Before" is the JSON road (the baseline's build, JSON and page-parse numbers, and the same run's JSON request
through the bridge); "after" is the binary road, from one run of `node tools/bench/big-models.mjs --runs 1`.

| model | scene build + JSON ms | bin build ms | scene MB | bin MB | bridge 1st byte ms | bridge download ms | page parse ms | scene ready ms | 1st frame ms |
|---|---|---|---|---|---|---|---|---|---|
| flat-150k | 1,086 + 708 -> 1,794 | 412 | 108 | 49 | 1,193 -> 361 | 165 -> 57 | 1,113 -> (none) | - -> 2,393 | 6,643 -> 3,394 |
| nested-1m | 543 + 720 -> 1,263 | 446 | 96 | 61 | 1,216 -> 453 | 147 -> 57 | 1,100 -> (none) | - -> 4,163 | 9,100 -> 6,313 |
| nested-2m | 1,190 + 1,517 -> 2,707 | 1,129 | 195 | 122 | 2,462 -> 1,072 | 280 -> 141 | 2,753 -> (none) | - | still no answer to the menu in 30 s |
| house | 32 + 30 -> 62 | 24 | 3.8 | 2.7 | 77 -> 36 | 10 -> 6 | 34 -> (none) | - -> 1,723 | 2,656 -> 2,576 |

(The "bridge" columns of the baseline are the JSON request; "scene ready" is the page's first moment with all the
triangles in its scene, which includes reading the bytes, which takes a few milliseconds for the lists and about a
quarter of a second for 375 k faces and edges made into objects.)

What it says:

- **The send and the read of the big lists are gone**: 40 to 60 % fewer bytes, nothing to print or parse as text, no copy
  on the page (typed arrays over the received buffer). flat-150k reaches its first frame in 3.4 s instead of 6.6 s.
- **flat-150k's scene was mostly its faces and edges, not its triangle lists** (about 85 MB of the 108): that is why the
  faces and the edge list are columns too. With only the lists in binary, the header was still 84 MB of JSON.
- **Nested models gain less**, because their cost is expanding the copies (the scene build), which stays: instancing
  (#33) and multithreading (#31) are what take that away. The bytes only remove the JSON half.
- **Menu ms for flat-150k in this table is not comparable** (about 12 s against 109 ms): the page is ready 3 s sooner
  and the dev server's React then spends seconds comparing the old and the new scene as component props (its
  development-only `logComponentRender`; a production build has none of it), and the File menu waits for that. It
  happens whenever a new scene replaces a big one in the dev page, not only at start; it was not caused by the
  format (the same time with plain arrays in place of typed ones).
- Peak memory in the first table is the engine alone; `big_models` now also builds the binary scene, so its peak is not
  comparable with the baseline's.
