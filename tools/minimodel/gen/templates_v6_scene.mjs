// v6 scene templates: tags (show/hide, colour, rename, line style), edge styles, nesting groups (set_parent), saved views,
// display units, finishes and opacity, ready-made environments, the sun, and questions about all of those.
// Same contract as templates_v5.mjs: fn(r) -> {fx, request, commands, check}; checks read the RESULT (info, the saved document
// through lib/probe.mjs docState, read-only replies), never the command text. gen_data.mjs verifies every pair in the engine.
import { COLORS, fmt, r4 } from "./templates.mjs";
import { edgedAt } from "./templates_v5.mjs";
import { Session } from "../lib/engine.mjs";

export const V6_SCENE = [];
const F = (family, name, weight, tier, fn) => V6_SCENE.push({ name: `v6scene_${family}_${name}`, family: `v6scene_${family}`, tier, cat: "v6", weight, fn });
const doc = (...expect) => ({ doc: true, expect });
const infoP = (...expect) => ({ cmd: { cmd: "info" }, expect });
const S = (r, ...a) => r.pick(a);

// ---------------------------------------------------------------- names
const TAGS = ["Walls", "Roof", "Furniture", "Doors", "Windows", "Plumbing", "Electrical", "Structure", "Landscape", "Site", "Interior", "Exterior", "Lighting", "Decor", "Fixtures", "Trees", "Paving", "Fences", "Equipment", "Hardware", "walls", "furniture", "Ground Floor", "Second Floor", "Cabinets", "Appliances"];
const TAGS_NEW = ["Shell", "Envelope", "Mechanical", "Finishes", "Demolition", "Phase 2", "Temporary", "Existing", "Proposed", "Security", "Signage", "Planting", "Utilities", "Basement", "Garden"];
const OBJ = ["wall", "roof", "table", "chair", "shed", "deck", "fence", "planter", "sofa", "desk", "shelf", "bench", "cabinet", "pergola", "gate", "counter", "bed", "stool", "booth", "kiosk"];
const VIEWNAMES = ["Front", "Back", "Top", "Plan", "Overview", "Street", "Entrance", "Corner", "Side", "Aerial", "North", "Kitchen", "Presentation", "Detail 1", "Option A", "Option B", "Before", "After", "Hero", "Elevation"];
const uniq = (r, pool, n) => r.shuffle(pool).slice(0, n);
const TAGSAY = (r, t) => S(r, `the ${t} tag`, `the ${t} tag`, `${t}`, `the ${t} layer`, `everything tagged ${t}`, `tag ${t}`, `the "${t}" tag`);

/** A model of 2-4 boxes (groups) on different tags: {groups:[{name,tag,w,d,h,x}], tags:{tag:{visible,color}}, views, units}. */
export function fxScene(r, { n = r.int(2, 4), hide = r.int(0, 1), colored = r.chance(0.35), views = r.chance(0.3) ? r.int(1, 3) : 0, units = r.chance(0.2) ? r.pick(["ft", "mm", "cm", "in"]) : null, nTags = null, extra = [] } = {}) {
  const names = uniq(r, OBJ, n);
  const tagPool = uniq(r, TAGS, nTags ?? Math.min(n, r.int(2, n)));
  let x = 0;
  const groups = names.map((name, i) => {
    const w = r.step(1, 4, 0.5), d = r.step(1, 3, 0.5), h = r.step(0.5, 3, 0.5);
    const g = { name, tag: tagPool[i % tagPool.length], w, d, h, x };
    x += w + 1;
    return g;
  });
  const tags = {};
  for (const g of groups) tags[g.tag] = { visible: true, color: null };
  const setup = [];
  for (const g of groups) setup.push({ cmd: "begin_group", name: g.name, as: g.name }, { cmd: "rect", from: [g.x, 0, 0], to: [g.x + g.w, g.d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: g.h }, { cmd: "end_group" });
  for (const g of groups) setup.push({ cmd: "tag", ids: [`@${g.name}`], tag: g.tag });
  const tnames = Object.keys(tags);
  if (colored) for (const t of tnames.slice(0, r.int(1, tnames.length))) { const [cn, [rgb]] = r.pick(Object.entries(COLORS)); tags[t].color = cn; setup.push({ cmd: "tag_color", tag: t, color: rgb }); }
  const vlist = [];
  for (let i = 0; i < views; i++) {
    const nm = VIEWNAMES.filter((v) => !vlist.some((q) => q.name === v))[r.int(0, 12)];
    vlist.push({ name: nm, tags: Object.fromEntries(Object.entries(tags).map(([t, o]) => [t, o.visible])) });
    setup.push({ cmd: "save_view", name: nm, eye: [r4(r.step(-10, 10, 1)), -12, r.step(2, 8, 1)], target: [3, 2, 1] });
    if (i < views - 1 && tnames.length > 1) { const t = r.pick(tnames); tags[t].visible = !tags[t].visible; setup.push({ cmd: "tag_visible", tag: t, visible: tags[t].visible }); }
  }
  // finally hide `hide` tags (the current state)
  const toHide = r.shuffle(tnames).slice(0, Math.min(hide, tnames.length - 1));
  for (const t of toHide) { if (tags[t].visible) { tags[t].visible = false; setup.push({ cmd: "tag_visible", tag: t, visible: false }); } }
  if (units) setup.push({ cmd: "units", units: units });
  setup.push(...extra);
  const desc = describe(groups, tags, vlist, units);
  return { kind: "scene", groups, tags, views: vlist, units, setup, desc, trusted: true };
}
function describe(groups, tags, views, units) {
  const gs = groups.map((g) => `@${g.name} is a group named "${g.name}": ${fmt(g.w)} m (x) by ${fmt(g.d)} m (y) by ${fmt(g.h)} m tall.`).join(" ");
  const ts = Object.entries(tags).map(([t, o]) => `"${t}" (${o.visible ? "shown" : "hidden"}${o.color ? `, colored ${o.color}` : ""}) holds ${groups.filter((g) => g.tag === t).map((g) => "@" + g.name).join(" and ")}`).join("; ");
  return `${gs} Tags: ${ts}.${views.length ? ` Saved views: ${views.map((v) => `"${v.name}"`).join(", ")}.` : ""}${units ? ` Display units: ${units}.` : ""}`;
}
const tagStates = (fx, over = {}) => infoP(...Object.entries({ ...Object.fromEntries(Object.entries(fx.tags).map(([t, o]) => [t, o.visible])), ...over }).map(([t, v]) => ({ path: `tags.${t}`, op: "eq", value: v })));
const tagsOf = (fx) => Object.keys(fx.tags);

// ---------------------------------------------------------------- t1 show / hide a tag
F("t1", "hide_one", 3, "easy", (r) => {
  const fx = fxScene(r, { hide: 0, views: 0 });
  const t = r.pick(tagsOf(fx));
  const q = S(r, `hide ${TAGSAY(r, t)}`, `turn off ${TAGSAY(r, t)}`, `hide everything on ${t}`, `switch off the ${t} tag`, `I don't want to see ${TAGSAY(r, t)} right now`, `make ${TAGSAY(r, t)} invisible`, `${t} off please`, `hide the ${t} layer`, `can you hide ${TAGSAY(r, t)}?`);
  return { fx, request: q, commands: [{ cmd: "tag_visible", tag: t, visible: false }], check: { probes: [tagStates(fx, { [t]: false })] } };
});
F("t1", "show_one", 3, "easy", (r) => {
  const fx = fxScene(r, { n: r.int(2, 4), hide: 2, views: 0 });
  const hid = tagsOf(fx).filter((t) => !fx.tags[t].visible);
  if (!hid.length) return null;
  const t = r.pick(hid);
  const q = S(r, `show ${TAGSAY(r, t)} again`, `turn ${TAGSAY(r, t)} back on`, `unhide ${TAGSAY(r, t)}`, `bring back ${TAGSAY(r, t)}`, `make ${t} visible`, `switch on the ${t} tag`, `I need ${TAGSAY(r, t)} back`, `${t} on`, `show everything on ${t}`);
  return { fx, request: q, commands: [{ cmd: "tag_visible", tag: t, visible: true }], check: { probes: [tagStates(fx, { [t]: true })] } };
});
F("t1", "hide_several", 2, "medium", (r) => {
  const fx = fxScene(r, { n: 4, nTags: 4, hide: 0, views: 0 });
  const ts = r.shuffle(tagsOf(fx)).slice(0, r.int(2, 3));
  const list = ts.length === 2 ? `${ts[0]} and ${ts[1]}` : `${ts[0]}, ${ts[1]} and ${ts[2]}`;
  const q = S(r, `hide ${list}`, `turn off the ${list} tags`, `switch off ${list}`, `I want ${list} hidden`, `make the ${list} tags invisible`);
  return { fx, request: q, commands: ts.map((t) => ({ cmd: "tag_visible", tag: t, visible: false })), check: { probes: [tagStates(fx, Object.fromEntries(ts.map((t) => [t, false])))] } };
});
F("t1", "only", 2, "medium", (r) => {
  const fx = fxScene(r, { n: r.int(3, 4), nTags: 3, hide: 0, views: 0 });
  const ts = tagsOf(fx), keep = r.pick(ts);
  const q = S(r, `show only ${TAGSAY(r, keep)}`, `hide everything except ${TAGSAY(r, keep)}`, `isolate ${TAGSAY(r, keep)}`, `turn off every tag but ${keep}`, `I only want to see ${TAGSAY(r, keep)}`, `just ${keep}, hide the rest`);
  return { fx, request: q, commands: ts.filter((t) => t !== keep).map((t) => ({ cmd: "tag_visible", tag: t, visible: false })), check: { probes: [tagStates(fx, Object.fromEntries(ts.map((t) => [t, t === keep])))] } };
});
F("t1", "show_all", 2, "medium", (r) => {
  const fx = fxScene(r, { n: r.int(3, 4), nTags: 3, hide: 2, views: 0 });
  const hid = tagsOf(fx).filter((t) => !fx.tags[t].visible);
  if (!hid.length) return null;
  const q = S(r, "show all the tags", "turn every tag back on", "make everything visible again", "show every layer", "unhide all tags", "switch all tags on", "show everything");
  return { fx, request: q, commands: hid.map((t) => ({ cmd: "tag_visible", tag: t, visible: true })), check: { probes: [tagStates(fx, Object.fromEntries(tagsOf(fx).map((t) => [t, true])))] } };
});
F("t1", "tag_then_hide", 2, "medium", (r) => {
  const n = r.int(2, 3);
  const names = uniq(r, OBJ, n), t = r.pick(TAGS_NEW), other = r.pick(TAGS);
  const gs = names.map((name, i) => ({ name, tag: i === 0 ? other : null, w: r.step(1, 3, 0.5), d: r.step(1, 3, 0.5), h: r.step(0.5, 2.5, 0.5), x: i * 4 }));
  const setup = gs.flatMap((g) => [{ cmd: "begin_group", name: g.name, as: g.name }, { cmd: "rect", from: [g.x, 0, 0], to: [g.x + g.w, g.d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: g.h }, { cmd: "end_group" }]);
  const pick = r.shuffle(names).slice(0, 2);
  const desc = gs.map((g) => `@${g.name} is a group named "${g.name}": ${fmt(g.w)} m (x) by ${fmt(g.d)} m (y) by ${fmt(g.h)} m tall.`).join(" ");
  const fx = { kind: "loosegroups", setup, desc, trusted: true };
  const list = `the ${pick[0]} and the ${pick[1]}`;
  const q = S(r, `put ${list} on a tag called ${t} and hide it`, `tag ${list} as ${t}, then hide that tag`, `make a new tag ${t} for ${list} and switch it off`, `${list} go on the ${t} tag; hide that tag`);
  return { fx, request: q, commands: [{ cmd: "tag", ids: pick.map((p) => `@${p}`), tag: t }, { cmd: "tag_visible", tag: t, visible: false }], check: { probes: [infoP({ path: `tags.${t}`, op: "eq", value: false }), doc(...pick.map((p) => ({ path: `groupMeta.${p}.tag`, op: "eq", value: t })))] } };
});

// ---------------------------------------------------------------- t2 tag colour
F("t2", "colour", 3, "easy", (r) => {
  const fx = fxScene(r, { colored: false });
  const t = r.pick(tagsOf(fx));
  const [cn, [rgb]] = r.pick(Object.entries(COLORS));
  const q = S(r, `color ${TAGSAY(r, t)} ${cn}`, `make the ${t} tag ${cn}`, `set the ${t} tag's color to ${cn}`, `${t} should show up ${cn} when coloring by tag`, `give ${TAGSAY(r, t)} a ${cn} color`, `tag color for ${t}: ${cn}`, `paint the ${t} tag ${cn} in color-by-tag`);
  return { fx, request: q, commands: [{ cmd: "tag_color", tag: t, color: rgb }], check: { probes: [doc({ path: `tagColors.${t}`, op: "approx", value: rgb, tol: 0.3 })] } };
});
F("t2", "rgb", 1.5, "medium", (r) => {
  const fx = fxScene(r, { colored: false });
  const t = r.pick(tagsOf(fx));
  const c = [r4(r.step(0, 1, 0.1)), r4(r.step(0, 1, 0.1)), r4(r.step(0, 1, 0.1))];
  const q = S(r, `set the tag color of ${t} to [${c.join(", ")}]`, `${t} tag color ${c.join(" ")} (r g b, 0 to 1)`, `color the ${t} tag with red ${c[0]}, green ${c[1]}, blue ${c[2]}`);
  return { fx, request: q, commands: [{ cmd: "tag_color", tag: t, color: c }], check: { probes: [doc({ path: `tagColors.${t}`, op: "approx", value: c, tol: 0.02 })] } };
});
F("t2", "clear", 1.5, "easy", (r) => {
  const fx = fxScene(r, { colored: true });
  const col = tagsOf(fx).filter((t) => fx.tags[t].color);
  if (!col.length) return null;
  const t = r.pick(col);
  const q = S(r, `remove the color from ${TAGSAY(r, t)}`, `clear the ${t} tag color`, `${t} doesn't need a color anymore`, `reset ${TAGSAY(r, t)} to no color`, `take the color off the ${t} tag`);
  return { fx, request: q, commands: [{ cmd: "tag_color", tag: t }], check: { probes: [doc({ path: `tagColors.${t}`, op: "null" })] } };
});
F("t2", "all", 1.5, "medium", (r) => {
  const fx = fxScene(r, { n: 3, nTags: 3, colored: false });
  const ts = tagsOf(fx), cs = r.shuffle(Object.entries(COLORS).filter(([k]) => !["grey", "dark gray", "light gray", "white", "black"].includes(k))).slice(0, ts.length);
  const q = `color the tags: ${ts.map((t, i) => `${t} ${cs[i][0]}`).join(", ")}`;
  return { fx, request: S(r, q, `for color by tag, ${ts.map((t, i) => `${t} is ${cs[i][0]}`).join(" and ")}`), commands: ts.map((t, i) => ({ cmd: "tag_color", tag: t, color: cs[i][1][0] })), check: { probes: [doc(...ts.map((t, i) => ({ path: `tagColors.${t}`, op: "approx", value: cs[i][1][0], tol: 0.3 })))] } };
});

// ---------------------------------------------------------------- t3 rename a tag
F("t3", "rename", 3, "easy", (r) => {
  const fx = fxScene(r, { colored: r.chance(0.3) });
  const t = r.pick(tagsOf(fx)), to = r.pick(TAGS_NEW);
  const q = S(r, `rename the ${t} tag to ${to}`, `call ${TAGSAY(r, t)} "${to}" instead`, `change the tag name ${t} to ${to}`, `${t} should be named ${to}`, `rename tag ${t} -> ${to}`, `the ${t} tag is now called ${to}`, `relabel ${TAGSAY(r, t)} as ${to}`);
  const mine = fx.groups.filter((g) => g.tag === t);
  return { fx, request: q, commands: [{ cmd: "rename_tag", tag: t, to }], check: { probes: [infoP({ path: `tags.${to}`, op: "nonnull" }, { path: `tags.${t}`, op: "null" }), doc(...mine.map((g) => ({ path: `groupMeta.${g.name}.tag`, op: "eq", value: to })))] } };
});
F("t3", "rename_hide", 1.5, "medium", (r) => {
  const fx = fxScene(r, { hide: 0, views: 0 });
  const t = r.pick(tagsOf(fx)), to = r.pick(TAGS_NEW);
  const q = S(r, `rename ${t} to ${to} and hide it`, `call the ${t} tag ${to}, then turn it off`, `${t} is now ${to}; hide that tag`);
  return { fx, request: q, commands: [{ cmd: "rename_tag", tag: t, to }, { cmd: "tag_visible", tag: to, visible: false }], check: { probes: [infoP({ path: `tags.${to}`, op: "eq", value: false }, { path: `tags.${t}`, op: "null" })] } };
});

// ---------------------------------------------------------------- t4 tag line style
const LINES = [["solid", ["solid", "continuous"]], ["dashed", ["dashed", "dashes", "a dashed line"]], ["hidden", ["hidden-line", "hidden"]], ["center", ["center line", "centerline"]]];
const HEX = [["red", "#ff0000"], ["blue", "#0000ff"], ["black", "#000000"], ["white", "#ffffff"]];
F("t4", "weight_line", 3, "medium", (r) => {
  const fx = fxScene(r);
  const t = r.pick(tagsOf(fx)), w = r.pick([0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4]), [ln, words] = r.pick(LINES);
  const q = S(r, `draw ${TAGSAY(r, t)} with a ${w} mm ${r.pick(words)} line`, `${t} lines: ${w} mm, ${r.pick(words)}`, `set the line style of the ${t} tag to ${r.pick(words)}, ${w} mm weight`, `make ${TAGSAY(r, t)} print ${r.pick(words)} at ${w} mm`, `line weight ${w} mm and ${r.pick(words)} for ${t} on the sheets`);
  return { fx, request: q, commands: [{ cmd: "tag_style", tag: t, weight_mm: w, line: ln }], check: { probes: [doc({ path: `tagStyles.${t}.weight_mm`, op: "approx", value: w, tol: 0.001 }, { path: `tagStyles.${t}.line`, op: "eq", value: ln })] } };
});
F("t4", "weight", 1.5, "easy", (r) => {
  const fx = fxScene(r);
  const t = r.pick(tagsOf(fx)), w = r.pick([0.1, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.5, 2]);
  const q = S(r, `thicken the ${t} lines to ${w} mm`, `${t} line weight ${w} mm`, `set ${TAGSAY(r, t)} to a ${w} mm line weight`, `use ${w} mm lines for ${TAGSAY(r, t)}`);
  return { fx, request: q, commands: [{ cmd: "tag_style", tag: t, weight_mm: w }], check: { probes: [doc({ path: `tagStyles.${t}.weight_mm`, op: "approx", value: w, tol: 0.001 })] } };
});
F("t4", "colour", 1.5, "medium", (r) => {
  const fx = fxScene(r);
  const t = r.pick(tagsOf(fx));
  const [cn, hex] = r.chance(0.5) ? r.pick(HEX) : ["", "#" + [0, 0, 0].map(() => r.int(16, 255).toString(16).padStart(2, "0")).join("")];
  const q = S(r, `${t} lines should be ${cn || hex}${cn ? ` (${hex})` : ""}`, `draw the ${t} tag in ${hex}`, `line color ${hex} for ${TAGSAY(r, t)}`, `set the ${t} tag's line color to ${hex}`);
  return { fx, request: q, commands: [{ cmd: "tag_style", tag: t, color: hex }], check: { probes: [doc({ path: `tagStyles.${t}.color`, op: "eq", value: hex })] } };
});
const HATCHES = ["diagonal", "cross", "steel", "grid", "dots", "brick", "concrete", "earth", "insulation", "wood", "sand"];
F("t4", "hatch", 2.5, "medium", (r) => {
  const fx = fxScene(r);
  const t = r.pick(tagsOf(fx)), p = r.pick(HATCHES), sc = r.chance(0.4) ? r.pick([0.5, 1, 2, 3]) : null, ang = r.chance(0.3) ? r.pick([15, 30, 45, 60, 90]) : null;
  const q = S(r, `hatch the cut surfaces of ${TAGSAY(r, t)} with ${p}${sc ? ` at scale ${sc}` : ""}${ang ? `, angle ${ang} degrees` : ""}`, `${t} should cut with a ${p} hatch${sc ? `, scale ${sc}` : ""}${ang ? `, ${ang}°` : ""}`, `use the ${p} pattern for ${t} in sections${sc ? ` (scale ${sc})` : ""}${ang ? ` rotated ${ang} degrees` : ""}`, `plans and sections: ${t} gets ${p} hatching${sc ? `, scale ${sc}` : ""}${ang ? `, angle ${ang}` : ""}`);
  const hatch = { pattern: p, ...(sc ? { scale: sc } : {}), ...(ang ? { angle: ang } : {}) };
  return { fx, request: q, commands: [{ cmd: "tag_style", tag: t, hatch }], check: { probes: [doc({ path: `tagStyles.${t}.cut.hatch.pattern`, op: "eq", value: p }, ...(sc ? [{ path: `tagStyles.${t}.cut.hatch.scale`, op: "approx", value: sc, tol: 0.001 }] : []), ...(ang ? [{ path: `tagStyles.${t}.cut.hatch.angle`, op: "approx", value: ang, tol: 0.01 }] : []))] } };
});
F("t4", "cut", 1.5, "medium", (r) => {
  const fx = fxScene(r);
  const t = r.pick(tagsOf(fx)), fill = r.pick(["solid", "none"]);
  const hex = r.pick(HEX)[1];
  const withColor = fill === "solid";
  const q = withColor ? S(r, `fill the cut surfaces of ${TAGSAY(r, t)} solid ${hex} in sections`, `${t} should cut as a solid ${hex} fill`) : S(r, `${t}: no fill on the cut surfaces`, `leave the cut surfaces of ${TAGSAY(r, t)} empty in plans and sections`, `no fill for the ${t} cut`);
  const cut = withColor ? { fill, color: hex } : { fill };
  return { fx, request: q, commands: [{ cmd: "tag_style", tag: t, cut }], check: { probes: [doc({ path: `tagStyles.${t}.cut.fill`, op: "eq", value: fill }, ...(withColor ? [{ path: `tagStyles.${t}.cut.color`, op: "eq", value: hex }] : []))] } };
});
F("t4", "clear", 1.5, "easy", (r) => {
  const t0 = r.pick(TAGS);
  const fx = fxScene(r, { extra: [] });
  const t = r.pick(tagsOf(fx));
  const st = { cmd: "tag_style", tag: t, weight_mm: r.pick([0.5, 0.7]), line: "dashed" };
  const fx2 = { ...fx, setup: [...fx.setup, st], desc: fx.desc + ` The ${t} tag has its own line style (${st.weight_mm} mm, dashed).` };
  const q = S(r, `remove the line style from ${TAGSAY(r, t)}`, `reset ${TAGSAY(r, t)} to the default drawing style`, `clear the style of the ${t} tag`, `${t} should go back to normal lines`);
  return { fx: fx2, request: q, commands: [{ cmd: "tag_style", tag: t, clear: true }], check: { probes: [doc({ path: `tagStyles.${t}`, op: "null" })] } };
});

// ---------------------------------------------------------------- t5 edge style (edges named in the v5 "edged" fixture)
const EDGES = [["top_front", "the front top edge"], ["top_back", "the back top edge"], ["top_east", "the east top edge"], ["top_west", "the west top edge"], ["corner", "the corner edge"]];
F("t5", "edge", 3, "medium", (r) => {
  const fx = edgedAt(r.pick(["pavilion", "depot", "kiosk", "studio", "cabin"]), r.step(3, 8, 0.5), r.step(2, 6, 0.5), r.step(2, 4, 0.5));
  const [en, ew] = r.pick(EDGES);
  const w = r.pick([0.25, 0.35, 0.5, 0.7, 1]), [ln, words] = r.chance(0.5) ? r.pick(LINES) : [null, null];
  const q = S(r, `make ${ew} of the ${fx.name} ${w} mm thick${ln ? ` and ${r.pick(words)}` : ""}`, `${ew} on the ${fx.name}: ${w} mm line${ln ? `, ${r.pick(words)}` : ""}`, `give @${en} a ${w} mm line weight${ln ? ` and a ${r.pick(words)} style` : ""}`, `draw ${ew} with a ${w} mm weight${ln ? `, ${r.pick(words)}` : ""}`);
  return { fx, request: q, commands: [{ cmd: "edge_style", ids: [`@${en}`], weight_mm: w, ...(ln ? { line: ln } : {}) }], check: { probes: [doc({ path: "edgeDrafts", op: "len", value: 1 }, { path: "edgeDrafts.0.weight_mm", op: "approx", value: w, tol: 0.001 }, ...(ln ? [{ path: "edgeDrafts.0.line", op: "eq", value: ln }] : []))] } };
});
F("t5", "face", 2, "medium", (r) => {
  const fx = edgedAt(r.pick(["pavilion", "depot", "kiosk", "studio"]), r.step(3, 8, 0.5), r.step(2, 6, 0.5), r.step(2, 4, 0.5));
  const w = r.pick([0.35, 0.5, 0.7, 1, 1.4]), hex = r.pick(HEX);
  const q = S(r, `outline the top face of the ${fx.name} with ${w} mm ${hex[0]} edges`, `all edges of @top: ${w} mm, ${hex[1]}`, `draw the roof outline of the ${fx.name} ${w} mm thick in ${hex[0]}`);
  return { fx, request: q, commands: [{ cmd: "edge_style", ids: ["@top"], weight_mm: w, color: hex[1] }], check: { probes: [doc({ path: "edgeDrafts", op: "len", value: 4 }, { path: "edgeDrafts.0.color", op: "eq", value: hex[1] })] } };
});
F("t5", "clear", 1, "medium", (r) => {
  const fx = edgedAt(r.pick(["pavilion", "depot", "kiosk"]), r.step(3, 8, 0.5), r.step(2, 6, 0.5), r.step(2, 4, 0.5));
  const [en, ew] = r.pick(EDGES);
  const fx2 = { ...fx, setup: [...fx.setup, { cmd: "edge_style", ids: [`@${en}`], weight_mm: 0.7 }], desc: fx.desc + ` @${en} has its own 0.7 mm line weight.` };
  const q = S(r, `take the special line style off @${en}`, `reset ${ew} to its normal line`, `remove the own style of ${ew}`);
  return { fx: fx2, request: q, commands: [{ cmd: "edge_style", ids: [`@${en}`], clear: true }], check: { probes: [doc({ path: "edgeDrafts", op: "len", value: 0 })] } };
});

// ---------------------------------------------------------------- t6 nesting
F("t6", "nest", 3, "medium", (r) => {
  const fx = fxScene(r, { n: r.int(2, 4), nTags: 2 });
  const [a, b] = r.shuffle(fx.groups.map((g) => g.name)).slice(0, 2);
  const q = S(r, `put the ${a} inside the ${b}`, `nest ${a} in ${b}`, `make the ${a} a child of the ${b}`, `move the ${a} into the ${b} group`, `${a} belongs inside ${b}`, `place @${a} inside @${b} as a sub-group`);
  return { fx, request: q, commands: [{ cmd: "set_parent", ids: [`@${a}`], parent: `@${b}` }], check: { probes: [doc({ path: `groupMeta.${a}.parent`, op: "eq", value: b })] } };
});
F("t6", "nest_many", 1.5, "medium", (r) => {
  const fx = fxScene(r, { n: 4, nTags: 2 });
  const [p, ...kids] = r.shuffle(fx.groups.map((g) => g.name));
  const k = kids.slice(0, r.int(2, 3));
  const q = S(r, `put ${k.join(" and ")} inside the ${p}`, `group ${k.join(", ")} under ${p}`, `make ${k.join(" and ")} children of ${p}`);
  return { fx, request: q, commands: [{ cmd: "set_parent", ids: k.map((n) => `@${n}`), parent: `@${p}` }], check: { probes: [doc(...k.map((n) => ({ path: `groupMeta.${n}.parent`, op: "eq", value: p })))] } };
});
F("t6", "unnest", 2, "medium", (r) => {
  const fx = fxScene(r, { n: 3, nTags: 2 });
  const [a, b] = r.shuffle(fx.groups.map((g) => g.name));
  const fx2 = { ...fx, setup: [...fx.setup, { cmd: "set_parent", ids: [`@${a}`], parent: `@${b}` }], desc: fx.desc + ` @${a} sits inside @${b}.` };
  const q = S(r, `take the ${a} out of the ${b}`, `move ${a} back to the top level`, `un-nest ${a}`, `the ${a} should not be inside ${b} anymore`);
  return { fx: fx2, request: q, commands: [{ cmd: "set_parent", ids: [`@${a}`] }], check: { probes: [doc({ path: `groupMeta.${a}.parent`, op: "null" })] } };
});

// ---------------------------------------------------------------- t7 saved views
const sidePos = (r, g, kind) => {
  const cx = r4(g.x + g.w / 2), cy = r4(g.d / 2), cz = r4(g.h / 2);
  return { south: { eye: [cx, -r.pick([8, 10, 12, 15]), 1.7], target: [cx, cy, cz] } }[kind];
};
F("t7", "save_xyz", 3, "medium", (r) => {
  const fx = r.chance(0.6) ? fxScene(r, { views: 0 }) : null;
  const nm = r.pick(VIEWNAMES), eye = [r.step(-12, 12, 1), r.step(-15, 15, 1), r.step(1, 12, 1)], tg = [r.step(-3, 8, 1), r.step(-3, 8, 1), r.step(0, 3, 0.5)];
  const fov = r.chance(0.3) ? r.pick([30, 35, 50, 60, 75]) : null;
  const P = (p) => `(${p.join(", ")})`;
  const q = S(r, `save a view called ${nm} from ${P(eye)} looking at ${P(tg)}${fov ? ` with a ${fov} degree field of view` : ""}`, `new scene "${nm}": camera at ${P(eye)}, aimed at ${P(tg)}${fov ? `, fov ${fov}` : ""}`, `store the camera as ${nm}: eye ${P(eye)}, target ${P(tg)}${fov ? `, ${fov}° lens` : ""}`, `add a saved view named ${nm}, standing at x ${eye[0]} y ${eye[1]} z ${eye[2]} and looking toward ${P(tg)}${fov ? `, ${fov} degrees wide` : ""}`);
  return { fx, request: q, commands: [{ cmd: "save_view", name: nm, eye, target: tg, ...(fov ? { fov } : {}) }], check: { probes: [infoP({ path: "views", op: "len", value: 1 + 0 }), doc({ path: "views", find: { name: nm }, get: "eye", op: "approx", value: eye, tol: 0.05 }, { path: "views", find: { name: nm }, get: "target", op: "approx", value: tg, tol: 0.05 }, ...(fov ? [{ path: "views", find: { name: nm }, get: "fov", op: "approx", value: fov, tol: 0.5 }] : []))] } };
});
F("t7", "save_group", 3, "hard", (r) => {
  const fx = fxScene(r, { n: r.int(2, 3), views: 0 });
  const g = r.pick(fx.groups), nm = r.pick(VIEWNAMES), dist = r.pick([8, 10, 12, 15]);
  const cx = r4(g.x + g.w / 2), cy = r4(g.d / 2), cz = r4(g.h / 2);
  const q = S(r, `save a view called ${nm}: from the south, ${dist} m away from the ${g.name}, at eye height 1.7 m, looking at its center`, `new view ${nm}: stand ${dist} m south of the ${g.name} (1.7 m eye height) and look at the middle of it`);
  return { fx, request: q, commands: [{ cmd: "save_view", name: nm, eye: [cx, r4(cy - g.d / 2 - dist), 1.7], target: [cx, cy, cz] }], check: { probes: [doc({ path: "views", find: { name: nm }, get: "eye", op: "approx", value: [cx, r4(cy - g.d / 2 - dist), 1.7], tol: 0.6 }, { path: "views", find: { name: nm }, get: "target", op: "approx", value: [cx, cy, cz], tol: 0.6 })] } };
});
F("t7", "save_camera_only", 1, "medium", (r) => {
  const fx = fxScene(r, { views: 0, hide: 1 });
  const nm = r.pick(VIEWNAMES), eye = [r.step(-8, 8, 1), r.step(-12, -4, 1), r.step(2, 8, 1)], tg = [3, 2, 1];
  const q = S(r, `save the camera only as ${nm}: eye (${eye.join(", ")}), target (3, 2, 1) (don't remember the tags)`, `a camera-only scene ${nm} from (${eye.join(", ")}) at (3, 2, 1)`);
  return { fx, request: q, commands: [{ cmd: "save_view", name: nm, eye, target: tg, camera_only: true }], check: { probes: [doc({ path: "views", find: { name: nm }, get: "cameraOnly", op: "eq", value: true })] } };
});
F("t7", "save_only", 1, "hard", (r) => {
  const fx = fxScene(r, { n: 3, views: 0 });
  const g = r.pick(fx.groups), nm = r.pick(VIEWNAMES);
  const q = S(r, `save a view ${nm} from (6, -10, 5) looking at (3, 2, 1) that shows only the ${g.name}`, `scene ${nm}: camera (6, -10, 5) toward (3, 2, 1), and only the ${g.name} visible in it`);
  return { fx, request: q, commands: [{ cmd: "save_view", name: nm, eye: [6, -10, 5], target: [3, 2, 1], only: [`@${g.name}`] }], check: { probes: [doc({ path: "views", find: { name: nm }, get: "only", op: "eq", value: 1 })] } };
});
F("t7", "show", 3, "medium", (r) => {
  const fx = fxScene(r, { n: 3, nTags: 3, views: r.int(1, 3), hide: 1 });
  const cur = Object.fromEntries(Object.entries(fx.tags).map(([t, o]) => [t, o.visible]));
  const diff = fx.views.filter((v) => Object.keys(cur).some((t) => v.tags[t] !== cur[t]));
  if (!diff.length) return null; // showing a view that matches the model already is no change at all (no undo step)
  const v = r.pick(diff);
  const q = S(r, `go to the ${v.name} view`, `show the ${v.name} scene`, `switch to view ${v.name}`, `take me back to ${v.name}`, `open the saved view "${v.name}"`, `${v.name} view please`, `restore the ${v.name} scene`);
  return { fx, request: q, commands: [{ cmd: "show_view", name: v.name }], check: { probes: [infoP(...Object.entries(v.tags).map(([t, vis]) => ({ path: `tags.${t}`, op: "eq", value: vis })))] } };
});
F("t7", "delete", 2, "easy", (r) => {
  const fx = fxScene(r, { views: r.int(2, 3) });
  if (fx.views.length < 2) return null;
  const v = r.pick(fx.views), keep = fx.views.filter((x) => x !== v).map((x) => x.name);
  const q = S(r, `delete the ${v.name} view`, `remove the saved view ${v.name}`, `get rid of the ${v.name} scene`, `I don't need the ${v.name} view anymore`, `drop view ${v.name}`);
  return { fx, request: q, commands: [{ cmd: "delete_view", name: v.name }], check: { probes: [doc({ path: "views", op: "len", value: fx.views.length - 1 }, ...keep.map((k) => ({ path: "views", find: { name: k }, get: "name", op: "eq", value: k })))] } };
});
F("t7", "replace", 1, "medium", (r) => {
  const fx = fxScene(r, { views: 1 });
  const v = fx.views[0];
  if (!v) return null;
  const eye = [r.step(-8, 8, 1), r.step(-15, -5, 1), r.step(2, 9, 1)];
  const q = S(r, `redo the ${v.name} view from (${eye.join(", ")}) looking at (3, 2, 1)`, `update ${v.name}: camera to (${eye.join(", ")}), still aimed at (3, 2, 1)`);
  return { fx, request: q, commands: [{ cmd: "save_view", name: v.name, eye, target: [3, 2, 1] }], check: { probes: [doc({ path: "views", op: "len", value: 1 }, { path: "views", find: { name: v.name }, get: "eye", op: "approx", value: eye, tol: 0.05 })] } };
});
F("t7", "hide_save", 1.5, "hard", (r) => {
  const fx = fxScene(r, { n: 3, nTags: 3, views: 0, hide: 0 });
  const t = r.pick(tagsOf(fx)), nm = r.pick(VIEWNAMES), eye = [r.step(-8, 8, 1), -12, 6];
  const q = S(r, `hide ${TAGSAY(r, t)} and save that as a view named ${nm} from (${eye.join(", ")}) looking at (3, 2, 1)`, `turn off ${t}, then store a scene ${nm}: camera (${eye.join(", ")}), target (3, 2, 1)`);
  return { fx, request: q, commands: [{ cmd: "tag_visible", tag: t, visible: false }, { cmd: "save_view", name: nm, eye, target: [3, 2, 1] }], check: { probes: [infoP({ path: `tags.${t}`, op: "eq", value: false }), doc({ path: "views", find: { name: nm }, get: `tags.${t}`, op: "eq", value: false })] } };
});

// ---------------------------------------------------------------- t8 units
const UNITWORDS = { m: ["meters", "metres", "meters"], cm: ["centimeters", "centimetres", "cm"], mm: ["millimeters", "millimetres", "mm"], ft: ["feet and inches", "feet", "imperial feet-inches", "ft"], in: ["inches", "inch"] };
F("t8", "set", 3, "easy", (r) => {
  const fx = r.chance(0.5) ? fxScene(r, { units: null }) : null;
  const u = r.pick(Object.keys(UNITWORDS));
  const w = r.pick(UNITWORDS[u]);
  const q = S(r, `show everything in ${w}`, `switch the units to ${w}`, `display units: ${w}`, `use ${w} for measurements`, `change the model's units to ${w}`, `I want to work in ${w}`, `set units to ${w}`, `measure in ${w} from now on`);
  return { fx, request: q, commands: [{ cmd: "units", units: u }], check: { probes: [doc({ path: "units", op: "eq", value: u })] } };
});
F("t8", "ask", 1.5, "easy", (r) => {
  const fx = fxScene(r, { units: r.pick(["ft", "mm", "cm"]) });
  const q = S(r, "what units are we using?", "which units does the model display in?", "are we in metric or imperial?", "what's the display unit?");
  return { fx, request: q, commands: [{ cmd: "parts" }], check: { readonly: true } };
});

// ---------------------------------------------------------------- t9 finish and opacity
const FINISH = [["glossy", 0.1, 0.0], ["matte", 0.9, 0.0], ["satin", 0.4, 0.0], ["brushed", 0.5, 1.0], ["polished", 0.05, 1.0], ["rough", 1.0, 0.0], ["chrome", 0.05, 1.0], ["semigloss", 0.25, 0.0]];
F("t9", "finish", 3, "medium", (r) => {
  const fx = fxScene(r, { n: 2, nTags: 2 });
  const g = r.pick(fx.groups), [lab, ro, me] = r.pick(FINISH);
  const metal = me > 0;
  const q = S(r, `give the ${g.name} a "${lab}" finish: roughness ${ro}${metal ? `, metalness ${me}` : ""}`, `finish the ${g.name} as ${lab} (roughness ${ro}${metal ? `, metalness ${me}` : ""})`, `${g.name}: add a ${lab} finish, roughness ${ro}${metal ? ` and metalness ${me}` : ""}`, `make the ${g.name} ${lab}; use roughness ${ro}${metal ? `, metalness ${me}` : ""} and call the finish ${lab}`);
  return { fx, request: q, commands: [{ cmd: "finish", ids: [`@${g.name}`], label: lab, roughness: ro, ...(metal ? { metalness: me } : {}) }], check: { probes: [doc({ path: `materials.Default (${lab}).roughness`, op: "approx", value: ro, tol: 0.01 }, ...(metal ? [{ path: `materials.Default (${lab}).metalness`, op: "approx", value: me, tol: 0.01 }] : []))] } };
});
F("t9", "finish_painted", 2, "hard", (r) => {
  const mat = r.pick(["steel", "brass", "oak", "plaster", "copper", "slate"]);
  const name = r.pick(OBJ), w = r.step(1, 3, 0.5), d = r.step(1, 3, 0.5), h = r.step(1, 3, 0.5);
  const [lab, ro, me] = r.pick(FINISH);
  const setup = [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h }, { cmd: "end_group" }, { cmd: "material", name: mat, color: [0.6, 0.55, 0.5] }, { cmd: "paint", ids: [`@${name}`], material: mat }];
  const fx = { kind: "finishbox", setup, desc: `@${name} is a group named "${name}": ${fmt(w)} m (x) by ${fmt(d)} m (y) by ${fmt(h)} m tall, material ${mat}. Materials available: "${mat}".`, trusted: true };
  const q = S(r, `put a ${lab} finish (roughness ${ro}) on the ${name}, keeping its ${mat}`, `the ${name} needs a ${lab} look, roughness ${ro}, but still ${mat}`, `add a ${lab} finish to the ${name}: roughness ${ro}`);
  return { fx, request: q, commands: [{ cmd: "finish", ids: [`@${name}`], label: lab, roughness: ro }], check: { probes: [doc({ path: `materials.${mat} (${lab}).roughness`, op: "approx", value: ro, tol: 0.01 })] } };
});
F("t9", "finish_glass", 1, "medium", (r) => {
  const fx = fxScene(r, { n: 2, nTags: 2 });
  const g = r.pick(fx.groups);
  const q = S(r, `make the ${g.name} glass, call the finish clear`, `give the ${g.name} a glass finish labeled clear`);
  return { fx, request: q, commands: [{ cmd: "finish", ids: [`@${g.name}`], label: "clear", glass: true }], check: { probes: [doc({ path: "materials.Default (clear).glass", op: "eq", value: true })] } };
});
F("t9", "opacity", 3, "medium", (r) => {
  const mat = r.pick(["glass", "plan_image", "reference", "ghost", "tracing", "window_pane", "sketch"]);
  const fx = fxScene(r, { n: 2, nTags: 2, extra: [{ cmd: "material", name: mat, color: [0.7, 0.8, 0.9] }] });
  const fx2 = { ...fx, desc: fx.desc + ` Materials available: "${mat}".` };
  const val = r.pick([0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 0.8, 0.9]), pc = Math.round(val * 100);
  const q = S(r, `set the ${mat} material's opacity to ${val}`, `make ${mat} ${pc}% opaque`, `${mat} should be ${100 - pc}% transparent`, `change the opacity of ${mat} to ${pc} percent`, `${mat} at ${pc}% opacity`, `make the ${mat} material ${100 - pc} percent see-through`);
  return { fx: fx2, request: q, commands: [{ cmd: "opacity", material: mat, value: val }], check: { probes: [doc({ path: `materials.${mat}.opacity`, op: "approx", value: val, tol: 0.01 })] } };
});

// ---------------------------------------------------------------- t10 environment
const ENVS = [["suburban", ["a suburban neighbourhood", "a suburban street", "suburbia", "a residential street"]], ["city", ["a city block", "a downtown city street", "an urban street", "the city"]], ["park", ["a park", "a park with trees", "a green park setting", "parkland"]], ["desert", ["the desert", "a desert landscape", "sand and rocks", "a desert setting"]], ["waterfront", ["a waterfront", "the water's edge", "a lakeside waterfront", "a harbour setting"]], ["studio", ["a photo studio", "a studio backdrop", "an empty studio", "a studio setting"]]];
F("t10", "set", 3, "easy", (r) => {
  const fx = r.chance(0.7) ? fxScene(r, { n: 2, nTags: 2 }) : null;
  const [k, words] = r.pick(ENVS), w = r.pick(words);
  const q = S(r, `put the model in ${w}`, `set the scene as ${w}`, `place it in ${w}`, `give me ${w} around the model`, `environment: ${k}`, `surround the building with ${w}`, `add ${w} setting`);
  return { fx, request: q, commands: [{ cmd: "environment", kind: k }], check: { probes: [doc({ path: "environment", op: "eq", value: k })] } };
});
F("t10", "remove", 1.5, "easy", (r) => {
  const [k] = r.pick(ENVS);
  const fx0 = fxScene(r, { n: 2, nTags: 2 });
  const fx = { ...fx0, setup: [...fx0.setup, { cmd: "environment", kind: k }], desc: fx0.desc + ` The model sits in a ${k} environment.` };
  const q = S(r, "take the surroundings away", "remove the environment", "no environment please", "get rid of the backdrop and the scenery", "clear the setting around the model");
  return { fx, request: q, commands: [{ cmd: "environment", kind: "none" }], check: { probes: [doc({ path: "environment", op: "null" })] } };
});

// ---------------------------------------------------------------- t11 sun
const SUNQ = [["2026-06-21", "12:00"], ["2026-06-21", "15:30"], ["2026-06-21", "08:00"], ["2026-12-21", "12:00"], ["2026-12-21", "15:00"], ["2026-03-20", "12:00"], ["2026-03-20", "09:30"], ["2026-09-22", "17:00"], ["2026-07-04", "10:00"], ["2026-01-15", "14:00"], ["2026-05-01", "18:30"], ["2026-10-10", "07:45"]];
const SUNVAL = new Map();
try { // the engine answers the expected altitude and azimuth once; without a binary (e.g. `gen_data.mjs --check`) the sun family declines
  const s = await new Session().init();
  try { for (const [d, t] of SUNQ) { const x = (await s.run([{ cmd: "sun", date: d, time: t }])).replies[0]; SUNVAL.set(d + t, x); } } finally { s.close(); }
} catch {}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const clock = (r, t) => { const [h, m] = t.split(":").map(Number); const h12 = ((h + 11) % 12) + 1, ap = h < 12 ? "am" : "pm"; return r.pick([`${t}`, `${h12}${m ? ":" + String(m).padStart(2, "0") : ""} ${ap}`, `${h12}${m ? ":" + String(m).padStart(2, "0") : ""}${ap}`]); };
const dateText = (r, d) => { const [y, m, dd] = d.split("-").map(Number); return r.pick([`${MONTHS[m - 1]} ${dd}`, `${MONTHS[m - 1]} ${dd}, ${y}`, `${dd} ${MONTHS[m - 1]}`, d]); };
F("t11", "where", 4, "medium", (r) => {
  const fx = r.chance(0.5) ? fxScene(r, { n: 2, nTags: 2 }) : null;
  const [d, t] = r.pick(SUNQ), v = SUNVAL.get(d + t);
  if (!v) return null;
  const q = S(r, `where is the sun on ${dateText(r, d)} at ${clock(r, t)}?`, `how high is the sun at ${clock(r, t)} on ${dateText(r, d)}?`, `sun position for ${dateText(r, d)}, ${clock(r, t)}`, `what's the sun's altitude and azimuth on ${dateText(r, d)} around ${clock(r, t)}?`, `tell me the sun angle at ${clock(r, t)} on ${dateText(r, d)}`, `where will the sun be at ${clock(r, t)} on ${dateText(r, d)}?`);
  return { fx, request: q, commands: [{ cmd: "sun", date: d, time: t }], check: { readonly: true, reply: [{ key: "altitude", approx: v.altitude, tol: 1.5 }, { key: "azimuth", approx: v.azimuth, tol: 2 }] } };
});

// ---------------------------------------------------------------- t12 hatch list and component options
F("t12", "hatches", 1.5, "easy", (r) => {
  const q = S(r, "which hatch patterns can a tag use?", "list the hatch patterns", "what hatches are available?", "what patterns can I hatch cut surfaces with?", "show me the hatch pattern list");
  return { fx: r.chance(0.4) ? fxScene(r, { n: 2, nTags: 2 }) : null, request: q, commands: [{ cmd: "hatch_patterns" }], check: { readonly: true } };
});
F("t12", "options", 1.5, "medium", (r) => {
  const nm = r.pick(["chair", "table", "stool", "lamp", "cabinet", "bench", "shelf"]);
  const w = r.step(0.4, 1.2, 0.1), h = r.step(0.4, 1.5, 0.1);
  const setup = [{ cmd: "begin_group", name: nm, as: "g" }, { cmd: "rect", from: [0, 0, 0], to: [w, w, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h }, { cmd: "end_group" }, { cmd: "make_component", ids: ["@g"], name: nm, as: nm }];
  const fx = { kind: "optcomp", setup, desc: `@${nm} is a component instance named "${nm}": ${fmt(w)} m (x) by ${fmt(w)} m (y) by ${fmt(h)} m tall.`, trusted: true };
  const q = S(r, `what options does the ${nm} offer?`, `does the ${nm} have any options I can change?`, `list the ${nm}'s component options`, `show me the options of the ${nm}`);
  return { fx, request: q, commands: [{ cmd: "options", id: `@${nm}` }], check: { readonly: true } };
});

// ---------------------------------------------------------------- t13 questions about tags and views (info)
F("t13", "ask", 2.5, "easy", (r) => {
  const fx = fxScene(r, { n: r.int(2, 4), hide: 1, views: r.int(0, 2) });
  const q = S(r, "which tags are hidden?", "what tags does the model have?", "list the tags and which ones are on", "what views have I saved?", "is the " + r.pick(tagsOf(fx)) + " tag visible?", "which scenes exist?", "what layers are turned off?", "how many saved views are there?");
  return { fx, request: q, commands: [{ cmd: "info" }], check: { readonly: true } };
});

// ---------------------------------------------------------------- t14 combos
F("t14", "tag_colour_hide", 2, "hard", (r) => {
  const n = r.int(3, 4), names = uniq(r, OBJ, n);
  const gs = names.map((name, i) => ({ name, w: r.step(1, 3, 0.5), d: r.step(1, 3, 0.5), h: r.step(0.5, 2.5, 0.5), x: i * 4 }));
  const setup = gs.flatMap((g) => [{ cmd: "begin_group", name: g.name, as: g.name }, { cmd: "rect", from: [g.x, 0, 0], to: [g.x + g.w, g.d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: g.h }, { cmd: "end_group" }]);
  const desc = gs.map((g) => `@${g.name} is a group named "${g.name}": ${fmt(g.w)} m (x) by ${fmt(g.d)} m (y) by ${fmt(g.h)} m tall.`).join(" ");
  const fx = { kind: "loosegroups", setup, desc, trusted: true };
  const [a, b] = r.shuffle(names).slice(0, 2), t = r.pick(TAGS_NEW), [cn, [rgb]] = r.pick(Object.entries(COLORS).filter(([k]) => ["red", "blue", "green", "orange", "purple", "yellow"].includes(k)));
  const hide = r.chance(0.5);
  const q = S(r, `tag the ${a} and the ${b} ${t}, color that tag ${cn}${hide ? ", and hide it" : ""}`, `${t} tag for ${a} and ${b}, colored ${cn}${hide ? ", turned off" : ""}`);
  const cmds = [{ cmd: "tag", ids: [`@${a}`, `@${b}`], tag: t }, { cmd: "tag_color", tag: t, color: rgb }, ...(hide ? [{ cmd: "tag_visible", tag: t, visible: false }] : [])];
  return { fx, request: q, commands: cmds, check: { probes: [infoP({ path: `tags.${t}`, op: "eq", value: !hide }), doc({ path: `tagColors.${t}`, op: "approx", value: rgb, tol: 0.3 }, { path: `groupMeta.${a}.tag`, op: "eq", value: t })] } };
});
F("t14", "units_env", 1, "medium", (r) => {
  const fx = fxScene(r, { n: 2, nTags: 2 });
  const [k, words] = r.pick(ENVS), u = r.pick(["ft", "mm", "cm"]);
  const q = S(r, `switch the units to ${UNITWORDS[u][0]} and put it in ${r.pick(words)}`, `use ${UNITWORDS[u][0]} and set the environment to ${k}`);
  return { fx, request: q, commands: [{ cmd: "units", units: u }, { cmd: "environment", kind: k }], check: { probes: [doc({ path: "units", op: "eq", value: u }, { path: "environment", op: "eq", value: k })] } };
});
F("t14", "style_two", 1.5, "hard", (r) => {
  const fx = fxScene(r, { n: 3, nTags: 3 });
  const [a, b] = r.shuffle(tagsOf(fx)).slice(0, 2), wa = r.pick([0.5, 0.7, 1]), wb = r.pick([0.13, 0.18, 0.25]);
  const q = S(r, `${a} gets heavy ${wa} mm lines and ${b} light ${wb} mm lines`, `make the ${a} tag ${wa} mm and the ${b} tag ${wb} mm`);
  return { fx, request: q, commands: [{ cmd: "tag_style", tag: a, weight_mm: wa }, { cmd: "tag_style", tag: b, weight_mm: wb }], check: { probes: [doc({ path: `tagStyles.${a}.weight_mm`, op: "approx", value: wa, tol: 0.001 }, { path: `tagStyles.${b}.weight_mm`, op: "approx", value: wb, tol: 0.001 })] } };
});
