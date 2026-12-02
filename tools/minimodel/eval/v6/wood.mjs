// v6 held-out eval cases, woodworking (parts layout, laid-out view, cut stock and plan, dado / rabbet / tenon, component flags).
// Hand-written; fixtures and wording are not from gen/templates_v6_wood.mjs (other board names, other sizes).
import { brd, boardDesc, stock, doc } from "../../gen/templates_v6_wood.mjs";
const fmt = (v) => String(+(+v).toFixed(3));
const fx = (kind, setup, desc) => ({ kind, setup, desc, trusted: true });
const M3 = (a, b, c) => `${fmt(a)} m (x) by ${fmt(b)} m (y) by ${fmt(c)} m tall`;

// a small cabinet carcass laid out as separate boards
const carcass = (() => {
  const setup = [...brd("left_wall", 0, 0, 0, 0.9, 0.35, 0.018), ...brd("right_wall", 1, 0, 0, 1.9, 0.35, 0.018), ...brd("floor_board", 2, 0, 0, 2.764, 0.35, 0.018), ...brd("top_cap", 3, 0, 0, 3.764, 0.35, 0.018)];
  const desc = [boardDesc("left_wall", 0.9, 0.35, 0.018, ", one corner at (0, 0, 0)"), boardDesc("right_wall", 0.9, 0.35, 0.018, ", one corner at (1, 0, 0)"), boardDesc("floor_board", 0.764, 0.35, 0.018, ", one corner at (2, 0, 0)"), boardDesc("top_cap", 0.764, 0.35, 0.018, ", one corner at (3, 0, 0)"), "Everything together: 4 parts."].join(" ");
  return fx("evalcarcass", setup, desc);
})();
const carcassLaid = fx("evalcarcass_laid", [...carcass.setup, { cmd: "lay_out_parts", on: true }], carcass.desc + " The parts are currently laid out flat (the laid-out view is on, so nothing can be changed until it is switched off).");
const stockEval = fx("evalstock", [{ cmd: "cut_stock", kerf: 0.006, sheet: [2.2, 1.1], currency: "GBP" }], "empty model. The cut stock is set to: kerf 6 mm, sheets 2.2 by 1.1 m, currency GBP.");
const stockEval2 = fx("evalstock_plan", [...carcass.setup, { cmd: "cut_stock", kerf: 0.006, sheet: [2.2, 1.1], currency: "GBP" }], carcass.desc + " The cut stock is set to: kerf 6 mm, sheets 2.2 by 1.1 m, currency GBP.");

// dado: bottom board 0.8 x 0.35 x 0.02, a 16 mm partition standing at x = 0.35
const cab = (() => {
  const setup = [...brd("cab_bottom", 0, 0, 0, 0.8, 0.35, 0.02), ...brd("partition", 0.35, 0, 0.02, 0.366, 0.35, 0.5)];
  return fx("evaldado", setup, `${boardDesc("cab_bottom", 0.8, 0.35, 0.02, ", one corner at the origin")} @partition is a group named "partition": ${M3(0.016, 0.35, 0.48)}, standing on top of cab_bottom with its low corner at (0.35, 0, 0.02).`);
})();
// rabbet: a back panel with a side piece flush at its west edge
const rab = (() => {
  const setup = [...brd("shelf_back", 0, 0, 0, 1.1, 0.4, 0.022), ...brd("edge_strip", 0, 0, 0.022, 0.02, 0.4, 0.3)];
  return fx("evalrabbet", setup, `${boardDesc("shelf_back", 1.1, 0.4, 0.022, ", one corner at the origin")} @edge_strip is a group named "edge_strip": ${M3(0.02, 0.4, 0.278)}, standing on top of shelf_back with its low corner at (0, 0, 0.022).`);
})();
// tenon: a table leg and an apron meeting its east face
const leg = (() => {
  const setup = [...brd("table_leg", 0, 0, 0, 0.06, 0.07, 0.72), ...brd("long_apron", 0.06, 0, 0.55, 0.96, 0.07, 0.59)];
  return fx("evaltenon", setup, `${boardDesc("table_leg", 0.06, 0.07, 0.72, ", one corner at the origin")} @long_apron is a group named "long_apron": ${M3(0.9, 0.07, 0.04)}, its west end touching the east face of table_leg with its low corner at (0.06, 0, 0.55).`);
})();
const comp = (cuts, face) => {
  const setup = [...brd("g_0", 0, 0, 0, 0.8, 0.12, 1.1), { cmd: "make_component", ids: ["@g_0"], name: "Sash window", as: "def_0" }, { cmd: "place", component: "Sash window", at: [0, 4, 0], as: "sash_window" }, ...brd("g_1", 0, 0, 0, 1.2, 0.02, 2.2), { cmd: "make_component", ids: ["@g_1"], name: "Palm sprite", as: "def_1" }, { cmd: "place", component: "Palm sprite", at: [3, 4, 0], as: "palm_sprite" }];
  if (cuts != null) setup.push({ cmd: "component_cuts", id: "@sash_window", cuts });
  if (face != null) setup.push({ cmd: "component_face_me", id: "@palm_sprite", on: face });
  return fx("evalcomps", setup, `@sash_window is a component named "Sash window": ${M3(0.8, 0.12, 1.1)}. @palm_sprite is a component named "Palm sprite": ${M3(1.2, 0.02, 2.2)}.`);
};
const vol = (d, w, l) => +(d * w * l).toFixed(8);

export const CASES = [
  { tier: "medium", request: "if I took the cabinet apart and spread all the pieces on the floor, where would each piece go?", fx: carcass, gold: [{ cmd: "parts_layout" }], check: { readonly: true } },
  { tier: "medium", request: "flat layout of the two walls only, 15 mm between the pieces", fx: carcass, gold: [{ cmd: "parts_layout", ids: ["@left_wall", "@right_wall"], gap: 0.015 }], check: { readonly: true, reply: [{ key: "gap", approx: 0.015, tol: 0.0005 }] } },
  { tier: "easy", request: "I want to see every board lying flat next to each other", fx: carcass, gold: [{ cmd: "lay_out_parts", on: true }], check: { reply_eq: [{ key: "laid_out", value: true }] } },
  { tier: "easy", request: "ok that's enough of the flat view, switch back", fx: carcassLaid, gold: [{ cmd: "lay_out_parts", on: false }], check: { reply_eq: [{ key: "laid_out", value: false }] } },
  { tier: "easy", request: "my saw eats 2.5 mm per cut", fx: stockEval, gold: [{ cmd: "cut_stock", kerf: 0.0025 }], check: { probes: [stock({ path: "cut_stock.kerf", op: "approx", value: 0.0025, tol: 0.0001 })] } },
  { tier: "medium", request: "the lumber yard cuts melamine sheets 2.75 m by 2.07 m", fx: stockEval, gold: [{ cmd: "cut_stock", sheet: [2.75, 2.07] }], check: { probes: [stock({ path: "cut_stock.sheet", op: "approx", value: [2.75, 2.07], tol: 0.002 })] } },
  { tier: "hard", request: "walnut is 14 per board foot", fx: stockEval, gold: [{ cmd: "cut_stock", materials: { walnut: { board_foot_price: 14 } } }], check: { probes: [stock({ path: "cut_stock.materials.walnut.board_foot_price", op: "approx", value: 14, tol: 0.001 })] } },
  { tier: "easy", request: "undo my stock changes and use the standard ones again", fx: stockEval, gold: [{ cmd: "cut_stock", reset: true }], check: { probes: [stock({ path: "cut_stock.kerf", op: "approx", value: 0.003, tol: 0.0002 }, { path: "cut_stock.currency", op: "eq", value: "$" })] } },
  { tier: "medium", request: "how many sheets of my stock will the whole cabinet need?", fx: stockEval2, gold: [{ cmd: "cut_plan" }], check: { readonly: true } },
  { tier: "hard", request: "try the cut plan for just the two caps with a 4 mm blade", fx: stockEval2, gold: [{ cmd: "cut_plan", ids: ["@floor_board", "@top_cap"], kerf: 0.004 }], check: { readonly: true } },
  { tier: "medium", request: "plow a groove in cab_bottom for the partition to sit in", fx: cab, gold: [{ cmd: "dado", ids: ["@cab_bottom", "@partition"] }], check: { reply_eq: [{ key: "joint", value: "dado" }], reply: [{ key: "removed_volume", approx: vol(0.02 / 3, 0.016, 0.35), tol: 3e-7 }] } },
  { tier: "hard", request: "groove under the partition, 6 mm deep and 18 mm across (a bit loose)", fx: cab, gold: [{ cmd: "dado", ids: ["@cab_bottom", "@partition"], depth: 0.006, width: 0.018 }], check: { reply_eq: [{ key: "joint", value: "dado" }], reply: [{ key: "removed_volume", approx: vol(0.006, 0.018, 0.35), tol: 3e-7 }, { key: "width", approx: 0.018, tol: 0.0003 }] } },
  { tier: "medium", request: "the edge strip needs to be let into the edge of shelf_back, 8 mm deep", fx: rab, gold: [{ cmd: "rabbet", ids: ["@shelf_back", "@edge_strip"], depth: 0.008 }], check: { reply_eq: [{ key: "joint", value: "rabbet" }], reply: [{ key: "removed_volume", approx: vol(0.008, 0.02, 0.4), tol: 3e-7 }] } },
  { tier: "hard", request: "join the apron to the leg with a mortise and tenon: 35 mm long, 12 mm thick, 10 mm shoulders", fx: leg, gold: [{ cmd: "tenon", ids: ["@table_leg", "@long_apron"], length: 0.035, thickness: 0.012, shoulder: 0.01 }], check: { reply_eq: [{ key: "joint", value: "tenon" }], reply: [{ key: "removed_volume", approx: +(0.035 * 0.012 * (0.07 - 0.02)).toFixed(8), tol: 3e-7 }] } },
  { tier: "easy", request: "that sash window should punch a hole through whatever wall I put it on", fx: comp(null, null), gold: [{ cmd: "component_cuts", id: "@sash_window", cuts: true }], check: { probes: [doc({ path: "components.Sash window.cuts", op: "eq", value: true })] } },
  { tier: "easy", request: "make the palm always turn toward the viewer", fx: comp(null, null), gold: [{ cmd: "component_face_me", id: "@palm_sprite", on: true }], check: { probes: [doc({ path: "components.Palm sprite.face_me", op: "eq", value: true })] } },
  { tier: "easy", request: "the palm sprite shouldn't rotate to the camera any more", fx: comp(null, true), gold: [{ cmd: "component_face_me", id: "@palm_sprite", on: false }], check: { probes: [doc({ path: "components.Palm sprite.face_me", op: "eq", value: false })] } },
  { tier: "hard", request: "use 2.4 m and 3.6 m boards, and set the saw kerf to 3.5 mm, then tell me what the cabinet costs to cut", fx: stockEval2, gold: [{ cmd: "cut_stock", kerf: 0.0035, board_lengths: [2.4, 3.6] }, { cmd: "cut_plan" }], check: { probes: [stock({ path: "cut_stock.kerf", op: "approx", value: 0.0035, tol: 0.0001 }, { path: "cut_stock.board_lengths", op: "approx", value: [2.4, 3.6], tol: 0.002 })] } },
];
