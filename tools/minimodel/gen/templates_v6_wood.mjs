// v6 woodworking templates: parts layout, laid-out view, the cut plan and its stock, dado / rabbet / tenon, component flags.
// Same contract as templates_v5.mjs ({fx, request, commands, check}; checks come from the request's numbers and read the RESULT:
// reply numbers (removed_volume, depth, width, length, gap), the saved document (cut stock, component flags) or part sizes).
// Facts the engine taught: a joint replaces both boards with new groups of the same names (so one joint per answer); lay_out_parts
// refuses batches and undo while on (check.nowrap: gen_data runs it without the begin_batch wrapper and skips the one-undo test).
import { fmt, r4 } from "./templates.mjs";

export const V6_WOOD = [];
const F = (family, name, weight, tier, fn) => V6_WOOD.push({ name: `v6wood_${family}_${name}`, family: `v6wood_${family}`, tier, cat: "v6", weight, fn });
export const doc = (...expect) => ({ doc: true, expect });
/** the cut plan's effective stock (defaults included): cut_plan replies `stock` */
export const stock = (...expect) => ({ cmd: { cmd: "cut_plan" }, expect: expect.map((e) => ({ ...e, path: e.path.replace(/^cut_stock/, "stock") })) });
const IN = 0.0254;

/** a small length as people say it on a workbench: {v: meters, t: text}. Metric mm/cm mostly, sometimes inches (fractions of 1/16). */
function small(r, mmChoices, inch = true) {
  if (inch && r.chance(0.22)) {
    const sixteenths = r.pick([2, 3, 4, 6, 8, 12, 16, 20, 24, 32]); // 1/8 .. 2 in
    const whole = Math.floor(sixteenths / 16), rem = sixteenths % 16;
    const fr = rem ? ({ 2: "1/8", 4: "1/4", 6: "3/8", 8: "1/2", 12: "3/4" }[rem] ?? `${rem}/16`) : "";
    const t = whole && fr ? `${whole} ${fr}"` : whole ? `${whole}"` : `${fr}"`;
    return { v: r4(sixteenths * IN / 16), t: r.pick([t, `${t.replace(/"$/, "")} inch`.replace(/ inch$/, whole > 1 ? " inches" : " inch")]) };
  }
  const mm = r.pick(mmChoices);
  return { v: r4(mm / 1000), t: r.pick([`${mm} mm`, `${mm} mm`, `${mm}mm`, mm % 10 === 0 ? `${mm / 10} cm` : `${mm} millimeters`, `${fmt(mm / 1000)} m`]) };
}
function big(r, lo, hi, step = 0.05) { const v = r.step(lo, hi, step); return { v, t: r.pick([`${fmt(v)} m`, `${fmt(v)} m`, `${fmt(v * 100)} cm`, `${Math.round(v * 1000)} mm`, `${fmt(r4(v / 0.3048))} ft`]) }; }

// ---------------------------------------------------------------- fixtures
const BOARD_NAMES = ["shelf", "base", "bottom", "top_panel", "side_left", "side_right", "back_panel", "divider", "upright", "rail", "leg", "stretcher", "apron", "seat", "cleat", "post", "panel", "plank", "fence_board", "bench_top", "step", "drawer_side", "lid"];
const M3 = (a, b, c) => `${fmt(a)} m (x) by ${fmt(b)} m (y) by ${fmt(c)} m tall`;
export const brd = (name, x0, y0, z0, x1, y1, z1) => [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x0, y0, z0], to: [x1, y1, z0], as: "f_" + name }, { cmd: "pushpull", face: `@f_${name}`, distance: r4(z1 - z0) }, { cmd: "end_group" }];
export const boardDesc = (name, w, d, h, extra = "") => `@${name} is a group named "${name}": ${M3(w, d, h)}${extra}.`;

/** a flat-pack box of boards laid side by side: n boards of random sizes (real parts, different sizes so a layout is meaningful) */
function fxParts(r, n = r.int(2, 5)) {
  const names = r.shuffle(BOARD_NAMES).slice(0, n);
  const setup = [], descs = [];
  let x = 0;
  const parts = [];
  for (const name of names) {
    const L = r.step(0.3, 1.8, 0.05), W = r.step(0.08, 0.6, 0.02), T = r.pick([0.012, 0.018, 0.019, 0.025, 0.038]);
    setup.push(...brd(name, x, 0, 0, r4(x + L), W, T));
    descs.push(boardDesc(name, L, W, T, `, one corner at (${fmt(x)}, 0, 0)`));
    parts.push({ name, L, W, T });
    x = r4(x + L + 0.2);
  }
  descs.push(`Everything together: ${parts.length} parts.`);
  return { kind: "woodparts", parts, names, setup, desc: descs.join(" "), trusted: true };
}
const nameList = (r, names) => (names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** two boards for a dado / rabbet: a flat first board and a second standing on it (groove along y, or along x). */
function fxPair(r, kind) {
  const [n1, n2] = r.pick([["shelf", "divider"], ["base", "upright"], ["bottom", "side_left"], ["bench_top", "leg_panel"], ["case_bottom", "partition"], ["plank", "stop"], ["back_panel", "cleat"], ["floor_board", "wall_panel"], ["seat", "backrest"], ["tray_base", "tray_side"]]);
  const alongY = r.chance(0.7);
  const L = r.step(0.5, 1.2, 0.05), W = r.step(0.2, 0.5, 0.05), T = r.pick([0.018, 0.019, 0.02, 0.025, 0.03]);
  const t2 = r.pick([0.012, 0.015, 0.018, 0.019, 0.02]);
  const H = r.step(0.15, 0.6, 0.05);
  const span = alongY ? W : L, across = alongY ? L : W; // the second board runs the full `span`, and sits `across`-wise at `off`
  const off = kind === "rabbet" ? (r.chance(0.5) ? 0 : r4(across - t2)) : r.step(0.1, r4(across - 0.1 - t2), 0.05);
  const nearEdge = kind === "rabbet" ? Math.min(off, r4(across - off - t2)) : 0; // rabbet: gap between the edge and the near side of the second board
  const second = alongY ? brd(n2, off, 0, T, r4(off + t2), W, r4(T + H)) : brd(n2, 0, off, T, L, r4(off + t2), r4(T + H));
  const setup = [...brd(n1, 0, 0, 0, L, W, T), ...second];
  const extra = alongY ? `${fmt(t2)} m (x) by ${fmt(W)} m (y) by ${fmt(H)} m tall` : `${fmt(L)} m (x) by ${fmt(t2)} m (y) by ${fmt(H)} m tall`;
  const pos = alongY ? `(${fmt(off)}, 0, ${fmt(T)})` : `(0, ${fmt(off)}, ${fmt(T)})`;
  const desc = `${boardDesc(n1, L, W, T, ", one corner at the origin")} @${n2} is a group named "${n2}": ${extra}, standing on top of ${n1} with its low corner at ${pos}.`;
  return { kind: kind + "pair", n1, n2, L, W, T, t2, H, span, alongY, off, nearEdge, setup, desc, trusted: true };
}
/** a leg and a rail whose end touches the leg's side (for a tenon): the rail is wider (y) than thick (z) */
function fxLegRail(r) {
  const [n1, n2] = r.pick([["leg", "rail"], ["post", "stretcher"], ["front_leg", "apron"], ["upright", "crossbar"], ["stile", "rail_top"]]);
  const a = r.pick([0.04, 0.05, 0.06, 0.07]), Hl = r.step(0.5, 0.9, 0.05);
  const wide = r.pick([0.05, 0.06, 0.07, 0.08, 0.09]), thin = r.pick([0.03, 0.035, 0.04, 0.045]);
  const Lr = r.step(0.3, 0.8, 0.05), z0 = r.step(0.1, r4(Hl - 0.15), 0.05);
  const setup = [...brd(n1, 0, 0, 0, a, wide, Hl), ...brd(n2, a, 0, z0, r4(a + Lr), wide, r4(z0 + thin))];
  const desc = `${boardDesc(n1, a, wide, Hl, ", one corner at the origin")} @${n2} is a group named "${n2}": ${M3(Lr, wide, thin)}, its west end touching the east face of ${n1} with its low corner at (${fmt(a)}, 0, ${fmt(z0)}).`;
  return { kind: "legrail", n1, n2, a, Hl, wide, thin, Lr, z0, setup, desc, trusted: true };
}
/** components placed in the model: each a flat cut-out or an opening part */
function fxComps(r, { cuts = null, faceMe = null } = {}) {
  const defs = r.shuffle([["Window frame", 1.2, 0.1, 1.2], ["Door slab", 0.9, 0.06, 2.0], ["Tree cutout", 2, 0.02, 4], ["Person cutout", 0.5, 0.02, 1.7], ["Shrub sprite", 1, 0.02, 1], ["Vent grille", 0.5, 0.05, 0.3], ["Skylight", 1, 1, 0.12], ["Hatch", 0.8, 0.8, 0.08]]);
  const n = r.int(1, 2);
  const picked = defs.slice(0, n);
  const setup = [], descs = [], inst = [];
  picked.forEach(([nm, w, d, h], i) => {
    const g = "g_" + i, c = nm.replace(/\W+/g, "_").toLowerCase();
    setup.push(...brd(g, 0, 0, 0, w, d, h), { cmd: "make_component", ids: [`@${g}`], name: nm, as: "def_" + i }, { cmd: "place", component: nm, at: [i * 3, 4, 0], as: c });
    if (cuts && cuts[i] != null) setup.push({ cmd: "component_cuts", id: `@${c}`, cuts: cuts[i] });
    if (faceMe && faceMe[i] != null) setup.push({ cmd: "component_face_me", id: `@${c}`, on: faceMe[i] });
    descs.push(`@${c} is a component named "${nm}": ${M3(w, d, h)}.`);
    inst.push({ name: nm, c });
  });
  return { kind: "comps", inst, setup, desc: descs.join(" "), trusted: true };
}

// ---------------------------------------------------------------- a1 parts_layout (read-only)
F("a1", "parts_layout", 10, "medium", (r) => {
  const fx = fxParts(r);
  const some = r.chance(0.35) ? fx.names.slice(0, r.int(1, Math.max(1, fx.names.length - 1))) : null;
  const gap = r.chance(0.4) ? small(r, [5, 10, 20, 25, 30, 50]) : null;
  const what = some ? `the ${nameList(r, some)}` : r.pick(["all the parts", "everything", "all the boards", "the whole model"]);
  const g = gap ? r.pick([` with ${gap.t} between them`, `, ${gap.t} apart`, ` and leave a ${gap.t} gap`]) : "";
  const request = r.pick([
    `where would ${what} sit if I laid ${some ? "them" : "it"} out flat${g}?`, `show me the flat layout of ${what}${g}`, `how would ${what} lie if I took the model apart and put the parts on the floor${g}?`,
    `give me the parts layout for ${what}${g}`, `what does the flat parts layout look like${some ? " for the " + nameList(r, some) : ""}${g}`, `lay out ${what} flat on the ground, just tell me where each goes${g}`,
    `parts layout${some ? " of " + nameList(r, some) : ""}${gap ? ", gap " + gap.t : ""}`,
  ]);
  const cmd = { cmd: "parts_layout", ...(some ? { ids: some.map((n) => `@${n}`) } : {}), ...(gap ? { gap: gap.v } : {}) };
  return { fx, request, commands: [cmd], check: { readonly: true, ...(gap ? { reply: [{ key: "gap", approx: gap.v, tol: 0.0005 }] } : {}) } };
});
F("a1", "how_big_flat", 3, "medium", (r) => {
  const fx = fxParts(r, r.int(2, 4));
  const request = r.pick(["how much floor space would all the parts need laid out flat?", "if I spread every part out flat, how big an area is that?", "what is the footprint of the parts laid out on the ground", "size of the flat layout of all parts"]);
  return { fx, request, commands: [{ cmd: "parts_layout" }], check: { readonly: true } };
});

// ---------------------------------------------------------------- a2 lay_out_parts on / off
F("a2", "on", 5, "easy", (r) => {
  const fx = fxParts(r);
  const gap = r.chance(0.35) ? small(r, [10, 20, 30, 40, 50, 100]) : null;
  const g = gap ? r.pick([`, ${gap.t} apart`, ` with ${gap.t} between parts`]) : "";
  const request = r.pick([`show the parts laid out flat${g}`, `switch to the laid-out parts view${g}`, `lay out the parts flat so I can look at them${g}`, `turn on lay out parts${g}`, `spread the parts out on the ground for me to see${g}`, `take it apart visually and lay all the parts flat${g}`]);
  return { fx, request, commands: [{ cmd: "lay_out_parts", on: true, ...(gap ? { gap: gap.v } : {}) }], check: { nowrap: true, reply_eq: [{ key: "laid_out", value: true }], ...(gap ? { reply: [{ key: "gap", approx: gap.v, tol: 0.0005 }] } : {}) } };
});
F("a2", "off", 5, "easy", (r) => {
  const fx0 = fxParts(r);
  const fx = { ...fx0, kind: "woodparts_laid", setup: [...fx0.setup, { cmd: "lay_out_parts", on: true }], desc: fx0.desc + " The parts are currently laid out flat (the laid-out view is on, so nothing can be changed until it is switched off)." };
  const request = r.pick(["go back to the real model", "switch the laid-out view off", "put the parts back where they were", "turn off lay out parts", "back to the assembled model please", "I'm done looking at the flat layout, show the model again", "exit the parts layout view"]);
  return { fx, request, commands: [{ cmd: "lay_out_parts", on: false }], check: { nowrap: true, reply_eq: [{ key: "laid_out", value: false }] } };
});
F("a2", "peek", 3, "hard", (r) => {
  const fx = fxParts(r);
  const request = r.pick(["lay the parts out flat for a moment so I can check them and then put the model back", "show me the flat layout, then go back to the assembled model", "flash the laid-out parts view and switch it off again"]);
  return { fx, request, commands: [{ cmd: "lay_out_parts", on: true }, { cmd: "lay_out_parts", on: false }], check: { nowrap: true, reply_eq: [{ key: "laid_out", value: true }, { key: "laid_out", value: false }] } };
});

// ---------------------------------------------------------------- b1 cut_stock
/** a model whose stock is not the default, so setting the usual values (3 mm kerf, 4x8 sheets) is a real change */
const stockFx = () => ({ kind: "stockset2", setup: [{ cmd: "cut_stock", kerf: 0.0045, trim: 0.0125, sheet: [1.5, 1.5], board_lengths: [3.3], currency: "CHF" }], desc: "empty model. The cut stock is set to: kerf 4.5 mm, trim 12.5 mm, sheets 1.5 by 1.5 m, boards 3.3 m long, currency CHF.", trusted: true });
const SHEETS = [[2.44, 1.22, ["4x8 ft", "4 by 8 foot", "2.44 by 1.22 m", "2440 x 1220 mm"]], [1.22, 0.61, ["2x4 ft", "2 by 4 foot", "1220 x 610 mm"]], [1.525, 1.525, ["5x5 ft", "1525 x 1525 mm", "5 by 5 foot Baltic birch"]], [2.8, 2.07, ["2800 x 2070 mm", "2.8 by 2.07 m"]], [3.05, 1.52, ["10x5 ft", "3.05 by 1.52 m"]]];
F("b1", "kerf", 5, "easy", (r) => {
  const kerf = small(r, [2, 3, 3, 4, 5], false);
  const request = r.pick([`my saw blade takes ${kerf.t}`, `set the kerf to ${kerf.t}`, `the blade kerf is ${kerf.t}`, `use a ${kerf.t} kerf in the cut plan`, `cut plan: saw kerf ${kerf.t}`]);
  return { fx: stockFx(), request, commands: [{ cmd: "cut_stock", kerf: kerf.v }], check: { probes: [stock({ path: "cut_stock.kerf", op: "approx", value: kerf.v, tol: 0.0002 })] } };
});
F("b1", "kerf_trim", 4, "medium", (r) => {
  const kerf = small(r, [2, 3, 4], false), trim = small(r, [5, 10, 12, 15, 20, 25]);
  const request = r.pick([`blade kerf ${kerf.t} and trim ${trim.t} off every sheet edge`, `set kerf to ${kerf.t} and trim to ${trim.t}`, `I lose ${kerf.t} to the saw and ${trim.t} to edge trim, set that for the cut plan`, `${kerf.t} kerf, ${trim.t} trim`]);
  return { fx: stockFx(), request, commands: [{ cmd: "cut_stock", kerf: kerf.v, trim: trim.v }], check: { probes: [stock({ path: "cut_stock.kerf", op: "approx", value: kerf.v, tol: 0.0002 }, { path: "cut_stock.trim", op: "approx", value: trim.v, tol: 0.0002 })] } };
});
F("b1", "sheet", 6, "medium", (r) => {
  const [a, b, names] = r.pick(SHEETS);
  const request = r.pick([`I buy plywood in ${r.pick(names)} sheets`, `the sheets are ${r.pick(names)}`, `change the stock sheet size to ${r.pick(names)}`, `use ${r.pick(names)} sheets for the cut plan`, `sheet stock: ${r.pick(names)}`]);
  return { fx: stockFx(), request, commands: [{ cmd: "cut_stock", sheet: [a, b] }], check: { probes: [stock({ path: "cut_stock.sheet", op: "approx", value: [a, b], tol: 0.002 })] } };
});
F("b1", "boards", 5, "medium", (r) => {
  const ls = r.pick([[2.4], [2.4, 3], [2.4, 3.6], [1.8, 2.4, 3.0], [2.44, 3.66], [1.2, 2.4]]);
  const txt = ls.map((v) => (r.chance(0.5) ? `${fmt(v)} m` : `${fmt(v * 100)} cm`));
  const request = r.pick([`lumber comes in ${txt.join(" and ")} lengths`, `the yard sells boards in ${txt.join(", ")}`, `set the board lengths to ${txt.join(" / ")}`, `board stock lengths: ${txt.join(", ")}`]);
  return { fx: stockFx(), request, commands: [{ cmd: "cut_stock", board_lengths: ls }], check: { probes: [stock({ path: "cut_stock.board_lengths", op: "approx", value: ls, tol: 0.002 })] } };
});
F("b1", "price", 5, "hard", (r) => {
  const mat = r.pick(["oak", "birch_ply", "pine", "mdf", "walnut", "maple", "cedar"]);
  const kind = r.pick(["sheet_price", "board_price", "board_foot_price"]);
  const p = r.pick([8, 12, 15, 18, 24, 32, 45, 60, 85]);
  const cur = r.pick(["$", "EUR", "USD", "£"]);
  const phr = { sheet_price: [`a sheet of ${mat} costs ${p}`, `${mat} sheets are ${p} each`, `price of a ${mat} sheet: ${p}`], board_price: [`a ${mat} board costs ${p}`, `${mat} boards are ${p} apiece`, `price a ${mat} board at ${p}`], board_foot_price: [`${mat} is ${p} per board foot`, `${mat} costs ${p} a board foot`, `price ${mat} at ${p} per board foot`] }[kind];
  const withCur = r.chance(0.4);
  const request = r.pick(phr) + (withCur ? `, in ${cur}` : "");
  const commands = [{ cmd: "cut_stock", materials: { [mat]: { [kind]: p } }, ...(withCur ? { currency: cur } : {}) }];
  return { fx: null, request, commands, check: { probes: [stock({ path: `cut_stock.materials.${mat}.${kind}`, op: "approx", value: p, tol: 0.001 }, ...(withCur ? [{ path: "cut_stock.currency", op: "eq", value: cur }] : []))] } };
});
F("b1", "grain", 3, "hard", (r) => {
  const mat = r.pick(["oak", "walnut", "birch_ply", "maple"]);
  const request = r.pick([`${mat} has a grain direction, keep it in the cut plan`, `the ${mat} stock has grain, so parts can't be rotated`, `mark ${mat} as grain-directional`]);
  return { fx: null, request, commands: [{ cmd: "cut_stock", materials: { [mat]: { grain: true } } }], check: { probes: [stock({ path: `cut_stock.materials.${mat}.grain`, op: "eq", value: true })] } };
});
F("b1", "sizes", 3, "hard", (r) => {
  const sz = r.pick(["2x4", "2x6", "1x6", "4x4"]);
  const ls = r.pick([[2.4], [2.4, 3.6], [1.8, 2.4], [3.0, 4.8]]);
  const request = r.pick([`${sz}s come in ${ls.map((v) => fmt(v) + " m").join(" and ")}`, `for ${sz} lumber the yard has ${ls.map((v) => fmt(v) + " m").join(" or ")} lengths`, `set ${sz} stock lengths to ${ls.map((v) => fmt(v * 1000) + " mm").join(", ")}`]);
  return { fx: null, request, commands: [{ cmd: "cut_stock", lengths_by_size: { [sz]: ls } }], check: { probes: [stock({ path: `cut_stock.lengths_by_size.${sz}`, op: "approx", value: ls, tol: 0.002 })] } };
});
F("b1", "reset", 3, "easy", (r) => {
  const fx = { kind: "stockset", setup: [{ cmd: "cut_stock", kerf: 0.005, trim: 0.02, currency: "EUR" }], desc: "empty model. The cut stock has been customised (kerf 5 mm, trim 20 mm, currency EUR).", trusted: true };
  const request = r.pick(["put the cut stock settings back to the defaults", "reset the stock", "forget my kerf and sheet settings, go back to default stock", "reset cut plan settings"]);
  return { fx, request, commands: [{ cmd: "cut_stock", reset: true }], check: { probes: [stock({ path: "cut_stock.kerf", op: "approx", value: 0.003, tol: 0.0002 }, { path: "cut_stock.currency", op: "eq", value: "$" })] } };
});

// ---------------------------------------------------------------- c1 cut_plan (read-only), c2 stock then plan
F("c1", "plan", 8, "medium", (r) => {
  const fx = fxParts(r, r.int(2, 6));
  const some = r.chance(0.25) ? fx.names.slice(0, r.int(1, Math.max(1, fx.names.length - 1))) : null;
  const trial = r.chance(0.3) ? small(r, [2, 3, 4, 5]) : null;
  const what = some ? `the ${nameList(r, some)}` : r.pick(["all the parts", "everything", "the whole project"]);
  const request = r.pick([`how many sheets do I need for ${what}?`, `what's the waste if I cut ${what} from sheet stock?`, `run the cut plan for ${what}`, `how much plywood will ${what} take?`, `how much would it cost to cut ${what}?`, `work out the cutting layout for ${what}`, `what does the cut plan say about ${what}`])
    + (trial ? r.pick([` assuming a ${trial.t} kerf`, ` with a ${trial.t} blade`, `, try ${trial.t} kerf`]) : "");
  return { fx, request, commands: [{ cmd: "cut_plan", ...(some ? { ids: some.map((n) => `@${n}`) } : {}), ...(trial ? { kerf: trial.v } : {}) }], check: { readonly: true } };
});
F("c2", "stock_then_plan", 6, "hard", (r) => {
  const fx0 = fxParts(r, r.int(2, 5));
  const fx = { ...fx0, kind: "woodparts_stock", setup: [...fx0.setup, { cmd: "cut_stock", kerf: 0.0045, sheet: [1.5, 1.5] }], desc: fx0.desc + " The cut stock is set to: kerf 4.5 mm, sheets 1.5 by 1.5 m." };
  const [a, b, names] = r.pick(SHEETS), kerf = small(r, [2, 3, 4, 5], false);
  const request = r.pick([`I'll buy ${r.pick(names)} sheets and my blade has a ${kerf.t} kerf: how many sheets will it take?`, `set the stock to ${r.pick(names)} sheets with a ${kerf.t} kerf and run the cut plan`, `with ${r.pick(names)} sheets and ${kerf.t} kerf, what does the cut plan look like?`]);
  return { fx, request, commands: [{ cmd: "cut_stock", kerf: kerf.v, sheet: [a, b] }, { cmd: "cut_plan" }], check: { probes: [stock({ path: "cut_stock.sheet", op: "approx", value: [a, b], tol: 0.002 }, { path: "cut_stock.kerf", op: "approx", value: kerf.v, tol: 0.0002 })] } };
});

// ---------------------------------------------------------------- d1 dado, d2 rabbet, d3 tenon
const vol = (depth, width, span) => +(depth * width * span).toFixed(8);
const jointCheck = (joint, volume, extra = []) => ({ reply_eq: [{ key: "joint", value: joint }], reply: [{ key: "removed_volume", approx: volume, tol: Math.max(2e-7, volume * 0.04) }, ...extra] });
F("d1", "default", 6, "medium", (r) => {
  const fx = fxPair(r, "dado");
  const depth = r4(fx.T / 3);
  const request = r.pick([`cut a dado in the ${fx.n1} for the ${fx.n2}`, `dado the ${fx.n1} where the ${fx.n2} stands`, `groove the ${fx.n1} so the ${fx.n2} can sit in it`, `make a dado joint between ${fx.n1} and ${fx.n2}`, `I need a housing joint in the ${fx.n1} for the ${fx.n2}`, `notch ${fx.n1} to receive ${fx.n2}, standard dado`]);
  return { fx, request, commands: [{ cmd: "dado", ids: [`@${fx.n1}`, `@${fx.n2}`] }], check: { ...jointCheck("dado", vol(depth, fx.t2, fx.span)), parts: [{ name: `^${fx.n1}$`, size: [fx.L, fx.W, fx.T], tol: 0.01 }] } };
});
F("d1", "depth", 6, "medium", (r) => {
  const fx = fxPair(r, "dado");
  const d = small(r, [3, 4, 5, 6, 8, 10]);
  if (d.v >= fx.T * 0.8) return null;
  const request = r.pick([`cut a dado ${d.t} deep in the ${fx.n1} for the ${fx.n2}`, `dado ${fx.n1}/${fx.n2}, depth ${d.t}`, `groove the ${fx.n1} ${d.t} deep where the ${fx.n2} stands`, `${d.t} deep dado for the ${fx.n2} into the ${fx.n1}`]);
  return { fx, request, commands: [{ cmd: "dado", ids: [`@${fx.n1}`, `@${fx.n2}`], depth: d.v }], check: jointCheck("dado", vol(d.v, fx.t2, fx.span), [{ key: "depth", approx: d.v, tol: 0.0003 }]) };
});
F("d1", "width_depth", 4, "hard", (r) => {
  const fx = fxPair(r, "dado");
  const d = small(r, [4, 5, 6, 8]), w = small(r, [12, 15, 18, 19, 20, 22, 25]);
  if (d.v >= fx.T * 0.8) return null;
  const request = r.pick([`cut a dado in the ${fx.n1}, ${w.t} wide and ${d.t} deep, for the ${fx.n2}`, `${fx.n1}: groove ${w.t} wide by ${d.t} deep under the ${fx.n2}`, `make the dado for the ${fx.n2} ${d.t} deep and ${w.t} across`]);
  return { fx, request, commands: [{ cmd: "dado", ids: [`@${fx.n1}`, `@${fx.n2}`], depth: d.v, width: w.v }], check: jointCheck("dado", vol(d.v, w.v, fx.span), [{ key: "width", approx: w.v, tol: 0.0003 }, { key: "depth", approx: d.v, tol: 0.0003 }]) };
});
F("d1", "clearance", 3, "hard", (r) => {
  const fx = fxPair(r, "dado");
  const c = small(r, [1, 1, 2, 3], false);
  const request = r.pick([`dado the ${fx.n1} for the ${fx.n2} with ${c.t} of play`, `cut the ${fx.n1} dado with a ${c.t} clearance so the ${fx.n2} slides in`, `groove for ${fx.n2} in ${fx.n1}, leave ${c.t} extra width`]);
  return { fx, request, commands: [{ cmd: "dado", ids: [`@${fx.n1}`, `@${fx.n2}`], clearance: c.v }], check: jointCheck("dado", vol(r4(fx.T / 3), r4(fx.t2 + c.v), fx.span), [{ key: "width", approx: r4(fx.t2 + c.v), tol: 0.0003 }]) };
});
F("d2", "default", 6, "medium", (r) => {
  const fx = fxPair(r, "rabbet");
  const width = r4(fx.off === 0 ? fx.t2 : fx.t2 + fx.nearEdge); // from the nearest edge to the second's far side
  const request = r.pick([`cut a rabbet in the ${fx.n1} along the edge where the ${fx.n2} stands`, `rabbet the ${fx.n1} for the ${fx.n2}`, `make a rabbet joint, ${fx.n2} into ${fx.n1}`, `step the edge of the ${fx.n1} so the ${fx.n2} sits in it`, `I want a rebate in the ${fx.n1} to take the ${fx.n2}`]);
  return { fx, request, commands: [{ cmd: "rabbet", ids: [`@${fx.n1}`, `@${fx.n2}`] }], check: jointCheck("rabbet", vol(r4(fx.T / 2), width, fx.span), [{ key: "width", approx: width, tol: 0.0005 }]) };
});
F("d2", "depth_width", 6, "hard", (r) => {
  const fx = fxPair(r, "rabbet");
  const d = small(r, [4, 5, 6, 8, 10]), w = small(r, [10, 12, 15, 18, 20, 25]);
  if (d.v >= fx.T * 0.9) return null;
  const request = r.pick([`rabbet the ${fx.n1} edge for the ${fx.n2}: ${d.t} deep, ${w.t} wide`, `cut a ${w.t} wide, ${d.t} deep rabbet in ${fx.n1} under the ${fx.n2}`, `${fx.n1}/${fx.n2} rabbet, depth ${d.t} width ${w.t}`]);
  return { fx, request, commands: [{ cmd: "rabbet", ids: [`@${fx.n1}`, `@${fx.n2}`], depth: d.v, width: w.v }], check: jointCheck("rabbet", vol(d.v, w.v, fx.span), [{ key: "depth", approx: d.v, tol: 0.0003 }, { key: "width", approx: w.v, tol: 0.0003 }]) };
});
F("d2", "depth", 3, "medium", (r) => {
  const fx = fxPair(r, "rabbet");
  const d = small(r, [4, 5, 6, 8, 10]);
  if (d.v >= fx.T * 0.9) return null;
  const width = r4(fx.off === 0 ? fx.t2 : fx.t2 + fx.nearEdge);
  const request = r.pick([`rabbet the ${fx.n1} ${d.t} deep for the ${fx.n2}`, `${d.t} deep rabbet where the ${fx.n2} meets the ${fx.n1}`]);
  return { fx, request, commands: [{ cmd: "rabbet", ids: [`@${fx.n1}`, `@${fx.n2}`], depth: d.v }], check: jointCheck("rabbet", vol(d.v, width, fx.span), [{ key: "depth", approx: d.v, tol: 0.0003 }]) };
});
const tenonVol = (L, th, wide, sh) => +(L * th * (wide - 2 * sh)).toFixed(8);
F("d3", "length", 6, "medium", (r) => {
  const fx = fxLegRail(r);
  const L = small(r, [15, 20, 25, 30, 35, 40]);
  if (L.v >= fx.a - 0.006) return null;
  const th = r4(fx.thin / 3), sh = r4(fx.wide / 6);
  const request = r.pick([`put a ${L.t} tenon on the end of the ${fx.n2} into the ${fx.n1}`, `mortise and tenon the ${fx.n2} to the ${fx.n1}, tenon ${L.t} long`, `make a tenon joint where the ${fx.n2} meets the ${fx.n1}, ${L.t} long`, `cut the mortise in the ${fx.n1} and a ${L.t} tenon on the ${fx.n2}`]);
  return { fx, request, commands: [{ cmd: "tenon", ids: [`@${fx.n1}`, `@${fx.n2}`], length: L.v }], check: jointCheck("tenon", tenonVol(L.v, th, fx.wide, sh), [{ key: "length", approx: L.v, tol: 0.0003 }]) };
});
F("d3", "full", 5, "hard", (r) => {
  const fx = fxLegRail(r);
  const L = small(r, [20, 25, 30, 40]), th = small(r, [8, 10, 12, 15]), sh = small(r, [5, 8, 10, 12]);
  if (th.v >= fx.thin * 0.7 || sh.v * 2 >= fx.wide * 0.6 || L.v >= fx.a - 0.006) return null;
  const request = r.pick([`tenon the ${fx.n2} into the ${fx.n1}: ${L.t} long, ${th.t} thick, ${sh.t} shoulders`, `make a ${th.t} thick ${L.t} long tenon on ${fx.n2} with ${sh.t} shoulders and mortise the ${fx.n1}`, `${fx.n1} to ${fx.n2} tenon, length ${L.t}, thickness ${th.t}, shoulder ${sh.t}`]);
  return { fx, request, commands: [{ cmd: "tenon", ids: [`@${fx.n1}`, `@${fx.n2}`], length: L.v, thickness: th.v, shoulder: sh.v }], check: jointCheck("tenon", tenonVol(L.v, th.v, fx.wide, sh.v), [{ key: "thickness", approx: th.v, tol: 0.0003 }, { key: "shoulder", approx: sh.v, tol: 0.0003 }]) };
});
F("d3", "clearance", 2, "hard", (r) => {
  const fx = fxLegRail(r);
  const L = small(r, [20, 25, 30]), c = small(r, [1, 2], false);
  if (L.v >= fx.a - 0.006) return null;
  const request = r.pick([`${L.t} tenon from the ${fx.n2} into the ${fx.n1} with ${c.t} clearance in the mortise`, `mortise and tenon, ${fx.n2} to ${fx.n1}, ${L.t} long, ${c.t} of clearance`]);
  return { fx, request, commands: [{ cmd: "tenon", ids: [`@${fx.n1}`, `@${fx.n2}`], length: L.v, clearance: c.v }], check: { reply_eq: [{ key: "joint", value: "tenon" }], reply: [{ key: "length", approx: L.v, tol: 0.0003 }, { key: "clearance", approx: c.v, tol: 0.0003 }] } };
});

// ---------------------------------------------------------------- e1 component_cuts, e2 component_face_me
function compFlag(cmdName, field, flag, key, verbs) {
  return (r) => {
    const init = flag ? (r.chance(0.5) ? null : false) : true;
    const fx = fxComps(r, key === "cuts" ? { cuts: init == null ? null : [init, init] } : { faceMe: init == null ? null : [init, init] });
    const t = r.pick(fx.inst);
    const on = flag;
    const request = r.pick(verbs(t.name, on));
    return { fx, request, commands: [{ cmd: cmdName, id: `@${t.c}`, [field]: on }], check: { probes: [doc({ path: `components.${t.name}.${key}`, op: "eq", value: on })] } };
  };
}
const cutVerbs = (nm, on) => (on ? [`make the ${nm} cut an opening in the wall it's on`, `${nm} should cut a hole where it's placed`, `let the ${nm} cut through the face it sits on`, `turn on cut opening for the ${nm}`, `the ${nm} needs to punch a hole in the wall`] : [`stop the ${nm} cutting a hole`, `the ${nm} shouldn't cut an opening any more`, `turn off cut opening on the ${nm}`, `don't let ${nm} cut through the face it sits on`]);
const faceVerbs = (nm, on) => (on ? [`make the ${nm} always face the camera`, `${nm} should turn to look at me`, `set the ${nm} to face me`, `turn on face camera for the ${nm}`, `the ${nm} is a flat figure so have it rotate toward the viewer`] : [`stop the ${nm} turning to face the camera`, `${nm} shouldn't follow the camera anymore`, `turn off face me on the ${nm}`, `make the ${nm} stay put instead of facing the viewer`]);
F("e1", "cuts_on", 5, "easy", compFlag("component_cuts", "cuts", true, "cuts", cutVerbs));
F("e1", "cuts_off", 3, "easy", compFlag("component_cuts", "cuts", false, "cuts", cutVerbs));
F("e2", "face_on", 5, "easy", compFlag("component_face_me", "on", true, "face_me", faceVerbs));
F("e2", "face_off", 3, "easy", compFlag("component_face_me", "on", false, "face_me", faceVerbs));

// weights: the whole v6 mix is ~55,000 rows with each unit of weight = 0.1% of it, and wood gets ~8% (4,500 rows)
{ const sum = V6_WOOD.reduce((a, t) => a + t.weight, 0); for (const t of V6_WOOD) t.weight = +(t.weight * 82 / sum).toFixed(4); }
