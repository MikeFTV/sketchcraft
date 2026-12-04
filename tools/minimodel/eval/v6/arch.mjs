// v6 held-out eval cases, area "arch": openings, parts that remember settings, railings and trim, levels, section planes,
// door swings, axes, IFC classes, attributes, solid checks and repair, print checks, purge, terrain. Hand-written from the
// engine's behaviour, never from training templates (their fixtures differ in size, names and wording).
const r4 = (v) => +(+v).toFixed(4), fmt = (v) => String(+(+v).toFixed(3));
export const CASES = [];
const add = (tier, request, fx, gold, check) => CASES.push({ tier, request, fx, gold, check });
const doc = (...expect) => ({ doc: true, expect });
const N = { south: [0, 1, 0], north: [0, -1, 0], west: [1, 0, 0], east: [-1, 0, 0] };
const OPEN = (name, side, c, z, surf) => ({ cmd: { cmd: "parts" }, expect: [{ path: "parts", op: "part_center", value: { name, center: side === "south" || side === "north" ? [c, surf, z] : [surf, c, z], tol: 0.12 } }] });

// a hall: closed walls, 7 x 5 m (centerline), 2.6 m high, 0.2 m thick
const hallSetup = [{ cmd: "wall", points: [[0, 0, 0], [7, 0, 0], [7, 5, 0], [0, 5, 0]], thickness: 0.2, height: 2.6, closed: true, as: "wall" }, { cmd: "pick", at: [3.5, -0.1, 1.3], as: "south" }, { cmd: "pick", at: [3.5, 5.1, 1.3], as: "north" }, { cmd: "pick", at: [-0.1, 2.5, 1.3], as: "west" }, { cmd: "pick", at: [7.1, 2.5, 1.3], as: "east" }];
const hallDesc = `@wall is a group named "Wall": a closed room of walls 0.2 m thick and 2.6 m high, its centerline running from the origin to x 7, y 5. @south, @north, @west and @east are the outside faces of its four walls.`;
const hall = { kind: "hallv6", setup: hallSetup, desc: hallDesc };
const hallWD = {
  kind: "hallv6wd",
  setup: [...hallSetup, { cmd: "opening", kind: "window", host: "@north", at: [2, 5.1, 1.6], width: 1.4, height: 1, sill: 1.1, as: "win" }, { cmd: "opening", kind: "door", host: "@east", at: [7.1, 1.5, 1.05], width: 0.9, height: 2.1, as: "dr" }],
  desc: hallDesc + " @win is a window in the north wall: 1.4 m wide, 1 m high, sill 1.1 m, centered 2 m along the wall from the origin side. @dr is a door in the east wall: 0.9 m wide, 2.1 m high, centered 1.5 m along the wall from the origin side.",
};

add("easy", "add a 1 m wide, 1 m high window to the south wall with its left edge 3 m from the west end, sill at 80 cm", hall,
  [{ cmd: "opening", kind: "window", host: "@south", at: [3.5, -0.1, 1.3], width: 1, height: 1, sill: 0.8 }],
  { parts: [{ name: "window", size: [1, 1, 0.08], tol: 0.04 }], probes: [OPEN("Window", "south", 3.5, 1.3, -0.1)] });
add("medium", "I'd like a front-style door centered on the east wall, 1 m wide and 2.1 m tall", hall,
  [{ cmd: "opening", kind: "door", host: "@east", at: [7.1, 2.5, 1.05], width: 1, height: 2.1 }],
  { parts: [{ name: "door", size: [1, 2.1, 0.11], tol: 0.05 }], probes: [OPEN("Door", "east", 2.5, 1.05, 7.1)] });
add("hard", "north wall: a 1.6 m by 1.2 m window whose middle is 5 m from the west end (sill 0.9 m); west wall: a 0.8 m by 2 m door in the middle", hall,
  [{ cmd: "opening", kind: "window", host: "@north", at: [5, 5.1, 1.5], width: 1.6, height: 1.2, sill: 0.9 }, { cmd: "opening", kind: "door", host: "@west", at: [-0.1, 2.5, 1], width: 0.8, height: 2 }],
  { parts: [{ name: "window", size: [1.6, 1.2, 0.08], tol: 0.04 }, { name: "door", size: [0.8, 2, 0.11], tol: 0.05 }], probes: [OPEN("Window", "north", 5, 1.5, 5.1), OPEN("Door", "west", 2.5, 1, -0.1)] });
add("hard", "build a 6 by 4 meter room with 2.5 m walls and a 0.9 m wide, 2 m high door in the middle of its south wall", null,
  [{ cmd: "wall", points: [[0, 0, 0], [6, 0, 0], [6, 4, 0], [0, 4, 0]], height: 2.5, closed: true }, { cmd: "pick", at: [3, -0.1, 1.25], as: "south" }, { cmd: "opening", kind: "door", host: "@south", at: [3, -0.1, 1], width: 0.9, height: 2 }],
  { parts: [{ name: "door", size: [0.9, 2, 0.11], tol: 0.05 }], bbox: { size: [6.2, 4.2, 2.5], tol: 0.35 }, probes: [OPEN("Door", "south", 3, 1, -0.1)] });
add("medium", "stretch the window out to 2 m wide", hallWD,
  [{ cmd: "opening_edit", instance: "@win", width: 2 }],
  { parts: [{ name: "window", size: [2, 1, 0.08], tol: 0.04 }], probes: [{ cmd: { cmd: "opening_info", instance: "@win" }, expect: [{ path: "width", op: "approx", value: 2, tol: 0.03 }, { path: "height", op: "approx", value: 1, tol: 0.03 }] }] });
add("medium", "the window sill should be 50 cm instead and the door should be 2.3 m high", hallWD,
  [{ cmd: "opening_edit", instance: "@win", sill: 0.5 }, { cmd: "opening_edit", instance: "@dr", height: 2.3 }],
  { parts: [{ name: "door", size: [0.9, 2.3, 0.11], tol: 0.05 }], probes: [{ cmd: { cmd: "opening_info", instance: "@win" }, expect: [{ path: "sill", op: "approx", value: 0.5, tol: 0.03 }] }, { cmd: { cmd: "opening_info", instance: "@dr" }, expect: [{ path: "height", op: "approx", value: 2.3, tol: 0.03 }] }] });
add("easy", "what's the height of the door?", hallWD, [{ cmd: "opening_info", instance: "@dr" }], { readonly: true });

const strips = { kind: "planv6", setup: [{ cmd: "begin_group", name: "imported", as: "imported" }, { cmd: "polygon", points: [[0, 0, 0], [8, 0, 0], [8, 0.2, 0], [0, 0.2, 0]] }, { cmd: "polygon", points: [[0, 5, 0], [8, 5, 0], [8, 5.2, 0], [0, 5.2, 0]] }, { cmd: "end_group" }], desc: `@imported is a group named "imported": a flat plan, two thin wall strips (0.2 m wide) lying at z 0, nothing standing yet. Its overall footprint is x 0..8, y 0..5.2.` };
add("medium", "stand the imported plan's walls up, 2.8 m high", strips, [{ cmd: "raise_walls", group: "@imported", height: 2.8 }], { bbox: { size: [8, 5.2, 2.8], tol: 0.08 }, faces: { min: 12 } });

const twoFl = { kind: "floorsv6", trusted: true, setup: [{ cmd: "floorplan_build", floors: [{ level: 0, rooms: [{ name: "Hall", rect: [0, 0, 6, 5] }] }, { level: 1, rooms: [{ name: "Attic", rect: [0, 0, 6, 5] }] }, { level: 2, rooms: [{ name: "Roof room", rect: [0, 0, 6, 5] }] }], wall_height: 2.9 }], desc: "The model is a 3-storey house built from a room plan (6 by 5 m rooms, 2.9 m wall height on every floor)." };
add("easy", "where does each storey of the building start, height-wise?", twoFl, [{ cmd: "levels" }], { readonly: true });

const cutBox = (extra = [], tail = "") => ({ kind: "cutv6" + extra.length, setup: [{ cmd: "begin_group", name: "block", as: "block" }, { cmd: "rect", from: [0, 0, 0], to: [6, 4, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 3, as: "top" }, { cmd: "end_group" }, ...extra.map((e) => ({ cmd: "section_plane", name: e.name, origin: e.origin, normal: e.normal }))], desc: `@block is a group named "block": a box 6 m (x) by 4 m (y) by 3 m tall, one corner at the origin. @top is its top face.` + extra.map((e, i) => ` It has a section plane named "${e.name}" (id ${28 + i}) through ${e.d} keeping the ${e.k} side.`).join("") + (extra.length ? ` The active cut is "${extra.at(-1).name}".` : "") });
add("medium", "slice the block at y = 1.5 and keep the north part", cutBox(),
  [{ cmd: "section_plane", origin: [0, 1.5, 0], normal: [0, 1, 0] }],
  { probes: [doc({ path: "sections", op: "len", value: 1 }, { path: "sections.0.origin.1", op: "approx", value: 1.5, tol: 0.02 }, { path: "sections.0.normal", op: "approx", value: [0, 1, 0], tol: 0.01 })] });
add("hard", "make a plan cut called ground floor 1.2 m above the ground showing what is underneath", cutBox(),
  [{ cmd: "section_plane", name: "ground floor", origin: [0, 0, 1.2], normal: [0, 0, -1] }],
  { probes: [doc({ path: "sections", find: { name: "ground floor" }, get: "normal", op: "approx", value: [0, 0, -1], tol: 0.01 }, { path: "sections.0.origin.2", op: "approx", value: 1.2, tol: 0.02 })] });
const sc1 = cutBox([{ name: "elev", origin: [2, 0, 0], normal: [1, 0, 0], d: "x = 2", k: "+x" }]);
add("medium", "rename the section to side view", sc1, [{ cmd: "section_edit", id: 28, name: "side view" }], { probes: [doc({ path: "sections", find: { name: "side view" }, get: "normal", op: "approx", value: [1, 0, 0], tol: 0.01 })] });
add("medium", "push the cut over to x = 4.5", sc1, [{ cmd: "section_edit", id: 28, origin: [4.5, 0, 0] }], { probes: [doc({ path: "sections.0.origin.0", op: "approx", value: 4.5, tol: 0.02 })] });
const sc2 = cutBox([{ name: "alpha", origin: [2, 0, 0], normal: [1, 0, 0], d: "x = 2", k: "+x" }, { name: "beta", origin: [0, 1, 0], normal: [0, -1, 0], d: "y = 1", k: "-y" }]);
add("medium", "I don't need the alpha cut any more", sc2, [{ cmd: "section_edit", id: 28, delete: true }], { probes: [doc({ path: "sections", op: "len", value: 1 }, { path: "sections.0.name", op: "eq", value: "beta" })] });
add("easy", "go back to showing the full model without any cut", sc2, [{ cmd: "section_off" }], { probes: [doc({ path: "sections", op: "len", value: 2 }, { path: "activeSection", op: "null" })] });

add("medium", "illustrate a 1 m door swing for a plan: the hinge is at (3, 2), the latch at (3, 3), and it opens toward the west", null,
  [{ cmd: "door_swing", hinge: [3, 2, 0], strike: [3, 3, 0], toward: [2.5, 2, 0] }],
  { probes: [doc({ path: "swings.0.hinge", op: "approx", value: [3, 2, 0], tol: 0.02 }, { path: "swings.0.from", op: "approx", value: [3, 3, 0], tol: 0.02 }, { path: "swings.0.to", op: "approx", value: [2, 2, 0], tol: 0.02 })] });
const dwall = { kind: "hallv6d", setup: [...hallSetup, { cmd: "opening", kind: "door", host: "@south", at: [2, -0.1, 1.05], width: 1, height: 2.1, as: "dr" }], desc: hallDesc + " @dr is a door in the south wall: 1 m wide, 2.1 m high, centered 2 m along the wall from the origin side." };
add("hard", "plan view of the south door: hinge on its east jamb, opening into the room", dwall,
  [{ cmd: "door_swing", hinge: [2.5, 0, 0], strike: [1.5, 0, 0], toward: [2.5, 0.5, 0] }],
  { probes: [doc({ path: "swings.0.hinge", op: "approx", value: [2.5, 0, 0], tol: 0.05 }, { path: "swings.0.from", op: "approx", value: [1.5, 0, 0], tol: 0.05 }, { path: "swings.0.to", op: "approx", value: [2.5, 1, 0], tol: 0.05 })] });

const turned = { kind: "turnedv6", setup: [{ cmd: "begin_group", name: "kiosk", as: "kiosk" }, { cmd: "rect", from: [0, 0, 0], to: [5, 4, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 2, as: "top" }, { cmd: "end_group" }, { cmd: "rotate", ids: ["@kiosk"], center: [0, 0, 0], axis: [0, 0, 1], angle: 45 }, { cmd: "pick", at: [1.7678, 1.7678, 1], as: "front" }],
  desc: `@kiosk is a group named "kiosk": a box 5 m by 4 m by 2 m tall, turned 45 degrees about the origin. @front, @right, @back and @left are its four side faces (front faces the direction -y before it was turned, right +x, back +y, left -x).` };
// pick the true front-face centre: (2.5, 0, 1) rotated 45 degrees = (1.7678, 1.7678, 1)
turned.setup = [...turned.setup.slice(0, 5), { cmd: "pick", at: [1.7678, 1.7678, 1], as: "front" }];
add("medium", "align the axes with the front face of the kiosk", turned, [{ cmd: "align_axes", face: "@front" }], { probes: [doc({ path: "axes.1", op: "approx", value: [0.7071, 0.7071, 0], tol: 0.02 }, { path: "axes.2", op: "approx", value: [0, 0, 1], tol: 0.02 })] });

const stairFx = { kind: "stairv6", setup: [{ cmd: "stairs", at: [0, 0, 0], rise: 2.4, direction: 90, width: 1.1, as: "steps" }], desc: `@steps is a group named "Stairs": a straight stair going up 2.4 m toward +y, 1.1 m wide, with no railing.` };
add("medium", "put railings on both sides of the stairs, 1 m high", stairFx, [{ cmd: "rebuild", group: "@steps", set: { railing: "both", rail_height: 1 } }], { probes: [{ cmd: { cmd: "part_info", group: "@steps" }, expect: [{ path: "settings.railing", op: "eq", value: "both" }, { path: "settings.rail_height", op: "approx", value: 1, tol: 0.01 }] }] });
const wallFx = { kind: "wallv6", setup: [{ cmd: "wall", points: [[0, 0, 0], [6, 0, 0]], thickness: 0.2, height: 2.4, as: "fence" }], desc: `@fence is a group named "Wall": a wall that remembers its settings (height 2.4 m, thickness 0.2 m), 6 m long.` };
add("medium", "I'd like the wall 3.2 m tall and a bit thicker, 35 cm", wallFx, [{ cmd: "rebuild", group: "@fence", set: { height: 3.2, thickness: 0.35 } }], { probes: [{ cmd: { cmd: "part_info", group: "@fence" }, expect: [{ path: "settings.height", op: "approx", value: 3.2, tol: 0.01 }, { path: "settings.thickness", op: "approx", value: 0.35, tol: 0.005 }] }] });
const roofFx = { kind: "roofv6", setup: [{ cmd: "rect", from: [0, 0, 2.5], to: [8, 5, 2.5], as: "rf" }, { cmd: "roof", face: "@rf", kind: "gable", pitch: 22, as: "lid" }], desc: `@lid is a group named "Gable roof": a gable roof with a 22 degree pitch over a 8 by 5 m footprint at z 2.5.` };
add("medium", "steeper roof please: 38 degrees, and make it a hip", roofFx, [{ cmd: "rebuild", group: "@lid", set: { pitch: 38, style: "hip" } }], { probes: [{ cmd: { cmd: "part_info", group: "@lid" }, expect: [{ path: "settings.pitch", op: "approx", value: 38, tol: 0.01 }, { path: "settings.style", op: "eq", value: "hip" }] }] });
add("easy", "which settings is the roof built from?", roofFx, [{ cmd: "part_info", group: "@lid" }], { readonly: true });

add("medium", "a 5 m railing from (1, 1) running north at ground level, 1.1 m high with posts every 1.25 m", null,
  [{ cmd: "railing", path: [[1, 1, 0], [1, 6, 0]], height: 1.1, post_spacing: 1.25 }],
  { bbox: { size: [0.06, 5.06, 1.1], min: [0.97, 0.97, 0], tol: 0.1 }, reply: [{ key: "posts", approx: 5, tol: 0.5 }] });
const deckFx = { kind: "deckv6", setup: [{ cmd: "begin_group", name: "patio", as: "patio" }, { cmd: "rect", from: [2, 1, 0], to: [6, 4, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 0.4 }, { cmd: "end_group" }], desc: `@patio is a group named "patio": a flat slab 4 m (x) by 3 m (y), its corner at x 2, y 1, with its top at z 0.4.` };
add("hard", "enclose the patio with a continuous guard rail, 1 m tall", deckFx, [{ cmd: "railing", path: [[2, 1, 0.4], [6, 1, 0.4], [6, 4, 0.4], [2, 4, 0.4]], closed: true, height: 1 }], { bbox: { min: [1.97, 0.97, null], max: [6.03, 4.03, 1.4], tol: 0.12 }, groups: { name: "railing", min: 1 } });
add("medium", "add crown moulding around the top of a 5 m by 4 m room at 2.6 m, starting at the origin corner", null,
  [{ cmd: "profile_sweep", path: [[0, 0, 2.6], [5, 0, 2.6], [5, 4, 2.6], [0, 4, 2.6]], profile: "crown_trim", closed: true }],
  { bbox: { min: [0, 0, null], max: [5, 4, null], tol: 0.25 }, groups: { n: 1, name: "crown" } });

const beams = { kind: "classv6", setup: [...[["lintel", 0], ["pillar", 6], ["floor_slab", 12]].flatMap(([n, x]) => [{ cmd: "begin_group", name: n, as: n }, { cmd: "rect", from: [x, 0, 0], to: [x + 3, 1, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 0.5 }, { cmd: "end_group" }])], desc: `@lintel is a group named "lintel". @pillar is a group named "pillar". @floor_slab is a group named "floor_slab".` };
add("easy", "the pillar is a column in IFC terms", beams, [{ cmd: "classify", ids: ["@pillar"], class: "IfcColumn" }], { probes: [doc({ path: "classList", op: "eq", value: ["IfcColumn"] })] });
add("medium", "tag the lintel as a beam and the floor_slab as a slab for IFC", beams, [{ cmd: "classify", ids: ["@lintel"], class: "IfcBeam" }, { cmd: "classify", ids: ["@floor_slab"], class: "IfcSlab" }], { probes: [doc({ path: "classList", op: "eq", value: ["IfcBeam", "IfcSlab"] })] });
const inst = { kind: "instv6", setup: [{ cmd: "begin_group", name: "tv_src", as: "tv_src" }, { cmd: "rect", from: [0, 0, 0], to: [1.2, 0.4, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 0.7 }, { cmd: "end_group" }, { cmd: "make_component", ids: ["@tv_src"], name: "tv_unit", as: "tv_unit" }], desc: `@tv_unit is a component instance named "tv_unit".` };
add("medium", "give the tv_unit a finish of walnut and 2 doors", inst, [{ cmd: "set_attrs", id: "@tv_unit", attrs: { finish: "walnut", doors: "2" } }], { probes: [doc({ path: "attrs", op: "eq", value: [{ doors: "2", finish: "walnut" }] })] });
const orphan = { kind: "orphanv6", setup: [...[["lamp", 0], ["chair", 3]].flatMap(([n, x]) => [{ cmd: "begin_group", name: n + "_src", as: n + "_src" }, { cmd: "rect", from: [x, 0, 0], to: [x + 1, 1, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 1 }, { cmd: "end_group" }, { cmd: "make_component", ids: [`@${n}_src`], name: n, as: n }]), { cmd: "delete", ids: ["@lamp"] }], desc: `The model had components "lamp" and "chair"; every placement of "lamp" was deleted. @chair is still placed.` };
add("easy", "throw away component definitions that aren't placed anywhere", orphan, [{ cmd: "purge" }], { probes: [{ cmd: { cmd: "components" }, expect: [{ path: "components", op: "len", value: 1 }] }] });

const shell = { kind: "shellv6", setup: [{ cmd: "begin_group", name: "tank", as: "tank" }, { cmd: "rect", from: [0, 0, 0], to: [3, 2, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 1.2, as: "top" }, { cmd: "end_group" }, { cmd: "delete", ids: ["@top"] }], desc: `@tank is a group named "tank": a box 3 m (x) by 2 m (y) by 1.2 m tall, one corner at the origin. Its top face was deleted, so it is open at the top.` };
add("easy", "will the tank hold water, i.e. is it sealed?", shell, [{ cmd: "check_solid", ids: ["@tank"] }], { readonly: true });
add("medium", "seal up the tank", shell, [{ cmd: "fix_model", ids: ["@tank"] }], { probes: [{ cmd: { cmd: "check_solid" }, expect: [{ path: "solid", op: "eq", value: true }] }], faces: { min: 6, max: 6 } });
add("medium", "report what the model repair would do to the tank, without doing it", shell, [{ cmd: "fix_model", dry_run: true }], { readonly: true, probes: [{ cmd: { cmd: "check_solid" }, expect: [{ path: "solid", op: "eq", value: false }] }], faces: { min: 5, max: 5 }, reply: [{ key: "changes", approx: 1, tol: 0.5 }] });
const pc = { kind: "printv6", setup: [{ cmd: "begin_group", name: "knob", as: "knob" }, { cmd: "rect", from: [0, 0, 0], to: [0.035, 0.035, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 0.025 }, { cmd: "end_group" }], desc: `@knob is a group named "knob": a box 35 mm by 35 mm by 25 mm tall, modelled in meters (0.035 by 0.035 by 0.025 m).` };
add("medium", "does the knob fit a 180 by 180 by 200 mm print volume?", pc, [{ cmd: "print_check", ids: ["@knob"], build: [180, 180, 200] }], { readonly: true });

add("medium", "a flat 14 by 9 m sandbox terrain with a vertex every 2 m", null, [{ cmd: "terrain_grid", width: 14, depth: 9, spacing: 2 }], { bbox: { size: [14, 9, 0], tol: 0.05 } });
const ter = { kind: "terrv6", setup: [{ cmd: "terrain_grid", at: [0, 0, 0], width: 20, depth: 14, spacing: 1, as: "land" }], desc: `@land is a group named "Terrain": a flat terrain grid 20 m (x) by 14 m (y) at z 0, a vertex every 1 m, its corner at the origin.` };
add("medium", "pull up a rounded bump 2.5 m tall and 5 m in radius centered on (10, 7)", ter, [{ cmd: "smoove", group: "@land", at: [10, 7, 0], radius: 5, height: 2.5 }], { bbox: { max: [null, null, 2.5], size: [20, 14, null], tol: 0.06 } });
add("hard", "set up a 16 by 12 flat site and push a 1.2 m deep pit of radius 3 into it at (8, 6)", null, [{ cmd: "terrain_grid", width: 16, depth: 12, as: "site" }, { cmd: "smoove", group: "@site", at: [8, 6, 0], radius: 3, height: -1.2 }], { bbox: { min: [null, null, -1.2], size: [16, 12, null], tol: 0.06 } });
const padFx = { kind: "padv6", setup: [...ter.setup, { cmd: "rect", from: [6, 4, -1.2], to: [10, 8, -1.2], as: "plot" }], desc: ter.desc + " @plot is a flat 4 by 4 m rectangle at z -1.2 (x 6..10, y 4..8), the footprint of a building." };
add("hard", "sink a level pad for the building into the ground at the plot, with 1.5 m of slope around it", padFx, [{ cmd: "stamp", group: "@land", face: "@plot", offset: 1.5 }], { has_face: [{ normal: [0, 0, 1], z: [-1.3, -1.1], group: "terrain", min: 8 }] });
const cons = { kind: "consv6", setup: [{ cmd: "line", points: [[0, 0, 0], [12, 0, 0]], as: "low" }, { cmd: "line", points: [[0, 4, 1.5], [12, 4, 1.5]], as: "mid" }, { cmd: "line", points: [[0, 8, 3], [12, 8, 3]], as: "high" }], desc: `The model has 3 straight contour lines, each 12 m long along x from x = 0 and at its own height: @low (z 0, at y 0), @mid (z 1.5, at y 4), @high (z 3, at y 8).` };
add("hard", "make a landscape out of the low, mid and high contours, grid of 2 m", cons, [{ cmd: "terrain_from_contours", ids: ["@low", "@mid", "@high"], spacing: 2 }], { bbox: { size: [12, 8, 3], tol: 0.1 }, groups: { name: "terrain", min: 1 } });
const dr = { kind: "drapev6", setup: [...ter.setup, { cmd: "smoove", group: "@land", at: [12, 7, 0], radius: 4, height: 1.5 }, { cmd: "line", points: [[2.5, 2.5, 0], [17.5, 11.25, 0]], as: "path" }], desc: ter.desc + " A hill (1.5 m high) was raised near (12, 7). @path is a straight line from (2.5, 2.5) to (17.5, 11.25) drawn at z 0." };
add("hard", "make the path follow the contour of the land", dr, [{ cmd: "drape", group: "@land", ids: ["@path"] }], { faces: { min: 2 * 20 * 14 + 4 } });
add("easy", "which ready-made models are built in?", null, [{ cmd: "assets" }], { readonly: true });
