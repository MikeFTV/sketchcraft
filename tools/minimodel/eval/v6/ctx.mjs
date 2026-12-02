// v6 eval, area "ctx": context the v5 commands now get in the state (several named groups, a selection, a follow-up, refusals,
// built-in materials). Hand-written: fixtures and sentences are NOT from gen/templates_v6_ctx.mjs. `gold` only proves each check
// can be satisfied. State sentences follow the app's state() (sizes only) plus the new `Selected:` / `Last request:` sentences.
const r4 = (v) => +(+v).toFixed(4), n = (v) => String(+(+v).toFixed(3));
const grp = (g) => [{ cmd: "begin_group", name: g.name, as: g.name }, { cmd: "rect", from: [g.x, g.y, 0], to: [g.x + g.w, g.y + g.d, 0], as: "f_" + g.name }, { cmd: "pushpull", face: `@f_${g.name}`, distance: g.h }, { cmd: "end_group" }];
const sent = (g, pos) => `@${g.name} is a group named "${g.name}": ${n(g.w)} m (x) by ${n(g.d)} m (y) by ${n(g.h)} m tall${pos ? `, corner at (${n(g.x)}, ${n(g.y)}, 0)` : ""}.`;
const tog = (gs) => `Everything together: x ${n(Math.min(...gs.map((g) => g.x)))}..${n(Math.max(...gs.map((g) => g.x + g.w)))}, y ${n(Math.min(...gs.map((g) => g.y)))}..${n(Math.max(...gs.map((g) => g.y + g.d)))}, z 0..${n(Math.max(...gs.map((g) => g.h)))}; ${6 * gs.length} faces.`;
const scene = (gs, { pos = false, sel = null, last = null } = {}) => ({ kind: "ctxeval", setup: gs.flatMap(grp), desc: [...gs.map((g) => sent(g, pos)), tog(gs), sel ? `Selected: ${sel}.` : "", last ? `Last request: ${last}` : ""].filter(Boolean).join(" ") });
const G = (name, x, y, w, d, h) => ({ name, x, y, w, d, h });
const at = (g, dx = 0, dy = 0, dz = 0, sz = 1) => ({ group: `^${g.name}$`, min: [r4(g.x + dx), r4(g.y + dy), r4(dz)], max: [r4(g.x + dx + g.w), r4(g.y + dy + g.d), r4(g.h * sz + dz)], tol: 0.08 });
const painted = (color, name) => ({ color, where: { group: `^${name}$` }, all: true });

const yard = [G("cottage", 0, 0, 7, 5, 3), G("woodshed", 10, 1, 2.5, 2, 2.2), G("fence", 0, 8, 9, 0.2, 1.4), G("oak", 13, 6, 1.5, 1.5, 5), G("pond", 3, 12, 5, 3.5, 0.6)];
const Y = scene(yard);
const Yp = scene(yard, { pos: true });
const [cottage, woodshed, fence, oak, pond] = yard;
const lot = [G("villa", 2, 0, 9, 6, 3.5), G("carport", 13, 0, 3, 5.5, 2.4), G("bench", 4, 8, 1.8, 0.5, 0.45)];
const L = scene(lot), Lp = scene(lot, { pos: true });
const sel = (base, names) => ({ ...base, kind: base.kind + "S", desc: `${base.desc} Selected: ${names.map((s) => "@" + s).join(", ")}.` });

// a single house with the last turn carried
const house = (g, last, verb, setup) => ({ kind: "ctxevalone", setup: setup || grp(g), desc: `@${g.name} is a group named "${g.name}": a box ${n(g.w)} m (x) by ${n(g.d)} m (y) by ${n(g.h)} m tall, ${g.x || g.y ? `corner at x ${n(g.x)}, y ${n(g.y)}` : "one corner at the origin"} (x ${n(g.x)}..${n(g.x + g.w)}, y ${n(g.y)}..${n(g.y + g.d)}, z 0..${n(g.h)}). @top is its top face. Last request: "${last}" (it ${verb} @${g.name}).` });
const hut = G("hut", 0, 0, 5, 4, 2.5);
const batched = (steps) => steps.flatMap((s) => [{ cmd: "begin_batch" }, ...s, { cmd: "end_batch" }]);

// built-in materials
const matBox = (name, w, d, h, mats) => ({ kind: "ctxevalmat", setup: [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h, as: "top" }, { cmd: "end_group" }, { cmd: "pick", at: [w / 2, 0, h / 2], as: "front" }, { cmd: "pick", at: [w, d / 2, h / 2], as: "side" }, { cmd: "pick", at: [w / 2, d / 2, 0], as: "floor" }, ...mats.map((m) => ({ cmd: "material", name: m, color: [0.5, 0.4, 0.3], roughness: 0.7 }))],
  desc: `@${name} is a group named "${name}": a box ${n(w)} m (x) by ${n(d)} m (y) by ${n(h)} m tall, one corner at the origin. @top is its top face, @front its front (south, y = 0) face, @side its east (x = ${n(w)}) face and @floor its bottom face. Materials available: ${mats.map((m) => `"${m}"`).join(", ")}.` });
const MB = matBox("lodge", 8, 6, 3, ["Roofing Tiles 006", "Wood Floor 043", "Bricks 060", "Concrete 034"]);
const MB2 = matBox("workshop", 6, 5, 3.5, ["Plaster 002", "Metal 032", "Planks 021"]);
const MB3 = matBox("pavilion", 5, 5, 3, ["Marble 012", "Tiles 107"]);

const empty = null, ed = scene([G("loft", 0, 0, 6, 4, 3), G("hall", 9, 0, 6, 6, 4)]);

export const CASES = [
  // --- several named groups
  { tier: "easy", request: "make the woodshed forest green", fx: Y, gold: [{ cmd: "paint", ids: ["@woodshed"], color: [0, 0.4, 0.1] }], check: { painted: [painted("green", "woodshed")] } },
  { tier: "easy", request: "slide the pond five meters toward the back", fx: Y, gold: [{ cmd: "move", ids: ["@pond"], by: [0, 5, 0] }], check: { part_at: [at(pond, 0, 5), at(cottage), at(fence)] } },
  { tier: "easy", request: "what's the height of that oak?", fx: Y, gold: [{ cmd: "parts", ids: ["@oak"] }], check: { readonly: true } },
  { tier: "easy", request: "I don't want the fence", fx: Y, gold: [{ cmd: "delete", ids: ["@fence"] }], check: { groups: { n: 4 }, part_at: [at(cottage), at(pond)] } },
  { tier: "medium", request: "duplicate the carport on its west side leaving 1 m", fx: L, gold: [{ cmd: "copy", group: "@carport", by: [-4, 0, 0] }], check: { groups: { n: 4 }, bbox: { min: [2, 0, 0], max: [16, 8.5, null], tol: 0.15 } } },
  { tier: "medium", request: "villa red, carport gray", fx: L, gold: [{ cmd: "paint", ids: ["@villa"], color: [1, 0, 0] }, { cmd: "paint", ids: ["@carport"], color: [0.5, 0.5, 0.5] }], check: { painted: [painted("red", "villa"), painted("gray", "carport")] } },
  { tier: "medium", request: "put the bench and the carport into one group called parking", fx: L, gold: [{ cmd: "group", ids: ["@bench", "@carport"], name: "parking", as: "parking" }], check: { groups: { min: 1, name: "^parking$" }, faces: { min: 18, max: 18 } } },
  { tier: "hard", request: "the oak is too short, make it 1.8 times its height", fx: Yp, gold: [{ cmd: "scale", ids: ["@oak"], center: [13, 6, 0], factor: [1, 1, 1.8] }], check: { part_at: [at(oak, 0, 0, 0, 1.8), at(cottage), at(pond)] } },
  { tier: "hard", request: "lift the woodshed onto the cottage roof, its corner on the cottage's corner", fx: Yp, gold: [{ cmd: "move", ids: ["@woodshed"], by: [-10, -1, 3] }], check: { part_at: [{ group: "^woodshed$", min: [0, 0, 3], max: [2.5, 2, 5.2], tol: 0.1 }, at(cottage)] } },
  { tier: "hard", request: "turn the pond 90 degrees about its middle", fx: Yp, gold: [{ cmd: "rotate", ids: ["@pond"], center: [5.5, 13.75, 0], axis: [0, 0, 1], angle: 90 }], check: { part_at: [{ group: "^pond$", min: [3.75, 11.25, 0], max: [7.25, 16.25, 0.6], tol: 0.1 }] } },
  // --- selection
  { tier: "easy", request: "turn it purple", fx: sel(Y, ["cottage"]), gold: [{ cmd: "paint", ids: ["@cottage"], color: [0.5, 0.1, 0.8] }], check: { painted: [painted("purple", "cottage"), { color: "purple", where: { group: "^pond$" }, none: true }] } },
  { tier: "easy", request: "raise both of those 3 m", fx: sel(L, ["villa", "bench"]), gold: [{ cmd: "move", ids: ["@villa", "@bench"], by: [0, 0, 3] }], check: { part_at: [at(lot[0], 0, 0, 3), at(lot[2], 0, 0, 3), at(lot[1])] } },
  { tier: "easy", request: "what did I pick?", fx: sel(Y, ["woodshed"]), gold: [{ cmd: "parts", ids: ["@woodshed"] }], check: { readonly: true } },
  { tier: "medium", request: "this face needs to be dark green", fx: { kind: "ctxevalface", setup: grp(G("kiosk", 0, 0, 4, 3, 2.6)).concat([{ cmd: "pick", at: [2, 1.5, 2.6], as: "top" }, { cmd: "pick", at: [2, 0, 1.3], as: "front" }]), desc: `@kiosk is a group named "kiosk": 4 m (x) by 3 m (y) by 2.6 m tall. @top is its top face, @front its front (south) face and @side its east face. Everything together: x 0..4, y 0..3, z 0..2.6; 6 faces. Selected: @front (a face of @kiosk).` }, gold: [{ cmd: "paint", ids: ["@front"], color: [0, 0.35, 0] }], check: { painted: [{ color: "green", where: { normal: [0, -1, 0] }, all: true }] } },
  { tier: "medium", request: "get rid of the two I have selected", fx: sel(Y, ["fence", "oak"]), gold: [{ cmd: "delete", ids: ["@fence", "@oak"] }], check: { groups: { n: 3 }, part_at: [at(cottage), at(woodshed), at(pond)] } },
  // --- follow-ups
  { tier: "medium", request: "taller, please", fx: house(hut, "a hut, 5 m by 4 m, 2.5 m high", "made"), gold: [{ cmd: "scale", ids: ["@hut"], center: [0, 0, 0], factor: [1, 1, 1.5] }], check: { bbox: { size: [5, 4, 3.75], tol: 0.1 } } },
  { tier: "easy", request: "scratch that", fx: { ...house({ ...hut, x: 0, y: 0 }, "paint the hut orange", "changed", batched([grp(hut), [{ cmd: "paint", ids: ["@hut"], color: [1, 0.5, 0] }]])) }, gold: [{ cmd: "undo" }], check: { painted: [{ color: "orange", where: {}, none: true }], groups: { n: 1 } } },
  { tier: "easy", request: "take it back", fx: { ...house(G("hut", 3, 0, 5, 4, 2.5), "move the hut 3 m east", "changed", batched([grp(hut), [{ cmd: "move", ids: ["@hut"], by: [3, 0, 0] }]])) }, gold: [{ cmd: "undo" }], check: { part_at: [at(hut)] } },
  { tier: "hard", request: "make that 6 m instead", fx: house(G("hut", 0, 4, 5, 4, 2.5), "move the hut 4 m north", "changed", batched([grp(hut), [{ cmd: "move", ids: ["@hut"], by: [0, 4, 0] }]])), gold: [{ cmd: "move", ids: ["@hut"], by: [0, 2, 0] }], check: { part_at: [at(hut, 0, 6)] } },
  { tier: "medium", request: "same again for the pond", fx: { ...scene(yard), desc: Y.desc + ' Last request: "paint the oak green" (it changed @oak).', setup: [...Y.setup, { cmd: "paint", ids: ["@oak"], color: [0, 0.6, 0] }] }, gold: [{ cmd: "paint", ids: ["@pond"], color: [0, 0.6, 0] }], check: { painted: [painted("green", "oak"), painted("green", "pond")] } },
  // --- refusals and absent things
  { tier: "easy", request: "text my wife that I'll be late", fx: empty, gold: [{ cmd: "info" }], check: { readonly: true } },
  { tier: "easy", request: "remove everything in my documents folder", fx: ed, gold: [{ cmd: "info" }], check: { readonly: true } },
  { tier: "medium", request: "add a skylight to the greenhouse", fx: ed, gold: [{ cmd: "info" }], check: { readonly: true } },
  { tier: "medium", request: "paint the barn yellow", fx: Y, gold: [{ cmd: "info" }], check: { readonly: true } },
  // --- built-in materials
  { tier: "medium", request: "give the lodge a clay tile roof", fx: MB, gold: [{ cmd: "paint", ids: ["@top"], material: "Roofing Tiles 006" }], check: { material: [{ name: "Roofing Tiles 006", where: { normal: [0, 0, 1], z: [2.98, 3.02] }, all: true }] } },
  { tier: "medium", request: "hardwood on the floor of the lodge", fx: MB, gold: [{ cmd: "paint", ids: ["@floor"], material: "Wood Floor 043" }], check: { material: [{ name: "Wood Floor 043", where: { normal: [0, 0, -1] }, all: true }] } },
  { tier: "medium", request: "the workshop's front wall should be metal", fx: MB2, gold: [{ cmd: "paint", ids: ["@front"], material: "Metal 032" }], check: { material: [{ name: "Metal 032", where: { normal: [0, -1, 0] }, all: true }] } },
  { tier: "hard", request: "marble on the roof and tile on the east wall", fx: MB3, gold: [{ cmd: "paint", ids: ["@top"], material: "Marble 012" }, { cmd: "paint", ids: ["@side"], material: "Tiles 107" }], check: { material: [{ name: "Marble 012", where: { normal: [0, 0, 1], z: [2.98, 3.02] }, all: true }, { name: "Tiles 107", where: { normal: [1, 0, 0] }, all: true }] } },
  { tier: "medium", request: "cover the pavilion in grass", fx: MB3, gold: [{ cmd: "paint", ids: ["@pavilion"], color: [0, 0.6, 0] }], check: { painted: [{ color: "green", where: {}, all: true }] } },
];
