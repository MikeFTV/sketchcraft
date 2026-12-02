// v6 "arch" templates: openings (door/window in a wall), parts that remember their settings (rebuild, part_info), railings
// and trim, floor levels, section planes, door swings, axes, IFC classes, component attributes, solid checks and repair,
// 3D-print checks, purge, and the Sandbox terrain tools. Same contract as templates_v5.mjs: each fn(r) returns
// {fx, request, commands, check}; the check is computed from the INTENT's numbers and run against the engine's result.
import { fmt, r4, len, metric } from "./templates.mjs";

export const V6_ARCH = [];
const F = (fam, name, weight, tier, fn) => V6_ARCH.push({ name: `v6arch_${fam}_${name}`, family: `v6arch_${fam}`, tier, cat: "v6", weight, fn });
const FT = 0.3048;
const PI = Math.PI;
const doc = (...expect) => ({ doc: true, expect });
const rd = (v, n = 3) => +(+v).toFixed(n);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const NOUNS = ["house", "shed", "cabin", "annex", "office", "studio", "garage", "cottage", "bungalow", "pavilion"];

// ---------------------------------------------------------------- fixtures
const SIDEINFO = {
  south: { n: [0, 1, 0], along: 0, start: "west", end: "east" },
  north: { n: [0, -1, 0], along: 0, start: "west", end: "east" },
  west: { n: [1, 0, 0], along: 1, start: "south", end: "north" },
  east: { n: [-1, 0, 0], along: 1, start: "south", end: "north" },
};
/** a closed room of walls (`wall`, a group named "Wall"); @south/@north/@west/@east are the outside faces of its walls */
export function fxWalls(r, { win = null, door = null, name = "wall" } = {}) {
  const W = r.step(5, 12, 0.5), D = r.step(4, 9, 0.5), H = r.pick([2.4, 2.5, 2.7, 2.7, 3, 3.2]), t = r.pick([0.2, 0.2, 0.25, 0.3]);
  const h2 = t / 2;
  const surf = { south: -h2, north: r4(D + h2), west: -h2, east: r4(W + h2) };
  const picks = { south: [r4(W / 2), -h2, r4(H / 2)], north: [r4(W / 2), r4(D + h2), r4(H / 2)], west: [-h2, r4(D / 2), r4(H / 2)], east: [r4(W + h2), r4(D / 2), r4(H / 2)] };
  const setup = [{ cmd: "wall", points: [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]], thickness: t, height: H, closed: true, as: name }];
  for (const [s, p] of Object.entries(picks)) setup.push({ cmd: "pick", at: p, as: s });
  let desc = `@${name} is a group named "Wall": a closed room of walls ${fmt(t)} m thick and ${fmt(H)} m high, its centerline running from the origin to x ${fmt(W)}, y ${fmt(D)}. @south, @north, @west and @east are the outside faces of its four walls.`;
  const fx = { kind: "walls", name, W, D, H, t, surf, picks, setup, desc };
  const L = (s) => (SIDEINFO[s].along === 0 ? W : D);
  const place = (o, nm, kind) => {
    const s = o.side, c = o.c, z = kind === "window" ? o.sill + o.h / 2 : o.h / 2;
    const at = SIDEINFO[s].along === 0 ? [c, surf[s], r4(z)] : [surf[s], c, r4(z)];
    const cmd = { cmd: "opening", kind, host: `@${s}`, at, width: o.w, height: o.h, as: nm };
    if (kind === "window") cmd.sill = o.sill;
    setup.push(cmd);
    desc += kind === "window"
      ? ` @${nm} is a window in the ${s} wall: ${fmt(o.w)} m wide, ${fmt(o.h)} m high, sill ${fmt(o.sill)} m, centered ${fmt(c)} m along the wall from the origin side.`
      : ` @${nm} is a door in the ${s} wall: ${fmt(o.w)} m wide, ${fmt(o.h)} m high, centered ${fmt(c)} m along the wall from the origin side.`;
  };
  if (win) { fx.win = win(L, fx); place(fx.win, "win", "window"); }
  if (door) { fx.door = door(L, fx); place(fx.door, "dr", "door"); }
  fx.desc = desc;
  return fx;
}
const sideLen = (fx, s) => (SIDEINFO[s].along === 0 ? fx.W : fx.D);
const winSpec = (r, fx0Side = null) => (L, fx) => {
  const side = fx0Side || r.pick(["south", "north", "west", "east"]);
  const len0 = SIDEINFO[side].along === 0 ? fx.W : fx.D;
  const w = r.pick([0.8, 1, 1.2, 1.5]), h = r.pick([0.9, 1.1, 1.2]), sill = r.pick([0.6, 0.9, 1]);
  const c = r.step(w / 2 + 0.7, len0 - w / 2 - 0.7, 0.1);
  return { side, w, h, sill, c };
};
const doorSpec = (r, avoid) => (L, fx) => {
  const side = r.pick(["south", "north", "west", "east"].filter((s) => s !== avoid && s !== fx.win?.side));
  const len0 = SIDEINFO[side].along === 0 ? fx.W : fx.D;
  const w = r.pick([0.8, 0.9, 1]), h = r.pick([2, 2.1, 2.2]);
  const c = r.step(w / 2 + 0.7, len0 - w / 2 - 0.7, 0.1);
  return { side, w, h, sill: 0, c };
};
/** a straight wall (one wall, two outside faces @front south and @back north) */
function fxBox(r, { name = r.pick(NOUNS), open = false, w = r.step(2.5, 8, 0.5), d = r.step(2, 6, 0.5), h = r.step(1.5, 4, 0.5), x0 = 0, y0 = 0, pick = true } = {}) {
  const setup = [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x0, y0, 0], to: [r4(x0 + w), r4(y0 + d), 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h, as: "top" }, { cmd: "end_group" }];
  if (open) setup.push({ cmd: "delete", ids: ["@top"] });
  const where = x0 || y0 ? `its corner at x ${fmt(x0)}, y ${fmt(y0)}` : "one corner at the origin";
  const desc = `@${name} is a group named "${name}": a box ${fmt(w)} m (x) by ${fmt(d)} m (y) by ${fmt(h)} m tall, ${where}.${open ? " Its top face was deleted, so it is open at the top." : " @top is its top face."}`;
  return { kind: open ? "openbox" : "solidbox", name, w, d, h, x0, y0, open, setup, desc };
}
function boxGroup(name, x, y, w, d, h) {
  return [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x, y, 0], to: [r4(x + w), r4(y + d), 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h }, { cmd: "end_group" }];
}

// ---------------------------------------------------------------- openings
const SIDEWORD = (r, s) => r.pick([`${s} wall`, `${s} wall`, `${s}-facing wall`, `wall on the ${s} side`]);
function locate(r, side, len0, w) {
  // where along the wall: centered, or a distance from one end (to the edge of the opening, or to its middle)
  const info = SIDEINFO[side];
  const kind = r.pick(["center", "fromStart", "fromEnd", "midStart"]);
  const lo = 0.5, hi = len0 - w - 0.5;
  if (kind === "center") return { c: r4(len0 / 2), t: r.pick(["centered", "in the middle", "centered on it", "right in the middle of it"]) };
  if (kind === "fromStart") { const d = r.step(lo, Math.max(lo, hi), 0.5); return { c: r4(d + w / 2), t: `${metric(r, d)} from its ${info.start} end` }; }
  if (kind === "fromEnd") { const d = r.step(lo, Math.max(lo, hi), 0.5); return { c: r4(len0 - d - w / 2), t: `${metric(r, d)} from its ${info.end} end` }; }
  const m = r.step(w / 2 + 0.5, len0 - w / 2 - 0.5, 0.5);
  return { c: r4(m), t: `its middle ${metric(r, m)} along from the ${info.start} end` };
}
const openAt = (fx, side, c, z) => (SIDEINFO[side].along === 0 ? [r4(c), fx.surf[side], r4(z)] : [fx.surf[side], r4(c), r4(z)]);
// the middle of a placed door or window: along the wall at `c`, on the wall's surface, and at its height. (`parts` gives an oriented
// box whose axes depend on which side is longer, so the probe works the centre out: lib/probe.mjs op part_center)
const openProbe = (name, side, c, w, fx, z) => ({ cmd: { cmd: "parts" }, expect: [{ path: "parts", op: "part_center", value: { name, center: SIDEINFO[side].along === 0 ? [r4(c), fx.surf[side], z] : [fx.surf[side], r4(c), z], tol: 0.12 } }] });

F("open", "window", 90, "medium", (r) => {
  const fx = fxWalls(r), side = r.pick(["south", "north", "west", "east"]);
  const L = sideLen(fx, side);
  const w = r.pick([0.6, 0.8, 1, 1.2, 1.4, 1.5, 1.8]), h = r.pick([0.6, 0.8, 0.9, 1, 1.1, 1.2, 1.4]), sill = r.pick([0.4, 0.6, 0.9, 1, 1.1]);
  if (sill + h > fx.H - 0.3) return null;
  const loc = locate(r, side, L, w);
  const sws = r.chance(0.7);
  const wt = len(r, w, w, { step: 0.1, imperial: false }), ht = metric(r, h), st = metric(r, sill), sd = SIDEWORD(r, side);
  const request = r.pick([
    `put a ${metric(r, w)} wide, ${ht} high window in the ${sd}, ${loc.t}${sws ? `, sill ${st} up` : ""}`,
    `add a window to the ${sd}: ${metric(r, w)} by ${ht}, ${loc.t}${sws ? `, ${st} above the floor` : ""}`,
    `cut a ${metric(r, w)} x ${ht} window into the ${sd}, ${loc.t}${sws ? ` with a sill height of ${st}` : ""}`,
    `I want a window on the ${sd}, ${metric(r, w)} wide and ${ht} tall, ${loc.t}${sws ? `, its bottom edge ${st} off the ground` : ""}`,
  ]);
  const s = sws ? sill : 0.9;
  const cmd = { cmd: "opening", kind: "window", host: `@${side}`, at: openAt(fx, side, loc.c, s + h / 2), width: w, height: h };
  if (sws) cmd.sill = sill;
  return { fx, request, commands: [cmd], check: { parts: [{ name: "window", size: [w, h, 0.08], tol: 0.04 }], probes: [openProbe("Window", side, loc.c, w, fx, r4(s + h / 2))] } };
});
F("open", "door", 80, "medium", (r) => {
  const fx = fxWalls(r), side = r.pick(["south", "north", "west", "east"]);
  const L = sideLen(fx, side);
  const w = r.pick([0.8, 0.9, 1, 1.1, 1.2, 1.5]), h = r.pick([2, 2.1, 2.2, 2.4]);
  if (h > fx.H - 0.2) return null;
  const loc = locate(r, side, L, w), sd = SIDEWORD(r, side);
  const request = r.pick([
    `put a door in the ${sd}, ${metric(r, w)} wide and ${metric(r, h)} high, ${loc.t}`,
    `cut a doorway ${metric(r, w)} x ${metric(r, h)} into the ${sd}, ${loc.t}`,
    `add a ${metric(r, w)} wide door to the ${sd} ${loc.t}, ${metric(r, h)} tall`,
    `I need a door on the ${sd}: ${metric(r, h)} high, ${metric(r, w)} wide, ${loc.t}`,
  ]);
  const cmd = { cmd: "opening", kind: "door", host: `@${side}`, at: openAt(fx, side, loc.c, h / 2), width: w, height: h };
  return { fx, request, commands: [cmd], check: { parts: [{ name: "door", size: [w, h, 0.11], tol: 0.05 }], probes: [openProbe("Door", side, loc.c, w, fx, r4(h / 2))] } };
});
F("open", "both", 40, "hard", (r) => {
  const fx = fxWalls(r), sideW = r.pick(["south", "north", "west", "east"]);
  const sideD = r.pick(["south", "north", "west", "east"].filter((s) => s !== sideW));
  const w = r.pick([1, 1.2, 1.5]), h = r.pick([0.9, 1.1, 1.2]), sill = r.pick([0.6, 0.9, 1]), dw = r.pick([0.8, 0.9, 1]), dh = r.pick([2, 2.1, 2.2]);
  if (sill + h > fx.H - 0.3 || dh > fx.H - 0.2) return null;
  const lw = locate(r, sideW, sideLen(fx, sideW), w), ld = locate(r, sideD, sideLen(fx, sideD), dw);
  const request = r.pick([
    `a window (${metric(r, w)} wide, ${metric(r, h)} high, sill ${metric(r, sill)}) in the ${sideW} wall ${lw.t}, and a door (${metric(r, dw)} by ${metric(r, dh)}) in the ${sideD} wall ${ld.t}`,
    `in the ${sideD} wall make a ${metric(r, dw)} wide, ${metric(r, dh)} high door ${ld.t}; in the ${sideW} wall a ${metric(r, w)} by ${metric(r, h)} window with its sill at ${metric(r, sill)}, ${lw.t}`,
  ]);
  const cmds = [
    { cmd: "opening", kind: "window", host: `@${sideW}`, at: openAt(fx, sideW, lw.c, sill + h / 2), width: w, height: h, sill },
    { cmd: "opening", kind: "door", host: `@${sideD}`, at: openAt(fx, sideD, ld.c, dh / 2), width: dw, height: dh },
  ];
  return { fx, request, commands: r.chance(0.5) ? cmds : [cmds[1], cmds[0]], check: { parts: [{ name: "window", size: [w, h, 0.08], tol: 0.04 }, { name: "door", size: [dw, dh, 0.11], tol: 0.05 }], probes: [openProbe("Window", sideW, lw.c, w, fx, r4(sill + h / 2)), openProbe("Door", sideD, ld.c, dw, fx, r4(dh / 2))] } };
});
F("room", "openings", 70, "hard", (r) => {
  // from nothing: a room, then picks of its outside faces, then a door and a window
  const W = r.step(4, 9, 0.5), D = r.step(3, 7, 0.5), H = r.pick([2.4, 2.5, 2.7, 3]), t = r.pick([0.2, 0.2, 0.25]), h2 = t / 2;
  const sideD = r.pick(["south", "north", "west", "east"]), sideW = r.pick(["south", "north", "west", "east"].filter((s) => s !== sideD));
  const fake = { W, D, H, t, surf: { south: -h2, north: r4(D + h2), west: -h2, east: r4(W + h2) } };
  const pk = { south: [r4(W / 2), -h2, r4(H / 2)], north: [r4(W / 2), r4(D + h2), r4(H / 2)], west: [-h2, r4(D / 2), r4(H / 2)], east: [r4(W + h2), r4(D / 2), r4(H / 2)] };
  const dw = r.pick([0.8, 0.9, 1]), dh = r.pick([2, 2.1]), w = r.pick([1, 1.2, 1.5]), h = r.pick([0.9, 1.1, 1.2]), sill = r.pick([0.6, 0.9, 1]);
  const cd = r4(sideLen(fake, sideD) / 2), cw = r4(sideLen(fake, sideW) / 2);
  const wt = r.pick(["", ` ${fmt(t * 100)} cm thick`]);
  const request = r.pick([
    `make a ${metric(r, W)} by ${metric(r, D)} room with ${metric(r, H)} high walls${wt}, a door in the middle of the ${sideD} wall and a window in the middle of the ${sideW} wall`,
    `build a room ${metric(r, W)} x ${metric(r, D)}, walls ${metric(r, H)} high, with a ${metric(r, dw)} wide door centered on its ${sideD} wall and a ${metric(r, w)} wide window centered on its ${sideW} wall`,
  ]);
  const cmds = [
    { cmd: "wall", points: [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]], thickness: t, height: H, closed: true },
    { cmd: "pick", at: pk[sideD], as: sideD }, { cmd: "pick", at: pk[sideW], as: sideW },
    { cmd: "opening", kind: "door", host: `@${sideD}`, at: openAt(fake, sideD, cd, dh / 2), width: dw, height: dh },
    { cmd: "opening", kind: "window", host: `@${sideW}`, at: openAt(fake, sideW, cw, sill + h / 2), width: w, height: h, sill },
  ];
  if (t === 0.2 && !wt) cmds[0] = { cmd: "wall", points: cmds[0].points, height: H, closed: true, ...(r.chance(0.5) ? { thickness: 0.2 } : {}) };
  return { fx: null, request, commands: cmds, check: { parts: [{ name: "window", size: [w, h, 0.08], tol: 0.04 }, { name: "door", size: [dw, dh, 0.11], tol: 0.05 }], bbox: { size: [W + t, D + t, H], tol: 0.35 }, probes: [openProbe("Window", sideW, cw, w, fake, r4(sill + h / 2)), openProbe("Door", sideD, cd, dw, fake, r4(dh / 2))] } };
});
F("open", "edit", 80, "medium", (r) => {
  const fx = fxWalls(r, { win: winSpec(r, "south"), door: doorSpec(r, "south") });
  const w0 = fx.win, d0 = fx.door;
  const which = r.pick(["win", "win", "win", "door"]);
  if (which === "win") {
    const mode = r.pick(["width", "height", "sill", "wh", "sill_rel"]);
    const o = { width: w0.w, height: w0.h, sill: w0.sill }, say = [];
    if (mode === "width" || mode === "wh") { o.width = r.pick([0.6, 0.8, 1, 1.4, 1.6, 2].filter((x) => x !== w0.w && x + 1.2 < fx.W)); say.push(r.pick([`${metric(r, o.width)} wide`, `a width of ${metric(r, o.width)}`])); }
    if (mode === "height" || mode === "wh") { o.height = r.pick([0.6, 0.8, 1, 1.2, 1.4].filter((x) => x !== w0.h && w0.sill + x < fx.H - 0.2)); say.push(r.pick([`${metric(r, o.height)} high`, `${metric(r, o.height)} tall`])); }
    let rel = null;
    if (mode === "sill") { o.sill = r.pick([0.3, 0.5, 0.6, 0.9, 1.1].filter((x) => x !== w0.sill && x + w0.h < fx.H - 0.2)); }
    if (mode === "sill_rel") { const dl = r.pick([0.1, 0.2, 0.3]); if (w0.sill + dl + w0.h > fx.H - 0.2) return null; o.sill = rd(w0.sill + dl); rel = dl; }
    const cmd = { cmd: "opening_edit", instance: "@win" };
    if (o.width !== w0.w) cmd.width = o.width;
    if (o.height !== w0.h) cmd.height = o.height;
    if (o.sill !== w0.sill) cmd.sill = o.sill;
    if (Object.keys(cmd).length < 3) return null;
    const request = mode === "sill" ? r.pick([`set the window's sill to ${metric(r, o.sill)}`, `lower the window so its sill is ${metric(r, o.sill)} off the floor`, `move the window sill to ${metric(r, o.sill)}`])
      : mode === "sill_rel" ? r.pick([`raise the window ${metric(r, rel)}`, `lift the window's sill by ${metric(r, rel)}`])
        : r.pick([`make the window ${say.join(" and ")}`, `resize the window to ${say.join(", ")}`, `change the window: ${say.join(", ")}`]);
    return { fx, request, commands: [cmd], check: { parts: [{ name: "window", size: [o.width, o.height, 0.08], tol: 0.04 }], probes: [{ cmd: { cmd: "opening_info", instance: "@win" }, expect: [{ path: "width", op: "approx", value: o.width, tol: 0.03 }, { path: "height", op: "approx", value: o.height, tol: 0.03 }, { path: "sill", op: "approx", value: o.sill, tol: 0.03 }] }] } };
  }
  const nw = r.pick([0.8, 0.9, 1, 1.1, 1.2].filter((x) => x !== d0.w)), nh = r.pick([2, 2.1, 2.2, 2.4].filter((x) => x !== d0.h && x < fx.H - 0.2));
  const both = r.chance(0.4);
  const cmd = { cmd: "opening_edit", instance: "@dr", width: nw, ...(both ? { height: nh } : {}) };
  const request = both ? r.pick([`make the door ${metric(r, nw)} wide and ${metric(r, nh)} high`, `resize the door to ${metric(r, nw)} by ${metric(r, nh)}`])
    : r.pick([`widen the door to ${metric(r, nw)}`, `change the door's width to ${metric(r, nw)}`, `make the door ${metric(r, nw)} wide`]);
  return { fx, request, commands: [cmd], check: { parts: [{ name: "door", size: [nw, both ? nh : d0.h, 0.11], tol: 0.05 }], probes: [{ cmd: { cmd: "opening_info", instance: "@dr" }, expect: [{ path: "width", op: "approx", value: nw, tol: 0.03 }] }] } };
});
F("open", "info", 35, "easy", (r) => {
  const fx = fxWalls(r, { win: winSpec(r), door: doorSpec(r) });
  const which = r.pick(["win", "dr"]), nm = which === "win" ? "window" : "door";
  const q = r.pick([
    `how wide is the ${nm}?`, `what size is the ${nm}?`, `what are the dimensions of the ${nm}?`, `tell me the ${nm}'s height`,
    ...(which === "win" ? ["how high is the window's sill?", "what is the sill height of the window?"] : ["can the door be resized?", "how tall is the door?"]),
  ]);
  return { fx, request: q, commands: [{ cmd: "opening_info", instance: `@${which}` }], check: { readonly: true } };
});

// ---------------------------------------------------------------- raise walls from a plan
F("raise", "walls", 55, "medium", (r) => {
  const gname = r.pick(["plan", "floorplan", "drawing", "layout"]);
  const n = r.int(1, 3), t = r.pick([0.15, 0.2, 0.25, 0.3]);
  const lens = [], setup = [{ cmd: "begin_group", name: gname, as: gname }];
  let y = 0, minX = 0, maxX = 0, maxY = 0;
  for (let i = 0; i < n; i++) {
    const L = r.step(3, 9, 0.5);
    setup.push({ cmd: "polygon", points: [[0, y, 0], [L, y, 0], [L, r4(y + t), 0], [0, r4(y + t), 0]] });
    lens.push(L); maxX = Math.max(maxX, L); maxY = r4(y + t); y = r4(y + r.step(2, 4, 0.5) + t);
  }
  setup.push({ cmd: "end_group" });
  const fx = { kind: "plan", setup, desc: `@${gname} is a group named "${gname}": a flat floor plan, ${n} thin wall strips (${fmt(t)} m wide) lying at z 0, nothing standing yet. Its overall footprint is x 0..${fmt(maxX)}, y 0..${fmt(maxY)}.` };
  const h = r.pick([2.4, 2.5, 2.7, 3, 3.5]);
  const ht = r.chance(0.2) ? `${r.int(8, 12)} feet` : null;
  const hv = ht ? r4(parseInt(ht) * FT) : h;
  const request = r.pick([
    `raise the walls of the ${gname} to ${ht || metric(r, h)}`, `pull the wall strips up ${ht || metric(r, h)} high`, `turn the flat ${gname} into walls ${ht || metric(r, h)} tall`,
    `extrude the imported plan's walls up to a height of ${ht || metric(r, h)}`,
  ]);
  return { fx, request, commands: [{ cmd: "raise_walls", group: `@${gname}`, height: hv }], check: { bbox: { size: [maxX, maxY, hv], tol: 0.08 }, faces: { min: 6 * n } } };
});

// ---------------------------------------------------------------- levels (read-only)
function fxFloors(r) {
  const n = r.int(1, 3), wh = r.pick([2.5, 2.7, 2.7, 3, 3.2]);
  const w = r.step(5, 9, 0.5), d = r.step(4, 7, 0.5);
  const names = ["Living", "Bedroom", "Study", "Loft", "Kitchen", "Studio"];
  const floors = Array.from({ length: n }, (_, i) => ({ level: i, rooms: [{ name: names[i % names.length], rect: [0, 0, w, d] }] }));
  const lv = Array.from({ length: n }, (_, i) => rd(i * wh));
  return { kind: "floors", trusted: true, n, wh, lv, setup: [{ cmd: "floorplan_build", floors, wall_height: wh }], desc: `The model is a ${n === 1 ? "single-storey" : n + "-storey"} house built from a room plan (${fmt(w)} by ${fmt(d)} m rooms, ${fmt(wh)} m wall height on every floor).` };
}
F("levels", "ask", 50, "easy", (r) => {
  const fx = fxFloors(r);
  const request = r.pick(["what are the floor heights?", "how high is each floor of the building?", "list the levels of this building", "at what heights do the floors sit?", "what height is the second floor at?", "tell me the storey elevations", "how many floors are there and where do they start?", "give me the level heights"]);
  return { fx, request, commands: [{ cmd: "levels" }], check: { readonly: true } };
});

// ---------------------------------------------------------------- section planes
function fxCut(r, nSec = 0, { names = [] } = {}) {
  const f = fxBox(r, { w: r.step(4, 9, 0.5), d: r.step(3, 7, 0.5), h: r.step(2, 5, 0.5) });
  const sections = [];
  for (let i = 0; i < nSec; i++) {
    const ax = r.pick([0, 1, 2]), pos = r.step(0.5, [f.w, f.d, f.h][ax] - 0.5, 0.5);
    const origin = [0, 0, 0]; origin[ax] = pos; const normal = [0, 0, 0]; normal[ax] = r.pick([1, -1]);
    const name = names[i] || r.pick(["cut a", "cut b", "long cut", "cross cut", "plan cut", "front cut"]) + (i ? " " + i : "");
    sections.push({ id: 28 + i, name, origin, normal, ax, pos });
    f.setup.push({ cmd: "section_plane", name, origin, normal });
  }
  f.sections = sections;
  f.kind = "cutbox" + nSec;
  f.desc += sections.map((s) => ` It has a section plane named "${s.name}" (id ${s.id}) through ${"xyz"[s.ax]} = ${fmt(s.pos)} keeping the ${s.normal[s.ax] > 0 ? "+" : "-"}${"xyz"[s.ax]} side.`).join("") + (sections.length ? ` The active cut is "${sections.at(-1).name}".` : "");
  return f;
}
const KEEP = { "0:1": "east", "0:-1": "west", "1:1": "north", "1:-1": "south", "2:1": "top", "2:-1": "bottom" };
F("section", "plane", 90, "medium", (r) => {
  const fx = fxCut(r, 0);
  const ax = r.pick([0, 0, 1, 1, 2]), sg = r.pick([1, -1]);
  const lim = [fx.w, fx.d, fx.h][ax], pos = r.step(0.5, lim - 0.5, 0.5);
  const origin = [0, 0, 0]; origin[ax] = pos; const normal = [0, 0, 0]; normal[ax] = sg;
  const nm = r.chance(0.4) ? r.pick(["floor plan", "east cut", "long section", "detail A", "mid cut", "section one"]) : null;
  const keep = KEEP[`${ax}:${sg}`], axn = "xyz"[ax], pt = metric(r, pos);
  const cut = ax === 2 ? r.pick([`a plan section at ${pt} height`, `a horizontal cut ${pt} above the ground`, `a section plane at z = ${fmt(pos)}`]) : r.pick([`a section plane at ${axn} = ${fmt(pos)}`, `a vertical cut through ${axn} ${fmt(pos)}`, `a section through the model at ${axn} = ${pt}`]);
  const how = ax === 2 ? (sg < 0 ? "keep what is below it" : "keep what is above it") : r.pick([`keep the ${keep} part`, `show the ${keep} side`, `remove the ${sg < 0 ? "east/north".split("/")[ax] : ["west", "south"][ax]} half`]);
  const request = `${cap(cut)}${nm ? `, call it "${nm}"` : ""}, ${how}`;
  const cmd = { cmd: "section_plane", ...(nm ? { name: nm } : {}), origin, normal };
  const exp = [{ path: "sections", op: "len", value: 1 }, { path: `sections.0.origin.${ax}`, op: "approx", value: pos, tol: 0.02 }, { path: "sections.0.normal", op: "approx", value: normal, tol: 0.01 }, { path: "activeSection", op: "nonnull" }];
  if (nm) exp.push({ path: "sections", find: { name: nm }, get: "normal", op: "approx", value: normal, tol: 0.01 });
  return { fx, request, commands: [cmd], check: { probes: [doc(...exp)], bbox: { size: [fx.w, fx.d, fx.h], tol: 0.05 } } };
});
F("section", "edit", 80, "medium", (r) => {
  const nS = r.int(1, 2), fx = fxCut(r, nS);
  const s = r.pick(fx.sections), mode = r.pick(["rename", "move", "flip", "activate", "delete"]);
  const idq = nS === 1 ? "the section plane" : `the "${s.name}" section`;
  const lim = [fx.w, fx.d, fx.h][s.ax];
  const base = { cmd: "section_edit", id: s.id };
  let cmd, request, exp = [];
  const others = fx.sections.filter((x) => x !== s);
  if (mode === "rename") { const nn = r.pick(["main cut", "north elevation", "detail B", "roof section", "kitchen cut", "stair section"]); cmd = { ...base, name: nn }; request = r.pick([`rename ${idq} to "${nn}"`, `call ${idq} "${nn}"`]); exp = [{ path: "sections", find: { name: nn }, get: "normal", op: "approx", value: s.normal, tol: 0.01 }]; }
  else if (mode === "move") { const p = r.step(0.5, lim - 0.5, 0.5); if (p === s.pos) return null; const o = [0, 0, 0]; o[s.ax] = p; cmd = { ...base, origin: o }; request = r.pick([`move ${idq} to ${"xyz"[s.ax]} = ${fmt(p)}`, `shift ${idq} so it passes through ${"xyz"[s.ax]} ${metric(r, p)}`]); exp = [{ path: "sections", find: { name: s.name }, get: `origin.${s.ax}`, op: "approx", value: p, tol: 0.02 }]; }
  else if (mode === "flip") { const nrm = s.normal.map((v) => -v); cmd = { ...base, normal: nrm }; request = r.pick([`flip ${idq} to keep the other side`, `turn ${idq} around so it keeps the opposite half`]); exp = [{ path: "sections", find: { name: s.name }, get: "normal", op: "approx", value: nrm, tol: 0.01 }]; }
  else if (mode === "activate") { if (nS < 2) return null; const t2 = fx.sections[0]; cmd = { cmd: "section_edit", id: t2.id, active: true }; request = r.pick([`switch the cut back to "${t2.name}"`, `make "${t2.name}" the active section`]); exp = [{ path: "activeSection", op: "eq", value: t2.name }]; }
  else { cmd = { ...base, delete: true }; request = r.pick([`delete ${idq}`, `remove ${idq}`, `get rid of ${idq}`]); exp = [{ path: "sections", op: "len", value: nS - 1 }]; if (others.length) exp.push({ path: "sections", find: { name: others[0].name }, get: "normal", op: "approx", value: others[0].normal, tol: 0.01 }); }
  return { fx, request, commands: [cmd], check: { probes: [doc(...exp)] } };
});
F("section", "off", 30, "easy", (r) => {
  const nS = r.int(1, 2), fx = fxCut(r, nS);
  const request = r.pick(["turn off the section cut", "show the whole model again, no cut", "switch the section off but keep the planes", "stop cutting the model", "remove the active cut view"]);
  return { fx, request, commands: [{ cmd: "section_off" }], check: { probes: [doc({ path: "sections", op: "len", value: nS }, { path: "activeSection", op: "null" })] } };
});

// ---------------------------------------------------------------- door swing
F("swing", "free", 45, "medium", (r) => {
  const hx = r.step(-3, 8, 0.5), hy = r.step(-3, 8, 0.5), w = r.pick([0.8, 0.9, 1, 1.1, 1.2]);
  const dirs = { east: [1, 0], west: [-1, 0], north: [0, 1], south: [0, -1] };
  const along = r.pick(Object.keys(dirs)), d = dirs[along];
  const perp = r.pick([[-d[1], d[0]], [d[1], -d[0]]]);
  const sideName = perp[0] > 0 ? "east" : perp[0] < 0 ? "west" : perp[1] > 0 ? "north" : "south";
  const strike = [r4(hx + d[0] * w), r4(hy + d[1] * w), 0], to = [r4(hx + perp[0] * w), r4(hy + perp[1] * w), 0];
  const request = r.pick([
    `draw the swing of a ${metric(r, w)} door hinged at (${fmt(hx)}, ${fmt(hy)}), closing toward the ${along} at (${fmt(strike[0])}, ${fmt(strike[1])}) and opening to the ${sideName}`,
    `door swing arc: hinge at x ${fmt(hx)}, y ${fmt(hy)}, latch at x ${fmt(strike[0])}, y ${fmt(strike[1])}, it swings into the ${sideName} side`,
    `show how a door swings: hinge (${fmt(hx)}, ${fmt(hy)}), strike point (${fmt(strike[0])}, ${fmt(strike[1])}), swinging ${sideName}ward`,
  ]);
  return { fx: null, request, commands: [{ cmd: "door_swing", hinge: [hx, hy, 0], strike, toward: [r4(hx + perp[0] * 0.5), r4(hy + perp[1] * 0.5), 0] }], check: { probes: [doc({ path: "swings", op: "len", value: 1 }, { path: "swings.0.hinge", op: "approx", value: [hx, hy, 0], tol: 0.02 }, { path: "swings.0.from", op: "approx", value: strike, tol: 0.02 }, { path: "swings.0.to", op: "approx", value: to, tol: 0.02 })] } };
});
F("swing", "wall", 45, "hard", (r) => {
  const fx = fxWalls(r, { door: doorSpec(r, "none") });
  const d = fx.door, s = d.side, info = SIDEINFO[s];
  const hingeStart = r.chance(0.5), intoRoom = r.chance(0.65);
  const a0 = rd(d.c - d.w / 2), a1 = rd(d.c + d.w / 2), hAlong = hingeStart ? a0 : a1, sAlong = hingeStart ? a1 : a0;
  const surfC = 0;  // the swing is drawn on the wall's centerline
  const cl = { south: 0, north: fx.D, west: 0, east: fx.W }[s];
  const pt = (al, off = 0) => (info.along === 0 ? [r4(al), r4(cl + off), 0] : [r4(cl + off), r4(al), 0]);
  const inward = { south: 1, north: -1, west: 1, east: -1 }[s];
  const side = intoRoom ? inward : -inward;
  const hinge = pt(hAlong), strike = pt(sAlong), toward = pt(hAlong, side * 0.5);
  const to = (() => { const dir = sAlong > hAlong ? 1 : -1; /* perpendicular on the chosen side, same length */ const p = pt(hAlong, side * d.w); return p; })();
  const endName = hingeStart ? info.start : info.end;
  const request = r.pick([
    `show the swing of the door in the ${s} wall, hinged on its ${endName} edge and opening ${intoRoom ? "into the room" : "outside"}`,
    `draw the door swing for @dr, hinge at the ${endName} side, swinging ${intoRoom ? "inward" : "outward"}`,
    `plan symbol for the ${s} door: hinged ${endName}, swinging ${intoRoom ? "into the house" : "out of the house"}`,
  ]);
  return { fx, request, commands: [{ cmd: "door_swing", hinge, strike, toward }], check: { probes: [doc({ path: "swings", op: "len", value: 1 }, { path: "swings.0.hinge", op: "approx", value: hinge, tol: 0.05 }, { path: "swings.0.from", op: "approx", value: strike, tol: 0.05 }, { path: "swings.0.to", op: "approx", value: to, tol: 0.05 })] } };
});

// ---------------------------------------------------------------- align axes
F("axes", "face", 45, "medium", (r) => {
  const name = r.pick(NOUNS), w = r.step(3.5, 9, 0.5), d = r.step(3.5, 8, 0.5), h = r.step(1.5, 3, 0.5), th = r.pick([0, 15, 20, 30, 45, 60, 90, -20, -30]);
  const c = Math.cos((th * PI) / 180), s = Math.sin((th * PI) / 180), R = ([x, y]) => [r4(x * c - y * s), r4(x * s + y * c)];
  const setup = [...boxGroup(name, 0, 0, w, d, h)];
  if (th) setup.push({ cmd: "rotate", ids: [`@${name}`], center: [0, 0, 0], axis: [0, 0, 1], angle: th });
  const fc = { front: [w / 2, 0], right: [w, d / 2], back: [w / 2, d], left: [0, d / 2] };
  const nrm = { front: [0, -1], right: [1, 0], back: [0, 1], left: [-1, 0] };
  for (const [k, p] of Object.entries(fc)) setup.push({ cmd: "pick", at: [...R(p), r4(h / 2)], as: k });
  const face = r.pick(["front", "right", "back", "left"]);
  const n = R(nrm[face]).map((v, i) => r4(i ? v : v)); // rotate the outward normal
  const x = [r4(-n[1]), r4(n[0]), 0];
  const fx = { kind: "rotbox", setup, desc: `@${name} is a group named "${name}": a box ${fmt(w)} m by ${fmt(d)} m by ${fmt(h)} m tall${th ? `, turned ${th} degrees about the origin` : ", one corner at the origin"}. @front, @right, @back and @left are its four side faces (front faces the direction -y before it was turned, right +x, back +y, left -x).` };
  const fw = { front: "front", right: "right-hand", back: "back", left: "left-hand" }[face];
  const request = r.pick([`line the drawing axes up with the ${fw} face of the ${name}`, `align the axes to the ${fw} side of the ${name}`, `set the axes along the ${fw} wall of the ${name}`, `use the Axes tool to align with the ${fw} face`]);
  return { fx, request, commands: [{ cmd: "align_axes", face: `@${face}` }], check: { probes: [doc({ path: "axes.1", op: "approx", value: x, tol: 0.02 }, { path: "axes.2", op: "approx", value: [0, 0, 1], tol: 0.02 })] } };
});

// ---------------------------------------------------------------- parts that remember their settings
function fxPart(r, kind) {
  const nm = kind;
  if (kind === "wall") {
    const L = r.step(3, 9, 0.5), H = r.pick([2.4, 2.7, 3]), t = r.pick([0.15, 0.2, 0.25]);
    const pts = r.chance(0.4) ? [[0, 0, 0], [L, 0, 0], [L, r.step(2, 5, 0.5), 0]] : [[0, 0, 0], [L, 0, 0]];
    return { kind: "partwall", setup: [{ cmd: "wall", points: pts, thickness: t, height: H, as: "wall" }], desc: `@wall is a group named "Wall": a wall that remembers its settings (height ${fmt(H)} m, thickness ${fmt(t)} m), ${pts.length === 2 ? `${fmt(L)} m long` : `an L of two walls`}.`, set: { height: H, thickness: t } };
  }
  if (kind === "stairs") {
    const rise = r.step(2, 4, 0.1), wd = r.pick([0.9, 1, 1.2, 1.5]);
    return { kind: "partstairs", setup: [{ cmd: "stairs", at: [0, 0, 0], rise, direction: 0, width: wd, as: "stair" }], desc: `@stair is a group named "Stairs": a straight stair going up ${fmt(rise)} m toward +x, ${fmt(wd)} m wide, with no railing.`, set: { rise, width: wd, railing: "none", tread: 0.28 } };
  }
  if (kind === "roof") {
    const w = r.step(4, 9, 0.5), d = r.step(3, 7, 0.5), pitch = r.pick([20, 25, 30, 35, 40]);
    return { kind: "partroof", setup: [{ cmd: "rect", from: [0, 0, 3], to: [w, d, 3], as: "rf" }, { cmd: "roof", face: "@rf", kind: "gable", pitch, as: "roof" }], desc: `@roof is a group named "Gable roof": a gable roof with a ${pitch} degree pitch over a ${fmt(w)} by ${fmt(d)} m footprint at z 3.`, set: { pitch, style: "gable", overhang: 0.4 } };
  }
  const size = r.pick([0.2, 0.3, 0.4]), H = r.step(2.4, 4, 0.1);
  return { kind: "partcolumn", setup: [{ cmd: "column", at: [r.step(0, 4, 1), r.step(0, 4, 1), 0], size, height: H, as: "column" }], desc: `@column is a group named "Column": a square column ${fmt(size)} m across, ${fmt(H)} m tall.`, set: { size, height: H, round: false } };
}
const SETP = (g, ...e) => ({ cmd: { cmd: "part_info", group: `@${g}` }, expect: e.map(([k, op, v, tol]) => ({ path: `settings.${k}`, op, value: v, ...(tol ? { tol } : {}) })) });
F("rebuild", "wall", 45, "medium", (r) => {
  const fx = fxPart(r, "wall"), cmdSet = {}, e = [], say = [];
  if (r.chance(0.65)) { const h = r.pick([2.4, 2.7, 3, 3.5, 4].filter((x) => x !== fx.set.height)); cmdSet.height = h; e.push(["height", "approx", h, 0.01]); say.push(r.pick([`${metric(r, h)} high`, `${metric(r, h)} tall`])); }
  if (!say.length || r.chance(0.4)) { const t = r.pick([0.1, 0.15, 0.2, 0.3, 0.4].filter((x) => x !== fx.set.thickness)); cmdSet.thickness = t; e.push(["thickness", "approx", t, 0.005]); say.push(`${metric(r, t)} thick`); }
  const request = r.pick([`make the wall ${say.join(" and ")}`, `change the wall to be ${say.join(" and ")}`, `rebuild the wall ${say.join(", ")}`]);
  return { fx, request, commands: [{ cmd: "rebuild", group: "@wall", set: cmdSet }], check: { probes: [SETP("wall", ...e)] } };
});
F("rebuild", "stairs", 45, "medium", (r) => {
  const fx = fxPart(r, "stairs"), cmdSet = {}, e = [], say = [];
  const m = r.pick(["rise", "width", "railing", "tread", "railing2"]);
  if (m === "rise") { const v = r.step(2, 4.5, 0.1); if (v === fx.set.rise) return null; cmdSet.rise = v; e.push(["rise", "approx", v, 0.01]); say.push(`rise ${metric(r, v)}`); }
  if (m === "width") { const v = r.pick([0.9, 1, 1.2, 1.5, 2]); if (v === fx.set.width) return null; cmdSet.width = v; e.push(["width", "approx", v, 0.01]); say.push(`${metric(r, v)} wide`); }
  if (m === "tread") { const v = r.pick([0.25, 0.3, 0.32, 0.35]); cmdSet.tread = v; e.push(["tread", "approx", v, 0.005]); say.push(`${metric(r, v)} deep treads`); }
  if (m === "railing" || m === "railing2") {
    const v = r.pick(["left", "right", "both"]); cmdSet.railing = v; e.push(["railing", "eq", v]);
    say.push(v === "both" ? "a railing on both sides" : `a railing on the ${v}`);
    if (m === "railing2") { const rh = r.pick([0.9, 1, 1.1]); cmdSet.rail_height = rh; e.push(["rail_height", "approx", rh, 0.01]); say.push(`${metric(r, rh)} high`); }
  }
  const request = r.pick([`give the stairs ${say.join(", ")}`, `change the staircase: ${say.join(", ")}`, `update the stair settings to ${say.join(" and ")}`, `rebuild the stairs with ${say.join(" and ")}`]);
  return { fx, request, commands: [{ cmd: "rebuild", group: "@stair", set: cmdSet }], check: { probes: [SETP("stair", ...e)] } };
});
F("rebuild", "roof", 40, "medium", (r) => {
  const fx = fxPart(r, "roof"), cmdSet = {}, e = [], say = [];
  const m = r.pick(["pitch", "style", "overhang", "both"]);
  if (m === "pitch" || m === "both") { const p = r.pick([15, 20, 25, 30, 35, 40, 45, 50].filter((x) => x !== fx.set.pitch)); cmdSet.pitch = p; e.push(["pitch", "approx", p, 0.01]); say.push(`a ${p} degree pitch`); }
  if (m === "style" || m === "both") { const s = r.pick(["hip", "shed"]); cmdSet.style = s; e.push(["style", "eq", s]); say.push(`a ${s} style`); }
  if (m === "overhang") { const o = r.pick([0.2, 0.3, 0.5, 0.6, 0.8]); cmdSet.overhang = o; e.push(["overhang", "approx", o, 0.01]); say.push(`${metric(r, o)} of overhang`); }
  const request = r.pick([`change the roof to ${say.join(" with ")}`, `give the roof ${say.join(" and ")}`, `rebuild the roof with ${say.join(" and ")}`]);
  return { fx, request, commands: [{ cmd: "rebuild", group: "@roof", set: cmdSet }], check: { probes: [SETP("roof", ...e)] } };
});
F("rebuild", "column", 30, "easy", (r) => {
  const fx = fxPart(r, "column"), cmdSet = {}, e = [], say = [];
  const m = r.pick(["height", "size", "round", "hr"]);
  if (m === "height" || m === "hr") { const h = r.step(2.4, 5, 0.1); if (h === fx.set.height) return null; cmdSet.height = h; e.push(["height", "approx", h, 0.01]); say.push(`${metric(r, h)} tall`); }
  if (m === "size") { const s = r.pick([0.2, 0.25, 0.3, 0.4, 0.5]); cmdSet.size = s; e.push(["size", "approx", s, 0.005]); say.push(`${metric(r, s)} across`); }
  if (m === "round" || m === "hr") { cmdSet.round = true; e.push(["round", "eq", true]); say.push("round"); }
  const request = r.pick([`make the column ${say.join(" and ")}`, `change the column so it is ${say.join(" and ")}`]);
  return { fx, request, commands: [{ cmd: "rebuild", group: "@column", set: cmdSet }], check: { probes: [SETP("column", ...e)] } };
});
F("partinfo", "ask", 40, "easy", (r) => {
  const kind = r.pick(["wall", "stairs", "roof", "column"]), fx = fxPart(r, kind), g = { wall: "wall", stairs: "stair", roof: "roof", column: "column" }[kind];
  const nn = { wall: "wall", stairs: "stairs", roof: "roof", column: "column" }[kind];
  const q = r.pick([`what settings does the ${nn} remember?`, `what was the ${nn} made with?`, `tell me about the ${nn}'s settings`, `how is the ${nn} set up?`, ...(kind === "roof" ? ["what is the roof's pitch?"] : kind === "wall" ? ["how thick is the wall setting?"] : kind === "stairs" ? ["how wide are the stairs set to be?"] : ["what size is the column setting?"])]);
  return { fx, request: q, commands: [{ cmd: "part_info", group: `@${g}` }], check: { readonly: true } };
});

// ---------------------------------------------------------------- railings and trim
const RPROF = { round: "round_handrail", flat: "flat_handrail", square: "square_rail" };
F("railing", "straight", 70, "medium", (r) => {
  const L = r.step(2, 9, 0.5), z = r.pick([0, 0, 2.7, 3, 3.2, 0.5]), x0 = r.step(-3, 6, 1), y0 = r.step(-3, 6, 1);
  const along = r.pick(["x", "y"]);
  const pts = along === "x" ? [[x0, y0, z], [r4(x0 + L), y0, z]] : [[x0, y0, z], [x0, r4(y0 + L), z]];
  const cmd = { cmd: "railing", path: pts }, say = [];
  let h = 0.9, sp = 1.2, bs = 0.12, ps = 0.06;
  if (r.chance(0.5)) { h = r.pick([0.8, 1, 1.1, 1.2]); cmd.height = h; say.push(`${metric(r, h)} high`); }
  if (r.chance(0.5)) { sp = r.pick([0.8, 1, 1.5, 2]); cmd.post_spacing = sp; say.push(`posts every ${metric(r, sp)}`); }
  let noBal = false;
  if (r.chance(0.3)) { noBal = true; bs = 0; cmd.baluster_spacing = 0; say.push("no balusters"); } else if (r.chance(0.35)) { bs = r.pick([0.08, 0.1, 0.15, 0.2]); cmd.baluster_spacing = bs; say.push(`balusters every ${metric(r, bs)}`); }
  if (r.chance(0.2)) { cmd.rail_profile = "none"; say.push("no top rail"); } else if (r.chance(0.2)) { const k = r.pick(["flat", "square"]); cmd.rail_profile = RPROF[k]; say.push(`a ${k} top rail`); }
  if (r.chance(0.2)) { cmd.bottom_rail = true; say.push("a bottom rail"); }
  const lt = metric(r, L), dirw = along === "x" ? "east" : "north";
  const request = r.pick([
    `a railing ${lt} long running ${dirw} from (${fmt(x0)}, ${fmt(y0)}${z ? `, ${fmt(z)}` : ""})${say.length ? ` with ${say.join(", ")}` : ""}`,
    `build a ${lt} railing heading ${dirw} starting at x ${fmt(x0)}, y ${fmt(y0)}${z ? `, z ${fmt(z)}` : ""}${say.length ? `: ${say.join(", ")}` : ""}`,
    `put a handrail along the line from (${fmt(x0)}, ${fmt(y0)}${z ? `, ${fmt(z)}` : ""}) ${lt} ${dirw}${say.length ? `, ${say.join(" and ")}` : ""}`,
  ]);
  const posts = Math.ceil(L / sp - 1e-9) + 1;
  const sizeXY = along === "x" ? [L + ps, ps] : [ps, L + ps];
  return { fx: null, request, commands: [cmd], check: { bbox: { size: [...sizeXY, null], min: [x0 - ps / 2, y0 - ps / 2, z], tol: 0.1 }, reply: [{ key: "posts", approx: posts, tol: 0.5 }, ...(noBal ? [{ key: "balusters", approx: 0, tol: 0.5 }] : [])] } };
});
F("railing", "loop", 45, "hard", (r) => {
  // around a rectangle (a deck, a balcony, a pool), closed
  const w = r.step(2, 7, 0.5), d = r.step(2, 5, 0.5), z = r.pick([0, 1, 2.7, 3]), x0 = r.step(-2, 4, 1), y0 = r.step(-2, 4, 1), h = r.pick([0.9, 1, 1.1]);
  const fxs = r.chance(0.5);
  const name = r.pick(["deck", "balcony", "terrace", "platform", "pool"]);
  let fx = null;
  if (fxs) {
    fx = { kind: "slab", setup: [{ cmd: "begin_group", name, as: name }, { cmd: "rect", from: [x0, y0, 0], to: [r4(x0 + w), r4(y0 + d), 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: z || 0.3 }, { cmd: "end_group" }], desc: `@${name} is a group named "${name}": a flat slab ${fmt(w)} m (x) by ${fmt(d)} m (y), its corner at x ${fmt(x0)}, y ${fmt(y0)}, with its top at z ${fmt(z || 0.3)}.` };
  }
  const zz = fx ? z || 0.3 : z;
  const pts = [[x0, y0, zz], [r4(x0 + w), y0, zz], [r4(x0 + w), r4(y0 + d), zz], [x0, r4(y0 + d), zz]];
  const ht = metric(r, h);
  const request = fx ? r.pick([`put a ${ht} railing all the way around the ${name}`, `fence the ${name} in with a closed ${ht} railing around its edge`, `a ${ht} high guard rail around the whole ${name}`])
    : r.pick([`a closed ${ht} high railing around a ${metric(r, w)} by ${metric(r, d)} rectangle with its corner at (${fmt(x0)}, ${fmt(y0)}${zz ? `, ${fmt(zz)}` : ""})`, `fence in a ${metric(r, w)} x ${metric(r, d)} area at x ${fmt(x0)}, y ${fmt(y0)}${zz ? `, z ${fmt(zz)}` : ""} with a ${ht} railing all around`]);
  return { fx, request, commands: [{ cmd: "railing", path: pts, closed: true, height: h }], check: { bbox: { min: [x0 - 0.03, y0 - 0.03, null], max: [x0 + w + 0.03, y0 + d + 0.03, zz + h + (fx ? 0 : 0)], tol: 0.12 }, groups: { name: "railing", min: 1 } } };
});
const SW = { round_handrail: ["handrail", "round handrail", "round banister"], flat_handrail: ["flat handrail", "flat banister"], square_rail: ["square rail"], gutter_half_round: ["half-round gutter", "round gutter"], gutter_k_style: ["k-style gutter", "K gutter"], base_trim: ["baseboard", "base trim", "skirting board"], crown_trim: ["crown molding", "crown moulding", "cornice trim"] };
F("sweep", "path", 80, "medium", (r) => {
  const prof = r.pick(Object.keys(SW)), nm = r.pick(SW[prof]);
  const z = prof.startsWith("crown") ? r.pick([2.4, 2.7, 3]) : prof.startsWith("gutter") ? r.pick([2.7, 3, 3.5]) : prof === "base_trim" ? 0 : r.pick([0.9, 1]);
  const x0 = r.step(-2, 4, 1), y0 = r.step(-2, 4, 1), a = r.step(2, 8, 0.5), b = r.step(2, 6, 0.5);
  const shape = r.pick(["line", "L", "loop"]);
  const pts = shape === "line" ? [[x0, y0, z], [r4(x0 + a), y0, z]] : shape === "L" ? [[x0, y0, z], [r4(x0 + a), y0, z], [r4(x0 + a), r4(y0 + b), z]] : [[x0, y0, z], [r4(x0 + a), y0, z], [r4(x0 + a), r4(y0 + b), z], [x0, r4(y0 + b), z]];
  const sc = r.chance(0.2) ? r.pick([0.5, 1.5, 2]) : 1;
  const cmd = { cmd: "profile_sweep", path: pts, profile: prof, ...(sc !== 1 ? { scale: sc } : {}), ...(shape === "loop" ? { closed: true } : {}) };
  const where = shape === "line" ? `along a straight path ${metric(r, a)} east from (${fmt(x0)}, ${fmt(y0)}, ${fmt(z)})` : shape === "L" ? `along an L-shaped path: from (${fmt(x0)}, ${fmt(y0)}, ${fmt(z)}) ${metric(r, a)} east, then ${metric(r, b)} north` : `all around the rectangle ${metric(r, a)} by ${metric(r, b)} whose corner is (${fmt(x0)}, ${fmt(y0)}, ${fmt(z)})`;
  const request = r.pick([`run ${nm} ${where}${sc !== 1 ? `, scaled ${sc}x` : ""}`, `sweep a ${nm} profile ${where}${sc !== 1 ? ` at ${sc} times its size` : ""}`, `add ${nm} ${where}${sc !== 1 ? `, ${sc}x the usual size` : ""}`]);
  const pad = 0.25 * sc + 0.05;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { fx: null, request, commands: [cmd], check: { bbox: { min: [Math.min(...xs), Math.min(...ys), null], max: [Math.max(...xs), Math.max(...ys), null], tol: pad }, groups: { n: 1 } } };
});

// ---------------------------------------------------------------- IFC classes and attributes
const CLASSES = { slab: "IfcSlab", floor: "IfcSlab", wall: "IfcWall", beam: "IfcBeam", column: "IfcColumn", roof: "IfcRoof", stair: "IfcStair", railing: "IfcRailing", cover: "IfcCovering", door: "IfcDoor", window: "IfcWindow" };
const CLASSWORD = { IfcSlab: ["slab", "floor slab"], IfcWall: ["wall"], IfcBeam: ["beam"], IfcColumn: ["column"], IfcRoof: ["roof"], IfcStair: ["stair"], IfcRailing: ["railing"], IfcCovering: ["covering"] };
F("classify", "set", 65, "easy", (r) => {
  const names = r.shuffle(["slab", "beam", "column", "wall", "roof", "cover", "stair", "railing"]).slice(0, r.int(1, 3));
  const setup = [];
  names.forEach((n, i) => setup.push(...boxGroup(n, i * 6, 0, r.step(2, 5, 0.5), r.step(1, 3, 0.5), r.step(0.5, 3, 0.5))));
  const nm = (n) => n;
  const fx = { kind: "classgroups" + names.join(""), setup, desc: names.map((n) => `@${n} is a group named "${n}"`).join(". ") + "." };
  const pick = r.pick(names), cls = CLASSES[pick];
  const reqs = [`classify the ${pick} as ${cls}`, `mark @${pick} as an IFC ${cls.slice(3).toLowerCase()}`, `set the IFC type of the ${pick} to ${cls}`, `the ${pick} should be an ${cls}`];
  let cmds = [{ cmd: "classify", ids: [`@${pick}`], class: cls }], exp = [cls], request = r.pick(reqs);
  if (names.length > 1 && r.chance(0.35)) {
    const c2 = r.pick(names.filter((n) => n !== pick));
    if (CLASSES[c2] === cls) return null;
    cmds.push({ cmd: "classify", ids: [`@${c2}`], class: CLASSES[c2] }); exp = [cls, CLASSES[c2]].sort();
    request = `classify the ${pick} as ${cls} and the ${c2} as ${CLASSES[c2]}`;
  }
  return { fx, request, commands: cmds, check: { probes: [doc({ path: "classList", op: "eq", value: exp })] } };
});
F("classify", "all", 25, "medium", (r) => {
  const cls = r.pick(["IfcWall", "IfcSlab", "IfcFurniture", "IfcColumn"]);
  const names = r.shuffle(["wall_a", "wall_b", "wall_c", "side_wall", "back_wall"]).slice(0, r.int(2, 3));
  const setup = []; names.forEach((n, i) => setup.push(...boxGroup(n, i * 5, 0, 4, 0.3, 2.5)));
  const fx = { kind: "classwalls" + names.length, setup, desc: names.map((n) => `@${n} is a group named "${n}"`).join(". ") + "." };
  const request = r.pick([`classify all of these as ${cls}`, `mark every group as ${cls}`, `they are all ${cls.slice(3).toLowerCase()}s, classify them`].map((s) => s));
  return { fx, request, commands: [{ cmd: "classify", ids: names.map((n) => `@${n}`), class: cls }], check: { probes: [doc({ path: "classList", op: "eq", value: names.map(() => cls) })] } };
});
F("classify", "clear", 25, "easy", (r) => {
  const n = r.pick(["slab", "wall", "beam"]), setup = [...boxGroup(n, 0, 0, 4, 2, 0.3), { cmd: "classify", ids: [`@${n}`], class: CLASSES[n] }];
  const fx = { kind: "classed", setup, desc: `@${n} is a group named "${n}", classified as ${CLASSES[n]}.` };
  return { fx, request: r.pick([`remove the IFC class from the ${n}`, `unclassify the ${n}`, `clear the classification of @${n}`]), commands: [{ cmd: "classify", ids: [`@${n}`], class: "" }], check: { probes: [doc({ path: "classList", op: "eq", value: [] })] } };
});
const ATTRS = [["finish", ["oak", "walnut", "white", "matte black", "brushed steel"]], ["doors", ["1", "2", "3", "4"]], ["shelves", ["2", "3", "4", "5"]], ["price", ["120", "250", "399", "75"]], ["lenx", ["1.2", "2", "2.4", "0.9"]], ["color", ["red", "blue", "green", "grey"]], ["material", ["pine", "steel", "glass", "concrete"]], ["supplier", ["IKEA", "Acme", "Hafele", "local mill"]]];
function fxInst(r, { attrs = null, n = 1 } = {}) {
  const cname = r.pick(["cabinet", "shelf", "table", "bench", "wardrobe", "desk", "locker"]);
  const setup = [...boxGroup(cname + "_src", 0, 0, r.step(0.6, 2, 0.1), r.step(0.4, 1, 0.1), r.step(0.8, 2, 0.1)), { cmd: "make_component", ids: [`@${cname}_src`], name: cname, as: cname }];
  for (let i = 1; i < n; i++) setup.push({ cmd: "place", component: cname, at: [3 * i, 0, 0], as: `${cname}_${i + 1}` });
  if (attrs) setup.push({ cmd: "set_attrs", id: `@${cname}`, attrs });
  const desc = `@${cname} is a component instance named "${cname}"` + (n > 1 ? `, and ${Array.from({ length: n - 1 }, (_, i) => `@${cname}_${i + 2}`).join(", ")} ${n > 2 ? "are" : "is"} another placement${n > 2 ? "s" : ""} of it` : "") + (attrs ? `. @${cname} has the attributes ${JSON.stringify(attrs)}` : "") + ".";
  return { kind: "inst" + (attrs ? "a" : ""), cname, setup, desc };
}
F("attrs", "set", 55, "medium", (r) => {
  const fx = fxInst(r), k = r.int(1, 2), pairs = r.shuffle(ATTRS).slice(0, k).map(([a, vs]) => [a, r.pick(vs)]);
  const attrs = Object.fromEntries(pairs), sorted = Object.fromEntries(Object.entries(attrs).sort());
  const phr = pairs.map(([a, v]) => r.pick([`${a} = ${v}`, `${a} to ${v}`, `${a}: ${v}`])).join(", ");
  const request = r.pick([`set the ${fx.cname}'s attributes: ${phr}`, `give the ${fx.cname} the attribute ${phr}`, `dynamic component attributes on the ${fx.cname}: ${phr}`]);
  return { fx, request, commands: [{ cmd: "set_attrs", id: `@${fx.cname}`, attrs }], check: { probes: [doc({ path: "attrs", op: "eq", value: [sorted] })] } };
});
F("attrs", "change", 30, "medium", (r) => {
  const [a, vs] = r.pick(ATTRS), old = r.pick(vs), keep = r.pick(ATTRS.filter(([x]) => x !== a)), kv = r.pick(keep[1]);
  const base = { [a]: old, [keep[0]]: kv };
  const fx = fxInst(r, { attrs: base });
  const mode = r.pick(["change", "remove"]);
  if (mode === "change") {
    const nv = r.pick(vs.filter((v) => v !== old)) ?? old;
    const exp = Object.fromEntries(Object.entries({ ...base, [a]: nv }).sort());
    return { fx, request: r.pick([`change the ${fx.cname}'s ${a} to ${nv}`, `set ${a} on the ${fx.cname} to ${nv}`]), commands: [{ cmd: "set_attrs", id: `@${fx.cname}`, attrs: { [a]: nv } }], check: { probes: [doc({ path: "attrs", op: "eq", value: [exp] })] } };
  }
  const exp = { [keep[0]]: kv };
  return { fx, request: r.pick([`remove the ${a} attribute from the ${fx.cname}`, `clear ${a} on the ${fx.cname}`, `delete the ${fx.cname}'s ${a} attribute`]), commands: [{ cmd: "set_attrs", id: `@${fx.cname}`, attrs: { [a]: "" } }], check: { probes: [doc({ path: "attrs", op: "eq", value: [exp] })] } };
});
F("purge", "unused", 40, "easy", (r) => {
  const n = r.int(1, 2), names = r.shuffle(["crate", "chair", "lamp", "post", "vase"]).slice(0, n + 1);
  const setup = [];
  names.forEach((c, i) => setup.push(...boxGroup(c + "_src", i * 3, 0, 1, 1, 1), { cmd: "make_component", ids: [`@${c}_src`], name: c, as: c }));
  const del = names.slice(0, n);
  setup.push({ cmd: "delete", ids: del.map((c) => `@${c}`) });
  const fx = { kind: "purgeable" + n, setup, desc: `The model had components ${names.map((c) => `"${c}"`).join(", ")}; every placement of ${del.map((c) => `"${c}"`).join(" and ")} was deleted, so ${n === 1 ? "that definition is" : "those definitions are"} no longer used. @${names.at(-1)} is still placed.` };
  const request = r.pick(["purge the unused components", "clean out components that nothing uses", "remove unused component definitions", "get rid of the orphaned components"]);
  return { fx, request, commands: [{ cmd: "purge" }], check: { probes: [{ cmd: { cmd: "components" }, expect: [{ path: "components", op: "len", value: 1 }] }] } };
});
F("assets", "list", 30, "easy", (r) => {
  const fx = r.pick([null, fxBox(r), fxWalls(r), fxTerrain(r), fxFloors(r)]);
  const request = r.pick(["what built-in assets can I insert?", "list the built-in objects", "which ready-made things come with SketchCraft?", "what can I put in from the asset library?", "show me the available assets and their sizes", "what's in the built-in library of doors, trees and cars?", "which assets does the insert command know?", "can you list the stock objects I can drop into the model?", "what kinds of trees, cars or lamps can I add?", "tell me what the built-in assets are called", "what are the insertable assets?", "which doors and windows ship with the program?"]);
  return { fx, request, commands: [{ cmd: "assets" }], check: { readonly: true } };
});

// ---------------------------------------------------------------- solid checks, repair, printing
F("solid", "ask", 50, "easy", (r) => {
  const fx = fxBox(r, { open: r.chance(0.5) }), n = fx.name;
  const request = r.pick([`is the ${n} a closed solid?`, `is the ${n} watertight?`, `does the ${n} have any holes?`, `check whether the ${n} is solid`, `are there open edges on the ${n}?`, `can the ${n} be treated as a solid object?`]);
  const cmd = r.chance(0.6) ? { cmd: "check_solid", ids: [`@${n}`] } : { cmd: "check_solid" };
  return { fx, request, commands: [cmd], check: { readonly: true } };
});
F("solid", "fix", 55, "medium", (r) => {
  const fx = fxBox(r, { open: true }), n = fx.name;
  const request = r.pick([`fix the holes in the ${n}`, `repair the ${n} so it is watertight`, `the ${n} has an open top, close it up`, `clean up and repair the ${n}'s geometry`, `make the ${n} a proper solid`]);
  const cmd = r.chance(0.5) ? { cmd: "fix_model", ids: [`@${n}`] } : { cmd: "fix_model" };
  return { fx, request, commands: [cmd], check: { probes: [{ cmd: { cmd: "check_solid" }, expect: [{ path: "solid", op: "eq", value: true }] }], faces: { min: 6, max: 6 } } };
});
F("solid", "fix_dry", 30, "medium", (r) => {
  const fx = fxBox(r, { open: true }), n = fx.name;
  const request = r.pick([`tell me what repairs the ${n} needs, but don't change anything`, `do a dry run of the model repair on the ${n}`, `what would fix model change? just report it`, `preview the repair of the ${n} without applying it`]);
  const cmd = { cmd: "fix_model", dry_run: true, ...(r.chance(0.5) ? { ids: [`@${n}`] } : {}) };
  return { fx, request, commands: [cmd], check: { readonly: true, probes: [{ cmd: { cmd: "check_solid" }, expect: [{ path: "solid", op: "eq", value: false }] }], faces: { min: 5, max: 5 }, reply: [{ key: "changes", approx: 1, tol: 0.5 }] } };
});
F("solid", "fix_one", 20, "hard", (r) => {
  const a = fxBox(r, { name: "left_part", open: true, w: 2, d: 2, h: 1.5 }), b = boxGroup("right_part", 4, 0, 2, 2, 1.5);
  const setup = [...a.setup, ...b];
  const fx = { kind: "twoboxes", setup, desc: `@left_part is a group named "left_part": a box 2 by 2 by 1.5 m with its top face deleted (open). @right_part is a group named "right_part": a closed box 2 by 2 by 1.5 m next to it at x 4..6.` };
  return { fx, request: r.pick(["repair only the left part", "close the hole in the left_part, leave the other one alone", "fix just the open box"]), commands: [{ cmd: "fix_model", ids: ["@left_part"] }], check: { probes: [{ cmd: { cmd: "check_solid", ids: ["@left_part"] }, expect: [{ path: "solid", op: "eq", value: true }] }], faces: { min: 12, max: 12 } } };
});
F("print", "ask", 55, "medium", (r) => {
  const mm = r.pick([20, 30, 40, 60, 80, 120]), d = r.pick([20, 30, 50, 80]), h = r.pick([15, 25, 40, 70]);
  const name = r.pick(["figurine", "bracket", "token", "holder", "gear_blank", "mount"]);
  const fx = { kind: "tiny", setup: boxGroup(name, 0, 0, mm / 1000, d / 1000, h / 1000), desc: `@${name} is a group named "${name}": a box ${mm} mm (x) by ${d} mm (y) by ${h} mm tall, modelled in meters (${fmt(mm / 1000)} by ${fmt(d / 1000)} by ${fmt(h / 1000)} m).` };
  const kind = r.pick(["build", "wall", "overhang", "plain"]);
  if (kind === "build") { const B = [r.pick([100, 150, 220, 250]), r.pick([100, 150, 220]), r.pick([100, 150, 250, 300])]; return { fx, request: r.pick([`will the ${name} fit on a ${B[0]} x ${B[1]} x ${B[2]} mm printer?`, `check if the ${name} fits a ${B.join(" by ")} mm print bed`, `3D print check for the ${name} against a build volume of ${B.join(" x ")} mm`]), commands: [{ cmd: "print_check", ids: [`@${name}`], build: B }], check: { readonly: true } }; }
  if (kind === "wall") { const w = r.pick([0.4, 0.8, 1.2, 2]); return { fx, request: r.pick([`are any walls of the ${name} thinner than ${w} mm?`, `check the ${name} for thin walls under ${w} millimeters`]), commands: [{ cmd: "print_check", ids: [`@${name}`], min_wall: w }], check: { readonly: true } }; }
  if (kind === "overhang") { const a = r.pick([30, 40, 50, 60]); return { fx, request: r.pick([`check the ${name} for overhangs steeper than ${a} degrees`, `will the ${name} need supports? use ${a} degrees as the limit`]), commands: [{ cmd: "print_check", ids: [`@${name}`], overhang_angle: a }], check: { readonly: true } }; }
  return { fx, request: r.pick([`is the ${name} ready to 3D print?`, `run a print check on the ${name}`, `check ${name} for 3D printing`, `what's the size of the ${name} in millimeters for printing?`]), commands: [{ cmd: "print_check", ids: [`@${name}`] }], check: { readonly: true } };
});

// ---------------------------------------------------------------- terrain (Sandbox)
function fxTerrain(r, { hill = false, spacing = 1 } = {}) {
  const W = r.pick([8, 10, 12, 16, 20]), D = r.pick([8, 10, 12, 16]), name = "terrain";
  const setup = [{ cmd: "terrain_grid", at: [0, 0, 0], width: W, depth: D, spacing, as: name }];
  let desc = `@terrain is a group named "Terrain": a flat terrain grid ${W} m (x) by ${D} m (y) at z 0, a vertex every ${spacing} m, its corner at the origin.`;
  return { kind: "terrain" + (hill ? "h" : ""), W, D, spacing, setup, desc };
}
F("terrain", "grid", 50, "easy", (r) => {
  const W = r.pick([5, 8, 10, 12, 15, 20, 30]), D = r.pick([5, 8, 10, 12, 15, 20]), sp = r.pick([1, 1, 2, 0.5].filter((s) => W / s * D / s <= 1700));
  const at = r.chance(0.3) ? [r.step(-5, 10, 1), r.step(-5, 10, 1), 0] : null;
  const wt = len(r, W, W, { step: 1 }), dt = len(r, D, D, { step: 1 });
  const request = r.pick([`start a flat terrain ${metric(r, W)} by ${metric(r, D)}${sp !== 1 ? `, with a vertex every ${metric(r, sp)}` : ""}${at ? ` with its corner at (${fmt(at[0])}, ${fmt(at[1])})` : ""}`, `make a flat sandbox grid, ${metric(r, W)} wide (x) and ${metric(r, D)} deep (y)${sp !== 1 ? `, spacing ${metric(r, sp)}` : ""}${at ? `, starting at x ${fmt(at[0])}, y ${fmt(at[1])}` : ""}`, `create a ground grid ${W} x ${D} m${sp !== 1 ? ` at ${sp} m spacing` : ""}${at ? ` placed at ${fmt(at[0])}, ${fmt(at[1])}` : ""}`]);
  const cmd = { cmd: "terrain_grid", ...(at ? { at } : {}), width: W, depth: D, ...(sp !== 1 ? { spacing: sp } : {}) };
  return { fx: null, request, commands: [cmd], check: { bbox: { size: [W, D, 0], ...(at ? { min: [at[0], at[1], 0] } : {}), tol: 0.05 }, faces: { min: 2 * Math.ceil(W / sp - 1e-9) * Math.ceil(D / sp - 1e-9), max: 2 * Math.ceil(W / sp - 1e-9) * Math.ceil(D / sp - 1e-9) } } };
});
F("terrain", "hill", 70, "medium", (r) => {
  const fx = fxTerrain(r), sp = fx.spacing;
  const h = r.pick([0.5, 1, 1.5, 2, 3, 4, -0.5, -1, -2]), rad = r.pick([2, 3, 4, 5, 6]);
  const px = r.int(Math.ceil(rad), Math.floor(fx.W - rad)), py = r.int(Math.ceil(rad), Math.floor(fx.D - rad));
  if (px - rad < 0 || py - rad < 0) return null;
  const word = h > 0 ? r.pick(["raise a hill", "make a mound", "push up a bump", "build a rise"]) : r.pick(["dig a hollow", "make a dip", "scoop out a pond basin", "sink a depression"]);
  const ah = metric(r, Math.abs(h));
  const request = r.pick([`${word} ${ah} ${h > 0 ? "high" : "deep"} with a radius of ${metric(r, rad)} at (${px}, ${py}) on the terrain`, `on the terrain, ${word}: ${ah} ${h > 0 ? "tall" : "down"}, ${metric(r, rad)} radius, centered at x ${px}, y ${py}`, `smoove ${h > 0 ? "up" : "down"} ${ah} around (${px}, ${py}), radius ${metric(r, rad)}`]);
  return { fx, request, commands: [{ cmd: "smoove", group: "@terrain", at: [px, py, 0], radius: rad, height: h }], check: { bbox: { [h > 0 ? "max" : "min"]: [null, null, h], size: [fx.W, fx.D, null], tol: 0.06 } } };
});
F("terrain", "scratch_hill", 40, "hard", (r) => {
  const W = r.pick([10, 12, 16, 20]), D = r.pick([10, 12, 16]), h = r.pick([1, 1.5, 2, 3]), rad = r.pick([3, 4, 5]);
  const px = r.int(rad, W - rad), py = r.int(rad, D - rad);
  const request = r.pick([`a ${W} by ${D} m flat terrain with a ${metric(r, h)} high hill of radius ${metric(r, rad)} at (${px}, ${py})`, `make a ${W}x${D} sandbox, then raise a ${metric(r, rad)} wide round hill ${metric(r, h)} tall at x ${px}, y ${py}`]);
  return { fx: null, request, commands: [{ cmd: "terrain_grid", width: W, depth: D, as: "ground" }, { cmd: "smoove", group: "@ground", at: [px, py, 0], radius: rad, height: h }], check: { bbox: { size: [W, D, h], tol: 0.06 } } };
});
F("terrain", "stamp", 45, "medium", (r) => {
  const t = fxTerrain(r), fw = r.pick([2, 3, 4]), fd = r.pick([2, 3, 4]), x0 = r.int(2, t.W - fw - 2), y0 = r.int(2, t.D - fd - 2), z = r.pick([-1, -0.5, -2, -1.5]);
  const setup = [...t.setup, { cmd: "rect", from: [x0, y0, z], to: [x0 + fw, y0 + fd, z], as: "pad" }];
  const fx = { kind: "stampt", setup, desc: t.desc + ` @pad is a flat ${fw} by ${fd} m rectangle at z ${fmt(z)} (x ${x0}..${x0 + fw}, y ${y0}..${y0 + fd}), the footprint of a building.` };
  const off = r.pick([null, 1, 2, 0.5]);
  const request = r.pick([`level a building pad into the terrain under @pad${off ? `, sloping out ${metric(r, off)}` : ""}`, `stamp the footprint into the terrain${off ? ` with a ${metric(r, off)} slope around it` : ""}`, `cut a flat pad for the building into the ground at the footprint's height${off ? `, easing out over ${metric(r, off)}` : ""}`]);
  return { fx, request, commands: [{ cmd: "stamp", group: "@terrain", face: "@pad", ...(off ? { offset: off } : {}) }], check: { has_face: [{ normal: [0, 0, 1], z: [z - 0.1, z + 0.1], group: "terrain", min: 8 }] } };
});
F("terrain", "drape", 30, "hard", (r) => {
  const t = fxTerrain(r), rad = 3, px = r.int(4, t.W - 4), py = r.int(4, t.D - 4);
  const x1 = r.int(1, 3) + 0.5, y1 = r.int(1, 3) + 0.5, x2 = r.int(Math.ceil(t.W / 2), t.W - 1) + 0.5, y2 = r.int(Math.ceil(t.D / 2), t.D - 1) + 0.25;
  const setup = [...t.setup, { cmd: "smoove", group: "@terrain", at: [px, py, 0], radius: rad, height: 2 }, { cmd: "line", points: [[x1, y1, 0], [x2, y2, 0]], as: "road" }];
  const fx = { kind: "draped", setup, desc: t.desc + ` A hill (2 m high) was raised near (${px}, ${py}). @road is a straight line from (${fmt(x1)}, ${fmt(y1)}) to (${fmt(x2)}, ${fmt(y2)}) drawn at z 0.` };
  const request = r.pick(["drape the road onto the terrain", "lay the @road line over the ground so it follows the hills", "project the road line onto the terrain surface", "drape @road on the terrain"]);
  const base = 2 * t.W * t.D;
  return { fx, request, commands: [{ cmd: "drape", group: "@terrain", ids: ["@road"] }], check: { faces: { min: base + 4 } } };
});
F("terrain", "contours", 45, "hard", (r) => {
  const k = r.int(2, 4), L = r.step(6, 16, 2), gap = r.pick([3, 4, 5]), step = r.pick([1, 1, 2, 0.5]);
  const lines = [], cmds = [];
  for (let i = 0; i < k; i++) { const z = r4(i * step + (r.chance(0.3) ? 0 : 0)), y = i * gap; lines.push({ z, y }); cmds.push({ cmd: "line", points: [[0, y, z], [L, y, z]], as: `c${i + 1}` }); }
  const top = lines.at(-1).z, Y = (k - 1) * gap;
  const sp = r.pick([1, 2, null].filter((s) => s === null || s <= gap));
  const useFx = r.chance(0.45), ids = lines.map((_, i) => `@c${i + 1}`);
  const cmdT = { cmd: "terrain_from_contours", ids, ...(sp ? { spacing: sp } : {}) };
  const descLines = lines.map((l, i) => `@c${i + 1} (z ${fmt(l.z)}, at y ${fmt(l.y)})`).join(", ");
  const check = { bbox: { size: [L, Y, top], tol: 0.1 }, groups: { name: "terrain", min: 1 } };
  if (useFx) return { fx: { kind: "contours" + k, setup: cmds, desc: `The model has ${k} straight contour lines, each ${fmt(L)} m long along x from x = 0 and at its own height: ${descLines}.` }, request: r.pick(["turn the contour lines into a terrain", `build terrain from the contours${sp ? ` with a ${sp} m grid` : ""}`, "make a landscape surface out of these contour lines"]), commands: [cmdT], check };
  const ptxt = lines.map((l) => `${fmt(l.z)} m at y = ${fmt(l.y)}`).join(", ");
  return { fx: null, request: r.pick([`terrain from contours: straight contour lines ${fmt(L)} m long starting at x = 0, at heights ${ptxt}${sp ? `, grid ${sp} m` : ""}`, `draw contour lines ${fmt(L)} m long along x (${ptxt}) and make a terrain from them`]), commands: [...cmds, cmdT], check };
});
