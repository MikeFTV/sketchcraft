// v6 "ctx" templates: richer CONTEXT for commands v5 already teaches. Five families:
//   v6ctx_g  several named groups in the state (the app's state() sentence per group, then "Everything together")
//   v6ctx_s  a SELECTION: a new optional state sentence `Selected: @a, @b.` (the app does not write it yet)
//   v6ctx_f  multi-step follow-ups: `Last request: "..." (it made @x).` (also not written by the app yet), "undo that"
//   v6ctx_r  honest refusals: out-of-scope or about something that is not in the model -> {"cmd":"info"}
//   v6ctx_m  the built-in materials (#348): paint with a name from `Materials available: ...`, never an invented one
// Weight convention for the v6 mix: 1 weight ~ 10 rows of a 55k-row set; this file sums to ~1500 (about 15k rows).
// Conventions taught: "taller" = x1.5, "a bit taller/wider" = x1.25, "much taller" / "twice as tall" = x2 (scale about the
// group's base corner, which the state gives). Where the app's state gives only sizes, requests that need a position
// (scale, rotate, stack) use a state that adds `, corner at (x, y, z)` after the size; that part is also an app follow-up.
// None of this copies an eval request (eval/v6/ctx.mjs is written separately; lib/heldout.mjs gates every row anyway).
import { COLORS, fmt, len, metric, r4, DIRS, DIRWORD } from "./templates.mjs";

export const V6_CTX = [];
const F = (family, name, weight, tier, fn) => V6_CTX.push({ name: `v6ctx_${family}_${name}`, family: `v6ctx_${family}`, tier, cat: "v6", weight, fn });

// ------------------------------------------------------------------ scenes
const THINGS = {
  house: { w: [6, 11], d: [5, 9], h: [2.5, 4] }, shed: { w: [2, 4], d: [2, 3], h: [2, 2.8] }, fence: { w: [6, 12], d: [0.2, 0.2], h: [1, 1.8] },
  tree: { w: [1, 2], d: [1, 2], h: [3, 6] }, tower: { w: [2, 3], d: [2, 3], h: [6, 14] }, car: { w: [4, 4.8], d: [1.8, 2], h: [1.4, 1.6] },
  pool: { w: [4, 8], d: [3, 5], h: [0.5, 1.5] }, wall: { w: [5, 10], d: [0.2, 0.3], h: [2, 3] }, deck: { w: [3, 6], d: [3, 5], h: [0.3, 0.5] },
  garage: { w: [3, 6], d: [5, 7], h: [2.5, 3] }, barn: { w: [6, 10], d: [5, 8], h: [4, 6] }, bench: { w: [1.5, 2], d: [0.5, 0.6], h: [0.4, 0.5] },
  patio: { w: [3, 6], d: [3, 5], h: [0.1, 0.2] }, gate: { w: [1, 2], d: [0.1, 0.2], h: [1.2, 2] }, silo: { w: [2, 3], d: [2, 3], h: [6, 10] },
  cabin: { w: [4, 6], d: [3, 5], h: [2.5, 3.2] }, studio: { w: [3, 5], d: [3, 5], h: [2.5, 3] }, kiosk: { w: [2, 3], d: [2, 3], h: [2.4, 3] },
};
const NAMES = Object.keys(THINGS);
const the = (r, n) => r.pick([`the ${n}`, `the ${n}`, `the ${n}`, `my ${n}`]);
const colorOf = (r) => { const k = r.pick(["red", "blue", "green", "yellow", "orange", "purple", "pink", "brown", "dark green", "light blue", "dark red", "gray", "white", "black"]); return { k, rgb: COLORS[k][0], cls: COLORS[k][1] }; };
const dirOf = (r, ks = ["east", "west", "north", "south"]) => { const k = r.pick(ks); return { k, v: DIRS[k], t: r.pick(DIRWORD[k]) }; };
const num = (v) => fmt(v);

/** a box group's setup */
const boxSetup = (g) => [{ cmd: "begin_group", name: g.name, as: g.name }, { cmd: "rect", from: [g.x, g.y, 0], to: [r4(g.x + g.w), r4(g.y + g.d), 0], as: "f" + g.name }, { cmd: "pushpull", face: `@f${g.name}`, distance: g.h, as: "t" + g.name }, { cmd: "end_group" }];
const sizeSentence = (g, pos) => `@${g.name} is a group named "${g.name}": ${num(g.w)} m (x) by ${num(g.d)} m (y) by ${num(g.h)} m tall${pos ? `, corner at (${num(g.x)}, ${num(g.y)}, 0)` : ""}.`;
const together = (gs) => {
  const lo = (k, dk) => Math.min(...gs.map((g) => g[k])), hi = (k, dk) => Math.max(...gs.map((g) => r4(g[k] + g[dk])));
  return `Everything together: x ${num(lo("x"))}..${num(hi("x", "w"))}, y ${num(lo("y"))}..${num(hi("y", "d"))}, z 0..${num(Math.max(...gs.map((g) => g.h)))}; ${6 * gs.length} faces.`;
};
/** several named groups side by side. opts: n, pos (state gives corners), names (must be in), selected (names) */
function scene(r, { n = r.int(3, 6), pos = false, must = [], selected = null, extra = "" } = {}) {
  const names = [...must];
  for (const k of r.shuffle(NAMES)) if (names.length < n && !names.includes(k)) names.push(k);
  const order = r.shuffle(names);
  let cx = r.step(0, 3, 1);
  const gs = order.map((name) => {
    const t = THINGS[name];
    const g = { name, x: cx, y: r.step(0, 6, 1), w: r.step(t.w[0], t.w[1], 0.5), d: t.d[0] === t.d[1] ? t.d[0] : r.step(t.d[0], t.d[1], 0.5), h: t.h[0] === t.h[1] ? t.h[0] : r.step(t.h[0], t.h[1], 0.1) };
    cx = r4(cx + g.w + r.step(1.5, 4, 0.5));
    return g;
  });
  const sel = selected ? `Selected: ${selected.map((s) => "@" + s).join(", ")}.` : "";
  const desc = [...gs.map((g) => sizeSentence(g, pos)), together(gs), extra, sel].filter(Boolean).join(" ");
  return { kind: "ctxscene" + (pos ? "p" : "") + (selected ? "s" : ""), gs, by: Object.fromEntries(gs.map((g) => [g.name, g])), setup: gs.flatMap(boxSetup), desc, trusted: true };
}
const at = (g, dx = 0, dy = 0, dz = 0, sx = 1, sy = 1, sz = 1) => ({ group: `^${g.name}$`, min: [r4(g.x + dx), r4(g.y + dy), r4(dz)], max: [r4(g.x + dx + g.w * sx), r4(g.y + dy + g.d * sy), r4(g.h * sz + dz)], tol: 0.08 });
const unchanged = (fx, except = []) => fx.gs.filter((g) => !except.includes(g.name)).map((g) => at(g));
const pick1 = (r, fx, not = []) => r.pick(fx.gs.filter((g) => !not.includes(g.name)));

// ------------------------------------------------------------------ v6ctx_g: several named groups
F("g", "paint", 60, "easy", (r) => {
  const fx = scene(r), g = pick1(r, fx), c = colorOf(r);
  const req = r.pick([`paint ${the(r, g.name)} ${c.k}`, `make ${the(r, g.name)} ${c.k}`, `${c.k} ${g.name} please`, `color ${the(r, g.name)} ${c.k}`, `I want ${the(r, g.name)} to be ${c.k}`, `change ${the(r, g.name)} to ${c.k}`]);
  const others = fx.gs.filter((x) => x !== g);
  return { fx, request: req, commands: [{ cmd: "paint", ids: [`@${g.name}`], color: c.rgb }], check: { painted: [{ color: c.cls, where: { group: `^${g.name}$` }, all: true }, ...(c.cls === "gray" ? [] : [{ color: c.cls, where: { group: `^${others[0].name}$` }, none: true }])] } };
});
F("g", "paint2", 30, "medium", (r) => {
  const fx = scene(r, { n: r.int(3, 6) });
  const [a, b] = r.shuffle(fx.gs), c1 = colorOf(r);
  let c2 = colorOf(r); while (c2.cls === c1.cls) c2 = colorOf(r);
  const req = r.pick([`${the(r, a.name)} ${c1.k} and ${the(r, b.name)} ${c2.k}`, `paint ${the(r, a.name)} ${c1.k}, then ${the(r, b.name)} ${c2.k}`, `make ${the(r, a.name)} ${c1.k} and make ${the(r, b.name)} ${c2.k}`]);
  return { fx, request: req, commands: [{ cmd: "paint", ids: [`@${a.name}`], color: c1.rgb }, { cmd: "paint", ids: [`@${b.name}`], color: c2.rgb }], check: { painted: [{ color: c1.cls, where: { group: `^${a.name}$` }, all: true }, { color: c2.cls, where: { group: `^${b.name}$` }, all: true }] } };
});
F("g", "paintall", 25, "medium", (r) => {
  const fx = scene(r, { n: r.int(3, 5) }), c = colorOf(r);
  const req = r.pick([`paint everything ${c.k}`, `make the whole model ${c.k}`, `color all of it ${c.k}`, `everything should be ${c.k}`]);
  return { fx, request: req, commands: [{ cmd: "paint", ids: fx.gs.map((g) => `@${g.name}`), color: c.rgb }], check: { painted: fx.gs.map((g) => ({ color: c.cls, where: { group: `^${g.name}$` }, all: true })) } };
});
F("g", "move", 70, "easy", (r) => {
  const fx = scene(r), g = pick1(r, fx), d = dirOf(r), L = len(r, 1, 8, { step: 0.5 });
  const by = d.v.map((x) => r4(x * L.v));
  const req = r.pick([`move ${the(r, g.name)} ${L.t} ${d.t}`, `shift ${the(r, g.name)} ${d.t} by ${L.t}`, `push ${the(r, g.name)} ${L.t} ${d.t}`, `${g.name} ${L.t} ${d.t}`, `slide ${the(r, g.name)} ${d.t}, ${L.t}`]);
  return { fx, request: req, commands: [{ cmd: "move", ids: [`@${g.name}`], by }], check: { part_at: [at(g, by[0], by[1]), ...unchanged(fx, [g.name])] } };
});
F("g", "movetwo", 30, "medium", (r) => {
  const fx = scene(r), [a, b] = r.shuffle(fx.gs), d = dirOf(r), L = len(r, 1, 6, { step: 0.5 });
  const by = d.v.map((x) => r4(x * L.v));
  const req = r.pick([`move ${the(r, a.name)} and ${the(r, b.name)} ${L.t} ${d.t}`, `shift both ${the(r, a.name).replace(/^(the|my) /, "")} and ${b.name} ${d.t} ${L.t}`, `${L.t} ${d.t} for ${the(r, a.name)} and ${the(r, b.name)}`]);
  return { fx, request: req, commands: [{ cmd: "move", ids: [`@${a.name}`, `@${b.name}`], by }], check: { part_at: [at(a, by[0], by[1]), at(b, by[0], by[1]), ...unchanged(fx, [a.name, b.name])] } };
});
F("g", "ask", 60, "easy", (r) => {
  const fx = scene(r), g = pick1(r, fx);
  const req = r.pick([`how tall is ${the(r, g.name)}?`, `how big is ${the(r, g.name)}?`, `what are the dimensions of ${the(r, g.name)}?`, `how wide is ${the(r, g.name)}?`, `what size is ${the(r, g.name)}`, `how long is ${the(r, g.name)}?`, `measure ${the(r, g.name)}`]);
  return { fx, request: req, commands: [{ cmd: "parts", ids: [`@${g.name}`] }], check: { readonly: true } };
});
F("g", "askall", 20, "easy", (r) => {
  const fx = scene(r);
  const req = r.pick(["what's in the model?", "list everything and its size", "what do I have here?", "how many things are there?", "what is in the scene?", "how big is the whole thing?"]);
  return { fx, request: req, commands: [r.pick([{ cmd: "parts" }, { cmd: "info" }])], check: { readonly: true } };
});
F("g", "copy", 45, "medium", (r) => {
  const fx = scene(r), g = pick1(r, fx), gap = r.step(0.5, 3, 0.5), d = r.pick(["east", "west", "north", "south"]);
  const span = d === "east" || d === "west" ? g.w : g.d;
  const by = DIRS[d].map((x) => r4(x * (span + gap)));
  const req = r.pick([`copy ${the(r, g.name)} ${metric(r, gap)} to the ${d} of itself`, `duplicate ${the(r, g.name)} next to it on the ${d} side, ${metric(r, gap)} gap`, `make a second ${g.name} right ${DIRWORD[d][1]} of the first, leaving ${metric(r, gap)} between them`, `put another ${g.name} ${DIRWORD[d][1]} of ${the(r, g.name)} with a ${metric(r, gap)} gap`]);
  const nx = r4(g.x + by[0]), ny = r4(g.y + by[1]);
  return { fx, request: req, commands: [{ cmd: "copy", group: `@${g.name}`, by }], check: { groups: { n: fx.gs.length + 1 }, bbox: { min: [Math.min(...fx.gs.map((x) => x.x), nx), Math.min(...fx.gs.map((x) => x.y), ny), 0], max: [Math.max(...fx.gs.map((x) => r4(x.x + x.w)), r4(nx + g.w)), Math.max(...fx.gs.map((x) => r4(x.y + x.d)), r4(ny + g.d)), null], tol: 0.1 } } };
});
F("g", "delete", 40, "easy", (r) => {
  const fx = scene(r), g = pick1(r, fx);
  const req = r.pick([`delete ${the(r, g.name)}`, `remove ${the(r, g.name)}`, `get rid of ${the(r, g.name)}`, `erase ${the(r, g.name)}`, `I don't need ${the(r, g.name)} anymore, delete it`]);
  return { fx, request: req, commands: [{ cmd: "delete", ids: [`@${g.name}`] }], check: { groups: { n: fx.gs.length - 1 }, part_at: unchanged(fx, [g.name]) } };
});
F("g", "group", 30, "medium", (r) => {
  const fx = scene(r, { n: r.int(3, 6) }), [a, b] = r.shuffle(fx.gs), nm = r.pick(["yard", "compound", "site", "complex", "area", "cluster"]);
  const req = r.pick([`group ${the(r, a.name)} and ${the(r, b.name)} as the ${nm}`, `put ${the(r, a.name)} and ${the(r, b.name)} together in a group called ${nm}`, `make ${the(r, a.name)} and ${the(r, b.name)} one group named ${nm}`]);
  return { fx, request: req, commands: [{ cmd: "group", ids: [`@${a.name}`, `@${b.name}`], name: nm, as: nm }], check: { groups: { min: 1, name: `^${nm}$` }, faces: { min: 6 * fx.gs.length, max: 6 * fx.gs.length }, part_at: [at(a), at(b)] } };
});
F("g", "tag", 20, "medium", (r) => {
  const fx = scene(r), g = pick1(r, fx), tg = r.pick(["structures", "garden", "site", "planned", "existing", "outdoor"]);
  const req = r.pick([`tag ${the(r, g.name)} as ${tg}`, `put ${the(r, g.name)} on the ${tg} tag`, `add ${the(r, g.name)} to a tag called ${tg}`]);
  return { fx, request: req, commands: [{ cmd: "tag", ids: [`@${g.name}`], tag: tg }], check: { tags: [tg] } };
});
F("g", "rename", 20, "easy", (r) => {
  const fx = scene(r), g = pick1(r, fx), nm = r.pick(["main_block", "annex", "storage", "unit_a", "feature", "west_wing", "outbuilding"]);
  const req = r.pick([`rename ${the(r, g.name)} to ${nm.replace(/_/g, " ")}`, `call ${the(r, g.name)} ${nm.replace(/_/g, " ")} from now on`, `change the name of ${the(r, g.name)} to ${nm.replace(/_/g, " ")}`]);
  return { fx, request: req, commands: [{ cmd: "rename", id: `@${g.name}`, name: nm }], check: { groups: { n: 1, name: `^${nm.replace(/_/g, "[ _]")}$` } } };
});
F("g", "component", 20, "medium", (r) => {
  const fx = scene(r), g = pick1(r, fx);
  const req = r.pick([`turn ${the(r, g.name)} into a component`, `make ${the(r, g.name)} a component`, `save ${the(r, g.name)} as a reusable component`]);
  return { fx, request: req, commands: [{ cmd: "make_component", ids: [`@${g.name}`], name: g.name, as: g.name }], check: { instances: { min: 1, name: g.name } } };
});
// position-aware requests: the state adds the corner
F("g", "scaleh", 40, "medium", (r) => {
  const fx = scene(r, { pos: true }), g = pick1(r, fx);
  const [txt, k] = r.pick([["twice as tall", 2], ["taller", 1.5], ["a bit taller", 1.25], ["50% taller", 1.5], ["much taller", 2], ["three times as tall", 3]]);
  const req = r.pick([`make ${the(r, g.name)} ${txt}`, `${g.name} ${txt}`, `I want ${the(r, g.name)} ${txt}`, `stretch ${the(r, g.name)} so it is ${txt}`]);
  return { fx, request: req, commands: [{ cmd: "scale", ids: [`@${g.name}`], center: [g.x, g.y, 0], factor: [1, 1, k] }], check: { part_at: [at(g, 0, 0, 0, 1, 1, k), ...unchanged(fx, [g.name])] } };
});
F("g", "scaleall", 25, "medium", (r) => {
  const fx = scene(r, { pos: true }), g = pick1(r, fx), k = r.pick([2, 0.5, 1.5, 3]);
  const kt = { 2: "twice", 0.5: "half", 1.5: "one and a half times", 3: "three times" }[k];
  const req = r.pick([`make ${the(r, g.name)} ${kt} as big`, `scale ${the(r, g.name)} to ${kt} its size`, `${k > 1 ? "enlarge" : "shrink"} ${the(r, g.name)} to ${kt} its current size`].filter((x) => !(k < 1 && x.includes("shrink") && kt === "half" && false)));
  return { fx, request: req, commands: [{ cmd: "scale", ids: [`@${g.name}`], center: [g.x, g.y, 0], factor: k }], check: { part_at: [at(g, 0, 0, 0, k, k, k), ...unchanged(fx, [g.name])] } };
});
F("g", "rotate", 25, "hard", (r) => {
  const fx = scene(r, { pos: true }), g = pick1(r, fx);
  const cx = r4(g.x + g.w / 2), cy = r4(g.y + g.d / 2);
  const req = r.pick([`turn ${the(r, g.name)} a quarter turn around its middle`, `rotate ${the(r, g.name)} 90 degrees about its center`, `spin ${the(r, g.name)} by 90 degrees where it stands`]);
  const half = (g.d) / 2, hw = g.w / 2;
  return { fx, request: req, commands: [{ cmd: "rotate", ids: [`@${g.name}`], center: [cx, cy, 0], axis: [0, 0, 1], angle: 90 }], check: { part_at: [{ group: `^${g.name}$`, min: [r4(cx - half), r4(cy - hw), 0], max: [r4(cx + half), r4(cy + hw), g.h], tol: 0.08 }, ...unchanged(fx, [g.name])] } };
});
F("g", "stack", 30, "hard", (r) => {
  const fx = scene(r, { pos: true }), [top, base] = r.shuffle(fx.gs);
  const by = [r4(base.x - top.x), r4(base.y - top.y), base.h];
  const req = r.pick([`put ${the(r, top.name)} on top of ${the(r, base.name)}, corners lined up`, `stack ${the(r, top.name)} on ${the(r, base.name)} with their corners matching`, `lift ${the(r, top.name)} onto the roof of ${the(r, base.name)}, same corner`]);
  return { fx, request: req, commands: [{ cmd: "move", ids: [`@${top.name}`], by }], check: { part_at: [{ group: `^${top.name}$`, min: [base.x, base.y, base.h], max: [r4(base.x + top.w), r4(base.y + top.d), r4(base.h + top.h)], tol: 0.08 }, at(base)] } };
});
F("g", "align", 25, "hard", (r) => {
  const fx = scene(r, { pos: true }), [a, b] = r.shuffle(fx.gs);
  const axis = r.pick(["y", "x"]);
  const by = axis === "y" ? [0, r4(b.y - a.y), 0] : [r4(b.x - a.x), 0, 0];
  const req = axis === "y" ? r.pick([`line up the front of ${the(r, a.name)} with the front of ${the(r, b.name)}`, `move ${the(r, a.name)} so its south side is level with ${the(r, b.name)}'s south side`]) : r.pick([`line up the west side of ${the(r, a.name)} with ${the(r, b.name)}'s west side`, `move ${the(r, a.name)} sideways until its west edge matches ${the(r, b.name)}'s`]);
  return { fx, request: req, commands: [{ cmd: "move", ids: [`@${a.name}`], by }], check: { part_at: [at(a, by[0], by[1]), at(b)] } };
});
F("g", "loose", 30, "easy", (r) => {
  // loose geometry: the state names @top; there is no group
  const w = r.step(2, 9, 0.5), d = r.step(2, 8, 0.5), h = r.step(1, 4, 0.5), x0 = r.chance(0.3) ? r.step(-5, 5, 1) : 0, y0 = r.chance(0.3) ? r.step(-5, 5, 1) : 0;
  const setup = [{ cmd: "rect", from: [x0, y0, 0], to: [r4(x0 + w), r4(y0 + d), 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h, as: "top" }];
  const desc = `Loose (ungrouped) geometry, 6 faces, ${num(w)} m (x) by ${num(d)} m (y) by ${num(h)} m tall, one corner at (${num(x0)}, ${num(y0)}, 0). @loose is all of it; @top is its top face. Everything together: x ${num(x0)}..${num(r4(x0 + w))}, y ${num(y0)}..${num(r4(y0 + d))}, z 0..${num(h)}; 6 faces.`;
  const fx = { kind: "ctxloose", setup, desc, trusted: true };
  const c = colorOf(r), up = r.step(0.5, 3, 0.5), kind = r.pick(["paint", "pull", "ask"]);
  if (kind === "paint") return { fx, request: r.pick([`paint the top ${c.k}`, `make the roof face ${c.k}`, `the top of this should be ${c.k}`]), commands: [{ cmd: "paint", ids: ["@top"], color: c.rgb }], check: { painted: [{ color: c.cls, where: { normal: [0, 0, 1], z: [h - 0.02, h + 0.02] }, all: true }] } };
  if (kind === "pull") return { fx, request: r.pick([`raise the top by ${metric(r, up)}`, `pull the top face up ${metric(r, up)}`, `make it ${metric(r, up)} taller by pushing the top up`]), commands: [{ cmd: "pushpull", face: "@top", distance: up, toward: [0, 0, 1] }], check: { bbox: { size: [w, d, r4(h + up)], tol: 0.06 } } };
  return { fx, request: r.pick(["how big is this?", "what are the dimensions of what I drew?", "how tall is it?"]), commands: [{ cmd: "info" }], check: { readonly: true } };
});

// ------------------------------------------------------------------ v6ctx_s: a selection
const IT = (r, k) => r.pick(k === 1 ? ["it", "this", "this one", "the selected one", "the selection"] : ["these", "them", "both", "the selected ones", "the selection"]);
F("s", "paint", 55, "easy", (r) => {
  const k = r.chance(0.35) ? 2 : 1, fx0 = scene(r), sel = r.shuffle(fx0.gs).slice(0, k).map((g) => g.name), fx = scene2(fx0, sel), c = colorOf(r);
  const it = IT(r, k);
  const req = r.pick([`paint ${it} ${c.k}`, `make ${it} ${c.k}`, `color ${it} ${c.k}`, `${c.k} for ${it}`]);
  const rest = fx.gs.filter((g) => !sel.includes(g.name));
  return { fx, request: req, commands: [{ cmd: "paint", ids: sel.map((s) => `@${s}`), color: c.rgb }], check: { painted: [...sel.map((s) => ({ color: c.cls, where: { group: `^${s}$` }, all: true })), ...(c.cls === "gray" ? [] : [{ color: c.cls, where: { group: `^${rest[0].name}$` }, none: true }])] } };
});
F("s", "move", 50, "easy", (r) => {
  const k = r.chance(0.35) ? 2 : 1, fx0 = scene(r), sel = r.shuffle(fx0.gs).slice(0, k).map((g) => g.name), fx = scene2(fx0, sel);
  const d = dirOf(r, ["east", "west", "north", "south", "up"]), L = len(r, 1, 6, { step: 0.5 });
  const by = d.v.map((x) => r4(x * L.v)), it = IT(r, k);
  const req = r.pick([`move ${it} ${L.t} ${d.t}`, `shift ${it} ${d.t} ${L.t}`, `push ${it} ${L.t} ${d.t}`, `${L.t} ${d.t} for ${it}`]);
  return { fx, request: req, commands: [{ cmd: "move", ids: sel.map((s) => `@${s}`), by }], check: { part_at: [...sel.map((s) => at(fx.by[s], by[0], by[1], by[2])), ...unchanged(fx, sel)] } };
});
F("s", "delete", 35, "easy", (r) => {
  const k = r.chance(0.3) ? 2 : 1, fx0 = scene(r), sel = r.shuffle(fx0.gs).slice(0, k).map((g) => g.name), fx = scene2(fx0, sel), it = IT(r, k);
  const req = r.pick([`delete ${it}`, `remove ${it}`, `get rid of ${it}`, `erase ${it}`, `throw ${it} away`]);
  return { fx, request: req, commands: [{ cmd: "delete", ids: sel.map((s) => `@${s}`) }], check: { groups: { n: fx.gs.length - k }, part_at: unchanged(fx, sel) } };
});
F("s", "copy", 30, "medium", (r) => {
  const fx0 = scene(r), sel = [r.pick(fx0.gs).name], fx = scene2(fx0, sel), g = fx.by[sel[0]], gap = r.step(0.5, 3, 0.5);
  const by = [r4(g.w + gap), 0, 0];
  const req = r.pick([`copy ${IT(r, 1)} ${metric(r, gap)} to its east`, `duplicate ${IT(r, 1)} beside itself on the east, ${metric(r, gap)} apart`, `make another one of ${IT(r, 1)} to the east with a ${metric(r, gap)} gap`]);
  return { fx, request: req, commands: [{ cmd: "copy", group: `@${sel[0]}`, by }], check: { groups: { n: fx.gs.length + 1 } , bbox: { max: [Math.max(...fx.gs.map((x) => r4(x.x + x.w)), r4(g.x + by[0] + g.w)), null, null], tol: 0.1 } } };
});
F("s", "ask", 40, "easy", (r) => {
  const k = r.chance(0.3) ? 2 : 1, fx0 = scene(r), sel = r.shuffle(fx0.gs).slice(0, k).map((g) => g.name), fx = scene2(fx0, sel);
  const req = r.pick(["what is selected?", "what have I selected?", "how big is the selection?", "how tall is it?", "what are the dimensions of the selected thing?", "tell me about what's selected", "how big is this?", "measure the selected one"]);
  return { fx, request: req, commands: [{ cmd: "parts", ids: sel.map((s) => `@${s}`) }], check: { readonly: true } };
});
F("s", "scale", 35, "medium", (r) => {
  const fx0 = scene(r, { pos: true }), sel = [r.pick(fx0.gs).name], fx = scene2(fx0, sel), g = fx.by[sel[0]];
  const [txt, k] = r.pick([["twice as tall", 2], ["taller", 1.5], ["a bit taller", 1.25], ["much taller", 2], ["half as tall", 0.5]]);
  const req = r.pick([`make ${IT(r, 1)} ${txt}`, `${IT(r, 1)} should be ${txt}`, `stretch ${IT(r, 1)} so it's ${txt}`]);
  return { fx, request: req, commands: [{ cmd: "scale", ids: [`@${sel[0]}`], center: [g.x, g.y, 0], factor: [1, 1, k] }], check: { part_at: [at(g, 0, 0, 0, 1, 1, k), ...unchanged(fx, sel)] } };
});
F("s", "rename", 20, "easy", (r) => {
  const fx0 = scene(r), sel = [r.pick(fx0.gs).name], fx = scene2(fx0, sel), nm = r.pick(["office", "workshop", "guest_house", "storage", "lookout", "pump_room"]);
  const req = r.pick([`call ${IT(r, 1)} the ${nm.replace(/_/g, " ")}`, `rename ${IT(r, 1)} to ${nm.replace(/_/g, " ")}`, `name ${IT(r, 1)} ${nm.replace(/_/g, " ")}`]);
  return { fx, request: req, commands: [{ cmd: "rename", id: `@${sel[0]}`, name: nm }], check: { groups: { n: 1, name: `^${nm.replace(/_/g, "[ _]")}$` } } };
});
F("s", "tag", 15, "medium", (r) => {
  const k = r.chance(0.4) ? 2 : 1, fx0 = scene(r), sel = r.shuffle(fx0.gs).slice(0, k).map((g) => g.name), fx = scene2(fx0, sel), tg = r.pick(["draft", "phase_two", "keep", "review", "demolish"]);
  const req = r.pick([`tag ${IT(r, k)} ${tg.replace(/_/g, " ")}`, `put ${IT(r, k)} on the ${tg.replace(/_/g, " ")} tag`]);
  return { fx, request: req, commands: [{ cmd: "tag", ids: sel.map((s) => `@${s}`), tag: tg.replace(/_/g, " ") }], check: { tags: [tg.replace(/_/g, " ")] } };
});
// a selected FACE of a single group
function faceFx(r) {
  const name = r.pick(["house", "shed", "cabin", "garage", "studio", "barn", "block", "tower", "hall", "workshop"]);
  const w = r.step(2.5, 10, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), x0 = r.chance(0.2) ? r.step(-6, 6, 1) : 0, y0 = r.chance(0.2) ? r.step(-6, 6, 1) : 0;
  const face = r.pick(["top", "front", "side"]);
  const setup = [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x0, y0, 0], to: [r4(x0 + w), r4(y0 + d), 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h, as: "top" }, { cmd: "end_group" },
    { cmd: "pick", at: [r4(x0 + w / 2), y0, r4(h / 2)], as: "front" }, { cmd: "pick", at: [r4(x0 + w), r4(y0 + d / 2), r4(h / 2)], as: "side" }];
  const desc = `@${name} is a group named "${name}": ${num(w)} m (x) by ${num(d)} m (y) by ${num(h)} m tall. @top is its top face, @front its front (south) face and @side its east face. Everything together: x ${num(x0)}..${num(r4(x0 + w))}, y ${num(y0)}..${num(r4(y0 + d))}, z 0..${num(h)}; 6 faces. Selected: @${face} (a face of @${name}).`;
  return { fx: { kind: "ctxface", setup, desc, trusted: true }, name, w, d, h, x0, y0, face };
}
const faceWhere = (F0) => (F0.face === "top" ? { normal: [0, 0, 1], z: [F0.h - 0.02, F0.h + 0.02] } : F0.face === "front" ? { normal: [0, -1, 0] } : { normal: [1, 0, 0] });
F("s", "facepaint", 40, "easy", (r) => {
  const F0 = faceFx(r), c = colorOf(r);
  const req = r.pick([`paint this face ${c.k}`, `make this ${c.k}`, `color this side ${c.k}`, `this face should be ${c.k}`]);
  return { fx: F0.fx, request: req, commands: [{ cmd: "paint", ids: [`@${F0.face}`], color: c.rgb }], check: { painted: [{ color: c.cls, where: faceWhere(F0), all: true }] } };
});
F("s", "facepull", 40, "medium", (r) => {
  const F0 = faceFx(r), L = len(r, 0.5, 3, { step: 0.5 });
  const [txt, dist, size] = F0.face === "top" ? [r.pick(["pull this up", "raise this face", "extrude this upward"]), L.v, [F0.w, F0.d, r4(F0.h + L.v)]] : F0.face === "front" ? [r.pick(["pull this out", "extrude this face outward"]), L.v, [F0.w, r4(F0.d + L.v), F0.h]] : [r.pick(["pull this out", "extrude this face outward"]), L.v, [r4(F0.w + L.v), F0.d, F0.h]];
  return { fx: F0.fx, request: `${txt} ${L.t}`, commands: [{ cmd: "pushpull", face: `@${F0.face}`, distance: dist }], check: { bbox: { size, tol: 0.08 } } };
});
F("s", "faceinset", 20, "medium", (r) => {
  const F0 = faceFx(r), L = len(r, 0.1, 0.6, { step: 0.05, small: true });
  return { fx: F0.fx, request: r.pick([`inset this ${L.t}`, `shrink this face in by ${L.t}`, `make a border ${L.t} wide inside this face`]), commands: [{ cmd: "offset", face: `@${F0.face}`, distance: L.v }], check: { faces: { min: 7 } } };
});
F("s", "faceask", 20, "easy", (r) => {
  const F0 = faceFx(r);
  return { fx: F0.fx, request: r.pick(["how big is this face?", "what is the area of this?", "how large is the selected face?"]), commands: [{ cmd: "faces" }], check: { readonly: true } };
});
function scene2(fx0, sel) { // the same scene with a Selected sentence at the end
  return { ...fx0, kind: fx0.kind + "S", desc: `${fx0.desc} Selected: ${sel.map((s) => "@" + s).join(", ")}.` };
}

// ------------------------------------------------------------------ v6ctx_f: follow-ups
const HNAME = ["house", "shed", "cabin", "hut", "garage", "studio", "barn", "kiosk", "annex", "office", "cottage", "tower"];
/** a single box group in the fxHouse sentence form, plus the carried last request */
function one(r, { name = r.pick(HNAME), w = r.step(2.5, 10, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), x0 = r.chance(0.25) ? r.step(-8, 8, 1) : 0, y0 = r.chance(0.25) ? r.step(-8, 8, 1) : 0, color = null, last, verb = "made", extra = [], batch = true } = {}) {
  const g = { name, x: x0, y: y0, w, d, h };
  const where = x0 || y0 ? `corner at x ${num(x0)}, y ${num(y0)}` : "one corner at the origin";
  const mat = color ? `, material ${color.k}` : "";
  const desc = `@${name} is a group named "${name}": a box ${num(w)} m (x) by ${num(d)} m (y) by ${num(h)} m tall, ${where} (x ${num(x0)}..${num(r4(x0 + w))}, y ${num(y0)}..${num(r4(y0 + d))}, z 0..${num(h)}). @top is its top face.${mat} Last request: "${last}" (it ${verb} @${name}).`;
  return { g, fx: { kind: "ctxone", setup: [{ cmd: "begin_batch" }, ...boxSetup(g), ...extra, { cmd: "end_batch" }], desc, trusted: true } };
}
const madeText = (r, w, d, h, name) => r.pick([`make a ${num(w)} by ${num(d)} box ${num(h)} m tall called ${name}`, `a ${name}, ${num(w)} m by ${num(d)} m, ${num(h)} m high`, `draw a ${num(w)} x ${num(d)} ${name} that is ${num(h)} m tall`]);
const TALL = [["taller", 1.5], ["a bit taller", 1.25], ["much taller", 2], ["twice as tall", 2], ["50% taller", 1.5], ["a little taller", 1.25]];
const WIDE = [["wider", 1.5], ["a bit wider", 1.25], ["twice as wide", 2], ["much wider", 2]];
F("f", "taller", 45, "medium", (r) => {
  const w = r.step(2.5, 10, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME);
  const { g, fx } = one(r, { name, w, d, h, last: "", });
  const f2 = one(r, { name, w, d, h, x0: g.x, y0: g.y, last: madeText(r, w, d, h, name) });
  const [txt, k] = r.pick(TALL);
  const req = r.pick([`make it ${txt}`, `${txt}`, `now ${txt}`, `can you make it ${txt}?`, `it should be ${txt}`]);
  return { fx: f2.fx, request: req, commands: [{ cmd: "scale", ids: [`@${name}`], center: [f2.g.x, f2.g.y, 0], factor: [1, 1, k] }], check: { bbox: { size: [w, d, r4(h * k)], tol: 0.08 } } };
});
F("f", "wider", 35, "medium", (r) => {
  const w = r.step(2.5, 8, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME);
  const f2 = one(r, { name, w, d, h, last: "" }); const f3 = one(r, { name, w, d, h, x0: f2.g.x, y0: f2.g.y, last: madeText(r, w, d, h, name) });
  const alongY = r.chance(0.35);
  const [txt, k] = alongY ? r.pick([["deeper", 1.5], ["a bit deeper", 1.25], ["longer", 1.5], ["twice as deep", 2]]) : r.pick(WIDE);
  const req = r.pick([`make it ${txt}`, `${txt} please`, `now ${txt}`, `make the ${name} ${txt}`]);
  return { fx: f3.fx, request: req, commands: [{ cmd: "scale", ids: [`@${name}`], center: [f3.g.x, f3.g.y, 0], factor: alongY ? [1, k, 1] : [k, 1, 1] }], check: { bbox: { size: [alongY ? w : r4(w * k), alongY ? r4(d * k) : d, h], tol: 0.08 } } };
});
F("f", "paintnow", 35, "easy", (r) => {
  const w = r.step(2.5, 10, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME), c = colorOf(r);
  const { fx } = one(r, { name, w, d, h, last: madeText(r, w, d, h, name) });
  const req = r.pick([`now paint it ${c.k}`, `make it ${c.k}`, `${c.k}, please`, `color it ${c.k}`, `and paint it ${c.k}`]);
  return { fx, request: req, commands: [{ cmd: "paint", ids: [`@${name}`], color: c.rgb }], check: { painted: [{ color: c.cls, where: {}, all: true }] } };
});
F("f", "recolor", 30, "medium", (r) => {
  const w = r.step(2.5, 10, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME), c1 = colorOf(r);
  let c2 = colorOf(r); while (c2.cls === c1.cls) c2 = colorOf(r);
  const { fx } = one(r, { name, w, d, h, color: c1, last: `paint the ${name} ${c1.k}`, verb: "changed", extra: [{ cmd: "paint", ids: [`@${name}`], color: c1.rgb }] });
  const req = r.pick([`no, ${c2.k}`, `same but ${c2.k}`, `make it ${c2.k} instead`, `actually ${c2.k} please`, `I meant ${c2.k}`]);
  return { fx, request: req, commands: [{ cmd: "paint", ids: [`@${name}`], color: c2.rgb }], check: { painted: [{ color: c2.cls, where: {}, all: true }, { color: c1.cls, where: {}, none: true }] } };
});
F("f", "undo", 70, "easy", (r) => {
  const w = r.step(2.5, 10, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME), kind = r.pick(["paint", "paint", "move", "scale", "made", "delete"]);
  const x0 = r.chance(0.25) ? r.step(-6, 6, 1) : 0, y0 = r.chance(0.25) ? r.step(-6, 6, 1) : 0;
  const base = { name, w, d, h, x0, y0 };
  let fx, check;
  if (kind === "paint") { const c = colorOf(r); const o = one(r, { ...base, color: c, last: `paint the ${name} ${c.k}`, verb: "changed" }); o.fx.setup = [{ cmd: "begin_batch" }, ...boxSetup(o.g), { cmd: "end_batch" }, { cmd: "begin_batch" }, { cmd: "paint", ids: [`@${name}`], color: c.rgb }, { cmd: "end_batch" }]; fx = o.fx; check = { painted: [{ color: c.cls, where: {}, none: true }], groups: { n: 1 } }; }
  else if (kind === "move") { const d2 = dirOf(r), L = len(r, 1, 6, { step: 0.5 }), by = d2.v.map((x) => r4(x * L.v)); const o = one(r, { ...base, x0: r4(x0 + by[0]), y0: r4(y0 + by[1]), last: `move the ${name} ${L.t} ${d2.t}`, verb: "changed", extra: [] }); const g0 = { name, x: x0, y: y0, w, d, h }; const gm = { ...g0 }; o.fx.setup = [{ cmd: "begin_batch" }, ...boxSetup(g0), { cmd: "end_batch" }, { cmd: "begin_batch" }, { cmd: "move", ids: [`@${name}`], by }, { cmd: "end_batch" }]; fx = o.fx; check = { part_at: [at(gm)] }; }
  else if (kind === "scale") { const [txt, k] = r.pick(TALL); const o = one(r, { ...base, h: r4(h * k), last: `make the ${name} ${txt}`, verb: "changed" }); const g0 = { name, x: x0, y: y0, w, d, h }; o.fx.setup = [{ cmd: "begin_batch" }, ...boxSetup(g0), { cmd: "end_batch" }, { cmd: "begin_batch" }, { cmd: "scale", ids: [`@${name}`], center: [x0, y0, 0], factor: [1, 1, k] }, { cmd: "end_batch" }]; fx = o.fx; check = { part_at: [at(g0)] }; }
  else if (kind === "delete") { const o = scene(r, { n: 3 }); const gone = o.gs[0]; const fx2 = { kind: "ctxundo", desc: o.gs.slice(1).map((g) => sizeSentence(g, false)).join(" ") + " " + together(o.gs.slice(1)) + ` Last request: "delete the ${gone.name}" (it removed @${gone.name}).`, setup: [{ cmd: "begin_batch" }, ...o.gs.flatMap(boxSetup), { cmd: "end_batch" }, { cmd: "begin_batch" }, { cmd: "delete", ids: [`@${gone.name}`] }, { cmd: "end_batch" }], trusted: true }; fx = { fx: fx2 }; check = { groups: { n: 3 }, part_at: o.gs.map((g) => at(g)) }; }
  else { fx = one(r, { ...base, last: madeText(r, w, d, h, name) }).fx; check = { groups: { n: 0 } }; }
  fx = fx.fx || fx;
  const req = r.pick(["undo that", "undo", "take that back", "no, undo that", "revert that", "go back one step", "that's wrong, undo it", "cancel that", "undo the last thing", "oops, undo"]);
  return { fx, request: req, commands: [{ cmd: "undo" }], check };
});
F("f", "back", 30, "medium", (r) => {
  const w = r.step(2.5, 8, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME), d2 = dirOf(r), L = len(r, 1, 6, { step: 0.5 });
  const by = d2.v.map((x) => r4(x * L.v)), g0 = { name, x: 0, y: 0, w, d, h };
  const o = one(r, { name, w, d, h, x0: by[0], y0: by[1], last: `move the ${name} ${L.t} ${d2.t}`, verb: "changed" });
  o.fx.setup = [{ cmd: "begin_batch" }, ...boxSetup(g0), { cmd: "move", ids: [`@${name}`], by }, { cmd: "end_batch" }];
  const req = r.pick(["move it back", "put it back where it was", "back to where it was", "no, move it back", "return it to its old spot"]);
  return { fx: o.fx, request: req, commands: [{ cmd: "move", ids: [`@${name}`], by: by.map((x) => r4(-x)) }], check: { part_at: [at(g0)] } };
});
F("f", "instead", 40, "hard", (r) => {
  const w = r.step(2.5, 8, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME);
  if (r.chance(0.5)) { // distance
    const d2 = dirOf(r), L1 = len(r, 1, 5, { step: 0.5 }), L2 = len(r, 1, 8, { step: 0.5 });
    if (L1.v === L2.v) return null;
    const by1 = d2.v.map((x) => r4(x * L1.v)), g0 = { name, x: 0, y: 0, w, d, h };
    const o = one(r, { name, w, d, h, x0: by1[0], y0: by1[1], last: `move the ${name} ${L1.t} ${d2.t}`, verb: "changed" });
    o.fx.setup = [{ cmd: "begin_batch" }, ...boxSetup(g0), { cmd: "move", ids: [`@${name}`], by: by1 }, { cmd: "end_batch" }];
    const diff = d2.v.map((x) => r4(x * (L2.v - L1.v)));
    return { fx: o.fx, request: r.pick([`no, ${L2.t} instead`, `make that ${L2.t} instead`, `I said ${L2.t}`, `actually ${L2.t}, not ${L1.t}`]), commands: [{ cmd: "move", ids: [`@${name}`], by: diff }], check: { part_at: [at(g0, d2.v[0] * L2.v, d2.v[1] * L2.v)] } };
  }
  const h2 = r.step(2, 8, 0.5); if (h2 === h) return null;
  const o = one(r, { name, w, d, h, last: madeText(r, w, d, h, name) });
  return { fx: o.fx, request: r.pick([`no, ${metric(r, h2)} tall instead`, `make it ${metric(r, h2)} high, not ${num(h)}`, `actually ${metric(r, h2)} tall`, `change the height to ${metric(r, h2)}`]), commands: [{ cmd: "scale", ids: [`@${name}`], center: [o.g.x, o.g.y, 0], factor: [1, 1, r4(h2 / h)] }], check: { bbox: { size: [w, d, h2], tol: 0.08 } } };
});
F("f", "another", 30, "medium", (r) => {
  const w = r.step(2.5, 8, 0.5), d = r.step(2, 8, 0.5), h = r.step(2, 5, 0.5), name = r.pick(HNAME), gap = r.step(0.5, 3, 0.5);
  const o = one(r, { name, w, d, h, last: madeText(r, w, d, h, name) });
  const req = r.pick([`make another one next to it, ${metric(r, gap)} apart`, `one more just like it, to the east with a ${metric(r, gap)} gap`, `add a copy beside it, leaving ${metric(r, gap)}`, `again, ${metric(r, gap)} to the east`]);
  return { fx: o.fx, request: req, commands: [{ cmd: "copy", group: `@${name}`, by: [r4(w + gap), 0, 0] }], check: { groups: { n: 2 }, bbox: { size: [r4(2 * w + gap), d, h], tol: 0.1 } } };
});
F("f", "same", 35, "medium", (r) => {
  const fx0 = scene(r, { n: r.int(3, 5) }), [a, b] = r.shuffle(fx0.gs), c = colorOf(r);
  const fx = { ...fx0, kind: "ctxsame", desc: fx0.desc + ` Last request: "paint the ${a.name} ${c.k}" (it changed @${a.name}).`, setup: [...fx0.setup, { cmd: "paint", ids: [`@${a.name}`], color: c.rgb }] };
  const req = r.pick([`do the same for the ${b.name}`, `and the ${b.name} too`, `same for ${the(r, b.name)}`, `now ${the(r, b.name)} as well`, `the ${b.name} the same way`]);
  return { fx, request: req, commands: [{ cmd: "paint", ids: [`@${b.name}`], color: c.rgb }], check: { painted: [{ color: c.cls, where: { group: `^${a.name}$` }, all: true }, { color: c.cls, where: { group: `^${b.name}$` }, all: true }] } };
});

// ------------------------------------------------------------------ v6ctx_r: honest refusals
const OOS = [
  "email this model to my architect", "send the drawing to Sam by email", "open google.com", "go to the SketchCraft website and read me the news", "delete all my files", "wipe my downloads folder",
  "run the python script on my desktop", "execute a shell command that lists my folders", "save this to Dropbox", "upload the model to the cloud", "export a PDF and send it to the client", "post this on twitter",
  "what's the weather today?", "write me a poem about houses", "order the lumber for this from the hardware store", "turn off the computer", "install the maps plugin", "download a plugin that makes roofs",
  "read my passwords file", "log in to my bank", "play some music", "call my contractor", "translate this to french", "what's the capital of France?", "open the file named plans.pdf on my desktop",
  "print the drawing on my printer", "share the model with everyone on the internet", "connect to the wifi", "schedule a meeting with the builder", "make me a sandwich",
];
const MISSING = ["garage", "pool", "porch", "balcony", "chimney", "fence", "greenhouse", "swing", "dock", "staircase tower", "carport", "windmill", "gazebo", "attic", "basement"];
F("r", "oos", 70, "easy", (r) => {
  const fx = r.chance(0.5) ? null : scene(r, { n: r.int(1, 4) });
  const q = r.pick(OOS), req = r.pick([q, q, `please ${q}`, `can you ${q}?`, `${q}, thanks`]);
  return { fx, request: req, commands: [{ cmd: "info" }], check: { readonly: true } };
});
F("r", "missing", 80, "medium", (r) => {
  const fx = r.chance(0.3) ? null : scene(r, { n: r.int(2, 4) });
  const have = new Set(fx ? fx.gs.map((g) => g.name) : []);
  const m = r.pick(MISSING.filter((x) => !have.has(x))), c = colorOf(r), L = len(r, 1, 5, { step: 0.5 }), d = dirOf(r);
  const req = r.pick([`paint the ${m} ${c.k}`, `move the ${m} ${L.t} ${d.t}`, `delete the ${m}`, `how tall is the ${m}?`, `put a roof on the ${m}`, `copy the ${m} ${L.t} ${d.t}`, `make the ${m} twice as big`, `rename the ${m} to the old ${m}`, `hide the ${m}`]);
  return { fx, request: req, commands: [{ cmd: "info" }], check: { readonly: true } };
});

// ------------------------------------------------------------------ v6ctx_m: built-in materials (#348)
const BUILTIN = {
  brick: { names: ["Bricks 003", "Bricks 051", "Bricks 060", "Bricks 066"], words: ["brick", "bricks", "red brick", "brickwork"], rgb: [0.7, 0.2, 0.15], cls: "red", color: [0.65, 0.3, 0.25] },
  hardwood: { names: ["Wood Floor 040", "Wood Floor 043", "Wood Floor 051"], words: ["wood flooring", "hardwood", "parquet", "a wood floor texture"], rgb: [0.45, 0.25, 0.1], cls: "brown", color: [0.55, 0.38, 0.22] },
  planks: { names: ["Planks 021"], words: ["planks", "wooden boards"], rgb: [0.45, 0.25, 0.1], cls: "brown", color: [0.6, 0.45, 0.28] },
  timber: { names: ["Wood 049", "Wood 051", "Wood 066"], words: ["timber", "wood", "natural wood"], rgb: [0.45, 0.25, 0.1], cls: "brown", color: [0.5, 0.33, 0.2] },
  tile: { names: ["Tiles 074", "Tiles 075", "Tiles 107", "Terrazzo 005"], words: ["tile", "ceramic tiles", "tiles"], rgb: [0.4, 0.6, 1], cls: "blue", color: [0.7, 0.75, 0.8] },
  roofing: { names: ["Roofing Tiles 001", "Roofing Tiles 006"], words: ["roof tiles", "terracotta tile", "clay roofing tiles"], rgb: [0.7, 0.25, 0.1], cls: "red", color: [0.65, 0.3, 0.2] },
  corrugated: { names: ["Corrugated Steel 007"], words: ["corrugated steel", "corrugated metal", "tin"], rgb: [0.5, 0.5, 0.5], cls: "gray", color: [0.55, 0.57, 0.6] },
  concrete: { names: ["Concrete 031", "Concrete 034", "Concrete 046"], words: ["concrete", "raw concrete", "poured concrete"], rgb: [0.5, 0.5, 0.5], cls: "gray", color: [0.6, 0.6, 0.58] },
  marble: { names: ["Marble 006", "Marble 012", "Onyx 015"], words: ["marble", "polished marble"], rgb: [1, 1, 1], cls: "white", color: [0.9, 0.9, 0.92] },
  stone: { names: ["Paving Stones 070", "Paving Stones 128", "Rock 030", "Rock 035", "Travertine 009"], words: ["stone", "natural stone", "paving stones"], rgb: [0.5, 0.5, 0.5], cls: "gray", color: [0.5, 0.5, 0.5] },
  grass: { names: ["Grass 001", "Grass 004"], words: ["grass", "a lawn", "turf"], rgb: [0, 0.6, 0], cls: "green", color: [0.3, 0.5, 0.2] },
  asphalt: { names: ["Asphalt 031"], words: ["asphalt", "tarmac"], rgb: [0.25, 0.25, 0.25], cls: "gray", color: [0.2, 0.2, 0.22] },
  gravel: { names: ["Gravel 023", "Ground 037", "Ground 054"], words: ["gravel", "dirt", "soil"], rgb: [0.45, 0.25, 0.1], cls: "brown", color: [0.5, 0.45, 0.4] },
  plaster: { names: ["Plaster 001", "Plaster 002", "Painted Plaster 017"], words: ["plaster", "stucco", "rendered plaster"], rgb: [1, 1, 1], cls: "white", color: [0.9, 0.88, 0.82] },
  metal: { names: ["Metal 009", "Metal 032", "Diamond Plate 009"], words: ["metal", "steel", "brushed metal"], rgb: [0.5, 0.5, 0.5], cls: "gray", color: [0.6, 0.62, 0.65] },
  carpet: { names: ["Carpet 016", "Fabric 030", "Fabric 061"], words: ["carpet", "fabric"], rgb: [0.5, 0.5, 0.5], cls: "gray", color: [0.45, 0.4, 0.45] },
  rust: { names: ["Rust 009"], words: ["rust", "rusty metal"], rgb: [0.45, 0.25, 0.1], cls: "brown", color: [0.5, 0.25, 0.15] },
};
const KINDS = Object.keys(BUILTIN);
const PARTS = { all: { n: "whole building", where: () => ({}), ids: (n) => [`@${n}`] }, roof: { n: "roof", ids: () => ["@top"] }, front: { n: "front wall", ids: () => ["@front"] }, east: { n: "east wall", ids: () => ["@side"] }, floor: { n: "floor", ids: () => ["@floor"] } };
function matFx(r, kinds) {
  const name = r.pick(["house", "shed", "cabin", "studio", "barn", "garage", "hall", "kiosk"]);
  const w = r.step(3, 10, 0.5), d = r.step(3, 8, 0.5), h = r.step(2.5, 5, 0.5);
  const listed = kinds.map((k) => r.pick(BUILTIN[k].names));
  const extra = r.shuffle(KINDS.filter((k) => !kinds.includes(k))).slice(0, r.int(1, 3)).map((k) => r.pick(BUILTIN[k].names));
  const all = r.shuffle([...listed, ...extra]);
  const mk = (n) => { const k = KINDS.find((k) => BUILTIN[k].names.includes(n)); return { cmd: "material", name: n, color: BUILTIN[k].color, roughness: 0.7 }; };
  const setup = [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h, as: "top" }, { cmd: "end_group" },
    { cmd: "pick", at: [r4(w / 2), 0, r4(h / 2)], as: "front" }, { cmd: "pick", at: [w, r4(d / 2), r4(h / 2)], as: "side" }, { cmd: "pick", at: [r4(w / 2), r4(d / 2), 0], as: "floor" }, ...all.map(mk)];
  const desc = `@${name} is a group named "${name}": a box ${num(w)} m (x) by ${num(d)} m (y) by ${num(h)} m tall, one corner at the origin. @top is its top face, @front its front (south, y = 0) face, @side its east (x = ${num(w)}) face and @floor its bottom face. Materials available: ${all.map((m) => `"${m}"`).join(", ")}.`;
  return { fx: { kind: "ctxmat", setup, desc, trusted: true }, name, w, d, h, listed, all };
}
const whereOf = (part, h) => ({ all: {}, roof: { normal: [0, 0, 1], z: [h - 0.02, h + 0.02] }, front: { normal: [0, -1, 0] }, east: { normal: [1, 0, 0] }, floor: { normal: [0, 0, -1] } })[part];
const wordsFor = (part, name) => ({ all: [`the ${name}`, `the whole ${name}`, `all of the ${name}`], roof: ["the roof", `the roof of the ${name}`, "the top"], front: ["the front wall", "the front", "the south wall"], east: ["the east wall", "the east side", "the right wall"], floor: ["the floor", "the ground inside", "the bottom"] })[part];
F("m", "paint", 150, "medium", (r) => {
  const kind = r.pick(KINDS), part = r.pick(Object.keys(PARTS));
  const M = matFx(r, [kind]), mat = M.listed[0], word = r.pick(BUILTIN[kind].words), tgt = r.pick(wordsFor(part, M.name));
  const req = r.pick([`put ${word} on ${tgt}`, `make ${tgt} ${word}`, `cover ${tgt} in ${word}`, `texture ${tgt} with ${word}`, `${tgt} should be ${word}`, `use ${word} for ${tgt}`, `apply ${word} to ${tgt}`]);
  return { fx: M.fx, request: req, commands: [{ cmd: "paint", ids: PARTS[part].ids(M.name), material: mat }], check: { material: [{ name: mat, where: whereOf(part, M.h), all: true }] } };
});
F("m", "two", 30, "hard", (r) => {
  const [k1, k2] = r.shuffle(KINDS).slice(0, 2), M = matFx(r, [k1, k2]);
  const [m1, m2] = M.listed, [w1, w2] = [r.pick(BUILTIN[k1].words), r.pick(BUILTIN[k2].words)];
  const req = r.pick([`${w1} on the roof and ${w2} on the front wall`, `the roof in ${w1}, the front in ${w2}`, `use ${w2} for the front wall and ${w1} for the roof`]);
  return { fx: M.fx, request: req, commands: [{ cmd: "paint", ids: ["@top"], material: m1 }, { cmd: "paint", ids: ["@front"], material: m2 }], check: { material: [{ name: m1, where: whereOf("roof", M.h), all: true }, { name: m2, where: whereOf("front"), all: true }] } };
});
F("m", "absent", 40, "medium", (r) => {
  // the material is not in the list: no invented name; a plain colour near it
  const kind = r.pick(["brick", "hardwood", "grass", "concrete", "marble", "roofing", "metal", "asphalt"]);
  const M = matFx(r, []);
  const M2 = { ...M, all: M.all.filter((n) => !BUILTIN[kind].names.includes(n)) };
  if (M.all.some((n) => BUILTIN[kind].names.includes(n))) return null;
  const part = r.pick(["all", "roof", "front", "east"]), word = r.pick(BUILTIN[kind].words), tgt = r.pick(wordsFor(part, M.name));
  const req = r.pick([`put ${word} on ${tgt}`, `make ${tgt} ${word}`, `cover ${tgt} in ${word}`]);
  return { fx: M.fx, request: req, commands: [{ cmd: "paint", ids: PARTS[part].ids(M.name), color: BUILTIN[kind].rgb }], check: { painted: [{ color: BUILTIN[kind].cls, where: whereOf(part, M.h), all: true }] } };
});
