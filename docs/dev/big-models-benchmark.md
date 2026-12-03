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
