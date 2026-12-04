// v6 held-out eval cases, drawing sheets (LayoutCraft). Hand-written; sheet names, house names and sizes are not the ones
// gen/templates_v6_layout.mjs draws from, and the wording is different. Fixtures use the same builder (ids are exact).
import { makeRng } from "../../gen/templates.mjs";
import { sheetFx, info, item, sheetOf } from "../../gen/templates_v6_layout.mjs";
const r = makeRng(11);
const S = (name, items = [], extra = {}) => ({ name, number: "", paper: "a3", items, ...extra });
const H = { w: 9, d: 6.5, h: 3 };
const ev = (model, sheets, name = "lodge") => sheetFx(r, { model, sheets, house: H, name });
const sheetKind = (fx, kind) => ({ ...fx, kind });
const VP = (scale, from_view = "top", rect = [25, 25, 300, 220]) => ({ t: "vp", rect, scale, from_view });
const rm = (fx) => sheetKind(fx, fx.kind + "_eval");
const east = (n) => ({ x: n });

// fixtures
const empty = null;
const two = ev("none", [S("Ground Level", [], { number: "L-1" }), S("Upper Level", [], { number: "L-2" })]);
const three = ev("none", [S("Ground Level"), S("Upper Level"), S("Notes and Legends")]);
const withHouse = ev("box", [S("East Side")]);
const withVp = ev("box", [S("Lodge Overview", [VP(50)])]);
const withDim = ev("box", [S("Lodge Overview", [VP(50)])]);
const txt = ev("none", [S("Legends", [{ t: "text", at: [40, 60], text: "Hatch = concrete" }])]);
const tbl = ev("none", [S("Schedules", [{ t: "table", at: [30, 50], rows: [["Tag", "Qty", "Note"], ["W1", "4", "fixed"], ["W2", "2", "tilt"]] }])]);
const crossing = ev("none", [S("Layout Test", [{ t: "line", pts: [[30, 90], [260, 90]] }, { t: "line", pts: [[150, 30], [150, 160]] }])]);
const shortLine = ev("none", [S("Layout Test", [{ t: "line", pts: [[30, 90], [110, 90]] }, { t: "line", pts: [[190, 30], [190, 160]] }])]);
const oneLine = ev("none", [S("Layout Test", [{ t: "line", pts: [[40, 120], [240, 120]] }])]);
const frame = ev("none", [S("Layout Test", [{ t: "line", kind: "rect", pts: [[40, 40], [200, 130]] }])]);
const richInfo = ev("box", [S("Lodge Overview", [VP(50), { t: "text", at: [30, 260], text: "Draft issue" }]), S("Schedules", [{ t: "table", at: [30, 50], rows: [["Tag", "Qty"], ["W1", "4"]] }])]);
const broken = (() => {
  const fx = ev("box", [S("Lodge Overview", [VP(50), { t: "dim", pts: [[0, 0, 0], [H.w, 0, 0]], mode: "horizontal" }])]);
  const rebuild = fx.setup.slice(0, 4);
  return { ...fx, kind: "evalbroken", setup: [...fx.setup, { cmd: "delete", ids: ["@lodge"] }, ...rebuild], desc: fx.desc + " The lodge was deleted and redrawn in exactly the same place, so @d1 has lost its anchors (broken)." };
})();
const room = (() => {
  const fx = ev("room", [S("Ground Level")]);
  fx.setup.push({ cmd: "viewport_add", sheet: "@s1", rect_mm: [20, 20, 360, 250], scale: "1:100", view: { type: "plan", cut_z: 1.2, floor_z: 0 }, as: "plan1" });
  return { ...fx, kind: "evalplan", desc: fx.desc + " @plan1 is a plan viewport on @s1 (floor plan cut at 1.2 m, scale 1:100)." };
})();
const roomSheet = sheetKind(ev("room", [S("Ground Level")]), "evalroomsheet");
const roomOnly = sheetKind(ev("room", []), "evalroom");
const boxOnly = sheetKind(ev("box", []), "evalbox");
const vpe = ev("box", [S("Lodge Overview", [{ t: "vp", rect: [20, 20, 200, 150], scale: 100, from_view: "front" }])]);
const emptyHouse = sheetKind(ev("box", [S("Facade Sheet")]), "evalfacade");

const id = (fx, i = 0, j = 0) => fx.sheets[i].items[j].id;
const Nxt = (fx) => fx.next;

export const CASES = [
  { tier: "easy", request: "I'd like a brand new tabloid page called East Elevation, number E-5", fx: empty, gold: [{ cmd: "sheet_add", name: "East Elevation", number: "E-5", paper: "tabloid" }], check: { probes: [info(sheetOf("East Elevation", "paper.name", "eq", "Tabloid"), sheetOf("East Elevation", "number", "eq", "E-5"))] } },
  { tier: "easy", request: "the Upper Level sheet ought to be called Mezzanine", fx: two, gold: [{ cmd: "sheet_edit", sheet: "@s2", name: "Mezzanine" }], check: { probes: [info(sheetOf("Mezzanine", "number", "eq", "L-2"))] } },
  { tier: "medium", request: "bump the Ground Level page up to A2 and put the client as Mr Haddad in its title block", fx: two, gold: [{ cmd: "sheet_edit", sheet: "@s1", paper: "a2", fields: { client: "Mr Haddad" } }], check: { probes: [info(sheetOf("Ground Level", "paper.name", "eq", "A2"), sheetOf("Ground Level", "fields.client", "eq", "Mr Haddad"))] } },
  { tier: "easy", request: "scrap the Notes and Legends sheet", fx: three, gold: [{ cmd: "sheet_delete", sheet: "@s3" }], check: { probes: [info({ path: "sheets", op: "len", value: 2 })] } },
  { tier: "medium", request: "the Overview sheet needs a twin, call the twin Overview Rev B", fx: withVp, gold: [{ cmd: "sheet_duplicate", sheet: "@s1", name: "Overview Rev B" }], check: { probes: [info({ path: "sheets", op: "len", value: 2 }, sheetOf("Overview Rev B", "paper.name", "nonnull"))] } },
  { tier: "medium", request: "reorder: Notes and Legends first, Upper Level second, Ground Level last", fx: three, gold: [{ cmd: "sheet_order", sheets: ["@s3", "@s2", "@s1"] }], check: { probes: [info({ path: "sheets.0.name", op: "eq", value: "Notes and Legends" }, { path: "sheets.1.name", op: "eq", value: "Upper Level" }, { path: "sheets.2.name", op: "eq", value: "Ground Level" })] } },
  { tier: "hard", request: "East Side needs the east elevation at 1:50", fx: withHouse, gold: [{ cmd: "viewport_add", sheet: "@s1", scale: "1:50", view: { type: "elevation", dir: [1, 0, 0] } }], check: { probes: [info(item(Nxt(withHouse), "view.type", "eq", "elevation"), item(Nxt(withHouse), "view.dir", "approx", [1, 0, 0], 0.02), item(Nxt(withHouse), "scale", "approx", 50, 0.01))] } },
  { tier: "hard", request: "drop a floor plan on Ground Level, slice height 1.1 m, drawn at one to a hundred, filling a 330 by 240 mm window whose corner is at 20, 20", fx: roomSheet, gold: [{ cmd: "viewport_add", sheet: "@s1", rect_mm: [20, 20, 330, 240], scale: "1:100", view: { type: "plan", cut_z: 1.1, floor_z: 0 } }], check: { probes: [info(item(Nxt(roomSheet), "view.type", "eq", "plan"), item(Nxt(roomSheet), "view.cut_z", "approx", 1.1, 0.01), item(Nxt(roomSheet), "rect_mm", "approx", [20, 20, 330, 240], 0.05))] } },
  { tier: "medium", request: "put the left-side view on East Side, 1/25, in a 150 x 120 box at x 30 and y 40", fx: withHouse, gold: [{ cmd: "viewport_add", sheet: "@s1", from_view: "left", scale: "1:25", rect_mm: [30, 40, 150, 120] }], check: { probes: [info(item(Nxt(withHouse), "scale", "approx", 25, 0.01), item(Nxt(withHouse), "rect_mm", "approx", [30, 40, 150, 120], 0.05))] } },
  { tier: "easy", request: "that front view is too big, show it at 1:200", fx: vpe, gold: [{ cmd: "viewport_edit", id: "@v1", scale: "1:200" }], check: { probes: [info(item(id(vpe), "scale", "approx", 200, 0.01))] } },
  { tier: "medium", request: "shift the viewport to 60 across, 30 down, and shrink it to 160 x 110 mm", fx: vpe, gold: [{ cmd: "viewport_edit", id: "@v1", rect_mm: [60, 30, 160, 110] }], check: { probes: [info(item(id(vpe), "rect_mm", "approx", [60, 30, 160, 110], 0.05), item(id(vpe), "scale", "approx", 100, 0.01))] } },
  { tier: "hard", request: "on Lodge Overview, dimension the lodge's north side from the north-west corner to the north-east corner, horizontally", fx: withDim, gold: [{ cmd: "sheet_dim", sheet: "@s1", anchors: [{ point: [0, H.d, 0] }, { point: [H.w, H.d, 0] }], mode: "horizontal" }], check: { probes: [info(item(Nxt(withDim), "measured.spans.0.value_m", "approx", H.w, 0.02), item(Nxt(withDim), "mode", "eq", "horizontal"))] } },
  { tier: "hard", request: "the lodge was redrawn and my dimension went dead, hook it back up", fx: broken, gold: [{ cmd: "sheet_reattach", all_exact: true }], check: { probes: [info({ path: "sheets.*.items", find: { kind: "dimension" }, get: "measured.attached", op: "eq", value: true })] } },
  { tier: "hard", request: "auto-dimension the plan with just the overall outside sizes", fx: room, gold: [{ cmd: "dimension_auto", viewport: "@plan1", scope: ["exterior"] }], check: { probes: [info({ path: "sheets.*.items", find: { part: "exterior/south" }, get: "measured.spans.0.value_m", op: "approx", value: H.w + 0.2, tol: 0.02 }, { path: "sheets.*.items", find: { part: "exterior/east" }, get: "measured.spans.0.value_m", op: "approx", value: H.d + 0.2, tol: 0.02 })] } },
  { tier: "medium", request: "frame the layout test sheet with a rectangle going from (15, 15) to (405, 282) mm", fx: sheetKind(ev("none", [S("Layout Test")]), "evalblank"), gold: [{ cmd: "sheet_line", sheet: "@s1", kind: "rect", pts_mm: [[15, 15], [405, 282]] }], check: { probes: [info(item(2, "kind", "eq", "rect"), item(2, "pts_mm", "approx", [[15, 15], [405, 282]], 0.05))] } },
  { tier: "medium", request: "a red 0.5 mm line on Layout Test from 20,200 to 380,200 millimetres", fx: sheetKind(ev("none", [S("Layout Test")]), "evalblank"), gold: [{ cmd: "sheet_line", sheet: "@s1", pts_mm: [[20, 200], [380, 200]], w_mm: 0.5, color: "#ff0000" }], check: { probes: [info(item(2, "pts_mm", "approx", [[20, 200], [380, 200]], 0.05), item(2, "pen.w_mm", "approx", 0.5, 0.005), item(2, "pen.color", "eq", "#ff0000"))] } },
  { tier: "medium", request: "label the legend sheet's lower left with 'Hatch = brick', 4 mm letters, at (40, 250)", fx: txt, gold: [{ cmd: "sheet_text", sheet: "@s1", at_mm: [40, 250], text: "Hatch = brick", height_mm: 4 }], check: { probes: [info(item(id(txt) + 1, "paragraphs", "eq", ["Hatch = brick"]), item(id(txt) + 1, "height_mm", "approx", 4, 0.01))] } },
  { tier: "easy", request: "the legend note is wrong, it should read Hatch = masonry", fx: txt, gold: [{ cmd: "sheet_text", id: "@t1", text: "Hatch = masonry" }], check: { probes: [info(item(id(txt), "paragraphs", "eq", ["Hatch = masonry"]), item(id(txt), "at_mm", "approx", [40, 60], 0.01))] } },
  { tier: "hard", request: "build a small table on Layout Test at (30, 40) mm: header Tag, Qty then rows C1 and 6, C2 and 3", fx: sheetKind(ev("none", [S("Layout Test")]), "evalblank"), gold: [{ cmd: "sheet_table", sheet: "@s1", at_mm: [30, 40], rows: [["Tag", "Qty"], ["C1", "6"], ["C2", "3"]] }], check: { probes: [info(item(2, "rows", "eq", [["Tag", "Qty"], ["C1", "6"], ["C2", "3"]]))] } },
  { tier: "medium", request: "in the schedule table, W2's quantity should be 5 not 2", fx: tbl, gold: [{ cmd: "sheet_table", id: id(tbl), cells: [{ row: 2, col: 1, text: "5" }] }], check: { probes: [info(item(id(tbl), "rows", "eq", [["Tag", "Qty", "Note"], ["W1", "4", "fixed"], ["W2", "5", "tilt"]]))] } },
  { tier: "medium", request: "drop this spreadsheet selection onto the Layout Test sheet as a table at (50, 60):\nBeam\tSpan\nB1\t4.2\nB2\t3.6", fx: sheetKind(ev("none", [S("Layout Test")]), "evalblank"), gold: [{ cmd: "sheet_table_paste", sheet: "@s1", at_mm: [50, 60], text: "Beam\tSpan\nB1\t4.2\nB2\t3.6" }], check: { probes: [info(item(2, "rows", "eq", [["Beam", "Span"], ["B1", "4.2"], ["B2", "3.6"]]))] } },
  { tier: "hard", request: "the horizontal line runs through the vertical one; cut off its left part (I'm clicking at 80, 90)", fx: crossing, gold: [{ cmd: "sheet_trim", item: id(crossing, 0, 0), at_mm: [80, 90] }], check: { probes: [info(item(id(crossing, 0, 0), "pts_mm", "approx", [[150, 90], [260, 90]], 0.05))] } },
  { tier: "hard", request: "make the horizontal line reach the vertical line (its right end is the one to pull, near 110, 90)", fx: shortLine, gold: [{ cmd: "sheet_extend", item: id(shortLine, 0, 0), at_mm: [110, 90] }], check: { probes: [info(item(id(shortLine, 0, 0), "pts_mm", "approx", [[30, 90], [190, 90]], 0.05))] } },
  { tier: "hard", request: "draw a second line 12 mm under the first one", fx: oneLine, gold: [{ cmd: "sheet_offset", item: id(oneLine), distance_mm: 12, at_mm: [140, 132] }], check: { probes: [info(item(Nxt(oneLine), "pts_mm", "approx", [[40, 132], [240, 132]], 0.05), item(id(oneLine), "pts_mm", "approx", [[40, 120], [240, 120]], 0.01))] } },
  { tier: "hard", request: "shrink-copy the box: another rectangle 6 mm inside it", fx: frame, gold: [{ cmd: "sheet_offset", item: id(frame), distance_mm: 6, side: "inside" }], check: { probes: [info(item(Nxt(frame), "kind", "eq", "rect"), item(Nxt(frame), "pts_mm", "approx", [[46, 46], [194, 124]], 0.05))] } },
  { tier: "medium", request: "remove the note on Legends", fx: txt, gold: [{ cmd: "sheet_item_delete", ids: ["@t1"] }], check: { probes: [info(sheetOf("Legends", "items", "len", 0))] } },
  { tier: "easy", request: "tell me everything that's on every sheet", fx: richInfo, gold: [{ cmd: "sheets_info" }], check: { readonly: true } },
  { tier: "easy", request: "can I tell whether the drawings are still being generated?", fx: richInfo, gold: [{ cmd: "drafting_status" }], check: { readonly: true } },
  { tier: "hard", request: "set up the whole permit package at 1:100 on A2", fx: roomOnly, gold: [{ cmd: "layout_preset", preset: "permit", paper: "a2", scale: "1:100" }], check: { probes: [info({ path: "sheets", op: "len", value: 3 }, sheetOf("Cover and sheet index", "paper.name", "eq", "A2"))] } },
  { tier: "hard", request: "two A3 pages please: 'Front' showing the front view at 1:50 and 'Roof' showing the top view at 1:100", fx: boxOnly, gold: [{ cmd: "sheets", sheet: "a3", pages: [{ title: "Front", viewports: [{ view: "front", scale: "1:50" }] }, { title: "Roof", viewports: [{ view: "top", scale: "1:100" }] }] }], check: { probes: [info({ path: "sheets", op: "len", value: 2 }, sheetOf("Front", "paper.name", "eq", "A3"), sheetOf("Roof", "paper.name", "eq", "A3"))] } },
  { tier: "medium", request: "where can I attach dimensions in that view? give me the edge midpoints", fx: withVp, gold: [{ cmd: "viewport_points", viewport: "@v1", kinds: ["midpoint"] }], check: { readonly: true } },
  { tier: "medium", request: "what would the Overview sheet look like as raw drawing data?", fx: withVp, gold: [{ cmd: "sheet_ir", sheet: "@s1" }], check: { readonly: true } },
];
