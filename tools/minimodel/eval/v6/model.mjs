// v6 eval, area "model": hand-written held-out cases for polygons, spline, bezier, make_faces, flatten, loft, edit/close, lock,
// components, selection questions, loops, inset, extrude, thicken, joint push/pull, merge/collapse/dissolve, knife, flip edge,
// round corner, subd + cage edit, make unique, deform, orient faces. Different sentences and different numbers/names from the
// training templates (gen/templates_v6_model.mjs); fixtures reuse its state writers. Gold only proves the check is satisfiable.
import { edgedAt, twoAt, compAt } from "../../gen/templates_v5.mjs";
import { plateAt, slabAt, outline, cutPlate, blobAt, sq } from "../../gen/templates_v6_model.mjs";
const UP = [0, 0, 1];
const info = (...expect) => ({ cmd: { cmd: "info" }, expect });
const doc = (...expect) => ({ doc: true, expect });
const ed = (name, w, d, h) => edgedAt(name, w, d, h);
export const CASES = [];
const add = (tier, request, fx, gold, check) => CASES.push({ tier, request, fx, gold, check });

add("medium", "I need two flat pieces down on the ground: a 3 by 2 rectangle sitting at the origin, and a square 2 m on a side whose corner is at x 5, y 0", null,
  [{ cmd: "polygons", items: [[[0, 0, 0], [3, 0, 0], [3, 2, 0], [0, 2, 0]], [[5, 0, 0], [7, 0, 0], [7, 2, 0], [5, 2, 0]]] }], { faces: { min: 2, max: 2 }, has_face: [{ normal: UP, normal_abs: true, area: 6 }, { normal: UP, normal_abs: true, area: 4 }] });
add("medium", "run a flowing line through the points (0, 0), (2, 1.5), (4, 0) and (6, 1.5)", null,
  [{ cmd: "spline", points: [[0, 0, 0], [2, 1.5, 0], [4, 0, 0], [6, 1.5, 0]] }], { bbox: { min: [0, null, 0], max: [6, null, 0], tol: 0.06 }, faces: { max: 0 } });
add("hard", "an arch-shaped cubic bezier: it starts at (0, 0), the first handle is up at (0, 3), the second handle at (4, 3), and it comes down to (4, 0)", null,
  [{ cmd: "bezier", points: [[0, 0, 0], [0, 3, 0], [4, 3, 0], [4, 0, 0]] }], { bbox: { min: [0, 0, 0], max: [4, 2.25, 0], tol: 0.12 }, faces: { max: 0 } });
add("medium", "these lines should be a surface", outline(6.5, 2.5), [{ cmd: "make_faces" }], { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: 16.25 }] });
add("hard", "give me one face from the outer outline with the inner rectangle left as an actual opening", outline(7, 5, { x: 2, y: 1.5, w: 3, d: 2 }), [{ cmd: "make_faces", open_holes: true }], { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: 29 }] });
{
  const fx = ed("pavilion", 6.5, 4.5, 4.5);
  add("medium", "the pavilion is too tall, shave its top down to 2.5 meters", fx, [{ cmd: "flatten", ids: ["@top"], z: 2.5 }], { bbox: { size: [6.5, 4.5, 2.5] }, has_face: [{ normal: UP, area: 29.25, z: [2.45, 2.55] }] });
}
add("hard", "frustum please: a 5 m square base on the ground centered at the origin, a 1 m square top 4 m up directly above, straight (not smooth) sides, closed ends", null,
  [{ cmd: "loft", profiles: [{ points: sq(0, 0, 0, 5, 5), closed: true }, { points: sq(0, 0, 4, 1, 1), closed: true }], smooth: false }], { groups: { n: 1 }, bbox: { size: [5, 5, 4] }, faces: { min: 34, max: 34 } });
{
  const fx = { kind: "v6loftfaces", setup: [{ cmd: "rect", from: [0, 0, 0], to: [3, 3, 0], as: "lower" }, { cmd: "circle", center: [1.5, 1.5, 3], radius: 1, as: "upper" }], desc: "Loose geometry on its own: @lower is a 3 m (x) by 3 m (y) rectangle face on the ground, one corner at the origin; @upper is a circle face of radius 1 m centered above its middle at height 3 m.", trusted: true };
  add("hard", "connect @lower to @upper with a lofted surface named duct", fx, [{ cmd: "loft", profiles: ["@lower", "@upper"], name: "duct" }], { groups: { n: 1, name: "duct" }, bbox: { size: [3, 3, 3], tol: 0.1 }, faces: { min: 30 } });
}
{
  const prof = [{ points: sq(0, 0, 0, 4, 4), closed: true }, { points: sq(0, 0, 3, 1, 1), closed: true }];
  const fx = { kind: "v6loft", setup: [{ cmd: "loft", profiles: prof, name: "chute", as: "chute" }], desc: '@chute is a loft group named "chute": a 4 m square at the ground blending to a 1 m square 3 m up, centered on the origin (8 steps, smooth, with caps).', trusted: true };
  add("hard", "the chute only needs 3 steps", fx, [{ cmd: "loft", group: "@chute", segments: 3 }], { groups: { n: 1 }, faces: { min: 14, max: 14 } });
}
{
  const fx = ed("kiosk", 3.5, 2.5, 2.5);
  add("hard", "go into the kiosk, build a 1 m by 1 m box that rises 0.5 m from the roof corner at the origin, and get back out", fx, [{ cmd: "edit", id: "@kiosk" }, { cmd: "rect", from: [0, 0, 2.5], to: [1, 1, 2.5], as: "p" }, { cmd: "pushpull", face: "@p", distance: 0.5 }, { cmd: "close" }], { parts: [{ name: "kiosk", size: [3.5, 2.5, 3], tol: 0.06 }], probes: [info({ path: "active_group", op: "null" })] });
}
{
  const fx = twoAt("deck", "rail", 4.5, 2, 2.5, 1.5);
  add("medium", "nobody should be able to drag the deck or the rail", fx, [{ cmd: "lock", ids: ["@deck", "@rail"], locked: true }], { probes: [doc({ path: "locked", op: "eq", value: ["deck", "rail"] })] });
}
add("easy", "is there anything in my component library?", compAt("bollard", 0.5, 3.5), [{ cmd: "components" }], { readonly: true });
{
  const fx = ed("depot", 6.5, 3.5, 3.5);
  add("medium", "give me the loop of edges that passes through the west top edge", fx, [{ cmd: "select_loop", edge: "@top_west" }], { readonly: true });
  add("medium", "what edges lie across from the corner edge in a ring?", fx, [{ cmd: "select_ring", edge: "@corner" }], { readonly: true });
  add("medium", "select the front face, then widen the selection by two steps", fx, [{ cmd: "select_grow", ids: ["@front"], steps: 2 }], { readonly: true });
  add("medium", "everything that touches the east face, all of it", fx, [{ cmd: "connected", id: "@side", all: true }], { readonly: true });
  add("medium", "cut 3 loops across the vertical corner edge", fx, [{ cmd: "insert_loop", edge: "@corner", count: 3 }], { faces: { min: 18, max: 18 }, bbox: { size: [6.5, 3.5, 3.5] } });
  add("medium", "merge the points of the back top edge at the first one", fx, [{ cmd: "merge_vertices", ids: ["@top_back"], at: "first" }], { probes: [info({ path: "vertices", op: "eq", value: 7 })] });
  add("medium", "shrink the east top edge to its midpoint", fx, [{ cmd: "collapse_edge", edge: "@top_east" }], { probes: [info({ path: "vertices", op: "eq", value: 7 })] });
  add("hard", "bevel the whole roof edge ring 15 cm", fx, [{ cmd: "round_corner", faces: ["@top"], radius: 0.15, mode: "chamfer" }], { bbox: { size: [6.5, 3.5, 3.5] }, faces: { min: 10, max: 10 }, has_face: [{ normal: UP, area: 20.1, z: [3.47, 3.53], tol: 0.4 }] });
  add("hard", "taper the depot toward the top so the top is only 30% of the base size", fx, [{ cmd: "deform", ids: ["@depot"], kind: "taper", axis: "z", factor: 0.3 }], { has_face: [{ normal: UP, area: 2.0475, z: [3.45, 3.55] }], groups: { n: 1 } });
  add("hard", "pull the roof face of the depot up 1.5 m, keeping everything joined to it", fx, [{ cmd: "joint_pushpull", faces: ["@top"], distance: 1.5 }], { bbox: { size: [6.5, 3.5, 5] } });
}
add("hard", "make a 15 cm wide frame on the top face and sink the middle by 10 cm", slabAt(5.5, 3.5, 2), [{ cmd: "inset", faces: ["@top"], distance: 0.15, depth: -0.1 }], { faces: { min: 10, max: 10 }, has_face: [{ normal: UP, area: 16.64, z: [1.87, 1.93], tol: 0.1 }] });
add("medium", "drive the top face 2.5 m inward", slabAt(4.5, 4.5, 3.5), [{ cmd: "extrude_faces", faces: ["@top"], distance: -2.5 }], { bbox: { size: [4.5, 4.5, 3.5] }, has_face: [{ normal: UP, area: 20.25, z: [0.95, 1.05] }] });
add("medium", "make the sheet a 12 cm solid with 6 cm either side of where it is", plateAt(4.5, 3.5), [{ cmd: "thicken", faces: ["@top"], distance: 0.12, both_sides: true }], { bbox: { min: [0, 0, -0.06], max: [4.5, 3.5, 0.06], tol: 0.02 }, faces: { min: 6, max: 6 } });
add("medium", "the two rectangles should be glued where they nearly meet, anything within 1 cm", { kind: "v6gap", setup: [{ cmd: "rect", from: [0, 0, 0], to: [3.5, 2.5, 0] }, { cmd: "rect", from: [3.506, 0, 0], to: [7.006, 2.5, 0] }], desc: "Loose geometry, 2 faces: two 3.5 m (x) by 2.5 m (y) rectangles side by side on the ground; the second starts 6 mm after the first one ends, so their neighbouring corners almost touch but are not joined.", trusted: true },
  [{ cmd: "merge_by_distance", distance: 0.01 }], { probes: [info({ path: "vertices", op: "eq", value: 6 })] });
add("medium", "take away the line splitting the plate", cutPlate(6.5, 4.5, 2.5, true), [{ cmd: "dissolve", ids: ["@cut"] }], { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: 29.25 }] });
add("medium", "slice the face with a straight cut from (0, 3.5) to (8.5, 3.5)", plateAt(8.5, 5), [{ cmd: "knife", points: [[0, 3.5, 0], [8.5, 3.5, 0]] }], { faces: { min: 2, max: 2 }, has_face: [{ normal: UP, normal_abs: true, area: 29.75 }, { normal: UP, normal_abs: true, area: 12.75 }] });
{
  const p = [[0, 0, 0], [5, 0, 0], [3.5, 3, 0], [0, 1.5, 0]], tri = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  const fx = { kind: "v6quad", p, setup: [{ cmd: "polygon", points: p, as: "q" }, { cmd: "line", points: [p[0], p[2]] }, { cmd: "line", points: [p[0], p[2]], as: "diag" }], desc: "Loose geometry, 2 faces: a four-sided plate on the ground with corners (0, 0), (5, 0), (3.5, 3), (0, 1.5), made of two triangles that share the diagonal edge @diag from (0, 0) to (3.5, 3).", trusted: true };
  add("hard", "change which corners the triangles split the plate between", fx, [{ cmd: "flip_edge", edge: "@diag" }], { faces: { min: 2, max: 2 }, has_face: [{ normal: UP, normal_abs: true, area: tri(p[0], p[1], p[3]) }, { normal: UP, normal_abs: true, area: tri(p[1], p[2], p[3]) }] });
}
add("hard", "a smooth rounded cushion from a 3 by 2 by 1 m box cage, three subdivision levels", null, [{ cmd: "subd", points: [[0, 0, 0], [3, 0, 0], [3, 2, 0], [0, 2, 0], [0, 0, 1], [3, 0, 1], [3, 2, 1], [0, 2, 1]], faces: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], levels: 3, name: "cushion" }], { groups: { n: 1, name: "cushion" }, faces: { min: 192 } });
add("hard", "pull the blob's upper cage corners (4 to 7) up to 3.5 m", blobAt(2, 2, 2.5), [{ cmd: "cage_edit", id: "@blob", moves: [[4, 0, 0, 3.5], [5, 2, 0, 3.5], [6, 2, 2, 3.5], [7, 0, 2, 3.5]] }], { bbox: { max: [null, null, 3.29], tol: 0.4 }, groups: { n: 1 } });
add("medium", "I only want to edit the stool at the far end, split it off from the shared definition", compAt("stool", 0.6, 4.5), [{ cmd: "make_unique", id: "@stool2" }], { instances: { n: 2 }, probes: [{ cmd: { cmd: "components" }, expect: [{ path: "components", op: "len", value: 2 }] }] });
{
  const setup = [{ cmd: "rect", from: [0, 0, 0], to: [2.5, 3, 0], as: "left" }, { cmd: "rect", from: [2.5, 0, 0], to: [5, 3, 0], as: "right" }, { cmd: "reverse", ids: ["@left"] }];
  const fx = { kind: "v6orient", setup, desc: "Loose geometry, 2 faces: two 2.5 m by 3 m rectangles side by side on the ground sharing an edge: @left (x 0..2.5) and @right (x 2.5..5). @left is turned over (its front side faces down) while the other faces up.", trusted: true };
  add("medium", "both of these rectangles should look the same direction as @right", fx, [{ cmd: "orient_faces", face: "@right" }], { has_face: [{ normal: UP, min: 2 }] });
}
