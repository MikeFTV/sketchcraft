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
| `scan-2m` | one welded, closed torus of 1,000 x 1,000 quads (2 M triangles), bumpy at three scales with a little noise, like a laser scan (#32) | 6.0 M (2 M faces, 3 M edges, 1 M points) |
| `sharp-2m` | a faceted table (top, four legs, a shelf), every side of every box laid out in flat triangles (2.0 M), sharp edges everywhere (#32) | 6.0 M |
| `scan-20k`, `sharp-20k` | the same two at 20,000 triangles, for the unit tests | 60 k |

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

## After #32 (Simplify: fewer triangles, the same shape)

`decimate` (core/src/decimate.rs, docs/dev/scripting.md) cuts the triangles of a mesh by quadric error metric edge collapse,
keeping borders, seams, sharp edges and pictures, and brings flat sides back as single polygons. This section is its
benchmark: a 2-million-triangle import cut to 5%.

```sh
cargo build --release -p sketchcraft-core --example big_models
node tools/bench/big-models.mjs --models scan-2m,sharp-2m --decimate 0.05     # the table below (engine only: no bridge, no page)
node tools/bench/big-models.mjs --models scan-2m,sharp-2m --decimate 0.05 --no-scene   # the cut alone, for its memory
cargo test -p sketchcraft-core --test decimate                                   # the same checks at 20,000 triangles
```

The run exits non-zero when a model falls under the thresholds. **Thresholds (set before measuring, kept):** the outline
seen from six directions (the three axes and three diagonals, filled and drawn at 1024 x 1024) overlaps the original's
by at least **0.98** (intersection over union, the lowest of the six), and no point sampled on either surface (20,000
on each, both ways) is further than **1%** of the bounding box diagonal from the other surface. The mean distance is
reported too (the unit tests hold it to 0.2%). `core/src/shapecheck.rs` does the measuring.

Apple M1, 8 GB, release build, **one run under a machine load of 3 to 12** (other sessions were building and testing at the
same time, so the times are an upper bound; the cut is one thread):

| model | triangles before | after | faces after | time to cut | largest distance / diagonal | mean distance / diagonal | silhouette IoU (lowest of 6) |
|---|---|---|---|---|---|---|---|
| scan-2m | 2,000,000 | 100,000 | 99,823 | 18.1 s | **0.018%** (0.73 mm of 4.13 m) | 0.0018% | **0.9998** |
| sharp-2m | 2,008,008 | 49,740 (36 faces) | 36 | 14.9 s | 0.0000007% (a rounding error) | 0 | **1.0000** |

- **The scan** is cut to exactly 5% and its shape moved by less than a thousandth of a percent of its size in the mean
  and two hundredths of a percent at the worst point: 50 times under the 1% threshold, and the outline overlaps the
  original by 99.98% or more from every side.
- **The table** shows what the quadrics are for: the flat sides collapse for free, the edges and corners cost something, so
  the 2,008,008 triangles of 6 boxes become 36 faces (each box side one polygon, with the points along its edges kept so
  the neighbouring side still meets it edge to edge) and nothing moves. The engine draws those 36 faces as 49,740
  triangles because it cuts a polygon at every point that lies on one of its sides; the points are kept on purpose,
  and the number is what the viewport is sent. (Taking them out of the polygons would leave T-junctions with the
  neighbours.)
- **Where the time goes** (scan-2m, seconds, from one trace on a busy machine): gathering the faces into triangles 2.1, finding what
  the rest of the model holds 1.9, collapsing 9.8, joining flat triangles into polygons 0.1, putting the result back in the
  model's maps 6.0. The maps are now cut in one pass each instead of one key at a time (the whole command went from about 21 s
  to about 17 s, noisy). The command is one call, so the page waits for it (the dialog says "Simplifying…"); an agent's or
  plugin's time limit applies as to any command.
- **Undo** is one step and takes 0.4 to 5 ms (the engine keeps the whole model it replaced; a component's definition is
  shared, not copied, until it is changed).

The scene and the files, before and after (the engine alone, as File > Open and the page would meet them; a model this
size is over the 2,000,000-entity limit, so these are measured with the limit raised as in #296, and the cut works on it:
a model over the limit may only get smaller):

| model | entities | file MB | open (read + parse) ms | scene build ms | scene bin MB | JSON scene MB | triangles drawn |
|---|---|---|---|---|---|---|---|
| scan-2m before | 6,000,000 | 370 | 2,317 | 12,795 | 627 | 1,680 | 2,000,000 |
| **scan-2m after** | 299,646 | **20** | **115** | **505** | **32** | **95** | 100,000 |
| sharp-2m before | 6,024,036 | 358 | 2,381 | 7,361 | 430 | 1,095 | 0: too heavy to draw, the scene is left empty |
| **sharp-2m after** | 52,954 | **3.5** | **17** | **70** | **4.0** | **5.7** | 49,740 |

So the scan, which the page could only be sent as a 627 MB scene, opens in a tenth of a second instead of two and a third,
builds a 32 MB scene in half a second instead of 13, and is 18 times smaller on disk; the table, which was over the viewport's
2,000,000-triangle drawing limit (its scene is left empty) draws.

**Memory.** The cut works on its own copy of every triangle and point (positions, a quadric of ten numbers per point,
neighbour lists, the queue of edges), and the engine keeps the model it replaced for undo. `--no-scene` (the cut and the
measuring only; the original's triangles are also kept, for the measuring) peaks at **4.2 GB** of footprint (macOS's
"peak memory footprint") for either model, including the model made in memory. With the scene built before and after, the 1.7 GB
JSON scene dominates and the peak is 8.6 to 10.8 GB (macOS compresses it: it ran on this 8 GB machine, slowly). Cutting a
2-million-triangle model on an 8 GB machine works; the memory of a bigger one was not measured.

**Limits, measured and read from the code:**
- **A 2-million-triangle model cannot be imported in the first place**: the engine holds at most 2,000,000 points, edges and
  faces, which is about 660,000 triangles of a closed, welded mesh (each triangle is a face, 1.5 edges and half a point: 3 in all).
  These numbers are from a model made in memory or opened with the limit raised. A mesh of 2 million triangles is refused by
  the importer today, so it has to be cut before it is imported (in Blender, say) until the importer cuts as it reads; Simplify
  works on what is in the model, and on a model already over the limit (which may only get smaller). Mesh imports of 50,000 faces and more open the
  Simplify dialog on the imported component as soon as they arrive (not covered by a browser test).
- **A mesh with texture seams everywhere** (a scan unwrapped into hundreds of islands) keeps every seam, so it stops short of the
  target (`triangles_after` is above it); a smooth scan with one or two islands does not.
- **Non-manifold meshes** (three faces on one edge, a point where two surfaces touch) are left as they were around those
  places: the points are pinned. **Open meshes** keep their borders (a plane across every border edge is part of the cost),
  so a thin sheet keeps its outline and loses its middle.
- **Hidden faces and each material** stay as they were (a hidden face and a visible one never join into one polygon), and a
  face's own picture placement (`tex`) stays only where the face still faces the same way.
- **Not measured**: a mesh with real texture coordinates at this size (the unit tests check that corners keep the mapping to
  0.0003 tiles on a bumpy sheet), the in-browser (`/try`) engine on 2 million triangles (the code is the same; the page's memory
  is not), and a GPU.

## After #31 (every core for the heavy operations)

The heavy loops of the engine now run on every core, through one small module (`core/src/par.rs`): `par::map_chunks`, `par::map`,
`par::map_owned` and `par::join`. Native builds use `std::thread::scope` (no new dependency); the browser engine (wasm32, the /try page)
has no threads, so the same calls run one chunk after another with the same results.

```sh
cargo build --release -p sketchcraft-core --example par_bench
node tools/bench/big-models.mjs --scaling --models flat-150k,nested-1m,site-10k,scan-2m,boolean --threads 1,2,4,8 --runs 3
node tools/bench/big-models.mjs --scaling --models flat-150k --ops scene,obj,soften     # only some operations
```

`--scaling` runs `core/examples/par_bench.rs` for each model and thread count, takes the **median of 3 runs**, and fingerprints
what each run made (a hash of the scene bytes, the exported file, or the model after the operation): the `same` column says the
result at every thread count is the one single-threaded code makes. `SKETCHCRAFT_THREADS=N` sets the count for the app, the bridge
and the engine (1 = one thread; unset = every core, at most 16); `par::with_threads(n, f)` does it for one call, as the benchmark
and the tests do.

**Machine:** Apple M1, 8 cores (4 performance + 4 efficiency), 8 GB, macOS, release build, one run of the benchmark at a time on an
otherwise quiet machine. Expect imperfect scaling: the last four threads land on the efficiency cores, which are about a third as
fast, and most of these operations also have a stretch that cannot be shared (walking the model's tables in order, joining the
chunks, writing the file), so 8 threads are 2 to 3 times faster here, not 8. Where 8 threads are slower than 4 (a few rows) that is
the efficiency cores and the memory bandwidth, not an error: the speed-up column is relative to 1 thread.

Times in milliseconds, speed-up over 1 thread in brackets (median of 3):

| model | operation | 1 thread | 2 threads | 4 threads | 8 threads | same |
|---|---|---|---|---|---|---|
| flat-150k | scene, binary (build + encode) | 275.6 | 184.9 (1.49x) | 168.9 (1.63x) | 168.5 (1.64x) | yes |
| flat-150k | scene, expanded JSON | 435.9 | 291.0 (1.50x) | 264.5 (1.65x) | 277.3 (1.57x) | yes |
| flat-150k | OBJ export | 228.2 | 140.8 (1.62x) | 102.8 (2.22x) | 108.6 (2.10x) | yes |
| flat-150k | glTF (.glb) export | 125.7 | 79.3 (1.59x) | 65.2 (1.93x) | 60.7 (2.07x) | yes |
| flat-150k | STL export | 64.3 | 44.1 (1.46x) | 35.5 (1.81x) | 32.3 (1.99x) | yes |
| flat-150k | OBJ import | 346.8 | 316.6 (1.10x) | 304.1 (1.14x) | 301.2 (1.15x) | yes |
| flat-150k | soften (coplanar) | 135.5 | 85.6 (1.58x) | 64.4 (2.10x) | 57.3 (2.36x) | yes |
| flat-150k | intersect | 749.4 | 424.4 (1.77x) | 261.1 (2.87x) | 287.3 (2.61x) | yes |
| nested-1m | scene, expanded JSON | 423.5 | 425.1 (1.00x) | 347.7 (1.22x) | 249.9 (1.69x) | yes |
| nested-1m | OBJ export | 650.2 | 497.3 (1.31x) | 363.9 (1.79x) | 356.8 (1.82x) | yes |
| nested-1m | glTF export | 346.8 | 242.5 (1.43x) | 183.7 (1.89x) | 174.3 (1.99x) | yes |
| nested-1m | STL export | 199.0 | 145.6 (1.37x) | 105.5 (1.89x) | 98.4 (2.02x) | yes |
| nested-2m | scene, expanded JSON | 937.9 | 732.5 (1.28x) | 570.7 (1.64x) | 526.4 (1.78x) | yes |
| nested-2m | OBJ export | 1519.9 | 979.9 (1.55x) | 654.7 (2.32x) | 965.6 (1.57x) | yes |
| nested-2m | glTF export | 811.4 | 542.3 (1.50x) | 380.4 (2.13x) | 384.1 (2.11x) | yes |
| nested-2m | STL export | 419.7 | 305.1 (1.38x) | 202.8 (2.07x) | 191.6 (2.19x) | yes |
| site-10k | scene, expanded JSON | 897.2 | 775.0 (1.16x) | 750.1 (1.20x) | 674.8 (1.33x) | yes |
| site-10k | OBJ export | 1610.3 | 1250.5 (1.29x) | 797.6 (2.02x) | 652.9 (2.47x) | yes |
| site-10k | glTF export | 791.0 | 507.0 (1.56x) | 359.7 (2.20x) | 351.1 (2.25x) | yes |
| site-10k | STL export | 297.0 | 211.5 (1.40x) | 158.4 (1.88x) | 148.6 (2.00x) | yes |
| scan-2m | scene, binary | 8832 | 7427 (1.19x) | 5443 (1.62x) | 6652 (1.33x) | yes |
| scan-2m | glTF export | 3216 | 3028 (1.06x) | 3173 (1.01x) | 2688 (1.20x) | yes |
| scan-2m | STL export | 2317 | 2023 (1.15x) | 1240 (1.87x) | 1547 (1.50x) | yes |
| scan-2m | Simplify to 5% | 15332 | 16796 (0.91x) | 20470 (0.75x) | 19390 (0.79x) | yes |
| sharp-2m | scene, binary | 3213 | 3426 (0.94x) | 3915 (0.82x) | 2480 (1.30x) | yes |
| sharp-2m | glTF export | 3473 | 3451 (1.01x) | 2521 (1.38x) | 2084 (1.67x) | yes |
| sharp-2m | STL export | 2112 | 1939 (1.09x) | 1411 (1.50x) | 1491 (1.42x) | yes |
| sharp-2m | Simplify to 5% | 16132 | 14002 (1.15x) | 14737 (1.09x) | 13642 (1.18x) | yes |
| boolean (two 600-sided prisms, crossing) | intersect | 87.9 | 50.7 (1.73x) | 33.2 (2.65x) | 30.7 (2.86x) | yes |
| boolean | subtract | 169.9 | 104.0 (1.63x) | 84.7 (2.01x) | 81.5 (2.08x) | yes |
| boolean | union | 925.3 | 995.5 (0.93x) | 857.7 (1.08x) | 918.6 (1.01x) | yes |

The binary scene of nested-1m, nested-2m and site-10k is 2 to 40 ms at any thread count: since #33 it sends each repeated component once, so
there is almost nothing to share (their "expanded JSON" rows are the scene before instancing). Soften and intersect work on the
model's own faces, so they are measured on flat-150k only (the nested and site models keep their geometry inside components).

**Read it honestly:**
- **Exports, soften, intersect and the booleans that split a lot** (subtract, intersect) get 2 to 3x on 8 threads. That is the
  headline. The exports are limited by walking the model in order and writing the file, the scene by the same walks plus
  the encoding of the arrays.
- **A union of two convex solids does not scale** (and nothing in it is slower with threads: 0.93 to 1.08x): its time is in
  `Node::build`, a chain of 500 planes, each cutting the pieces the one before left, which is sequential by nature. The single-thread
  time did fall (about 5.5 s before to about 0.9 to 1.5 s, measured on the same two prisms on this machine), because the polygons are now moved
  into the two lists a plane sorts them to, not copied, and the sides of a corner are only listed for a polygon that is cut; that is
  not thread scaling, it is the same work done with fewer allocations.
- **Simplify (decimate) does not scale** on 2-million-triangle models (0.75 to 1.18x). Its start (triangle quadrics, the cost of every
  edge) is shared out across cores, but the time is the greedy collapse loop, one collapse after the next, which each depends on
  the one before; the model is also cloned for every run, close to this machine's memory, so these rows are noisy. Per-component Simplify runs in parallel would need the pieces separated from the model first (gather, collapse, apply):
  not done, see below.
- **OBJ import** only shares the reading of the numbers (1.1x); building the model from them (`Mesh::face`) mutates one model and stays in order.
- **scan-2m** is one group of 2 million triangles: the scene's time is mostly walks of the model's tables (a `BTreeMap` of faces and of edges, and the
  table of which edges a visible face uses, hashed), which are single-threaded.

**What is shared out, and what is not:**

| shared out | how | what stays in order |
|---|---|---|
| the scene (`scene.rs`, `components.rs`) | faces to world space and to triangles in chunks of 512 / 1024; edges in chunks of 2,048; each copy of a placed component on its own; the face and edge rows | chunks are joined in order; texture numbers are given out in order of first use, as before |
| OBJ, glTF, STL export | triangulating and writing text / vertex arrays per chunk of faces; OBJ writes each chunk with its own start counts | the pictures and the material file (written in order, first), the file itself |
| OBJ import | reading the numbers of vertex and face lines in chunks | what the lines mean (objects, materials, relative numbers) and the model |
| soften (coplanar), intersect | the angle test of each edge; the face-against-face tests of each picked face (grid queries) | the edges are softened, the lines drawn, in order |
| booleans (`csg.rs`) | the polygons of a long list sorted by a plane in chunks; every node's polygons clipped against the other solid; the two solids' trees built together | the order of the result (see below), the piece budget and the time limit |
| Simplify (`decimate.rs`) | triangle quadrics and the cost of each edge's collapse | the collapse loop, the heap, and every change to the model |
| not shared out | DAE and DXF export, 3MF (not in the engine), SKP import and `check`/validation (not profiled; there is no glTF or STL import in the engine), the collapse loop, BSP `build` chains, saving and opening (one JSON stream) |  |

**Why the result does not change with the thread count.** The chunk sizes are fixed in the code (never taken from the thread count); each
chunk only reads the model and returns a list; the lists are joined in chunk order, by the calling thread, which alone changes the
model and hands out ids. The boolean's recursive walks keep the order of the result by having every walk hand its kept pieces over
at the same places of the other tree (`clip_events`), so the chunks' lists are joined place by place. A worker that stops at the time limit makes the caller stop the same way; the piece
limit of a boolean is the total over all threads, which is the same however it is shared. `core/tests/par_deterministic.rs` runs every
operation above at 1, 2, 4 and 8 threads and requires identical scene bytes, export bytes, models and boolean polygons (bit for bit),
and the full engine test suite passes with `SKETCHCRAFT_THREADS=1` and with the default.
