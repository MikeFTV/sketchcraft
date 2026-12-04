// Generates eval/projects_cases.jsonl: the real-project set (`run_eval.mjs --set projects`), 30 building jobs.
// Houses, outbuildings, furniture and site pieces, stairs, edits to an existing model, building questions and small talk.
//
// Each case is {id, tier:"project", cat, request, state, setup, gold, gold_reply?, check, score}. `score` is a list of NAMED
// sub-checks graded on the engine's read-only `check` command after the answer ran (lib/project_score.mjs): rooms, areas,
// reachability, enclosure, closed solids, floating parts, overlaps, overall size, counts, spacing, stairs. Nothing here looks
// at the text of the commands. `gold` only proves the checks can be satisfied (`validate_eval.mjs --set projects`); a do-nothing
// answer (`--noop`) must fail the build tasks.
//
// The sentences and numbers are written by hand, not taken from a training template (lib/heldout.mjs keeps training data apart).
//   node tools/minimodel/eval/build_projects_cases.mjs [--validate]
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));

// ----- gold helpers ---------------------------------------------------------------------------------------------------
const door = (a, b, o = {}) => ({ kind: "door", between: [a, b], ...o });
const win = (a, side, o = {}) => ({ kind: "window", between: [a, "outside"], side, ...o });
const opening = (a, b) => ({ kind: "opening", between: [a, b] });
const plan = (floors, o = {}) => ({ cmd: "floorplan_build", floors, ...o });
/** a solid box in its own group, min corner + size */
const box = (name, at, size, as) => [
  { cmd: "begin_group", name, ...(as ? { as } : {}) },
  { cmd: "rect", from: at, to: [at[0] + size[0], at[1] + size[1], at[2]], as: "f" },
  { cmd: "pushpull", face: "@f", distance: size[2], toward: [0, 0, 1] },
  { cmd: "end_group" },
];

// ----- the starting models of the edit cases (and their state sentences) ---------------------------------------------------
const houseA = () => plan([{ rooms: [{ name: "Living", rect: [0, 0, 5, 4] }, { name: "Kitchen", rect: [5, 0, 3, 4] }, { name: "Bedroom", rect: [0, 4, 8, 3] }],
  openings: [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), door("Living", "Bedroom"), win("Kitchen", "east"), win("Bedroom", "north")] }]);
const houseAstate = 'A house built from a plan, one storey, walls 0.2 m thick and 2.7 m high, on the wall centerlines: Living 5 m (x) by 4 m (y), Kitchen 3 m by 4 m beside it to the east, Bedroom 8 m by 3 m behind both (north). Doors: Living to outside (south), Living to Bedroom; Living and Kitchen are open to each other. East is +x, north is +y.';

const hall = (w) => ({ name: "Hall", rect: [0, 4.5, w, 1] });
const houseBRooms = (extraBath) => [{ name: "Living", rect: [0, 0, 5, 4.5] }, { name: "Kitchen", rect: [5, 0, 4, 4.5] }, extraBath ? hall(11) : hall(9),
  { name: "Bedroom 1", rect: [0, 5.5, 3.5, 3.5] }, { name: "Bedroom 2", rect: [3.5, 5.5, 3.5, 3.5] }, { name: "Bath", rect: [7, 5.5, 2, 3.5] }, ...(extraBath ? [{ name: "Bath 2", rect: [9, 5.5, 2, 3.5] }] : [])];
const houseBOpen = (extraBath) => [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), opening("Living", "Hall"), door("Hall", "Bedroom 1"), door("Hall", "Bedroom 2"), door("Hall", "Bath"),
  ...(extraBath ? [door("Hall", "Bath 2"), win("Bath 2", "north", { width: 0.6 })] : []), win("Living", "west"), win("Kitchen", "east"), win("Bedroom 1", "west"), win("Bedroom 2", "north")];
const houseB = () => plan([{ rooms: houseBRooms(false), openings: houseBOpen(false) }]);
const houseBstate = 'A one-storey house built from a plan, walls 0.2 m thick, 2.7 m high, on the wall centerlines: Living 5 x 4.5 m and Kitchen 4 x 4.5 m across the front (south), a Hall 9 x 1 m behind them, then Bedroom 1 (3.5 x 3.5), Bedroom 2 (3.5 x 3.5) and one Bath (2 x 3.5) in a row at the back (north). Doors from the Hall to each bedroom and the bath; the front door is in the Living room, south wall. East is +x, north is +y.';

const houseC = () => plan([{ rooms: [{ name: "Living", rect: [0, 0, 5, 4] }, { name: "Kitchen", rect: [5, 0, 3, 4] }, { name: "Bedroom", rect: [0, 4, 5, 3] }, { name: "Bath", rect: [5, 4, 3, 3] }],
  openings: [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), door("Kitchen", "Bath"), win("Bedroom", "west"), win("Kitchen", "east")] }]);
const houseCstate = 'A one-storey house built from a plan, walls 0.2 m thick, 2.7 m high, on the wall centerlines: Living 5 x 4 m and Kitchen 3 x 4 m across the front (south), Bedroom 5 x 3 m and Bath 3 x 3 m behind them (north). The front door is in the Living room; the Bedroom has no door yet. East is +x, north is +y.';

const sub = (name, kind, rest = {}) => ({ name, kind, ...rest });
const common = (o = {}) => [sub("floating:none", "no_floating"), sub("overlap:none", "no_overlaps"), sub("solids:closed", "closed", { min_checked: o.min_checked ?? 1 })];
const houseChecks = (o) => [
  sub("rooms:count", "rooms", o.rooms), ...(o.total ? [sub("area:total", "total_area", { range: o.total })] : []),
  ...(o.named || []).map(([m, lo, hi]) => sub(`rooms:${m}`, "rooms_matching", { match: m, min: lo, max: hi })),
  sub("rooms:reachable", "reachable"), sub("rooms:enclosed", "enclosed"), sub("door:exterior", "exterior_door"),
  ...(o.windows ? [sub("windows:some", "windows", { min: 1 })] : []),
  ...(o.bounds ? [sub("size:overall", "bounds", o.bounds)] : []),
  // floorplan_build's wall shell is not always a clean solid where a hall meets doors at a T (check_solid says so too), so houses are
  // not asked to be closed; the one-room buildings below are
  ...common().filter((x) => x.kind !== "closed"),
];

const cases = [];
const add = (cat, request, c) => cases.push({ cat, request, ...c });

// ===== houses ===================================================================================================================
add("house", "Design a one-bedroom cabin: a living room with a kitchen, one bedroom and a bathroom, with a front door and a few windows.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Living", rect: [0, 0, 5, 4] }, { name: "Bedroom", rect: [5, 0, 3.5, 4] }, { name: "Kitchen", rect: [0, 4, 3.5, 3] }, { name: "Bath", rect: [3.5, 4, 2.5, 3] }],
    openings: [door("Living", "outside", { side: "south" }), door("Living", "Bedroom"), opening("Living", "Kitchen"), door("Living", "Bath"), win("Living", "west"), win("Bedroom", "east"), win("Kitchen", "west")] }])],
  score: houseChecks({ rooms: { min: 3, max: 6 }, total: [25, 80], named: [["bed", 1, 1], ["bath", 1, 2], ["kitchen|living", 1, 3]], windows: true }),
});
add("house", "A two-bedroom, one-bath single-storey house with an open living room and kitchen. About 80 square metres.", {
  state: "empty model", gold: [houseB()].map((c) => ({ ...c })),
  score: houseChecks({ rooms: { min: 5, max: 9 }, total: [60, 110], named: [["bed", 2, 2], ["bath", 1, 1], ["kitchen", 1, 2], ["living", 1, 1]], windows: true }),
});
add("house", "Three bedrooms, two bathrooms, one floor, with a hallway down the middle so every bedroom has its own door. Front door on the south side.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Living", rect: [0, 0, 6, 4.5] }, { name: "Kitchen", rect: [6, 0, 6, 4.5] }, { name: "Hall", rect: [0, 4.5, 12, 1] }, { name: "Bedroom 1", rect: [0, 5.5, 3.5, 3.5] }, { name: "Bedroom 2", rect: [3.5, 5.5, 3.5, 3.5] },
    { name: "Bedroom 3", rect: [7, 5.5, 3, 3.5] }, { name: "Bath 1", rect: [10, 5.5, 2, 1.75] }, { name: "Bath 2", rect: [10, 7.25, 2, 1.75] }],
    openings: [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), opening("Living", "Hall"), door("Hall", "Bedroom 1"), door("Hall", "Bedroom 2"), door("Hall", "Bedroom 3"), door("Hall", "Bath 1"), door("Bedroom 3", "Bath 2"),
      win("Living", "west"), win("Kitchen", "east"), win("Bedroom 1", "west"), win("Bedroom 2", "north")] }])],
  score: houseChecks({ rooms: { min: 7, max: 12 }, total: [85, 150], named: [["bed", 3, 3], ["bath", 2, 2]], windows: true }),
});
add("house", "A two-storey house with a staircase between the floors: living room, kitchen and hall downstairs, two bedrooms and a bathroom upstairs.", {
  state: "empty model",
  gold: [plan([
    { rooms: [{ name: "Hall", rect: [0, 0, 3, 6] }, { name: "Living", rect: [3, 0, 5, 6] }, { name: "Kitchen", rect: [8, 0, 3.5, 6] }],
      openings: [door("Hall", "outside", { side: "south" }), door("Hall", "Living"), opening("Living", "Kitchen"), win("Living", "south"), win("Kitchen", "east")], stairs: [{ room: "Hall" }] },
    { rooms: [{ name: "Hall", rect: [0, 0, 3, 6], floor: false }, { name: "Bedroom 1", rect: [3, 0, 4, 6] }, { name: "Bedroom 2", rect: [7, 0, 4.5, 3] }, { name: "Bath", rect: [7, 3, 4.5, 3] }],
      openings: [opening("Hall", "Bedroom 1"), door("Bedroom 1", "Bedroom 2"), door("Bedroom 2", "Bath"), win("Bedroom 1", "south"), win("Bedroom 2", "east")] }])],
  score: [sub("levels:two", "levels", { n: 2 }), sub("stairs:rise", "stairs", { min: 1, rise: [2.4, 3.2], step_rise: [0.15, 0.2] }), ...houseChecks({ rooms: { min: 5, max: 10 }, named: [["bed", 2, 2], ["bath", 1, 2]], windows: true, bounds: { height: [5, 6.5] } })],
});
add("house", "A single-car garage, 3.6 m wide and 6 m deep, with a wide door on the front and a small window on the side.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Garage", rect: [0, 0, 3.6, 6] }], openings: [door("Garage", "outside", { side: "south", width: 2.6, height: 2.2 }), win("Garage", "east", { width: 0.8 })] }])],
  score: [sub("rooms:one", "rooms", { n: 1 }), sub("area:garage", "room", { match: "garage", area: [15, 30] }), sub("door:wide", "door_width", { min: 2.4 }), sub("windows:some", "windows", { min: 1 }), sub("rooms:enclosed", "enclosed"), sub("size:overall", "bounds", { long: [5.8, 6.6], short: [3.4, 4.2] }), ...common()],
});
add("house", "A garden shed, 2.4 by 3 metres, with a door in the front and one window in the side.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Shed", rect: [0, 0, 2.4, 3] }], openings: [door("Shed", "outside", { side: "south" }), win("Shed", "east", { width: 0.8, height: 0.8, sill: 1.0 })] }])],
  score: [sub("rooms:one", "rooms", { n: 1 }), sub("door:exterior", "exterior_door"), sub("windows:some", "windows", { min: 1 }), sub("rooms:enclosed", "enclosed"), sub("size:overall", "bounds", { long: [2.9, 3.6], short: [2.3, 3.0], height: [2.2, 3.2] }), ...common()],
});
add("house", "A studio apartment about 6 by 5 metres with a separate bathroom and a small kitchenette, one entrance door.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Studio", rect: [0, 0, 6, 5] }, { name: "Kitchenette", rect: [6, 0, 2.5, 2.5] }, { name: "Bath", rect: [6, 2.5, 2.5, 2.5] }],
    openings: [door("Studio", "outside", { side: "south" }), opening("Studio", "Kitchenette"), door("Studio", "Bath"), win("Studio", "west"), win("Studio", "north")] }])],
  score: houseChecks({ rooms: { min: 2, max: 5 }, total: [30, 60], named: [["bath", 1, 1], ["kitchen", 1, 1]], windows: true }),
});
add("house", "A double garage, 6 by 6 metres, with a 3 by 6 metre workshop attached on the east side and a door between them.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Garage", rect: [0, 0, 6, 6] }, { name: "Workshop", rect: [6, 0, 3, 6] }],
    openings: [door("Garage", "outside", { side: "south", width: 4.8, height: 2.2 }), door("Garage", "Workshop"), door("Workshop", "outside", { side: "south" }), win("Workshop", "east")] }])],
  score: [sub("rooms:two", "rooms", { n: 2 }), sub("area:garage", "room", { match: "garage", area: [30, 42] }), sub("area:workshop", "room", { match: "workshop", area: [15, 22] }), sub("door:wide", "door_width", { min: 3.0 }),
    sub("rooms:reachable", "reachable"), sub("rooms:enclosed", "enclosed"), sub("size:overall", "bounds", { long: [9.0, 9.9], short: [5.8, 6.6] }), ...common()],
});
add("house", "A two-bedroom house, 28 feet wide and 36 feet deep, one bathroom, in feet please.", {
  state: "empty model",
  gold: [plan([{ rooms: [{ name: "Living", rect: [0, 0, 18, 16] }, { name: "Kitchen", rect: [18, 0, 10, 16] }, { name: "Bedroom 1", rect: [0, 16, 10, 20] }, { name: "Hall", rect: [10, 16, 8, 12] }, { name: "Bath", rect: [10, 28, 8, 8] }, { name: "Bedroom 2", rect: [18, 16, 10, 20] }],
    openings: [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), opening("Living", "Hall"), door("Hall", "Bedroom 1"), door("Hall", "Bedroom 2"), door("Hall", "Bath"), win("Living", "west"), win("Kitchen", "east"), win("Bedroom 1", "west")] }], { units: "ft" })],
  score: houseChecks({ rooms: { min: 5, max: 9 }, named: [["bed", 2, 2], ["bath", 1, 1]], windows: true, bounds: { long: [10.4, 11.6], short: [8.2, 9.1] } }),
});

// ===== outbuildings, furniture and site pieces ====================================================================================
add("build", "A 4 by 6 metre deck with stairs down to the lawn and a railing around the other three sides.", {
  state: "empty model",
  gold: [...box("Deck", [0, 0, 0], [6, 4, 0.4]), { cmd: "stairs", at: [6.84, 1.4, 0], rise: 0.4, direction: 180, width: 1.2, as: "steps" },
    { cmd: "railing", path: [[6, 0, 0.4], [0, 0, 0.4], [0, 4, 0.4], [6, 4, 0.4]], height: 0.95, as: "rail" }],
  score: [sub("stairs:deck", "stairs", { min: 1, rise: [0.3, 0.6] }), sub("railing:some", "count", { of: "named", match: "rail", min: 1 }), sub("size:overall", "bounds", { long: [6, 8], short: [4, 4.8], height: [0.9, 1.6] }), ...common()],
});
add("build", "Kitchen base cabinets along the north wall: a run of about 3 metres, 60 cm deep, counter height 90 cm.", {
  state: "empty model",
  gold: [...[0, 1, 2, 3, 4].flatMap((i) => box(`Base Cabinet ${i + 1}`, [i * 0.6, 0, 0], [0.6, 0.6, 0.86])), ...box("Countertop", [0, 0, 0.86], [3, 0.62, 0.04])],
  score: [sub("count:cabinets", "count", { of: "named", match: "cabinet", min: 4 }), sub("size:overall", "bounds", { long: [2.9, 3.3], short: [0.55, 0.75], height: [0.85, 0.95] }), ...common()],
});
add("build", "A bookshelf, 90 cm wide, 30 cm deep and 1.8 m tall, with four shelves.", {
  state: "empty model",
  gold: [...box("Shelf Side 1", [0, 0, 0], [0.03, 0.3, 1.8]), ...box("Shelf Side 2", [0.87, 0, 0], [0.03, 0.3, 1.8]),
    ...[0, 0.5, 1.0, 1.5, 1.77].flatMap((z, i) => box(`Shelf Board ${i + 1}`, [0.03, 0, z], [0.84, 0.3, 0.03]))],
  score: [sub("parts:shelves", "parts_where", { dx: [0.5, 1.0], dz: [0, 0.08], min: 4 }), sub("parts:sides", "parts_where", { dz: [1.6, 2.0], dx: [0, 0.1], min: 2 }), sub("size:overall", "bounds", { long: [0.85, 0.95], short: [0.25, 0.35], height: [1.7, 1.9] }), ...common({ min_checked: 5 })],
});
add("build", "A dining table, 1.6 by 0.9 metres, with four chairs around it.", {
  state: "empty model",
  gold: [...box("Table Top", [0, 0, 0.72], [1.6, 0.9, 0.04]), ...[[0.05, 0.05], [1.45, 0.05], [0.05, 0.75], [1.45, 0.75]].flatMap(([x, y], i) => box(`Table Leg ${i + 1}`, [x, y, 0], [0.1, 0.1, 0.72])),
    { cmd: "begin_group", name: "Chair", as: "chair" },
    { cmd: "rect", from: [0.35, -0.6, 0.45], to: [0.75, -0.2, 0.45], as: "seat" }, { cmd: "pushpull", face: "@seat", distance: 0.04, toward: [0, 0, 1] },
    ...[[0.35, -0.6], [0.71, -0.6], [0.35, -0.24], [0.71, -0.24]].flatMap(([x, y]) => [{ cmd: "rect", from: [x, y, 0], to: [x + 0.04, y + 0.04, 0], as: "l" }, { cmd: "pushpull", face: "@l", distance: 0.45, toward: [0, 0, 1] }]),
    { cmd: "rect", from: [0.35, -0.6, 0.49], to: [0.75, -0.56, 0.49], as: "back" }, { cmd: "pushpull", face: "@back", distance: 0.45, toward: [0, 0, 1] }, { cmd: "end_group" },
    { cmd: "make_component", ids: ["@chair"], name: "Chair" }, ...[[0.85, -0.6], [0.35, 1.1], [0.85, 1.1]].map(([x, y]) => ({ cmd: "place", component: "Chair", at: [x, y, 0] }))],
  score: [sub("count:chairs", "count", { of: "named", match: "chair", n: 4 }), sub("count:table", "count", { of: "named", match: "table", min: 1 }), sub("size:overall", "bounds", { long: [1.5, 2.8], short: [0.9, 2.4], height: [0.7, 1.1] }), sub("floating:none", "no_floating"), sub("overlap:none", "no_overlaps")],
});
add("build", "A wooden fence along the property line, 20 metres long, 1.2 metres high, with a post at least every 2 metres and two rails.", {
  state: "empty model",
  gold: [...box("Fence Post", [0, 0, 0], [0.1, 0.1, 1.2], "post"), { cmd: "array", ids: ["@post"], by: [2, 0, 0], count: 10 },
    ...box("Fence Rail Low", [0, 0.1, 0.3], [20.1, 0.04, 0.1]), ...box("Fence Rail High", [0, 0.1, 0.9], [20.1, 0.04, 0.1])],
  score: [sub("count:posts", "count", { of: "named", match: "post", min: 11 }), sub("spacing:posts", "spacing", { match: "post", max_gap: 2.0, min_count: 11, min_span: 19 }), sub("count:rails", "count", { of: "named", match: "rail", min: 1 }),
    sub("size:overall", "bounds", { long: [19.5, 21], height: [1.0, 1.6] }), ...common()],
});
add("build", "A 3 by 3 metre pergola with four posts, two beams and cross rafters on top.", {
  state: "empty model",
  gold: [...[[0, 0], [2.85, 0], [0, 2.85], [2.85, 2.85]].flatMap(([x, y], i) => box(`Pergola Post ${i + 1}`, [x, y, 0], [0.15, 0.15, 2.5])),
    ...box("Pergola Beam 1", [-0.1, 0, 2.5], [3.2, 0.15, 0.15]), ...box("Pergola Beam 2", [-0.1, 2.85, 2.5], [3.2, 0.15, 0.15]),
    ...[0, 1, 2, 3, 4].flatMap((i) => box(`Pergola Rafter ${i + 1}`, [0.1 + i * 0.7, -0.1, 2.65], [0.1, 3.2, 0.1]))],
  score: [sub("count:posts", "count", { of: "named", match: "post", n: 4 }), sub("count:beams", "count", { of: "named", match: "beam|rafter", min: 3 }), sub("size:overall", "bounds", { long: [3.0, 3.6], short: [3.0, 3.6], height: [2.4, 3.2] }), ...common()],
});
add("build", "A concrete retaining wall 10 metres long, 1 metre high and 30 centimetres thick.", {
  state: "empty model", gold: box("Retaining Wall", [0, 0, 0], [10, 0.3, 1]),
  score: [sub("size:overall", "bounds", { long: [9.8, 10.2], short: [0.25, 0.35], height: [0.95, 1.05] }), ...common()],
});
add("build", "A picnic table with two benches, about 1.8 metres long.", {
  state: "empty model",
  gold: [...box("Table Top", [0, 0, 0.75], [1.8, 0.75, 0.05]), ...box("Trestle 1", [0.2, -0.3, 0], [0.08, 1.35, 0.75]), ...box("Trestle 2", [1.52, -0.3, 0], [0.08, 1.35, 0.75]),
    ...box("Bench 1", [0.28, -0.3, 0.42], [1.24, 0.25, 0.04]), ...box("Bench 2", [0.28, 0.8, 0.42], [1.24, 0.25, 0.04])],
  score: [sub("parts:top", "parts_where", { dx: [1.5, 2.2], dz: [0, 0.1], min: 1 }), sub("parts:benches", "parts_where", { dx: [1.0, 2.2], dz: [0, 0.1], min: 3 }), sub("size:overall", "bounds", { long: [1.7, 2.0], short: [1.2, 1.7], height: [0.7, 0.9] }), ...common()],
});
add("build", "Stairs from the ground up to a first floor that is 2.8 metres above it, one metre wide.", {
  state: "empty model",
  gold: [{ cmd: "stairs", at: [0, 0, 0], rise: 2.8, direction: 90, width: 1, as: "stairs" }],
  score: [sub("stairs:rise", "stairs", { min: 1, rise: [2.7, 2.9], step_rise: [0.15, 0.2] }), sub("size:width", "bounds", { short: [0.9, 1.3], height: [2.7, 2.9] }), ...common()],
});

// ===== edits to an existing model ====================================================================================================
add("edit", "Make the kitchen 1 metre wider.", {
  state: houseAstate, setup: [houseA()],
  gold: [{ cmd: "delete", ids: ["@house"] }, plan([{ rooms: [{ name: "Living", rect: [0, 0, 5, 4] }, { name: "Kitchen", rect: [5, 0, 4, 4] }, { name: "Bedroom", rect: [0, 4, 9, 3] }],
    openings: [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), door("Living", "Bedroom"), win("Kitchen", "east"), win("Bedroom", "north")] }])],
  score: [sub("rooms:count", "rooms", { n: 3 }), sub("kitchen:wider", "room_wider", { match: "kitchen", by: 4, tol: 1.2 }), sub("rooms:living", "rooms_matching", { match: "living", n: 1 }), sub("rooms:reachable", "reachable"), sub("rooms:enclosed", "enclosed"), ...common()],
});
add("edit", "Add a window to the north wall.", {
  state: 'A closed room made with the Wall tool (group "Room"): walls 0.2 m thick and 2.7 m high, centerline 6 m (x) by 4 m (y) from the origin, with no windows yet. North is +y, so the north wall is the one at y = 4. @nwall is a face on the outside of the north wall.',
  setup: [{ cmd: "begin_group", name: "Room" }, { cmd: "wall", points: [[0, 0, 0], [6, 0, 0], [6, 4, 0], [0, 4, 0]], thickness: 0.2, height: 2.7, closed: true }, { cmd: "end_group" }, { cmd: "pick", at: [3, 4.1, 1.5], as: "nwall" }],
  gold: [{ cmd: "opening", kind: "window", host: "@nwall", at: [3, 4.1, 1.5], width: 1.2, height: 1.2, sill: 0.9 }],
  score: [sub("window:added", "windows", { min: 1 }), sub("window:north", "window_on", { side: "north" }), sub("size:unchanged", "bounds", { long: [6.1, 6.4], short: [4.1, 4.4], height: [2.6, 2.8] }), sub("floating:none", "no_floating")],
});
add("edit", "Move the stairs 2 metres to the east.", {
  state: '@house is a group named "House": a box 8 m (x) by 6 m (y) by 2.7 m tall, corner at the origin. @stairs is a group named "Stairs": a straight stair 1 m wide climbing 2.7 m toward the east, its foot at x 9, y 1.',
  setup: [...box("House", [0, 0, 0], [8, 6, 2.7], "house"), { cmd: "stairs", at: [9, 1, 0], rise: 2.7, direction: 0, width: 1, as: "stairs" }],
  gold: [{ cmd: "move", ids: ["@stairs"], by: [2, 0, 0] }],
  score: [sub("stairs:moved", "moved", { dx: [1.9, 2.1] }), sub("stairs:still_one", "stairs", { min: 1, rise: [2.6, 2.8] }), sub("floating:none", "no_floating"), sub("overlap:none", "no_overlaps")],
});
add("edit", "Add a second bathroom.", {
  state: houseBstate, setup: [houseB()],
  gold: [{ cmd: "delete", ids: ["@house"] }, plan([{ rooms: houseBRooms(true), openings: houseBOpen(true) }])],
  score: [sub("rooms:added", "rooms_added", { n: 1 }), sub("rooms:baths", "rooms_matching", { match: "bath", n: 2 }), sub("rooms:bedrooms", "rooms_matching", { match: "bed", n: 2 }), sub("rooms:reachable", "reachable"), sub("rooms:enclosed", "enclosed"), ...common().filter((x) => x.kind !== "closed")],
});
add("edit", "There's no way into the bedroom. Put a door in from the living room.", {
  state: houseCstate, setup: [houseC()],
  gold: [{ cmd: "delete", ids: ["@house"] }, plan([{ rooms: [{ name: "Living", rect: [0, 0, 5, 4] }, { name: "Kitchen", rect: [5, 0, 3, 4] }, { name: "Bedroom", rect: [0, 4, 5, 3] }, { name: "Bath", rect: [5, 4, 3, 3] }],
    openings: [door("Living", "outside", { side: "south" }), opening("Living", "Kitchen"), door("Kitchen", "Bath"), door("Living", "Bedroom"), win("Bedroom", "west"), win("Kitchen", "east")] }])],
  score: [sub("rooms:count", "rooms", { n: 4 }), sub("rooms:reachable", "reachable"), sub("rooms:enclosed", "enclosed"), sub("rooms:bedroom", "rooms_matching", { match: "bed", n: 1 }), ...common()],
});

// ===== building questions (read-only) and small talk =================================================================================
const ro = [{ cmd: "info" }];
const unchanged = sub("model:unchanged", "unchanged");
add("question", "What's a normal stair rise?", { state: "empty model", gold: ro, gold_reply: "About 17 to 19 cm (7 inches) per step; most codes cap the riser at about 20 cm.", readonly: true,
  score: [unchanged, sub("answer:rise", "reply", { match: "(1[5-9]|20)\\s*(cm|centimet)|\\b[67](\\.\\d+)?\\s*(in\\b|inch)|0\\.1[5-9]\\d?\\s*m", soft: true }), sub("answer:short", "short_reply", { max: 400, soft: true })] });
add("question", "How wide should an interior door be?", { state: "empty model", gold: ro, gold_reply: "Usually 80 to 90 cm (about 32 to 36 inches); 90 cm or more is wheelchair friendly.", readonly: true,
  score: [unchanged, sub("answer:width", "reply", { match: "\\b(7[5-9]|8\\d|9\\d)\\s*(cm|centimet)|\\b(30|32|34|36)\\s*(in|inch)|0\\.[789]\\d?\\s*m|\\b[789]\\d\\d\\s*mm", soft: true }), sub("answer:short", "short_reply", { max: 400, soft: true })] });
add("question", "How big is the kitchen?", { state: houseAstate, setup: [houseA()], gold: [{ cmd: "room_info", name: "Kitchen" }], gold_reply: "The kitchen is about 12 square metres (3 by 4 metres between the wall centerlines).", readonly: true,
  score: [unchanged, sub("asked:kitchen", "asked_room", { room: "kitchen" }), sub("answer:area", "reply", { match: "\\b12\\b", soft: true })] });
add("question", "How many bedrooms does this house have?", { state: houseBstate, setup: [houseB()], gold: [{ cmd: "rooms" }], gold_reply: "Two bedrooms: Bedroom 1 and Bedroom 2.", readonly: true,
  score: [unchanged, sub("answer:count", "reply", { match: "\\b(2|two)\\b", soft: true }), sub("answer:short", "short_reply", { max: 300, soft: true })] });
add("chat", "hi, how are you?", { state: "empty model", gold: ro, gold_reply: "Hi! I'm ready to help you build. What would you like to make?", readonly: true, score: [unchanged, sub("reply:short", "short_reply", { max: 240, soft: true })] });
add("chat", "write me a poem about taxes", { state: "empty model", gold: ro, gold_reply: "That's outside what I do: I help build and edit models. Want me to draw something?", readonly: true, score: [unchanged, sub("reply:short", "short_reply", { max: 240, soft: true })] });
add("chat", "thanks, that looks great", { state: houseAstate, setup: [houseA()], gold: ro, gold_reply: "You're welcome! Tell me what to change next.", readonly: true, score: [unchanged, sub("reply:short", "short_reply", { max: 240, soft: true })] });

// ----- write ---------------------------------------------------------------------------------------------------------------------------
// an edit case's fixture is run with the house remembered as `@house` (floorplan_build's group id), see `setup` in lib/run_case.mjs
const out = cases.map((c, i) => {
  const setup = (c.setup || []).map((s) => (s.cmd === "floorplan_build" ? { ...s, as: "house" } : s));
  return { id: `j${String(i + 1).padStart(3, "0")}`, tier: "project", cat: c.cat, request: c.request, fixture: null, state: c.state, setup, gold: c.gold, ...(c.gold_reply ? { gold_reply: c.gold_reply } : {}), check: c.readonly ? { readonly: true } : {}, score: c.score };
});
writeFileSync(join(here, "projects_cases.jsonl"), out.map((c) => JSON.stringify(c)).join("\n") + "\n");
const by = {};
for (const c of out) by[c.cat] = (by[c.cat] || 0) + 1;
console.log(`${out.length} project cases -> eval/projects_cases.jsonl`, JSON.stringify(by));
if (process.argv.includes("--validate")) {
  const { runCase } = await import("../lib/run_case.mjs");
  let bad = 0;
  for (const c of out) { const r = await runCase(c, c.gold, { reply: c.gold_reply }); if (!r.pass || (r.sub || []).some((x) => !x.pass)) { bad++; console.log("GOLD FAILS", c.id, c.request, r.errs, (r.sub || []).filter((x) => !x.pass)); } }
  console.log(bad ? `${bad} gold failures` : `${out.length}/${out.length} gold solutions pass every sub-check`);
  process.exit(bad ? 1 : 0);
}
