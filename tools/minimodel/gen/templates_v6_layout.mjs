// v6 layout templates: drawing sheets (LayoutCraft): sheets, viewports, dimensions, paper line work, text, tables, trim / extend /
// offset, reordering, the permit preset, automatic dimensions. Same contract as templates_v5.mjs. Checks read the RESULT through
// `sheets_info` probes (never the command text). Things an `as` cannot name (paper lines, tables, trimmed pieces) are given to the
// model by their number in the state text, and the numbers are exact because the engine hands out ids one by one: a box house
// uses ids 1..27 (the next is 28), a closed four-wall room 1..52 (next 53), an empty model starts at 1; every sheet, viewport, text,
// line, table, dimension costs one id, in the order the setup makes them.
import { fmt, r4 } from "./templates.mjs";

export const V6_LAYOUT = [];
const F = (family, name, weight, tier, fn) => V6_LAYOUT.push({ name: `v6layout_${family}_${name}`, family: `v6layout_${family}`, tier, cat: "v6", weight, fn });
export const info = (...expect) => ({ cmd: { cmd: "sheets_info" }, expect });
export const item = (id, get, op, value, tol) => ({ path: "sheets.*.items", find: { id }, get, op, value, ...(tol != null ? { tol } : {}) });
export const sheetOf = (name, get, op, value, tol) => ({ path: "sheets", find: { name }, get, op, value, ...(tol != null ? { tol } : {}) });

// ------------------------------------------------------------------ vocab
const SHEET_NAMES = ["Floor Plan", "Elevations", "Site Plan", "Details", "Cover", "Roof Plan", "Sections", "Foundation", "Electrical", "Door Schedule", "Presentation", "Framing", "Plumbing", "Front View", "Landscape"];
const NUMBERS = ["A-101", "A-102", "A-201", "S-1", "S-2", "D-3", "G-001", "E-1", "P-01", "7", "12"];
const PAPERS = [["a4", "A4", ["A4", "A4 paper", "a4 size"]], ["a3", "A3", ["A3", "A3 paper", "a3 size"]], ["a2", "A2", ["A2", "A2 paper"]], ["letter", "Letter", ["letter", "US letter", "letter size"]], ["tabloid", "Tabloid", ["tabloid", "11x17", "tabloid size"]]];
const FIELDKEYS = [["client", ["Ana Ruiz", "Dr Patel", "Harbor Co", "Nakamura", "the Okafors"]], ["project", ["Lake House", "Barn Conversion", "Studio 4", "Corner Shop", "Garden Room"]], ["drawn_by", ["JS", "MK", "R. Lee", "T. Novak"]], ["date", ["2026-03-14", "2026-05-02", "2026-11-30"]], ["revision", ["A", "B", "C", "P1", "2"]]];
const HNAMES = ["house", "cabin", "shed", "studio", "annex", "cottage", "garage", "barn"];
const VIEWWORD = { top: ["top view", "plan from above", "top"], front: ["front view", "front"], back: ["back view", "back"], left: ["left view", "left side"], right: ["right view", "right side"], iso: ["3D view", "isometric view", "iso"] };
const scaleText = (r, n) => r.pick([`1:${n}`, `1:${n}`, `1 to ${n}`, `1/${n}`, `scale 1:${n}`]);
const SCALES = [20, 25, 50, 50, 100, 100, 200];
const sheetRef = (r, sh, withNum = true) => r.pick([`the ${sh.name} sheet`, `the ${sh.name} sheet`, `${sh.name}`, `the "${sh.name}" sheet`, ...(withNum && sh.number ? [`sheet ${sh.number}`] : [])]);
const mmPos = (r, x, y) => r.pick([`${x} mm from the left and ${y} mm from the top`, `at (${x}, ${y}) mm`, `at x ${x}, y ${y} on the paper`, `${x} across and ${y} down`]);

// ------------------------------------------------------------------ fixtures
/**
 * A model (box house, closed-wall room, or nothing) plus drawing sheets. `spec.sheets`: [{name, number?, paper, items:[...]}].
 * items: {t:"vp", rect:[x,y,w,h], scale, from_view?|view?, crop?} {t:"text", at, text} {t:"line", pts, kind?} {t:"table", at, rows}
 * {t:"dim", pts:[[x,y,z],..], mode?}. Returns the commands, the ids, and the description the model is shown.
 */
export function sheetFx(r, { model = "box", sheets, house = null, name: houseName = null } = {}) {
  const name = houseName || r.pick(HNAMES);
  const w = house?.w ?? r.step(5, 12, 0.5), d = house?.d ?? r.step(4, 9, 0.5), h = house?.h ?? r.pick([2.7, 3, 3.5, 4]);
  const setup = [], lines = [];
  let next = 1;
  if (model === "box") {
    setup.push({ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h }, { cmd: "end_group" });
    next = 28;
    lines.push(`@${name} is a group named "${name}": a box ${fmt(w)} m (x) by ${fmt(d)} m (y) by ${fmt(h)} m tall, one corner at the origin. Everything together: x 0..${fmt(w)}, y 0..${fmt(d)}, z 0..${fmt(h)}; 6 faces.`);
  } else if (model === "room") {
    setup.push({ cmd: "wall", points: [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0]], thickness: 0.2, height: h, closed: true, as: name });
    next = 53;
    lines.push(`@${name} is a group named "${name}": walls 0.2 m thick, ${fmt(w)} m (x) by ${fmt(d)} m (y) on the centerlines, ${fmt(h)} m tall, the first corner at the origin.`);
  }
  const out = { kind: `sheets_${model}`, name, w, d, h, sheets: [], setup, trusted: true };
  const sd = [];
  let si = 0, vi = 0, ti = 0, di = 0;
  for (const s of sheets) {
    const sh = { as: `s${++si}`, id: next++, name: s.name, number: s.number || "", paper: s.paper || "a3", items: [] };
    const [pw, ph] = { a4: [297, 210], a3: [420, 297], a2: [594, 420], letter: [279.4, 215.9], tabloid: [431.8, 279.4] }[sh.paper];
    sh.pw = pw; sh.ph = ph;
    setup.push({ cmd: "sheet_add", name: s.name, ...(s.number ? { number: s.number } : {}), paper: sh.paper, as: sh.as });
    const parts = [];
    for (const it of s.items || []) {
      if (it.t === "vp") {
        const o = { t: "vp", as: `v${++vi}`, id: next++, rect: it.rect, scale: it.scale, view: it.from_view || it.view?.type, vw: it.from_view };
        setup.push({ cmd: "viewport_add", sheet: `@${sh.as}`, rect_mm: it.rect, scale: `1:${it.scale}`, ...(it.from_view ? { from_view: it.from_view } : { view: it.view }), ...(it.crop ? { crop: it.crop } : {}), as: o.as });
        parts.push(`viewport @${o.as} (${VIEWWORD[it.from_view]?.[0] ?? (it.view.type + " view")}, scale 1:${it.scale}, ${fmt(it.rect[2])} x ${fmt(it.rect[3])} mm at (${fmt(it.rect[0])}, ${fmt(it.rect[1])})${it.crop ? ", cropped" : ""})`);
        sh.items.push(o);
      } else if (it.t === "text") {
        const o = { t: "text", as: `t${++ti}`, id: next++, at: it.at, text: it.text };
        setup.push({ cmd: "sheet_text", sheet: `@${sh.as}`, at_mm: it.at, text: it.text, as: o.as });
        parts.push(`text @${o.as} "${it.text}" at (${fmt(it.at[0])}, ${fmt(it.at[1])}) mm`);
        sh.items.push(o);
      } else if (it.t === "line") {
        const o = { t: "line", id: next++, pts: it.pts, kind: it.kind || (it.pts.length === 2 ? "line" : "polyline") };
        setup.push({ cmd: "sheet_line", sheet: `@${sh.as}`, ...(it.kind ? { kind: it.kind } : {}), pts_mm: it.pts, ...(it.w ? { w_mm: it.w } : {}) });
        parts.push(`${o.kind === "rect" ? "rectangle" : o.kind} ${o.id} ${o.kind === "rect" ? "from" : "through"} ${it.pts.map((p) => `(${fmt(p[0])}, ${fmt(p[1])})`).join(" to ")} mm`);
        sh.items.push(o);
      } else if (it.t === "table") {
        const o = { t: "table", id: next++, at: it.at, rows: it.rows };
        setup.push({ cmd: "sheet_table", sheet: `@${sh.as}`, at_mm: it.at, rows: it.rows });
        parts.push(`table ${o.id} at (${fmt(it.at[0])}, ${fmt(it.at[1])}) mm, ${it.rows.length} rows x ${it.rows[0].length} columns, header ${it.rows[0].map((c) => `"${c}"`).join(", ")}`);
        sh.items.push(o);
      } else if (it.t === "dim") {
        const o = { t: "dim", as: `d${++di}`, id: next++, pts: it.pts };
        setup.push({ cmd: "sheet_dim", sheet: `@${sh.as}`, anchors: it.pts.map((p) => ({ point: p })), ...(it.mode ? { mode: it.mode } : {}), as: o.as });
        parts.push(`dimension @${o.as} between ${it.pts.map((p) => `(${p.map(fmt).join(", ")})`).join(" and ")}`);
        sh.items.push(o);
      }
    }
    sd.push(`@${sh.as} is a sheet named "${sh.name}"${sh.number ? `, number ${sh.number}` : ""}, ${PAPERS.find((p) => p[0] === sh.paper)[1]}${parts.length ? `. On it: ${parts.join("; ")}` : ", empty"}.`);
    out.sheets.push(sh);
  }
  if (sd.length) lines.push("Drawing sheets: " + sd.join(" "));
  out.next = next;
  out.desc = lines.length ? lines.join(" ") : "empty model";
  return out;
}
const randSheet = (r, { items = [], paper = r.pick(["a3", "a3", "a4", "a2"]), number = r.chance(0.5) ? r.pick(NUMBERS) : "", name } = {}) => ({ name, number, paper, items });
function names(r, n) { return r.shuffle(SHEET_NAMES).slice(0, n); }
const rectFor = (r, sh = { pw: 420, ph: 297 }) => { const x = r.step(10, 40, 5), y = r.step(10, 40, 5); return [x, y, r.step(80, Math.min(260, sh.pw - x - 10), 10), r.step(60, Math.min(180, sh.ph - y - 40), 10)]; };

// ------------------------------------------------------------------ l1 sheet_add
F("l1", "named", 8, "easy", (r) => {
  const nm = r.pick(SHEET_NAMES), [pk, pname, pwords] = r.pick(PAPERS);
  const number = r.chance(0.4) ? r.pick(NUMBERS) : null;
  const fx = r.chance(0.35) ? sheetFx(r, { model: r.pick(["box", "none"]), sheets: [randSheet(r, { name: r.pick(SHEET_NAMES.filter((x) => x !== nm)) })] }) : null;
  const request = r.pick([`add a new ${r.pick(pwords)} sheet called ${nm}`, `new sheet "${nm}", ${r.pick(pwords)}`, `I need another sheet for the ${nm.toLowerCase()}, on ${r.pick(pwords)} paper`, `create an empty ${r.pick(pwords)} drawing sheet named ${nm}`, `add a sheet: ${nm}, ${r.pick(pwords)}`]) + (number ? r.pick([`, number ${number}`, ` and number it ${number}`, `, sheet number ${number}`]) : "");
  const cmd = { cmd: "sheet_add", name: nm, paper: pk, ...(number ? { number } : {}), ...(r.chance(0.3) ? { as: nm.toLowerCase().replace(/\W+/g, "_") } : {}) };
  return { fx, request, commands: [cmd], check: { probes: [info(sheetOf(nm, "paper.name", "eq", pname), ...(number ? [sheetOf(nm, "number", "eq", number)] : []))] } };
});
F("l1", "fields", 4, "medium", (r) => {
  const nm = r.pick(SHEET_NAMES), [k1, v1] = r.pick(FIELDKEYS), [k2, v2] = r.pick(FIELDKEYS.filter((f) => f[0] !== k1));
  const a = r.pick(v1), b = r.pick(v2);
  const request = r.pick([`add a sheet ${nm} with ${k1.replace("_", " ")} ${a} and ${k2.replace("_", " ")} ${b} in the title block`, `new ${nm} sheet, title block: ${k1.replace("_", " ")} = ${a}, ${k2.replace("_", " ")} = ${b}`, `make a sheet called ${nm}; set ${k1.replace("_", " ")} to ${a} and ${k2.replace("_", " ")} to ${b}`]);
  return { fx: null, request, commands: [{ cmd: "sheet_add", name: nm, fields: { [k1]: a, [k2]: b } }], check: { probes: [info(sheetOf(nm, `fields.${k1}`, "eq", a), sheetOf(nm, `fields.${k2}`, "eq", b))] } };
});
F("l1", "first", 2, "medium", (r) => {
  const [n0, n1, n2] = names(r, 3);
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: n0 }), randSheet(r, { name: n1 })] });
  const request = r.pick([`add a cover sheet called ${n2} at the very front of the set`, `new sheet ${n2}, make it the first one`, `I want a ${n2} sheet at the start of the set`]);
  return { fx, request, commands: [{ cmd: "sheet_add", name: n2, order: -1 }], check: { probes: [info({ path: "sheets.0.name", op: "eq", value: n2 })] } };
});

// ------------------------------------------------------------------ l2 sheet_edit, l3 delete, l4 duplicate, l5 order
const twoSheets = (r, extra = {}) => { const [a, b, c] = names(r, 3); return sheetFx(r, { model: r.pick(["box", "none", "none"]), sheets: [randSheet(r, { name: a, ...extra }), randSheet(r, { name: b })], ...extra.fx }); };
F("l2", "rename", 5, "easy", (r) => {
  const fx = twoSheets(r), s = r.pick(fx.sheets), nn = r.pick(SHEET_NAMES.filter((x) => x !== fx.sheets[0].name && x !== fx.sheets[1].name));
  const request = r.pick([`rename ${sheetRef(r, s)} to ${nn}`, `call ${sheetRef(r, s)} "${nn}" instead`, `${sheetRef(r, s)} should be named ${nn}`, `change the name of ${sheetRef(r, s)} to ${nn}`]);
  return { fx, request, commands: [{ cmd: "sheet_edit", sheet: `@${s.as}`, name: nn }], check: { probes: [info(sheetOf(nn, "paper.name", "eq", PAPERS.find((p) => p[0] === s.paper)[1]))] } };
});
F("l2", "number_paper", 5, "medium", (r) => {
  const fx = twoSheets(r), s = r.pick(fx.sheets);
  const [pk, pname, pwords] = r.pick(PAPERS.filter((p) => p[0] !== s.paper));
  const num = r.pick(NUMBERS.filter((n) => n !== s.number));
  const both = r.chance(0.5);
  const request = both ? r.pick([`${sheetRef(r, s)}: number it ${num} and switch it to ${r.pick(pwords)}`, `make ${sheetRef(r, s)} sheet number ${num} on ${r.pick(pwords)} paper`]) : r.pick([`switch ${sheetRef(r, s)} to ${r.pick(pwords)} paper`, `change ${sheetRef(r, s)} to ${r.pick(pwords)}`, `use ${r.pick(pwords)} for ${sheetRef(r, s)}`]);
  return { fx, request, commands: [{ cmd: "sheet_edit", sheet: `@${s.as}`, paper: pk, ...(both ? { number: num } : {}) }], check: { probes: [info(sheetOf(s.name, "paper.name", "eq", pname), ...(both ? [sheetOf(s.name, "number", "eq", num)] : []))] } };
});
F("l2", "renumber", 3, "easy", (r) => {
  const fx = twoSheets(r), s = r.pick(fx.sheets), num = r.pick(NUMBERS.filter((n) => n !== s.number));
  const request = r.pick([`number ${sheetRef(r, s, false)} ${num}`, `set the sheet number of ${sheetRef(r, s, false)} to ${num}`, `${sheetRef(r, s, false)} is sheet ${num}`]);
  return { fx, request, commands: [{ cmd: "sheet_edit", sheet: `@${s.as}`, number: num }], check: { probes: [info(sheetOf(s.name, "number", "eq", num))] } };
});
F("l2", "field", 5, "medium", (r) => {
  const fx = twoSheets(r), s = r.pick(fx.sheets), [k, vs] = r.pick(FIELDKEYS), v = r.pick(vs);
  const request = r.pick([`set the ${k.replace("_", " ")} on ${sheetRef(r, s, false)} to ${v}`, `${sheetRef(r, s, false)}: ${k.replace("_", " ")} is ${v}`, `put ${v} in the ${k.replace("_", " ")} box of the title block on ${sheetRef(r, s, false)}`]);
  return { fx, request, commands: [{ cmd: "sheet_edit", sheet: `@${s.as}`, fields: { [k]: v } }], check: { probes: [info(sheetOf(s.name, `fields.${k}`, "eq", v))] } };
});
F("l2", "field_clear", 3, "medium", (r) => {
  const [a, b] = names(r, 2), [k, vs] = r.pick(FIELDKEYS), v = r.pick(vs);
  const fx = sheetFx(r, { model: "none", sheets: [{ name: a, number: "", paper: "a3", items: [] }, randSheet(r, { name: b })] });
  fx.setup.push({ cmd: "sheet_edit", sheet: "@s1", fields: { [k]: v } });
  fx.desc = fx.desc.replace(`@s1 is a sheet named "${a}"`, `@s1 is a sheet named "${a}" (title block ${k.replace("_", " ")}: ${v})`);
  const request = r.pick([`clear the ${k.replace("_", " ")} field on ${a}`, `take the ${k.replace("_", " ")} off the ${a} title block`, `remove the ${k.replace("_", " ")} entry from ${a}`]);
  return { fx, request, commands: [{ cmd: "sheet_edit", sheet: "@s1", fields: { [k]: null } }], check: { probes: [info(sheetOf(a, `fields.${k}`, "null"))] } };
});
F("l3", "delete", 5, "easy", (r) => {
  const fx = twoSheets(r), s = r.pick(fx.sheets), other = fx.sheets.find((x) => x !== s);
  const request = r.pick([`delete ${sheetRef(r, s)}`, `get rid of ${sheetRef(r, s)}`, `remove ${sheetRef(r, s)} from the set`, `I don't need ${sheetRef(r, s)} any more, delete it`]);
  return { fx, request, commands: [{ cmd: "sheet_delete", sheet: `@${s.as}` }], check: { probes: [info({ path: "sheets", op: "len", value: 1 }, sheetOf(other.name, "paper.name", "nonnull"))] } };
});
F("l4", "duplicate", 6, "easy", (r) => {
  const [a, b] = names(r, 2);
  const fx = sheetFx(r, { model: "box", sheets: [randSheet(r, { name: a, items: [{ t: "text", at: [20, 30], text: r.pick(["NOTES", "Draft", "See spec"]) }] })] });
  const s = fx.sheets[0], nn = r.chance(0.6) ? `${r.pick(SHEET_NAMES.filter((x) => x !== a))}` : null;
  const request = r.pick([`duplicate ${sheetRef(r, s)}${nn ? ` and call the copy ${nn}` : ""}`, `make a copy of ${sheetRef(r, s)}${nn ? ` named ${nn}` : ""}`, `copy ${sheetRef(r, s)} with everything on it${nn ? `, name it ${nn}` : ""}`]);
  const copyName = nn || `${a}`;
  return { fx, request, commands: [{ cmd: "sheet_duplicate", sheet: `@${s.as}`, ...(nn ? { name: nn } : {}) }], check: { probes: [info({ path: "sheets", op: "len", value: 2 }, ...(nn ? [sheetOf(nn, "paper.name", "nonnull")] : []))] } };
});
F("l5", "order", 5, "medium", (r) => {
  const [a, b, c] = names(r, 3);
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a }), randSheet(r, { name: b }), randSheet(r, { name: c })] });
  const perm = r.pick([[2, 0, 1], [1, 0, 2], [2, 1, 0], [1, 2, 0], [0, 2, 1]]);
  const ord = perm.map((i) => fx.sheets[i]);
  const say = ord.map((s) => s.name).join(", then ");
  const request = r.pick([`put the sheets in this order: ${say}`, `reorder the set so it goes ${say}`, `sheet order should be ${ord.map((s) => s.name).join(" / ")}`]);
  return { fx, request, commands: [{ cmd: "sheet_order", sheets: ord.map((s) => `@${s.as}`) }], check: { probes: [info(...ord.map((s, i) => ({ path: `sheets.${i}.name`, op: "eq", value: s.name })))] } };
});

// ------------------------------------------------------------------ l6 viewport_add
const FRONTDIR = { front: [0, -1, 0], back: [0, 1, 0], right: [1, 0, 0], left: [-1, 0, 0] };
const oneSheet = (r, extra = {}) => { const [a] = names(r, 1); return sheetFx(r, { model: extra.model || "box", sheets: [randSheet(r, { name: a, paper: extra.paper || "a3", items: extra.items || [] })] }); };
F("l6", "view_scale", 8, "medium", (r) => {
  const fx = oneSheet(r), s = fx.sheets[0], v = r.pick(["top", "front", "back", "left", "right", "iso"]), n = r.pick(SCALES);
  const rect = r.chance(0.6) ? rectFor(r, s) : null;
  const vw = r.pick(VIEWWORD[v]);
  const request = r.pick([`put a ${vw} of the ${fx.name} on ${sheetRef(r, s)} at ${scaleText(r, n)}`, `add a ${vw} to ${sheetRef(r, s)}, ${scaleText(r, n)}`, `${sheetRef(r, s)} needs a ${vw} viewport at ${scaleText(r, n)}`, `place the ${vw} on ${sheetRef(r, s)} in ${scaleText(r, n)}`]) + (rect ? r.pick([`, ${rect[2]} by ${rect[3]} mm, ${mmPos(r, rect[0], rect[1])}`, ` in a ${rect[2]} x ${rect[3]} mm window ${mmPos(r, rect[0], rect[1])}`]) : "");
  const cmd = { cmd: "viewport_add", sheet: `@${s.as}`, from_view: v, scale: `1:${n}`, ...(rect ? { rect_mm: rect } : {}), ...(r.chance(0.3) ? { as: "vp_new" } : {}) };
  return { fx, request, commands: [cmd], check: { probes: [info(item(fx.next, "kind", "eq", "viewport"), item(fx.next, "scale", "approx", n, 0.01), ...(rect ? [item(fx.next, "rect_mm", "approx", rect, 0.05)] : []))] } };
});
F("l6", "plan", 6, "hard", (r) => {
  const fx = oneSheet(r, { model: "room" }), s = fx.sheets[0], n = r.pick([50, 100, 100, 200]), cut = r.pick([1.0, 1.2, 1.5]);
  const rect = rectFor(r, s);
  const request = r.pick([`add a floor plan cut at ${cut} m to ${sheetRef(r, s)}, ${scaleText(r, n)}, ${rect[2]} x ${rect[3]} mm at (${rect[0]}, ${rect[1]})`, `put a plan view on ${sheetRef(r, s)}: cut the walls ${cut} m up, ${scaleText(r, n)}, window ${rect[2]} by ${rect[3]} mm starting ${rect[0]} across, ${rect[1]} down`, `floor plan on ${sheetRef(r, s)} at ${scaleText(r, n)} sliced at ${cut} m, ${rect[2]}x${rect[3]} mm box at (${rect[0]}, ${rect[1]})`]);
  return { fx, request, commands: [{ cmd: "viewport_add", sheet: `@${s.as}`, rect_mm: rect, scale: `1:${n}`, view: { type: "plan", cut_z: cut, floor_z: 0 } }], check: { probes: [info(item(fx.next, "view.type", "eq", "plan"), item(fx.next, "view.cut_z", "approx", cut, 0.01), item(fx.next, "scale", "approx", n, 0.01), item(fx.next, "rect_mm", "approx", rect, 0.05))] } };
});
F("l6", "elevation", 6, "hard", (r) => {
  const fx = oneSheet(r), s = fx.sheets[0], k = r.pick(["front", "back", "left", "right"]), n = r.pick([50, 100, 100]);
  const word = { front: ["front elevation", "south elevation"], back: ["back elevation", "north elevation"], left: ["west elevation", "left elevation"], right: ["east elevation", "right elevation"] }[k];
  const request = r.pick([`add the ${r.pick(word)} to ${sheetRef(r, s)} at ${scaleText(r, n)}`, `${sheetRef(r, s)}: a ${r.pick(word)} drawing, ${scaleText(r, n)}`, `I want the ${r.pick(word)} on ${sheetRef(r, s)}, ${scaleText(r, n)}`]);
  return { fx, request, commands: [{ cmd: "viewport_add", sheet: `@${s.as}`, scale: `1:${n}`, view: { type: "elevation", dir: FRONTDIR[k] } }], check: { probes: [info(item(fx.next, "view.type", "eq", "elevation"), item(fx.next, "view.dir", "approx", FRONTDIR[k], 0.02), item(fx.next, "scale", "approx", n, 0.01))] } };
});
F("l6", "section", 4, "hard", (r) => {
  const fx = oneSheet(r, { model: "box" }), s = fx.sheets[0], n = r.pick([50, 100]);
  const alongX = r.chance(0.5);
  const at = alongX ? r4(fx.d / 2) : r4(fx.w / 2);
  const origin = alongX ? [0, at, 0] : [at, 0, 0], normal = alongX ? [0, 1, 0] : [1, 0, 0];
  const request = alongX
    ? r.pick([`a vertical section through the middle of the ${fx.name} cutting across y = ${fmt(at)}, looking north, on ${sheetRef(r, s)} at ${scaleText(r, n)}`, `section drawing on ${sheetRef(r, s)}: slice the ${fx.name} at y ${fmt(at)} and look toward +y, ${scaleText(r, n)}`])
    : r.pick([`a section through the ${fx.name} at x = ${fmt(at)} looking east, on ${sheetRef(r, s)}, ${scaleText(r, n)}`, `cut the ${fx.name} at x ${fmt(at)} and look along +x, add that section to ${sheetRef(r, s)} at ${scaleText(r, n)}`]);
  return { fx, request, commands: [{ cmd: "viewport_add", sheet: `@${s.as}`, scale: `1:${n}`, view: { type: "section", origin, normal } }], check: { probes: [info(item(fx.next, "view.type", "eq", "section"), item(fx.next, "view.normal", "approx", normal, 0.02), item(fx.next, "scale", "approx", n, 0.01))] } };
});
F("l6", "several", 4, "hard", (r) => {
  const fx = oneSheet(r), s = fx.sheets[0], n = r.pick([50, 100]);
  const vs = r.shuffle(["top", "front", "right", "iso"]).slice(0, r.int(2, 3));
  const rects = vs.map((_, i) => [10 + i * 130, 20, 120, 100]);
  const request = r.pick([`on ${sheetRef(r, s)} put the ${vs.join(", ")} views side by side at ${scaleText(r, n)}`, `fill ${sheetRef(r, s)} with ${vs.length} viewports: ${vs.join(", ")}, all ${scaleText(r, n)}, each 120 by 100 mm in a row starting at x 10, y 20 and 130 mm apart`]);
  const cmd = { cmd: "viewport_add", sheet: `@${s.as}`, viewports: vs.map((v, i) => ({ from_view: v, scale: `1:${n}`, rect_mm: rects[i] })) };
  return { fx, request: request.includes("side by side") ? request.replace("side by side", "in a row, 120 x 100 mm each, 130 mm apart from x 10, y 20") : request, commands: [cmd], check: { probes: [info(...vs.flatMap((_, i) => [item(fx.next + i, "kind", "eq", "viewport"), item(fx.next + i, "rect_mm", "approx", rects[i], 0.05)]))] } };
});
F("l6", "extras", 4, "hard", (r) => {
  const fx = oneSheet(r), s = fx.sheets[0], n = r.pick([50, 100]), lab = r.pick(["Main view", "Detail A", "Front", "Overall"]);
  const rot = r.pick([90, 45, 30]);
  const request = r.pick([`add a top view at ${scaleText(r, n)} to ${sheetRef(r, s)} labelled "${lab}" and turn it ${rot} degrees`, `top viewport on ${sheetRef(r, s)}, ${scaleText(r, n)}, label ${lab}, rotated ${rot}°`]);
  return { fx, request, commands: [{ cmd: "viewport_add", sheet: `@${s.as}`, from_view: "top", scale: `1:${n}`, label: lab, rotation: rot }], check: { probes: [info(item(fx.next, "label", "eq", lab), item(fx.next, "rotation", "approx", rot, 0.5))] } };
});

// ------------------------------------------------------------------ l7 viewport_edit
const vpSheet = (r, extra = {}) => { const [a] = names(r, 1); const rect = [20, 20, 200, 150]; return sheetFx(r, { model: "box", sheets: [randSheet(r, { name: a, items: [{ t: "vp", rect, scale: r.pick([50, 100]), from_view: r.pick(["top", "front", "iso"]), ...extra }] })] }); };
F("l7", "scale", 6, "easy", (r) => {
  const fx = vpSheet(r), vp = fx.sheets[0].items[0];
  const n = r.pick([20, 25, 50, 100, 200].filter((x) => x !== vp.scale));
  const request = r.pick([`change the viewport on ${sheetRef(r, fx.sheets[0], false)} to ${scaleText(r, n)}`, `make the drawing ${scaleText(r, n)}`, `rescale that view to ${scaleText(r, n)}`, `set the scale of the ${VIEWWORD[vp.vw][0]} to ${scaleText(r, n)}`]);
  return { fx, request, commands: [{ cmd: "viewport_edit", id: `@${vp.as}`, scale: `1:${n}` }], check: { probes: [info(item(vp.id, "scale", "approx", n, 0.01), item(vp.id, "rect_mm", "approx", vp.rect, 0.05))] } };
});
F("l7", "rect", 5, "medium", (r) => {
  const fx = vpSheet(r), vp = fx.sheets[0].items[0], rect = rectFor(r, fx.sheets[0]);
  const request = r.pick([`move the viewport to ${mmPos(r, rect[0], rect[1])} and make it ${rect[2]} by ${rect[3]} mm`, `resize the ${VIEWWORD[vp.vw][0]} window to ${rect[2]} x ${rect[3]} mm, top left at (${rect[0]}, ${rect[1]})`, `viewport frame: x ${rect[0]}, y ${rect[1]}, ${rect[2]} wide, ${rect[3]} tall`]);
  return { fx, request, commands: [{ cmd: "viewport_edit", id: `@${vp.as}`, rect_mm: rect }], check: { probes: [info(item(vp.id, "rect_mm", "approx", rect, 0.05), item(vp.id, "scale", "approx", vp.scale, 0.01))] } };
});
F("l7", "label_opacity", 4, "medium", (r) => {
  const fx = vpSheet(r), vp = fx.sheets[0].items[0], lab = r.pick(["North side", "Overview", "Detail 1", "Existing"]), op = r.pick([0.3, 0.5, 0.75]);
  const both = r.chance(0.5);
  const request = both ? `label the viewport "${lab}" and fade it to ${Math.round(op * 100)}% opacity` : r.pick([`call this viewport "${lab}"`, `set the viewport label to ${lab}`]);
  return { fx, request, commands: [{ cmd: "viewport_edit", id: `@${vp.as}`, label: lab, ...(both ? { opacity: op } : {}) }], check: { probes: [info(item(vp.id, "label", "eq", lab), ...(both ? [item(vp.id, "opacity", "approx", op, 0.01)] : []))] } };
});
F("l7", "anchor_rotate", 4, "hard", (r) => {
  const fx = vpSheet(r), vp = fx.sheets[0].items[0];
  const anchor = [r4(fx.w * r.pick([0.25, 0.75])), r4(fx.d / 2), r.pick([0, r4(fx.h / 2)])], rot = r.pick([90, 180, 15]);
  const both = r.chance(0.5);
  const request = both ? `center the viewport on the model point (${anchor.map(fmt).join(", ")}) and rotate the drawing ${rot} degrees` : `pan the viewport so that (${anchor.map(fmt).join(", ")}) is in the middle`;
  return { fx, request, commands: [{ cmd: "viewport_edit", id: `@${vp.as}`, anchor, ...(both ? { rotation: rot } : {}) }], check: { probes: [info(item(vp.id, "anchor", "approx", anchor, 0.01), ...(both ? [item(vp.id, "rotation", "approx", rot, 0.5)] : []))] } };
});
F("l7", "crop", 3, "hard", (r) => {
  const fx = vpSheet(r, { crop: [[0, 0], [100, 0], [100, 80], [0, 80]] }), vp = fx.sheets[0].items[0];
  const request = r.pick(["remove the crop from the viewport", "uncrop that view", "show the whole viewport again, no crop"]);
  return { fx, request, commands: [{ cmd: "viewport_edit", id: `@${vp.as}`, clear_crop: true }], check: { probes: [info(item(vp.id, "crop", "null"))] } };
});

// ------------------------------------------------------------------ l8 viewport_points, l9 item delete
F("l8", "points", 5, "medium", (r) => {
  const fx = vpSheet(r, {}), vp = fx.sheets[0].items[0];
  const kind = r.pick([null, "midpoint", "vertex"]);
  const request = r.pick([`which corners of the ${VIEWWORD[vp.vw][0]} can I put a dimension on?`, `list the points I can dimension to in that viewport${kind === "midpoint" ? ", the edge midpoints" : ""}`, `what can I snap a dimension to in the viewport${kind === "vertex" ? " (just the vertices)" : ""}?`]);
  return { fx, request, commands: [{ cmd: "viewport_points", viewport: `@${vp.as}`, ...(kind ? { kinds: [kind] } : {}) }], check: { readonly: true } };
});
F("l9", "delete_item", 7, "medium", (r) => {
  const [a] = names(r, 1);
  const txt = r.pick(["DRAFT", "Not for construction", "See note 3", "Scale varies"]);
  const sh = randSheet(r, { name: a, items: [{ t: "vp", rect: [20, 20, 200, 150], scale: 50, from_view: "top" }, { t: "text", at: [30, 250], text: txt }, { t: "line", pts: [[20, 190], [220, 190]] }, { t: "table", at: [240, 30], rows: [["Mark", "Size"], ["D1", "900"]] }] });
  const fx = sheetFx(r, { model: "box", sheets: [sh] });
  const its = fx.sheets[0].items, pick = r.pick(its.filter((i) => i.t !== "vp" || r.chance(0.2)));
  const word = { text: [`the "${txt}" text`, `the note that says ${txt}`], line: ["the line across the sheet", `line ${pick.id}`, "the rule under the drawing"], table: ["the table", "the little schedule table", `table ${pick.id}`], vp: ["the viewport", "the top view"] }[pick.t];
  const request = r.pick([`delete ${r.pick(word)}`, `remove ${r.pick(word)} from ${sheetRef(r, fx.sheets[0], false)}`, `get rid of ${r.pick(word)}`]);
  const ref = pick.as ? `@${pick.as}` : pick.id;
  return { fx, request, commands: [{ cmd: "sheet_item_delete", ids: [ref] }], check: { probes: [info(sheetOf(a, "items", "len", its.length - 1))] } };
});
F("l9", "delete_two", 3, "hard", (r) => {
  const [a] = names(r, 1);
  const sh = randSheet(r, { name: a, items: [{ t: "text", at: [30, 250], text: "OLD" }, { t: "line", pts: [[20, 190], [220, 190]] }, { t: "text", at: [30, 270], text: "KEEP" }] });
  const fx = sheetFx(r, { model: "none", sheets: [sh] }), its = fx.sheets[0].items;
  const request = r.pick([`on ${sheetRef(r, fx.sheets[0], false)} delete the line and the text that says OLD`, `clear the OLD note and the line from ${sheetRef(r, fx.sheets[0], false)}, keep KEEP`]);
  return { fx, request, commands: [{ cmd: "sheet_item_delete", ids: [`@${its[0].as}`, its[1].id] }], check: { probes: [info(sheetOf(a, "items", "len", 1), item(its[2].id, "paragraphs", "eq", ["KEEP"]))] } };
});

// ------------------------------------------------------------------ l10 sheet_dim, l11 reattach, l12 dimension_auto
const corner = (fx, k) => ({ sw: [0, 0, 0], se: [fx.w, 0, 0], ne: [fx.w, fx.d, 0], nw: [0, fx.d, 0] }[k]);
F("l10", "two_points", 8, "hard", (r) => {
  const fx = vpSheetFor(r), s = fx.sheets[0];
  const [ka, kb, mode, val] = r.pick([["sw", "se", null, fx.w], ["sw", "nw", null, fx.d], ["sw", "se", "horizontal", fx.w], ["se", "ne", "vertical", fx.d], ["sw", "ne", null, Math.hypot(fx.w, fx.d)], ["nw", "ne", "horizontal", fx.w], ["sw", "nw", "vertical", fx.d]]);
  const words = { sw: "south-west corner", se: "south-east corner", ne: "north-east corner", nw: "north-west corner" };
  const request = r.pick([`dimension the ${fx.name} from the ${words[ka]} to the ${words[kb]} on ${sheetRef(r, s, false)}`, `add a ${mode ? mode + " " : ""}dimension on ${sheetRef(r, s, false)} between the ${words[ka]} and the ${words[kb]} of the ${fx.name}`, `${sheetRef(r, s, false)}: put a dimension from ${words[ka]} to ${words[kb]}${mode ? ", " + mode : ""}`]);
  const id = fx.next;
  return { fx, request, commands: [{ cmd: "sheet_dim", sheet: `@${s.as}`, anchors: [{ point: corner(fx, ka) }, { point: corner(fx, kb) }], ...(mode ? { mode } : {}) }], check: { probes: [info(item(id, "kind", "eq", "dimension"), item(id, "measured.spans.0.value_m", "approx", r4(val), 0.01), item(id, "measured.attached", "eq", true), ...(mode ? [item(id, "mode", "eq", mode)] : []))] } };
});
function vpSheetFor(r) { const [a] = names(r, 1); return sheetFx(r, { model: "box", sheets: [randSheet(r, { name: a, items: [{ t: "vp", rect: [20, 20, 300, 220], scale: 50, from_view: "top" }] })] }); }
F("l10", "chain", 5, "hard", (r) => {
  const fx = vpSheetFor(r), s = fx.sheets[0];
  const xs = [r4(fx.w * 0.3), r4(fx.w * 0.7)].map((v) => +(Math.round(v * 2) / 2).toFixed(1));
  if (xs[0] <= 0.4 || xs[1] >= fx.w - 0.4 || xs[0] >= xs[1]) return null;
  const pts = [[0, 0, 0], [xs[0], 0, 0], [xs[1], 0, 0], [fx.w, 0, 0]];
  const base = r.chance(0.4);
  const request = base ? `baseline dimensions along the south wall from the south-west corner: through x = ${fmt(xs[0])}, ${fmt(xs[1])} and ${fmt(fx.w)} on ${sheetRef(r, s, false)}` : `a chain of horizontal dimensions along the south side of the ${fx.name} on ${sheetRef(r, s, false)} at x = 0, ${fmt(xs[0])}, ${fmt(xs[1])}, ${fmt(fx.w)}`;
  const mode = base ? "baseline" : "horizontal";
  const spans = base ? [xs[0], xs[1], fx.w] : [xs[0], r4(xs[1] - xs[0]), r4(fx.w - xs[1])];
  const id = fx.next;
  return { fx, request, commands: [{ cmd: "sheet_dim", sheet: `@${s.as}`, anchors: pts.map((p) => ({ point: p })), mode }], check: { probes: [info(...spans.map((v, i) => item(id, `measured.spans.${i}.value_m`, "approx", v, 0.02)))] } };
});
F("l10", "offset_text", 3, "hard", (r) => {
  const fx = vpSheetFor(r), s = fx.sheets[0], off = r.pick([5, 10, 15, 20]);
  const request = r.pick([`dimension the south side of the ${fx.name} on ${sheetRef(r, s, false)}, ${off} mm off the line`, `put a ${off} mm offset dimension along the front of the ${fx.name} on ${sheetRef(r, s, false)}`]);
  const id = fx.next;
  return { fx, request, commands: [{ cmd: "sheet_dim", sheet: `@${s.as}`, anchors: [{ point: [0, 0, 0] }, { point: [fx.w, 0, 0] }], mode: "horizontal", offset_mm: off }], check: { probes: [info(item(id, "offset_mm", "approx", off, 0.01), item(id, "measured.spans.0.value_m", "approx", fx.w, 0.01))] } };
});
F("l11", "reattach", 6, "hard", (r) => {
  const [a] = names(r, 1);
  const base = vpSheetFor(r);
  const fx0 = sheetFx(r, { model: "box", sheets: [randSheet(r, { name: a, items: [{ t: "vp", rect: [20, 20, 300, 220], scale: 50, from_view: "top" }, { t: "dim", pts: [[0, 0, 0], [0, 0, 0]], mode: "horizontal" }] })], house: { w: base.w, d: base.d, h: base.h } });
  // anchors on the south-west and south-east corners
  const w = fx0.w;
  const dimCmd = fx0.setup.find((c) => c.cmd === "sheet_dim");
  dimCmd.anchors = [{ point: [0, 0, 0] }, { point: [w, 0, 0] }];
  fx0.sheets[0].items[1].pts = [[0, 0, 0], [w, 0, 0]];
  const dsc = fx0.desc.replace(/dimension @d1 between \(0, 0, 0\) and \(0, 0, 0\)/, `dimension @d1 between (0, 0, 0) and (${fmt(w)}, 0, 0)`);
  // rebuild the house in the same place: its dimension anchors are now broken
  const rebuild = fx0.setup.slice(0, 4);
  const fx = { ...fx0, setup: [...fx0.setup, { cmd: "delete", ids: [`@${fx0.name}`] }, ...rebuild.map((c) => ({ ...c })), ], kind: "sheets_broken", desc: dsc + ` The ${fx0.name} was deleted and redrawn in exactly the same place, so @d1 has lost its anchors (broken).` };
  const request = r.pick(["the dimension lost its anchors after I redrew the house, reattach it", "fix the broken dimensions", "re-attach the dimensions that came loose", "reattach whatever dimension anchors are broken now that the geometry is back"]);
  return { fx, request, commands: [{ cmd: "sheet_reattach", all_exact: true }], check: { probes: [info({ path: "sheets.*.items", find: { kind: "dimension" }, get: "measured.attached", op: "eq", value: true })] } };
});
F("l12", "auto", 7, "hard", (r) => {
  const [a] = names(r, 1);
  const sh = randSheet(r, { name: a, paper: "a3", items: [] });
  const n = r.pick([50, 100]);
  const fx0 = sheetFx(r, { model: "room", sheets: [sh] });
  const vpId = fx0.next;
  fx0.setup.push({ cmd: "viewport_add", sheet: "@s1", rect_mm: [20, 20, 360, 250], scale: `1:${n}`, view: { type: "plan", cut_z: 1.2, floor_z: 0 }, as: "plan1" });
  fx0.desc += ` @plan1 is a plan viewport on @s1 (floor plan cut at 1.2 m, scale 1:${n}).`;
  const fx = { ...fx0, kind: "sheets_plan" };
  const scope = r.pick([null, null, ["exterior"], ["interior"], ["exterior", "interior"]]);
  const sw = scope ? scope.join(" and ") : null;
  const request = !scope ? r.pick([`dimension the floor plan automatically`, `add the automatic dimensions to the plan on ${sheetRef(r, fx.sheets[0], false)}`, `auto-dimension that plan`, `give the plan its overall dimensions`]) : r.pick([`add the ${sw} dimensions to the plan automatically`, `auto dimension the plan: ${sw} only`]);
  const t = 0.2;
  const probes = [];
  if (!scope || scope.includes("exterior")) probes.push({ path: "sheets.*.items", find: { part: "exterior/south" }, get: "measured.spans.0.value_m", op: "approx", value: r4(fx.w + t), tol: 0.02 }, { path: "sheets.*.items", find: { part: "exterior/east" }, get: "measured.spans.0.value_m", op: "approx", value: r4(fx.d + t), tol: 0.02 });
  if (scope && scope.includes("interior")) probes.push({ path: "sheets.*.items", find: { part: "interior/north" }, get: "measured.attached", op: "eq", value: true });
  return { fx, request, commands: [{ cmd: "dimension_auto", viewport: "@plan1", ...(scope ? { scope } : {}) }], check: { probes: [info(...probes)] } };
});

// ------------------------------------------------------------------ l13 sheet_line
const COLORS = [["#ff0000", "red"], ["#0000ff", "blue"], ["#008000", "green"], ["#000000", "black"], ["#ff8800", "orange"]];
const emptySheet = (r, paper = "a3") => { const [a] = names(r, 1); return sheetFx(r, { model: r.pick(["none", "box"]), sheets: [randSheet(r, { name: a, paper })] }); };
F("l13", "line", 6, "medium", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0];
  const p = [[r.step(10, 100, 5), r.step(10, 150, 5)], [r.step(120, 380, 5), r.step(10, 280, 5)]];
  const wide = r.chance(0.4) ? r.pick([0.35, 0.5, 0.7, 1]) : null, col = r.chance(0.3) ? r.pick(COLORS) : null;
  const request = r.pick([`draw a line on ${sheetRef(r, s, false)} from (${p[0].join(", ")}) to (${p[1].join(", ")}) mm`, `add a line from ${p[0][0]},${p[0][1]} to ${p[1][0]},${p[1][1]} on ${sheetRef(r, s, false)}`, `${sheetRef(r, s, false)}: line (${p[0].join(", ")}) -> (${p[1].join(", ")}) in paper mm`]) + (wide ? `, ${wide} mm thick` : "") + (col ? `, ${col[1]}` : "");
  return { fx, request, commands: [{ cmd: "sheet_line", sheet: `@${s.as}`, pts_mm: p, ...(wide ? { w_mm: wide } : {}), ...(col ? { color: col[0] } : {}) }], check: { probes: [info(item(fx.next, "kind", "eq", "line"), item(fx.next, "pts_mm", "approx", p, 0.01), ...(wide ? [item(fx.next, "pen.w_mm", "approx", wide, 0.005)] : []), ...(col ? [item(fx.next, "pen.color", "eq", col[0])] : []))] } };
});
F("l13", "rect", 5, "medium", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0];
  const x = r.step(10, 100, 5), y = r.step(10, 100, 5), w = r.step(30, 200, 10), h = r.step(20, 150, 10);
  const request = r.pick([`draw a ${w} by ${h} mm rectangle on ${sheetRef(r, s, false)} with its top left at (${x}, ${y})`, `box on ${sheetRef(r, s, false)}: corner (${x}, ${y}) to (${x + w}, ${y + h}) mm`, `add a rectangle ${w} wide and ${h} tall ${mmPos(r, x, y)} on ${sheetRef(r, s, false)}`]);
  return { fx, request, commands: [{ cmd: "sheet_line", sheet: `@${s.as}`, kind: "rect", pts_mm: [[x, y], [x + w, y + h]] }], check: { probes: [info(item(fx.next, "kind", "eq", "rect"), item(fx.next, "pts_mm", "approx", [[x, y], [x + w, y + h]], 0.01))] } };
});
F("l13", "polyline", 5, "medium", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0];
  const n = r.int(3, 4), x0 = r.step(20, 80, 10), y0 = r.step(20, 80, 10);
  const pts = Array.from({ length: n }, (_, i) => [x0 + i * r.pick([20, 30, 40]), y0 + (i % 2) * r.pick([15, 25, 35])]);
  const dash = r.chance(0.35) ? r.pick([[4, 2], [6, 3], [10, 2]]) : null;
  const request = r.pick([`draw a ${dash ? "dashed " : ""}polyline on ${sheetRef(r, s, false)} through ${pts.map((p) => `(${p.join(", ")})`).join(", ")}`, `${dash ? "dashed " : ""}path on ${sheetRef(r, s, false)}: ${pts.map((p) => p.join(",")).join(" to ")} mm`]) + (dash ? `, dashes ${dash[0]} mm on ${dash[1]} mm off` : "");
  return { fx, request, commands: [{ cmd: "sheet_line", sheet: `@${s.as}`, kind: "polyline", pts_mm: pts, ...(dash ? { dash_mm: dash } : {}) }], check: { probes: [info(item(fx.next, "kind", "eq", "polyline"), item(fx.next, "pts_mm", "approx", pts, 0.01), ...(dash ? [item(fx.next, "pen.dash_mm", "approx", dash, 0.01)] : []))] } };
});
F("l13", "arc", 3, "hard", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0];
  const x = r.step(30, 150, 10), y = r.step(60, 150, 10), rad = r.pick([20, 30, 40]);
  const pts = [[x, y], [x + rad, y - rad], [x + 2 * rad, y]];
  const request = r.pick([`draw an arc on ${sheetRef(r, s, false)} starting at (${pts[0].join(", ")}), passing through (${pts[1].join(", ")}) and ending at (${pts[2].join(", ")})`, `three-point arc on ${sheetRef(r, s, false)}: ${pts.map((p) => `(${p.join(", ")})`).join(", ")}`]);
  return { fx, request, commands: [{ cmd: "sheet_line", sheet: `@${s.as}`, kind: "arc", pts_mm: pts }], check: { probes: [info(item(fx.next, "kind", "eq", "arc"), item(fx.next, "pts_mm", "approx", pts, 0.01))] } };
});
F("l13", "edit_pen", 4, "hard", (r) => {
  const [a] = names(r, 1);
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, items: [{ t: "line", pts: [[20, 40], [200, 40]] }] })] }), ln = fx.sheets[0].items[0];
  const col = r.pick(COLORS.slice(0, 3)), wd = r.pick([0.5, 0.7, 1]);
  const request = r.pick([`make line ${ln.id} ${col[1]} and ${wd} mm wide`, `change the line on ${sheetRef(r, fx.sheets[0], false)} to ${col[1]}, ${wd} mm pen`, `thicken the line to ${wd} mm and color it ${col[1]}`]);
  return { fx, request, commands: [{ cmd: "sheet_line", id: ln.id, w_mm: wd, color: col[0] }], check: { probes: [info(item(ln.id, "pen.w_mm", "approx", wd, 0.005), item(ln.id, "pen.color", "eq", col[0]), item(ln.id, "pts_mm", "approx", ln.pts, 0.01))] } };
});

// ------------------------------------------------------------------ l14 sheet_text
const NOTES = ["GENERAL NOTES", "All dimensions in mm", "Not for construction", "North", "Scale 1:50", "Revision A", "See detail 3/A-201", "Verify on site", "Fire rated assembly", "Existing to remain"];
F("l14", "text", 7, "easy", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0], t = r.pick(NOTES), x = r.step(10, 300, 10), y = r.step(20, 270, 10);
  const h = r.chance(0.35) ? r.pick([2.5, 5, 7, 10]) : null;
  const request = r.pick([`write "${t}" on ${sheetRef(r, s, false)} ${mmPos(r, x, y)}`, `add the text "${t}" to ${sheetRef(r, s, false)} at (${x}, ${y}) mm`, `put a note on ${sheetRef(r, s, false)}: ${t}, ${x} mm across and ${y} mm down`]) + (h ? r.pick([`, ${h} mm tall`, `, letter height ${h} mm`]) : "");
  return { fx, request, commands: [{ cmd: "sheet_text", sheet: `@${s.as}`, at_mm: [x, y], text: t, ...(h ? { height_mm: h } : {}) }], check: { probes: [info(item(fx.next, "paragraphs", "eq", [t]), item(fx.next, "at_mm", "approx", [x, y], 0.01), ...(h ? [item(fx.next, "height_mm", "approx", h, 0.01)] : []))] } };
});
F("l14", "block", 4, "hard", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0], ls = r.shuffle(NOTES).slice(0, 2), x = r.step(10, 100, 10), y = r.step(20, 200, 10), w = r.pick([60, 80, 100]), al = r.pick(["center", "right"]);
  const request = r.pick([`add a text block ${w} mm wide on ${sheetRef(r, s, false)} at (${x}, ${y}) with two paragraphs: "${ls[0]}" and "${ls[1]}", ${al} aligned`, `paragraph box on ${sheetRef(r, s, false)}, ${w} mm wide, at ${x},${y} mm, ${al}-aligned: first "${ls[0]}" then "${ls[1]}"`]);
  return { fx, request, commands: [{ cmd: "sheet_text", sheet: `@${s.as}`, at_mm: [x, y], text: ls.join("\n"), width_mm: w, align: al }], check: { probes: [info(item(fx.next, "paragraphs", "eq", ls), item(fx.next, "box_mm.0", "approx", w, 0.01), item(fx.next, "align", "eq", al))] } };
});
F("l14", "edit", 5, "medium", (r) => {
  const [a] = names(r, 1), t0 = r.pick(NOTES), t1 = r.pick(NOTES.filter((x) => x !== t0));
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, items: [{ t: "text", at: [r.step(20, 100, 10), r.step(30, 200, 10)], text: t0 }] })] }), tx = fx.sheets[0].items[0];
  const kind = r.pick(["words", "move", "size"]);
  if (kind === "words") return { fx, request: r.pick([`change the note to say "${t1}"`, `reword @${tx.as}: "${t1}"`, `the text should read ${t1}`]), commands: [{ cmd: "sheet_text", id: `@${tx.as}`, text: t1 }], check: { probes: [info(item(tx.id, "paragraphs", "eq", [t1]), item(tx.id, "at_mm", "approx", tx.at, 0.01))] } };
  if (kind === "move") { const nx = r.step(20, 300, 10), ny = r.step(30, 260, 10); return { fx, request: r.pick([`move the note to (${nx}, ${ny}) mm`, `put the "${t0}" text ${mmPos(r, nx, ny)}`]), commands: [{ cmd: "sheet_text", id: `@${tx.as}`, at_mm: [nx, ny] }], check: { probes: [info(item(tx.id, "at_mm", "approx", [nx, ny], 0.01), item(tx.id, "paragraphs", "eq", [t0]))] } }; }
  const hh = r.pick([5, 7, 10]);
  return { fx, request: r.pick([`make the "${t0}" text ${hh} mm tall`, `enlarge the note to ${hh} mm letters`]), commands: [{ cmd: "sheet_text", id: `@${tx.as}`, height_mm: hh }], check: { probes: [info(item(tx.id, "height_mm", "approx", hh, 0.01), item(tx.id, "paragraphs", "eq", [t0]))] } };
});

// ------------------------------------------------------------------ l15 sheet_table, l16 paste
const TBL = [[["Mark", "Width", "Height"], ["D1", "900", "2100"], ["D2", "800", "2100"]], [["Room", "Area m2"], ["Kitchen", "14.2"], ["Living", "26.5"]], [["Sheet", "Title"], ["A-101", "Plan"], ["A-201", "Elevations"]], [["Item", "Qty", "Unit"], ["Bolt", "24", "pcs"], ["Plate", "4", "pcs"]]];
F("l15", "new_rows", 6, "medium", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0], rows = r.pick(TBL), x = r.step(10, 200, 10), y = r.step(20, 200, 10);
  const txt = rows.map((row) => row.join(" | ")).join("; ");
  const request = r.pick([`add a table on ${sheetRef(r, s, false)} at (${x}, ${y}) mm with these rows: ${txt}`, `put a schedule table ${mmPos(r, x, y)} on ${sheetRef(r, s, false)}: ${txt}`, `table at ${x},${y} mm on ${sheetRef(r, s, false)}, header then rows: ${txt}`]);
  return { fx, request, commands: [{ cmd: "sheet_table", sheet: `@${s.as}`, at_mm: [x, y], rows }], check: { probes: [info(item(fx.next, "kind", "eq", "table"), item(fx.next, "rows", "eq", rows), item(fx.next, "at_mm", "approx", [x, y], 0.01))] } };
});
F("l15", "new_grid", 3, "medium", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0], nr = r.int(2, 6), nc = r.int(2, 5), x = r.step(10, 200, 10), y = r.step(20, 200, 10);
  const request = r.pick([`an empty ${nr} by ${nc} table on ${sheetRef(r, s, false)} at (${x}, ${y})`, `add a blank grid, ${nr} rows and ${nc} columns, ${mmPos(r, x, y)} on ${sheetRef(r, s, false)}`]);
  return { fx, request, commands: [{ cmd: "sheet_table", sheet: `@${s.as}`, at_mm: [x, y], size: [nr, nc] }], check: { probes: [info(item(fx.next, "rows", "len", nr))] } };
});
function tableFx(r) { const [a] = names(r, 1); const rows = r.pick(TBL); const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, items: [{ t: "table", at: [30, 40], rows }] })] }); return { fx, tb: fx.sheets[0].items[0], rows }; }
F("l15", "cell", 6, "medium", (r) => {
  const { fx, tb, rows } = tableFx(r);
  const ri = r.int(1, rows.length - 1), ci = r.int(0, rows[0].length - 1), val = r.pick(["1000", "NEW", "TBD", "2400", "oak", "n/a"]);
  const want = rows.map((row, i) => row.map((c, j) => (i === ri && j === ci ? val : c)));
  const request = r.pick([`in table ${tb.id} set the cell in row ${ri + 1}, column ${ci + 1} (counting the header as row 0... no, as row 1) to ${val}`, `change "${rows[ri][ci]}" in the table to ${val}`, `table ${tb.id}: replace "${rows[ri][ci]}" (row ${ri}, column ${ci}, counting from 0) with ${val}`]);
  return { fx, request: request.replace(/ \(counting the header as row 0... no, as row 1\)/, ""), commands: [{ cmd: "sheet_table", id: tb.id, cells: [{ row: ri, col: ci, text: val }] }], check: { probes: [info(item(tb.id, "rows", "eq", want))] } };
});
F("l15", "add_row", 4, "hard", (r) => {
  const { fx, tb, rows } = tableFx(r);
  const at = rows.length, newrow = rows[0].map((_, i) => (i === 0 ? r.pick(["D3", "W1", "X9"]) : String(r.int(100, 2400))));
  const request = r.pick([`add a row to the end of table ${tb.id}: ${newrow.join(", ")}`, `append ${newrow.join(" | ")} to the table`]);
  return { fx, request, commands: [{ cmd: "sheet_table", id: tb.id, insert_rows: { at, n: 1 }, cells: newrow.map((text, col) => ({ row: at, col, text })) }], check: { probes: [info(item(tb.id, "rows", "eq", [...rows, newrow]))] } };
});
F("l15", "delete_row_col", 3, "hard", (r) => {
  const { fx, tb, rows } = tableFx(r);
  if (r.chance(0.5)) {
    const ri = r.int(1, rows.length - 1);
    return { fx, request: r.pick([`delete row ${ri} of table ${tb.id} (the header is row 0)`, `remove the "${rows[ri][0]}" row from the table`]), commands: [{ cmd: "sheet_table", id: tb.id, delete_rows: { at: ri } }], check: { probes: [info(item(tb.id, "rows", "eq", rows.filter((_, i) => i !== ri)))] } };
  }
  const ci = rows[0].length - 1;
  return { fx, request: r.pick([`drop the last column of table ${tb.id}`, `take out the "${rows[0][ci]}" column from the table`]), commands: [{ cmd: "sheet_table", id: tb.id, delete_cols: { at: ci } }], check: { probes: [info(item(tb.id, "rows", "eq", rows.map((row) => row.slice(0, ci))))] } };
});
F("l15", "index", 3, "hard", (r) => {
  const [a, b] = names(r, 2), fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, number: "G-001" }), randSheet(r, { name: b, number: "A-101" })] }), s = fx.sheets[0];
  const x = r.step(20, 200, 10), y = r.step(20, 150, 10);
  const request = r.pick([`add a drawing index table to ${sheetRef(r, s, false)} at (${x}, ${y}) that fills itself from the sheets`, `sheet index on ${sheetRef(r, s, false)} ${mmPos(r, x, y)}, linked to the sheet list`]);
  return { fx, request, commands: [{ cmd: "sheet_table", sheet: `@${s.as}`, at_mm: [x, y], source: "sheets" }], check: { probes: [info(item(fx.next, "kind", "eq", "table"), item(fx.next, "source", "eq", "sheets"))] } };
});
F("l16", "paste", 6, "medium", (r) => {
  const fx = emptySheet(r), s = fx.sheets[0], rows = r.pick(TBL), x = r.step(10, 200, 10), y = r.step(20, 200, 10);
  const tsv = r.chance(0.5), sep = tsv ? "\t" : ",";
  const text = rows.map((row) => row.join(sep)).join("\n");
  const request = r.pick([`paste this ${tsv ? "from my spreadsheet" : "CSV"} into a table on ${sheetRef(r, s, false)} at (${x}, ${y}) mm:\n${text}`, `make a table at ${x},${y} mm on ${sheetRef(r, s, false)} from this data:\n${text}`]);
  return { fx, request, commands: [{ cmd: "sheet_table_paste", sheet: `@${s.as}`, at_mm: [x, y], text }], check: { probes: [info(item(fx.next, "rows", "eq", rows))] } };
});
F("l16", "paste_into", 2, "hard", (r) => {
  const { fx, tb, rows } = tableFx(r);
  const extra = [["Z9", "1"].concat(rows[0].slice(2).map(() => "x"))].map((row) => row.slice(0, rows[0].length));
  const text = extra.map((row) => row.join("\t")).join("\n");
  const request = `paste this into table ${tb.id} starting at row ${rows.length}, column 0 (rows count from 0):\n${text}`;
  return { fx, request, commands: [{ cmd: "sheet_table_paste", id: tb.id, text, at: [rows.length, 0] }], check: { probes: [info(item(tb.id, "rows", "eq", [...rows, ...extra]))] } };
});

// ------------------------------------------------------------------ l17 trim, l18 extend, l19 offset
function crossFx(r, { gap = false } = {}) {
  const [a] = names(r, 1);
  const y = r.step(40, 200, 10), x = r.step(80, 300, 10), x0 = r.step(10, 40, 10), x1 = x + r.step(40, 100, 10);
  const items = [{ t: "line", pts: gap ? [[x0, y], [x - r.pick([20, 30]), y]] : [[x0, y], [x1, y]] }, { t: "line", pts: [[x, 20], [x, y + 60]] }];
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, items })] });
  return { fx, a, y, x, x0, x1, hl: fx.sheets[0].items[0], vl: fx.sheets[0].items[1] };
}
F("l17", "trim", 6, "hard", (r) => {
  const c = crossFx(r), side = r.pick(["right", "left"]);
  const at = side === "right" ? [c.x + r.pick([20, 30]), c.y] : [c.x - r.pick([20, 30]), c.y];
  if (side === "left" && at[0] <= c.x0 + 5) return null;
  const request = r.pick([`trim the ${side}-hand end of line ${c.hl.id} where it crosses the vertical line, picking at (${at[0]}, ${at[1]})`, `cut away the part of the horizontal line ${side} of the vertical one (click at ${at[0]}, ${at[1]})`, `trim line ${c.hl.id} back to line ${c.vl.id} on the ${side}, I'm picking ${at.join(", ")}`]);
  const keep = side === "right" ? [[c.x0, c.y], [c.x, c.y]] : [[c.x, c.y], [c.x1, c.y]];
  return { fx: c.fx, request, commands: [{ cmd: "sheet_trim", item: c.hl.id, at_mm: at }], check: { probes: [info(item(c.hl.id, "pts_mm", "approx", keep, 0.05), item(c.vl.id, "pts_mm", "approx", c.vl.pts, 0.01))] } };
});
F("l18", "extend", 6, "hard", (r) => {
  const c = crossFx(r, { gap: true });
  const end = [c.hl.pts[1][0], c.y];
  const request = r.pick([`extend line ${c.hl.id} to meet the vertical line, grabbing it near its right end at (${end[0]}, ${end[1]})`, `the horizontal line stops short: run it on to the vertical line (pick (${end[0]}, ${end[1]}))`, `stretch line ${c.hl.id} out until it hits line ${c.vl.id}`]);
  return { fx: c.fx, request, commands: [{ cmd: "sheet_extend", item: c.hl.id, at_mm: end }], check: { probes: [info(item(c.hl.id, "pts_mm", "approx", [[c.x0, c.y], [c.x, c.y]], 0.05))] } };
});
F("l19", "offset_side", 6, "hard", (r) => {
  const [a] = names(r, 1), x0 = r.step(10, 60, 10), x1 = x0 + r.step(80, 200, 10), y = r.step(60, 200, 10), d = r.pick([5, 8, 10, 15, 20]);
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, items: [{ t: "line", pts: [[x0, y], [x1, y]] }] })] }), ln = fx.sheets[0].items[0];
  const up = r.chance(0.5);
  const request = r.pick([`copy line ${ln.id} ${d} mm ${up ? "above" : "below"} it`, `offset the line ${d} mm ${up ? "up the page" : "down the page"}`, `parallel line ${d} mm ${up ? "above" : "below"} line ${ln.id}`]);
  const viaAt = r.chance(0.5);
  const cmd = viaAt ? { cmd: "sheet_offset", item: ln.id, distance_mm: d, at_mm: [r4((x0 + x1) / 2), up ? y - d : y + d] } : { cmd: "sheet_offset", item: ln.id, distance_mm: d, side: up ? "left" : "right" };
  const ny = up ? y - d : y + d;
  return { fx, request, commands: [cmd], check: { probes: [info(item(fx.next, "pts_mm", "approx", [[x0, ny], [x1, ny]], 0.05), item(ln.id, "pts_mm", "approx", ln.pts, 0.01))] } };
});
F("l19", "offset_rect", 3, "hard", (r) => {
  const [a] = names(r, 1), x = r.step(20, 100, 10), y = r.step(20, 100, 10), w = r.step(60, 160, 10), h = r.step(40, 100, 10), d = r.pick([3, 5, 8, 10]);
  const fx = sheetFx(r, { model: "none", sheets: [randSheet(r, { name: a, items: [{ t: "line", kind: "rect", pts: [[x, y], [x + w, y + h]] }] })] }), rc = fx.sheets[0].items[0];
  const out = r.chance(0.5);
  const request = r.pick([`draw another rectangle ${d} mm ${out ? "outside" : "inside"} rectangle ${rc.id}`, `offset the box ${d} mm ${out ? "outward" : "inward"}`]);
  const e = out ? d : -d;
  return { fx, request, commands: [{ cmd: "sheet_offset", item: rc.id, distance_mm: d, side: out ? "outside" : "inside" }], check: { probes: [info(item(fx.next, "kind", "eq", "rect"), item(fx.next, "pts_mm", "approx", [[x - e, y - e], [x + w + e, y + h + e]], 0.05))] } };
});

// ------------------------------------------------------------------ l20 read-only: sheets_info, drafting_status, sheet_ir
function richFx(r) {
  const [a, b] = names(r, 2);
  return sheetFx(r, { model: "box", sheets: [randSheet(r, { name: a, items: [{ t: "vp", rect: [20, 20, 200, 150], scale: 50, from_view: "top" }, { t: "text", at: [30, 250], text: r.pick(NOTES) }] }), randSheet(r, { name: b, items: [{ t: "table", at: [30, 40], rows: r.pick(TBL) }] })] });
}
F("l20", "info", 4, "easy", (r) => {
  const fx = richFx(r), s = r.pick(fx.sheets);
  const all = r.chance(0.55);
  const request = all ? r.pick(["what's on my sheets?", "list all the sheets and what is on them", "which drawing sheets do I have?", "show me the drawing set contents", "how many sheets are there and what do they contain"]) : r.pick([`what is on ${sheetRef(r, s, false)}?`, `list the items on ${sheetRef(r, s, false)}`, `what's placed on ${sheetRef(r, s, false)} right now`]);
  return { fx, request, commands: [{ cmd: "sheets_info", ...(all ? {} : { sheet: `@${s.as}` }) }], check: { readonly: true } };
});
F("l20", "status", 4, "easy", (r) => {
  const fx = richFx(r);
  const request = r.pick(["is the drawing finished redrawing?", "has the sheet drawing cache caught up?", "is the background worker still drawing the viewports?", "drafting status please"]);
  return { fx, request, commands: [{ cmd: "drafting_status" }], check: { readonly: true } };
});
F("l20", "ir", 4, "medium", (r) => {
  const fx = richFx(r), s = fx.sheets[0];
  const request = r.pick([`give me the drawing data for ${sheetRef(r, s, false)}: paths and texts in paper mm`, `dump ${sheetRef(r, s, false)} as a display list`, `what does ${sheetRef(r, s, false)} actually draw, as vector data?`]);
  return { fx, request, commands: [{ cmd: "sheet_ir", sheet: `@${s.as}` }], check: { readonly: true } };
});

// ------------------------------------------------------------------ l21 layout_preset, l22 sheets (pages)
F("l21", "preset", 7, "hard", (r) => {
  const fx = { ...sheetFx(r, { model: "room", sheets: [] }), kind: "room_only" };
  const [pk, pname, pwords] = r.pick(PAPERS.filter((p) => p[0] !== "letter" && p[0] !== "tabloid"));
  const n = r.chance(0.5) ? r.pick([50, 100, 200]) : null;
  const proj = r.chance(0.3) ? r.pick(["Lake House", "Corner Shop", "Garden Room"]) : null;
  const request = r.pick([`lay out a permit set for the ${fx.name} on ${r.pick(pwords)} sheets`, `make me the permit drawings on ${r.pick(pwords)}`, `generate a permit set: cover, plan, elevations, ${r.pick(pwords)} paper`, `set up the permit sheets for the building`]) + (n ? `, everything at ${scaleText(r, n)}` : "") + (proj ? `, project name ${proj}` : "");
  const cmd = { cmd: "layout_preset", preset: "permit", paper: pk, ...(n ? { scale: `1:${n}` } : {}), ...(proj ? { project: proj } : {}) };
  return { fx, request, commands: [cmd], check: { probes: [info({ path: "sheets", op: "len", value: 3 }, sheetOf("Cover and sheet index", "paper.name", "eq", pname), sheetOf("Main floor plan", "number", "eq", "A-101"))] } };
});
F("l22", "pages", 6, "hard", (r) => {
  const fx = { ...sheetFx(r, { model: "box", sheets: [] }), kind: "box_only" };
  const t1 = r.pick(SHEET_NAMES), t2 = r.pick(SHEET_NAMES.filter((x) => x !== t1));
  const [v1, v2] = r.shuffle(["top", "front", "right", "iso", "back", "left"]).slice(0, 2), n = r.pick([50, 100]);
  const [pk, pname, pwords] = r.pick(PAPERS.slice(0, 3));
  const request = r.pick([`make two ${r.pick(pwords)} sheets: "${t1}" with the ${v1} view at ${scaleText(r, n)} and "${t2}" with the ${v2} view at ${scaleText(r, n)}`, `create a sheet set on ${r.pick(pwords)}: first page ${t1} showing ${v1}, second page ${t2} showing ${v2}, both ${scaleText(r, n)}`]);
  return { fx, request, commands: [{ cmd: "sheets", sheet: pk, pages: [{ title: t1, viewports: [{ view: v1, scale: `1:${n}` }] }, { title: t2, viewports: [{ view: v2, scale: `1:${n}` }] }] }], check: { probes: [info({ path: "sheets", op: "len", value: 2 }, sheetOf(t1, "paper.name", "eq", pname), sheetOf(t2, "paper.name", "eq", pname))] } };
});
F("l22", "default_set", 2, "easy", (r) => {
  const fx = { ...sheetFx(r, { model: "box", sheets: [] }), kind: "box_only" };
  const request = r.pick(["make a drawing sheet with the standard views of the model", "quick sheet of the usual views please", "put iso, top, front and right on one sheet"]);
  return { fx, request, commands: [{ cmd: "sheets" }], check: { probes: [info({ path: "sheets", op: "len", value: 1 })] } };
});
F("l22", "table_page", 3, "hard", (r) => {
  const fx = { ...sheetFx(r, { model: "box", sheets: [] }), kind: "box_only" };
  const t = r.pick(SHEET_NAMES), rows = r.pick(TBL), v = r.pick(["top", "front", "iso"]);
  const request = `make a sheet titled "${t}" with a ${v} view and a table: ${rows.map((x) => x.join(" | ")).join("; ")}`;
  return { fx, request, commands: [{ cmd: "sheets", pages: [{ title: t, viewports: [{ view: v }], table: rows }] }], check: { probes: [info({ path: "sheets", op: "len", value: 1 }, { path: "sheets.*.items", find: { kind: "table" }, get: "rows", op: "eq", value: rows })] } };
});

// weights: the whole v6 mix is ~55,000 rows with each unit of weight = 0.1% of it, and layout gets ~13.6% (7,500 rows)
{ const sum = V6_LAYOUT.reduce((a, t) => a + t.weight, 0); for (const t of V6_LAYOUT) t.weight = +(t.weight * 136 / sum).toFixed(4); }
