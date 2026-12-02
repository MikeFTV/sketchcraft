// v6 held-out eval cases, the last core commands: report, render, section, timeline, timeline_frames, hatch_pattern, push_pull,
// hide / unhide, and the earlier read-only commands no eval case used yet (faces, same_as, texture_frame, floorplan_build).
// Hand-written; fixtures and wording are not from gen/templates_v6_extra.mjs (other group names, sizes, saved views).
import { pngUrl } from "../../lib/png.mjs";
const fmt = (v) => String(+(+v).toFixed(3));
const fx = (kind, setup, desc) => ({ kind, setup, desc, trusted: true });
const doc = (...expect) => ({ doc: true, expect });
const box = (name, x, w, d, h) => [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x, 0, 0], to: [x + w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h }, { cmd: "end_group" }];
const G = (name, x, w, d, h) => `@${name} is a group named "${name}": ${fmt(w)} m (x) by ${fmt(d)} m (y) by ${fmt(h)} m tall, corner at (${fmt(x)}, 0, 0).`;

// a yard: a lodge, a woodshed and a fence run, in a row
const yard = fx("evalyard", [...box("lodge", 0, 7, 5, 3), ...box("woodshed", 9, 2.5, 2, 2), ...box("fence_run", 13, 6, 0.1, 1.2)],
  `${G("lodge", 0, 7, 5, 3)} ${G("woodshed", 9, 2.5, 2, 2)} ${G("fence_run", 13, 6, 0.1, 1.2)} Everything together: x 0..19, y 0..5, z 0..3; 18 faces.`);
const yardViews = fx("evalyard_views", [...yard.setup, { cmd: "save_view", name: "Gate", eye: [10, -14, 4], target: [9, 2, 1] }, { cmd: "save_view", name: "Rear", eye: [10, 18, 5], target: [9, 2, 1] }, { cmd: "save_view", name: "Roofline", eye: [-8, -8, 9], target: [3, 2, 2] }],
  yard.desc + ' Saved views: "Gate", "Rear", "Roofline".');
const yardTl = fx("evalyard_tl", [...yard.setup, { cmd: "timeline", clips: [{ kind: "turntable", seconds: 12 }, { kind: "sun", seconds: 6, date: "2026-12-21", from: "09:00", to: "15:00" }] }],
  yard.desc + " The timeline has 2 clips: a 12 s turntable, then a 6 s sun study.");
const yardHid = fx("evalyard_hidden", [...yard.setup, { cmd: "hide", ids: ["@woodshed", "@fence_run"] }],
  `${G("lodge", 0, 7, 5, 3)} ${G("woodshed", 9, 2.5, 2, 2)} ${G("fence_run", 13, 6, 0.1, 1.2)} Hidden: @woodshed, @fence_run.`);
const pats = fx("evalpats", ["CHEVRON", "SPOTTY", "WAFFLE"].map((n, i) => ({ cmd: "hatch_pattern", name: n, text: `*${n}, ${n.toLowerCase()}\n${[45, 0, 90][i]}, 0,0, 0,${[4, 6, 3][i]}`, units: "mm" })),
  'empty model. Custom hatch patterns kept in the model: "CHEVRON", "SPOTTY", "WAFFLE".');
const tagged = fx("evaltagged", [...box("pier_a", 0, 1, 1, 3), ...box("pier_b", 3, 1, 1, 3), ...box("beam", 0, 4, 0.5, 0.4), { cmd: "tag", ids: ["@pier_a", "@pier_b"], tag: "Piers" }],
  `${G("pier_a", 0, 1, 1, 3)} ${G("pier_b", 3, 1, 1, 3)} ${G("beam", 0, 4, 0.5, 0.4)} Tags: "Piers" (shown) holds @pier_a and @pier_b.`);
const brickBox = fx("evalbrickbox", [{ cmd: "begin_group", name: "chapel", as: "chapel" }, { cmd: "rect", from: [0, 0, 0], to: [5, 4, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 3.5, as: "top" }, { cmd: "end_group" }, { cmd: "pick", at: [2.5, 0, 1.75], as: "front" }, { cmd: "texture", name: "brick", data: pngUrl([190, 80, 60]), width: 0.5, height: 0.5 }, { cmd: "paint", ids: ["@front"], material: "brick" }],
  '@chapel is a group named "chapel": a box 5 m (x) by 4 m (y) by 3.5 m tall, one corner at the origin. @top is its top face and @front its front (south, y = 0) face. The model has a picture material brick; the front face wears it.');
const house = fx("evalhouse", [{ cmd: "begin_group", name: "lodge", as: "lodge" }, { cmd: "rect", from: [0, 0, 0], to: [6, 4, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 2.8, as: "top" }, { cmd: "end_group" }],
  '@lodge is a group named "lodge": a box 6 m (x) by 4 m (y) by 2.8 m tall, one corner at the origin (x 0..6, y 0..4, z 0..2.8). @top is its top face.');
const patExp = (name, angle, mm) => ({ cmd: { cmd: "hatch_patterns" }, expect: [{ path: "patterns", find: { name }, get: "families.0.angle", op: "approx", value: angle, tol: 0.01 }, { path: "patterns", find: { name }, get: "families.0.delta.1", op: "approx", value: mm, tol: 0.02 }] });
const tl = (clips) => ({ probes: [doc({ path: "timeline.clips", op: "len", value: clips.length }, { path: "timeline.clips.*.kind", op: "eq", value: clips.map((c) => c.kind) }, { path: "timeline.clips.*.seconds", op: "approx", value: clips.map((c) => c.seconds), tol: 0.01 })] });

export const CASES = [
  // report
  { tier: "easy", request: "I'd like a summary table of every object here with its dimensions and volume", fx: yard, gold: [{ cmd: "report" }], check: { readonly: true, reply_has: ["rows[]"] } },
  { tier: "medium", request: "how many cubic meters of volume do the lodge and the woodshed add up to? pull the part numbers", fx: yard, gold: [{ cmd: "report" }], check: { readonly: true, reply_has: ["rows[]"] } },
  // render
  { tier: "easy", request: "what viewpoint would a picture of this be shot from?", fx: yard, gold: [{ cmd: "render" }], check: { readonly: true, reply_has: ["camera"] } },
  // section
  { tier: "medium", request: "give me a plan cut of the yard 1.5 m off the ground", fx: yard, gold: [{ cmd: "section", origin: [0, 0, 1.5], normal: [0, 0, 1] }], check: { readonly: true, reply_has: ["fill"], reply: [{ key: "regions", approx: 2, tol: 0.1 }] } },
  { tier: "medium", request: "slice the lodge across at x = 3.5 and tell me what the cut looks like", fx: yard, gold: [{ cmd: "section", origin: [3.5, 0, 0], normal: [1, 0, 0] }], check: { readonly: true, reply_has: ["fill"], reply: [{ key: "regions", approx: 1, tol: 0.1 }] } },
  // timeline
  { tier: "medium", request: "orbit around the whole yard twice, 24 seconds", fx: yard, gold: [{ cmd: "timeline", clips: [{ kind: "turntable", seconds: 24, turns: 2 }] }], check: { probes: [doc({ path: "timeline.clips", op: "len", value: 1 }, { path: "timeline.clips.0.kind", op: "eq", value: "turntable" }, { path: "timeline.clips.0.seconds", op: "approx", value: 24, tol: 0.01 }, { path: "timeline.clips.0.turns", op: "approx", value: 2, tol: 0.01 })] } },
  { tier: "hard", request: "a sun study for Dec 21, from 10 in the morning to 4 in the afternoon, running 14 seconds", fx: yard, gold: [{ cmd: "timeline", clips: [{ kind: "sun", seconds: 14, date: "2026-12-21", from: "10:00", to: "16:00" }] }], check: tl([{ kind: "sun", seconds: 14 }]) },
  { tier: "medium", request: "walk a visitor in from (0, -10) up to the lodge door area at (3.5, -3), 9 seconds", fx: yard, gold: [{ cmd: "timeline", clips: [{ kind: "walk", seconds: 9, path: [[0, -10, 0], [3.5, -3, 0]] }] }], check: { probes: [doc({ path: "timeline.clips", op: "len", value: 1 }, { path: "timeline.clips.0.kind", op: "eq", value: "walk" }, { path: "timeline.clips.0.path", op: "approx", value: [[0, -10, 0], [3.5, -3, 0]], tol: 0.05 }, { path: "timeline.clips.0.seconds", op: "approx", value: 9, tol: 0.01 })] } },
  { tier: "hard", request: "fly through Gate, Rear and Roofline in that order, ten seconds in all", fx: yardViews, gold: [{ cmd: "timeline", clips: [{ kind: "scenes", seconds: 10, views: ["Gate", "Rear", "Roofline"] }] }], check: { probes: [doc({ path: "timeline.clips.0.kind", op: "eq", value: "scenes" }, { path: "timeline.clips.0.views", op: "eq", value: ["Gate", "Rear", "Roofline"] }, { path: "timeline.clips.0.seconds", op: "approx", value: 10, tol: 0.01 })] } },
  { tier: "easy", request: "wipe the animation", fx: yardTl, gold: [{ cmd: "timeline", clips: [] }], check: { probes: [doc({ path: "timeline.clips", op: "null" })] } },
  // timeline_frames
  { tier: "easy", request: "what does the animation do at 4 frames a second?", fx: yardTl, gold: [{ cmd: "timeline_frames", fps: 4 }], check: { readonly: true, reply_has: ["frames[]"], reply: [{ key: "fps", approx: 4, tol: 0.01 }] } },
  { tier: "easy", request: "list the frames my video is made of", fx: yardTl, gold: [{ cmd: "timeline_frames" }], check: { readonly: true, reply_has: ["frames[]"] } },
  // hatch_pattern
  { tier: "medium", request: "I want my own hatch named STITCH: vertical lines 2.5 mm apart", fx: null, gold: [{ cmd: "hatch_pattern", name: "STITCH", text: "*STITCH, stitch\n90, 0,0, 0,2.5", units: "mm" }], check: { probes: [patExp("STITCH", 90, 2.5)] } },
  { tier: "hard", request: "create a hatch called MESH2 made of lines at 0 and 90 degrees, a quarter inch between lines", fx: null, gold: [{ cmd: "hatch_pattern", name: "MESH2", text: "*MESH2, mesh\n0, 0,0, 0,0.25\n90, 0,0, 0,0.25", units: "inch" }], check: { probes: [{ cmd: { cmd: "hatch_patterns" }, expect: [{ path: "patterns", find: { name: "MESH2" }, get: "families", op: "len", value: 2 }, { path: "patterns", find: { name: "MESH2" }, get: "families.1.delta.1", op: "approx", value: 6.35, tol: 0.02 }] }] } },
  { tier: "easy", request: "get rid of the SPOTTY pattern please", fx: pats, gold: [{ cmd: "hatch_pattern", name: "SPOTTY", delete: true }], check: { probes: [doc({ path: "hatches", op: "eq", value: ["CHEVRON", "WAFFLE"] })] } },
  // push_pull
  { tier: "easy", request: "push_pull the roof of the lodge up by 1.2 m", fx: house, gold: [{ cmd: "push_pull", face: "@top", distance: 1.2 }], check: { bbox: { size: [6, 4, 4], tol: 0.03 } } },
  // hide / unhide
  { tier: "easy", request: "put the woodshed out of view", fx: yard, gold: [{ cmd: "hide", ids: ["@woodshed"] }], check: { probes: [doc({ path: "hidden", op: "eq", value: ["woodshed"] })] } },
  { tier: "medium", request: "show only the fence run for a moment", fx: yard, gold: [{ cmd: "hide", ids: ["@lodge", "@woodshed"] }], check: { probes: [doc({ path: "hidden", op: "eq", value: ["lodge", "woodshed"] })] } },
  { tier: "easy", request: "the fence run should be visible again", fx: yardHid, gold: [{ cmd: "unhide", ids: ["@fence_run"] }], check: { probes: [doc({ path: "hidden", op: "eq", value: ["woodshed"] })] } },
  { tier: "easy", request: "reveal everything I hid", fx: yardHid, gold: [{ cmd: "unhide" }], check: { probes: [doc({ path: "hidden", op: "eq", value: [] })] } },
  // earlier read-only commands
  { tier: "easy", request: "list every face in the model with its normal and area", fx: yard, gold: [{ cmd: "faces" }], check: { readonly: true, reply_has: ["faces[]"] } },
  { tier: "medium", request: "which groups share the Piers tag?", fx: tagged, gold: [{ cmd: "same_as", by: "tag", tag: "Piers" }], check: { readonly: true, reply_has: ["groups[]"] } },
  { tier: "easy", request: "how is the brick picture laid out on the chapel's front face?", fx: brickBox, gold: [{ cmd: "texture_frame", face: "@front" }], check: { readonly: true, reply_has: ["own"] } },
  { tier: "hard", request: "plan a studio flat: living room 5 by 4 m and a bath 2 by 4 m east of it, with a door between them and a window on the living room's south wall", fx: null,
    gold: [{ cmd: "floorplan_build", units: "m", floors: [{ rooms: [{ name: "Living room", rect: [0, 0, 5, 4] }, { name: "Bath", rect: [5, 0, 2, 4] }], openings: [{ kind: "door", between: ["Living room", "Bath"] }, { kind: "window", between: ["Living room", "outside"], side: "south" }] }] }],
    check: { plan: { floors: [{ rooms: [["Living room", 20], ["Bath", 8]], openings: { door: 1, window: 1, opening: 0, open: 0 } }] } } },
];
