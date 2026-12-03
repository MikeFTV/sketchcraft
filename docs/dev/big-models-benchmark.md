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
| `site-1k` | a ground and 1,000 placements of one tree (a trunk and three cones, 112 triangles), turned and scaled | 181 k |
| `site-10k` | the same with 10,000 trees: the case #33 is about | 1.81 M |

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

## After #34 (an edit sends the viewport only what changed)

Before, every command made the engine build the whole scene again and the page read and rebuild all of it (`loadScene`
after each `exec`). Now the page says which scene it holds (`srev`, in the scene's header) when it asks for the next
(`/scene.bin?since=N`, `scene_bin` with `since`, `sc_scene_bin_since` in the browser engine), and the engine answers with
a delta when it can follow (`scene::delta`, `Live::scene_binary_since`):

- **Chunks.** A scene is made of chunks: blocks of 2,048 ids of the model's own faces (their triangles) and edges, and
  one chunk per placement (everything it holds, nested copies too). The engine keeps the model the page's scene was made
  from and the place of each chunk in its lists. For the next scene it compares the two models (faces, edges, vertices,
  placements, components: a few milliseconds when the model's own lists are small), redraws only the chunks that differ with
  the same code that draws the whole scene (`Model::world_faces_of` / `world_edges_of`), and sends `[at, remove, insert]`
  ops on the lists, the new numbers for them, the small rest of the scene whole, and the faces and edges that changed.
- **The page** (`spliceList` in `app/src/scenedelta.ts`, `applyDelta` in `engine.ts`) does the ops: like for like in
  place, otherwise one new list. The scene it makes shares every list that did not change with the one before and carries a
  `patch`; the viewport (`patchModel` in `Viewport.tsx`) changes its meshes' buffers in the same places (the shading of a
  changed triangle is worked out among the changed ones) and redraws guides, labels and figures. Anything else builds it all.
- **Whole scene instead** (first load, stale number, another client in between): tags, groups, materials or drafting
  changed; anything hidden; marked seams; pictures, painted vertices or unwrapped faces anywhere in the model; Dynamic
  Component attributes; face-me figures; a component open for editing; parts laid out; a model too heavy to draw; more than
  256 chunks changed (editing a component that is placed hundreds of times). In the viewport also: Color by tag, physically
  based or Live style, X-ray, section cuts, Hide Rest, SubD shaping, sketchy or extension lines, line weights. These are
  the cases to extend; they cost what they cost before.
- The JSON scene (`/scene`, `scene`) is unchanged.

Same machine and way of measuring as before (Apple M1, 8 GB, one run of `node tools/bench/big-models.mjs --runs 1`, load
8 to 13, headless Chromium in software GL). The bench makes a small edit (a placement moved; in `flat-150k`, which has
none, a face moved) and a new rect, three times each, the best kept. `--no-delta` makes the page ask for the whole scene as
it did before.

Engine and bridge alone (no page; `bridge_edit_*` in the JSON file):

| model | command ms | scene after it, whole: 1st byte ms | scene after it, delta: 1st byte ms | delta KB (move / rect) |
|---|---|---|---|---|
| house | 12 | 23 | 2 / 3 | 45 / 86 |
| flat-150k | 141 / 181 (move / rect) | 470 | 137 / 152 | 147 / 42 |
| nested-1m | 11 | 522 | 3 / 2 | 254 / 130 |
| nested-2m | 10 | 963 | 5 / 4 | 381 / 257 |

In the page, the edit command to the first frame that shows it: the page's own stages added up (command, fetch, read,
the viewport's step), and then the wall clock including the drawn frame (move edit):

| model | whole scene: stages ms / to frame ms | delta: stages ms / to frame ms | menu after the edit, whole -> delta ms |
|---|---|---|---|
| house | 141 / 250 | 30 / 69 | 48 -> 54 |
| flat-150k | 2,047 / 13,248 | 708 / 1,077 | 103 -> 61 |
| nested-1m | 46,399 / 49,347 | 7,350 / 10,173 | 17,264 -> 18,112 |
| nested-2m | not measured: in the page the menu did not open in 30 s after loading, as in the baseline | | |

Where it misses 100 ms, and why:

- **The engine side meets it for the nested models**: 10 ms for the command and 3 to 5 ms for the delta on 1 M and 2 M,
  against 0.5 to 1 s for the whole scene. Nothing in it grows with the expanded size: what is compared is the model's own
  lists, which are tiny when the model is placements. `house` is at 69 ms to a drawn frame.
- **`flat-150k` misses on the engine**: 140 to 180 ms for the command and 140 to 150 ms for the delta. Both are
  O(the model's own entities): the undo step copies the model (always did), and the delta compares it with a second copy and
  works out which edges a changed face shows or hides. A changed-set kept by the commands would make it O(change).
- **The nested models in this page measure software GL, not the delta.** The page's thread is blocked for seconds after every
  scene change in this headless, GPU-less browser: the same 10 ms command takes 3.7 s from `await` to answer, and the File
  menu takes 18 s after the model is first drawn and still after an edit. The profile of an edit shows 21 s of "(program)"
  (native time: the software rasteriser drawing 611 k triangles and 983 k lines, and React's development build) against 42
  to 156 ms for the viewport's own patch. The delta takes edit-to-frame for nested-1m from 49 s to 10 s here and removes the
  whole-scene read, but a number under 100 ms needs a GPU, as the desktop app has; it was not measured here.
- **#457 (React's dev-only prop diff after a big scene arrives)**: partly. With a delta the new scene shares every list that
  did not change with the old, so there is nothing to compare there: `flat-150k`'s edit to frame went from 13.2 s to 1.1 s
  and the menu after an edit from 12.6 s to 0.1 s. `nested-1m`'s menu is no better (18 s after load, 18 s after an edit): the
  profile points at native drawing, not React. The first load still hands React a whole new scene.
- **Not smooth at the join**: after a delta the shading of a triangle next to an untouched one is not re-averaged until the
  next full build, and a list that changes size makes new buffers (the card gets them whole).

## After #33 (instancing and level of detail)

Before, every placement was expanded into world triangles and lines in the engine, sent, and drawn as one mesh. Now the
scene for the viewport (`scene_bin`, `/scene.bin`; never the JSON scene, which is unchanged) sends a component that is
placed 8 times or more (and whose copies add up to 30,000 triangles or more) as its geometry once, in the component's own
coordinates, and a transform and an id for each placement (`scene::plan_instancing`, `IGroup`; the arrays are `ig0.positions`,
`ig0.mats` ... in `Bulk::encode`). Those placements are left out of the lists of triangles and lines. The page draws each
group with `THREE.InstancedMesh`: the faces (front and back), the lines (an instanced line object, since three has no
instanced `LineSegments`) and the profile outline, and a pick copy of every placement that is never drawn
(`app/src/viewport/instancing.ts`).

- **Level of detail.** Every frame the camera moves, each copy's bounding sphere is measured against the screen: under
  about 40 px across it draws without lines or profile, under about 20 px it is a box of its size (12 triangles, the colour
  of what it is made of), and a copy outside the view is not drawn. `sketchcraft.labs.noLod = "1"` in localStorage turns it
  off; `sketchcraft.labs.noInstancing = "1"` draws every copy as plain triangles (the page expands the groups).
- **What reads the lists.** Picking an instance, hovering, selecting, Zoom Extents and the ground read the groups directly.
  Anything else that reads `positions`, `triFace`, `edges` ... of such a scene (snapping, box select, painting) gets the lists
  expanded on first use, as they always were (`instanced.ts`: they are getters on the scene).
- **Flat instead** (the scene holds those placements as plain triangles, so they cost what they did): a component with fewer than
  8 copies or under 30,000 triangles in all; a mirrored copy; a copy with Dynamic Component attributes; face-me figures; a
  component with pictures, painted vertices, unwrapped faces or its own line weights; a copy with a tag when tags have line styles;
  **anything hidden anywhere in the model** (View > Hidden Geometry draws from the whole expanded model); a component open
  for editing. In the viewport: X-ray, Color by tag, the physically based and Live styles, sketchy and extension lines, back
  edges, Hidden Geometry, an open SubD cage and Hide Rest of Model. The page then expands the groups.
- **No deltas for these scenes.** A scene with instanced groups is sent whole after an edit (#34's delta cannot follow it: its
  chunks are not placements any more). For the models here that is cheap (0.3 to 3.7 MB, the whole scene being a few
  hundred KB to a few MB), and the models that instancing does not take (`house`, `flat-150k`) keep their deltas.

Same machine and way of measuring (Apple M1, 8 GB, one run of `node tools/bench/big-models.mjs --runs 1 --models ...`,
headless Chromium in software GL, load 3 to 10). "Before" is `--no-instancing` (the engine's switch,
`SKETCHCRAFT_NO_INSTANCING`), "after" the default. The bench orbits the camera a turn in 24 steps, twice: from where the model is
fitted (all of it in view, "overview") and from a tenth of that distance ("close"), and times each step from moving the camera to
the next drawn frame, finished (`gl.finish()`). **These are the CPU rasteriser's times, not a GPU's**: what they show is the
ratio, and that the work scales with what is drawn.

| model | scene bin MB | engine bin build ms | bridge 1st byte ms | scene ready ms | 1st frame ms | orbit overview avg / p95 ms | orbit close avg / p95 ms | page heap MB |
|---|---|---|---|---|---|---|---|---|
| site-1k before | 11.6 | 73 | 132 | 1,866 | 2,917 | 274 / 305 | 281 / 299 | 159 |
| site-1k after | 0.4 | 4 | 6 | 1,410 | 2,808 | 178 / 231 | 199 / 216 | 111 |
| **site-10k before** | 116.1 | 859 | 869 | 7,646 | 11,665 | 2,366 / 2,502 | 1,799 / 1,858 | 595 |
| **site-10k after** | 3.5 | 48 | 60 | 2,633 | 3,845 | 251 / 302 | 764 / 902 | 141 |
| site-10k after, no LOD | 3.5 | 41 | 45 | 1,817 | 6,235 | 2,818 / 3,250 | 902 / 995 | 117 |
| nested-1m before | 61.0 | 448 | 577 | 4,385 | 6,474 | 1,287 / 1,383 | 1,125 / 1,561 | 347 |
| nested-1m after | 0.27 | 3 | 86 | 1,589 | 2,565 | 468 / 578 | 428 / 482 | 98 |
| nested-2m before | 122.0 | 1,059 | 1,029 | 8,333 | 12,263 | 2,603 / 3,067 | 1,805 / 1,911 | 595 |
| nested-2m after | 0.42 | 6 | 8 | 1,587 | 2,164 | 56 / 74 | 809 / 923 | 98 |
| flat-150k, house | not instanced: unchanged (49 MB and 2.7 MB, with their deltas) | | | | | | | |

- **The 10,000-tree site**: the scene the viewport is sent goes from 116 MB to 3.5 MB (about 33 times smaller; most of what is
  left is the header's list of the 10,000 placements, which the JSON scene always held), the engine builds it in 48 ms instead of
  859, the page is ready in 2.6 s instead of 7.6 and has its first frame at 3.8 s instead of 11.7, and the page's heap is 141 MB
  instead of 595. An orbit step that took 2.4 s takes 0.25 s here (about 9 times faster) from the fitted view and 0.76 s instead of
  1.8 s from close in.
- **What the level of detail is worth**: with it off, the instanced overview costs 2.8 s a step, as much as the flat scene (the
  GPU is told 10,000 copies instead of one list, but it still draws 1.1 M triangles and as many lines). With it on, the
  overview draws 120 k triangles (all 10,000 trees are boxes). From close in, 1,562 trees draw in full with their lines and
  profile, 1,165 without lines, and 7,273 are out of view: 305 k triangles of the 1.12 M, which is where the 764 ms goes.
- **nested-1m / nested-2m** gain the same way: their menu, which took 19.5 s after the first load (nested-1m) or did not answer
  (nested-2m), is up in about a second, and an edit to the first frame is 0.35 s instead of 10.9 s. **The page was never
  the limit on these, the rasteriser was**: that is what 1.1 M triangles (before) against a few thousand (after) means here.
- **Not measured**: a GPU. The browser here draws with SwiftShader, so absolute frame times are not what the desktop app's
  would be, and "orbits smoothly" (60 frames a second) is a statement about a real GPU that this run cannot make: the evidence
  is that the draw work fell from 1.1 M triangles and 1.2 M line segments to about 120 k triangles and a few thousand
  lines in the overview, and the data from 116 MB to 3.5 MB, not a frame rate. The close-in orbit is the number to watch on a GPU: it draws every
  copy in view in full.
- **Where it is still slow** (not profiled): `scene ready` for site-10k is 2.6 s with 3.5 MB on the wire, so what is left is the
  page's own work on the scene's header (the 10,000 placements as JSON objects, which the outliner and selection need) and React's
  development build; an edit to a tree sends the whole 3.5 MB scene and takes 0.9 s to the first frame in software GL (no
  delta). Follow-ups: a delta for placements, and the placements as columns, as the faces and edges are.
