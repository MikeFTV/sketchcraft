// v6 held-out eval, area "scene": tags, tag styles, edge styles, nesting, saved views, units, finish, opacity, environment, sun.
// Hand-written; different model layouts and sentences from gen/templates_v6_scene.mjs.
import { edgedAt } from "../../gen/templates_v5.mjs";
const fmt = (v) => String(+(+v).toFixed(3));
const box = (name, x, w, d, h) => [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x, 0, 0], to: [x + w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h }, { cmd: "end_group" }];
const say = (name, w, d, h) => `@${name} is a group named "${name}": ${fmt(w)} m (x) by ${fmt(d)} m (y) by ${fmt(h)} m tall.`;
// a little garden: a shed, a fence and a deck on tags Buildings, Boundary, Outdoor
const garden = (extraSetup = [], extraDesc = "", tagsNote = `Tags: "Buildings" (shown) holds @shed; "Boundary" (shown) holds @fence; "Outdoor" (shown) holds @deck.`) => ({
  kind: "gardenscene",
  setup: [...box("shed", 0, 3, 2.5, 2.4), ...box("fence", 5, 6, 0.1, 1.2), ...box("deck", 12, 4, 3, 0.3), { cmd: "tag", ids: ["@shed"], tag: "Buildings" }, { cmd: "tag", ids: ["@fence"], tag: "Boundary" }, { cmd: "tag", ids: ["@deck"], tag: "Outdoor" }, ...extraSetup],
  desc: `${say("shed", 3, 2.5, 2.4)} ${say("fence", 6, 0.1, 1.2)} ${say("deck", 4, 3, 0.3)} ${tagsNote}${extraDesc}`,
});
const info = (...expect) => ({ cmd: { cmd: "info" }, expect });
const doc = (...expect) => ({ doc: true, expect });
const tagIs = (o) => info(...Object.entries(o).map(([t, v]) => ({ path: `tags.${t}`, op: "eq", value: v })));

const hidOutdoor = garden([{ cmd: "tag_visible", tag: "Outdoor", visible: false }], "", `Tags: "Buildings" (shown) holds @shed; "Boundary" (shown) holds @fence; "Outdoor" (hidden) holds @deck.`);
const viewed = garden([{ cmd: "save_view", name: "Gate", eye: [8, -10, 2], target: [8, 0, 1] }, { cmd: "tag_visible", tag: "Boundary", visible: false }], ` Saved views: "Gate".`, `Tags: "Buildings" (shown) holds @shed; "Boundary" (hidden) holds @fence; "Outdoor" (shown) holds @deck.`);
const styled = garden([{ cmd: "tag_style", tag: "Buildings", weight_mm: 0.7, line: "dashed" }], ` The Buildings tag has its own line style (0.7 mm, dashed).`);
const nested = garden([{ cmd: "set_parent", ids: ["@fence"], parent: "@shed" }], " @fence sits inside @shed.");
const glassy = garden([{ cmd: "material", name: "windowglass", color: [0.7, 0.85, 0.95] }], ` Materials available: "windowglass".`);
const withEnv = garden([{ cmd: "environment", kind: "desert" }], " The model sits in a desert environment.");
const edged = edgedAt("workshop", 6, 4, 3);
const comp = { kind: "optcomp2", setup: [...box("cup", 0, 0.1, 0.1, 0.12).map((c) => c), { cmd: "make_component", ids: ["@cup"], name: "cup", as: "cup" }], desc: `@cup is a component instance named "cup": 0.1 m (x) by 0.1 m (y) by 0.12 m tall.` };

export const CASES = [
  { tier: "easy", request: "Please switch off the Boundary layer", fx: garden(), gold: [{ cmd: "tag_visible", tag: "Boundary", visible: false }], check: { probes: [tagIs({ Buildings: true, Boundary: false, Outdoor: true })] } },
  { tier: "easy", request: "bring the Outdoor stuff back into view", fx: hidOutdoor, gold: [{ cmd: "tag_visible", tag: "Outdoor", visible: true }], check: { probes: [tagIs({ Buildings: true, Boundary: true, Outdoor: true })] } },
  { tier: "medium", request: "I just want to look at the buildings, nothing else", fx: garden(), gold: [{ cmd: "tag_visible", tag: "Boundary", visible: false }, { cmd: "tag_visible", tag: "Outdoor", visible: false }], check: { probes: [tagIs({ Buildings: true, Boundary: false, Outdoor: false })] } },
  { tier: "easy", request: "Boundary should be shown in blue when I color by tag", fx: garden(), gold: [{ cmd: "tag_color", tag: "Boundary", color: [0, 0, 1] }], check: { probes: [doc({ path: "tagColors.Boundary", op: "approx", value: [0, 0, 1], tol: 0.3 })] } },
  { tier: "easy", request: "rename Outdoor to Landscaping", fx: garden(), gold: [{ cmd: "rename_tag", tag: "Outdoor", to: "Landscaping" }], check: { probes: [info({ path: "tags.Landscaping", op: "nonnull" }, { path: "tags.Outdoor", op: "null" }), doc({ path: "groupMeta.deck.tag", op: "eq", value: "Landscaping" })] } },
  { tier: "medium", request: "the Buildings tag needs to plot with 0.5 mm heavy center lines", fx: garden(), gold: [{ cmd: "tag_style", tag: "Buildings", weight_mm: 0.5, line: "center" }], check: { probes: [doc({ path: "tagStyles.Buildings.weight_mm", op: "approx", value: 0.5, tol: 0.001 }, { path: "tagStyles.Buildings.line", op: "eq", value: "center" })] } },
  { tier: "medium", request: "in sections, show the Boundary tag's cut faces with a brick hatch", fx: garden(), gold: [{ cmd: "tag_style", tag: "Boundary", hatch: { pattern: "brick" } }], check: { probes: [doc({ path: "tagStyles.Boundary.cut.hatch.pattern", op: "eq", value: "brick" })] } },
  { tier: "easy", request: "undo the special styling on Buildings so it prints the normal way", fx: styled, gold: [{ cmd: "tag_style", tag: "Buildings", clear: true }], check: { probes: [doc({ path: "tagStyles.Buildings", op: "null" })] } },
  { tier: "medium", request: "make the workshop's front top edge 1 mm and dashed", fx: edged, gold: [{ cmd: "edge_style", ids: ["@top_front"], weight_mm: 1, line: "dashed" }], check: { probes: [doc({ path: "edgeDrafts", op: "len", value: 1 }, { path: "edgeDrafts.0.weight_mm", op: "approx", value: 1, tol: 0.001 }, { path: "edgeDrafts.0.line", op: "eq", value: "dashed" })] } },
  { tier: "medium", request: "tuck the fence inside the shed group", fx: garden(), gold: [{ cmd: "set_parent", ids: ["@fence"], parent: "@shed" }], check: { probes: [doc({ path: "groupMeta.fence.parent", op: "eq", value: "shed" })] } },
  { tier: "medium", request: "the fence shouldn't be nested in the shed anymore", fx: nested, gold: [{ cmd: "set_parent", ids: ["@fence"] }], check: { probes: [doc({ path: "groupMeta.fence.parent", op: "null" })] } },
  { tier: "medium", request: "remember the camera as 'Aerial' at (10, -14, 9), pointed at the middle of the deck, which is (14, 1.5, 0.3)", fx: garden(), gold: [{ cmd: "save_view", name: "Aerial", eye: [10, -14, 9], target: [14, 1.5, 0.3] }], check: { probes: [doc({ path: "views", find: { name: "Aerial" }, get: "eye", op: "approx", value: [10, -14, 9], tol: 0.05 }, { path: "views", find: { name: "Aerial" }, get: "target", op: "approx", value: [14, 1.5, 0.3], tol: 0.3 })] } },
  { tier: "hard", request: "make a 'Driveway' scene standing 12 m south of the shed, eye height 1.6, looking at the shed's centre", fx: garden(), gold: [{ cmd: "save_view", name: "Driveway", eye: [1.5, -12, 1.6], target: [1.5, 1.25, 1.2] }], check: { probes: [doc({ path: "views", find: { name: "Driveway" }, get: "eye", op: "approx", value: [1.5, -12, 1.6], tol: 1.3 }, { path: "views", find: { name: "Driveway" }, get: "target", op: "approx", value: [1.5, 1.25, 1.2], tol: 1.3 })] } },
  { tier: "medium", request: "jump to the Gate scene", fx: viewed, gold: [{ cmd: "show_view", name: "Gate" }], check: { probes: [tagIs({ Buildings: true, Boundary: true, Outdoor: true })] } },
  { tier: "easy", request: "Gate view isn't needed any longer, delete it", fx: viewed, gold: [{ cmd: "delete_view", name: "Gate" }], check: { probes: [doc({ path: "views", op: "len", value: 0 })] } },
  { tier: "easy", request: "I'd like the readouts in millimeters", fx: garden(), gold: [{ cmd: "units", units: "mm" }], check: { probes: [doc({ path: "units", op: "eq", value: "mm" })] } },
  { tier: "medium", request: "give the deck a worn-wood finish named weathered, with roughness 0.85", fx: garden(), gold: [{ cmd: "finish", ids: ["@deck"], label: "weathered", roughness: 0.85 }], check: { probes: [doc({ path: "materials.Default (weathered).roughness", op: "approx", value: 0.85, tol: 0.01 })] } },
  { tier: "medium", request: "windowglass should only be 15% solid", fx: glassy, gold: [{ cmd: "opacity", material: "windowglass", value: 0.15 }], check: { probes: [doc({ path: "materials.windowglass.opacity", op: "approx", value: 0.15, tol: 0.01 })] } },
  { tier: "easy", request: "drop this garden into a lakeside setting", fx: garden(), gold: [{ cmd: "environment", kind: "waterfront" }], check: { probes: [doc({ path: "environment", op: "eq", value: "waterfront" })] } },
  { tier: "easy", request: "strip out the desert around it", fx: withEnv, gold: [{ cmd: "environment", kind: "none" }], check: { probes: [doc({ path: "environment", op: "null" })] } },
  { tier: "medium", request: "how far up is the sun at 2 pm on 1 August?", fx: null, gold: [{ cmd: "sun", date: "2026-08-01", time: "14:00" }], check: { readonly: true, reply: [{ key: "altitude", approx: 52.6, tol: 2 }] } },
  { tier: "easy", request: "tell me which hatch styles exist for sections", fx: null, gold: [{ cmd: "hatch_patterns" }], check: { readonly: true } },
  { tier: "easy", request: "any adjustable options on the cup?", fx: comp, gold: [{ cmd: "options", id: "@cup" }], check: { readonly: true } },
  { tier: "hard", request: "group the shed and the fence under a new tag Perimeter colored orange, then hide it", fx: garden(), gold: [{ cmd: "tag", ids: ["@shed", "@fence"], tag: "Perimeter" }, { cmd: "tag_color", tag: "Perimeter", color: [1, 0.5, 0] }, { cmd: "tag_visible", tag: "Perimeter", visible: false }], check: { probes: [info({ path: "tags.Perimeter", op: "eq", value: false }), doc({ path: "tagColors.Perimeter", op: "approx", value: [1, 0.5, 0], tol: 0.3 })] } },
  { tier: "easy", request: "are any of my tags turned off at the moment?", fx: hidOutdoor, gold: [{ cmd: "info" }], check: { readonly: true } },
];
