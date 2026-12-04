# blueprint-trace: how far does plain CV get on floor-plan blueprints?

A feasibility prototype (not a plugin). Question: for a plugin that traces a blueprint image into walls, doors, windows and
stairs, offline on the CPU, how much ML is needed? This measures **plain computer vision (OpenCV + numpy, no ML)** against
ground truth made by the engine.

## What is here

| file | what |
| --- | --- |
| `gen/teach.mjs` | copy of `tools/minimodel/world/teach.mjs` from `origin/testbuild/ai-v6-win` (self-contained, no imports) |
| `gen/gen.mjs` | fixed-seed plans: 23 from `teach.mjs` (wide and narrow layouts, homes, studios, offices) + 4 hand-written (L-shape, cottage, offset hall, stepped). Floor 0 only. Two seeds (07, 09) make `teach.mjs` plans the engine refuses, so 21 + 4 = **25 plans** |
| `common.py` | ground truth: wall runs (merged room edges, as `floorplan_build` builds them), openings (the engine's own reply: centre and width) |
| `render.py` | draws each plan in 4 styles (below) and records the exact pixel scale and origin |
| `cvtrace.py` | the tracer |
| `score.py`, `run_all.py` | scoring, per style and per plan, plus overlay images |
| `close_loop.py` | traced JSON -> rooms -> `floorplan_build` -> `check` |
| `plans/` | the 25 ground-truth `floorplan_build` plans; `results/` the tables; `examples/` input and overlay images |

## Run it

```sh
python3 -m venv /private/tmp/claude-501/bptrace/venv && /private/tmp/claude-501/bptrace/venv/bin/pip install opencv-python-headless numpy scikit-image
cd tools/blueprint-trace
node gen/gen.mjs /tmp/bp/plans                              # ground-truth plans
python render.py /tmp/bp/plans /tmp/bp/img                  # images + truth + scale (uses the release CLI; set SKETCHCRAFT_CLI)
python run_all.py /tmp/bp/img /tmp/bp/out 00,01,30          # trace + score + overlays for those plans
python close_loop.py /tmp/bp/plans /tmp/bp/out              # build the traced plans with the engine and `check` them
```

`render.py` takes an optional third argument, a comma list of styles. Only the release CLI is used (no Rust build).

## The four styles, and the honest caveat about them

SketchCraft **can** draw a plan (`layout_preset` `permit` then `sheet_render`), and the `engine` style is exactly that.
But its plan drawing is walls with gaps only: **no door swing arcs, no window symbols** (a window is a gap with hairlines
along the wall faces, at the 1.22 m cut height), plus a sheet frame, title block, dimension strings and a section line.
So it is usable as input for walls, and for "something is open here", but not for telling doors from windows.
For doors, windows and stairs the symbolic styles are therefore **my own renderer (`render.py`, cv2) drawing from the ground
truth**, a fallback as allowed. Its symbols (quarter-circle swing plus leaf, triple-line windows, treads with an arrow) are
what I think a clean plan looks like, and the tracer was written knowing them, so these numbers are the **optimistic end**.

| style | what it is | scale |
| --- | --- | --- |
| `solid` | thick black walls, white gaps, swing arcs, triple-line windows, treads, room labels, a title | 80 px/m |
| `hollow` | double-line walls (2 px lines, 0.2 m apart), same symbols; a window is one centre line across the wall | 80 px/m |
| `scan` | `solid` (even plans) or `hollow` (odd plans) rotated 1 to 1.8 degrees (either way), blurred (sigma 1.1), noise, vignette and gradient, specks, JPEG q60 | 80 px/m |
| `engine` | SketchCraft's own plan sheet, cropped to the drawing viewport, scale 1:50 to 1:150 chosen by the engine | 40 to 120 px/m |

Registration: every image has `S`, `ox`, `oy` in its `.json` (px = ox + S x, py = oy - S y). The tracer is given only the
scale `S` (what the user's two clicks and a typed length would give), not the origin; the scorer maps between frames.

## The tracer (`cvtrace.py`, about 300 lines)

threshold (Otsu) -> **deskew** (Hough, length-weighted median angle mod 90) -> drop small blobs (letters, labels) ->
**stairs** (>= 5 equally pitched short parallel lines of one width, erased afterwards) -> if the walls are hollow
(little survives a thin-line opening) fill them with a 1-D closing across 0.4 m -> opening by a 0.1 m square (kills arcs,
leaves, jambs, window lines) -> long horizontal and vertical runs = **walls** (centreline and thickness from the run) ->
along each wall's centreline, a **gap** of 0.4 to 3 m up to the next wall piece, or the next perpendicular wall, is an
**opening**; it is a **door** if there is a swing's worth of ink beside it, a **window** if there are lines inside it,
otherwise an **opening** (passage). Hollow-style windows are ink along the centreline of a wall that is otherwise empty
there. Endpoints snap to the perpendicular wall's centreline.

## Results (25 plans, 100 images)

Tolerances: walls, a sampled point is covered if within 10 cm of the other side's centreline run (length overlap);
openings match by centre within 20 cm, same orientation; stairs by centre within 50 cm. Door means door or passage
(`opening`); "swing seen" is how often a matched door/passage got the right door-with-swing / no-swing label.
Windows and doors counted as the engine resolved them (`floorplan_build` reply), not as requested.

| style | plans | wall P | wall R | wall pos err | thickness err | door P | door R | door pos err | window P | window R | window pos err | swing seen | stair P | stair R |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| solid | 25 | 100% | 100% | 0.6 cm | 0.1 cm | 100% | 92% | 2.0 cm | 92% | 98% | 1.9 cm | 99% | 100% | 100% |
| hollow | 25 | 98% | 98% | 1.3 cm | 2.4 cm | 93% | 94% | 3.7 cm | 95% | 100% | 1.3 cm | 95% | 100% | 100% |
| scan | 25 | 94% | 100% | 0.9 cm | 2.7 cm | 73% | 92% | 2.6 cm | 85% | 90% | 1.9 cm | 99% | 100% | 36% |
| engine | 25 | 91% | 74% | 0.5 cm | 3.7 cm | 71% | 62% | 1.2 cm | 67% | 59% | 1.2 cm | 2% | n/a | n/a |
| all | 100 | 96% | 93% | 0.9 cm | 2.2 cm | 84% | 85% | 2.5 cm | 86% | 87% | 1.6 cm | 80% | 100% | 79% |

Per plan: `results/results.md`. Overlays: `examples/` (green = truth, red = traced walls, boxes = openings, blue door,
cyan window, magenta passage). The tracer was tuned on these same plans (twice through the generator's weak spots, not
per plan), so treat the numbers as an upper bound, not a held-out score. The stair "scan" recall of 36% is the 1 px
tread lines vanishing in blur plus noise.

### Closing the loop (`results/loop.md`)

Traced walls -> regions between walls -> room rectangles/polygons snapped to the wall centrelines -> openings placed with
`at`/`width`/`side` -> `floorplan_build` -> `check`. If the engine refuses an opening it is dropped and the build retried.
(Stairs are not rebuilt; `check`'s door counts do not count `floorplan_build` openings, so rooms and reachability are the test.)

| style | built | right room count | every room enclosed and reachable |
|---|---|---|---|
| solid | 25/25 | 23/25 | 22/25 |
| hollow | 24/25 | 15/25 | 15/25 |
| scan | 25/25 | 14/25 | 17/25 |
| engine | 23/25 | 10/25 | 17/25 |

Every build that went through had every room enclosed (`all_enclosed`); failures are missing rooms (a missed gap or a false
wall merges or splits rooms) and unreachable rooms (a missed door).

## What plain CV can't do (where ML is needed)

- **Anything that is not a clean axis-aligned drawing of known symbols.** The tracer works only because the walls are
  straight, 0/90 degrees, a consistent thickness, and doors and windows are drawn the way it expects. A different
  drafting convention (hatch-filled poche, dashed windows, sliding door symbols, double doors, arches) is a new rule each.
- **Telling a door from a window from a passage without the symbols.** SketchCraft's own drawing has only gaps, so
  every gap is a passage (swing seen: 2%); doors versus windows then needs either different export symbols or a classifier.
- **Text, dimension strings, furniture, hatching and section lines.** Rules (small blobs, thin-line opening, thickness
  consistency) remove most, but blurred words merged into walls, a long dash-dot section line looked like a wall, and
  door-swing arcs sometimes became wall stubs on hollow scans, which made false walls and false doors (scan door P 73%).
- **Low resolution and hairlines.** At 1:150 the window hairlines vanish (engine window R 59%); a 0.1 m partition at
  40 px/m is 4 px, the same as the thin-line kernel.
- **Curved, diagonal and non-orthogonal walls**, photos with perspective, and multi-floor sheets: not attempted.
- **Stairs** work only when drawn as repeated treads (clean symbolic styles); not in the engine drawing (the stair is a
  cut mass), and not once the treads blur. A learned detector reads stairs, and also spiral and L-shaped ones, robustly.
- **Semantics:** which room is which, exterior versus interior, what the scale bar says (the scale was given here).

So: ML is not needed for walls (position error about 1 cm) and, for clean, symbol-based plans, not for doors and
windows either. It earns its place for messy scans and photos, symbol variety, hairline-thin drawings and stairs.
A sensible plugin: this CV path as the default and fast path, plus a small learned symbol classifier on gap crops as the
fallback.

## Known limits of this prototype

- Ground truth: `teach.mjs` plans are boxes in rows around a hall (not much variety); the four hand plans add an L-shape
  and offsets. Walls are the room edges at 0.2 m; openings as the engine placed them.
- The stair truth rectangle follows the engine's own rule (full width up to 1 m against the east/north wall) and my renderer
  draws treads there, so it is a drawing convention, not something the engine's plan shows.
- The overlap scoring treats a door gap as covered wall (the tracer bridges gaps it calls openings).
- `teach.mjs` seeds 1007 and 1009 produce plans the engine refuses (a 0.5 m stair opening in a 0.46 m wall; a stair that
  needs 3.08 m of run in a room with 3.08 m); skipped, not fixed.
