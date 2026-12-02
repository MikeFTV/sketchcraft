// v6 "model" area templates: the modeling and mesh-editing commands v5 did not teach (lib/spec_v6_model.mjs): polygons, spline,
// bezier, make_faces, flatten, loft, edit/close, components, lock, select_loop/ring/grow, connected, same_as, insert_loop, inset,
// extrude_faces, thicken, joint_pushpull, merge_vertices, merge_by_distance, collapse_edge, dissolve, knife, flip_edge,
// round_corner, subd, cage_edit, make_unique, deform, orient_faces. Same contract as templates_v5.mjs: each template samples
// parameters and returns {fx, request, commands, check}; the check is computed from the INTENT's numbers and gen_data.mjs
// verifies every pair in the engine. Edge commands need edge names, which the state line gives (@top_front, @corner ...).
import { fmt, len, metric, r4, W } from "./templates.mjs";
import { HNAMES } from "./templates_v4.mjs";
import { edgedAt, twoAt, compAt } from "./templates_v5.mjs";

export const V6_MODEL = [];
const F = (family, name, weight, tier, fn) => V6_MODEL.push({ name: `v6model_${family}_${name}`, family: `v6model_${family}`, tier, cat: "v6", weight, fn });
const PI = Math.PI;
const P2 = (r, [x, y]) => r.pick([`(${fmt(x)}, ${fmt(y)})`, `(${fmt(x)}, ${fmt(y)})`, `x ${fmt(x)}, y ${fmt(y)}`, `${fmt(x)},${fmt(y)}`]);
const P3 = (r, [x, y, z]) => r.pick([`(${fmt(x)}, ${fmt(y)}, ${fmt(z)})`, `x ${fmt(x)}, y ${fmt(y)}, z ${fmt(z)}`]);
const shoelace = (pts) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const dim = (r, lo, hi, step = 0.5) => len(r, lo, hi, { step });
const pol = (...a) => ({ op: "approx", ...a });
const infoP = (...expect) => ({ cmd: { cmd: "info" }, expect });
const docP = (...expect) => ({ doc: true, expect });
const UP = [0, 0, 1];

// ---------------------------------------------------------------- fixtures (the state line is what the app would write)
const loose = (faces, w, d, h) => `Loose (ungrouped) geometry, ${faces} faces, ${fmt(w)} m (x) by ${fmt(d)} m (y) by ${fmt(h)} m tall, one corner at (0, 0, 0). @loose is all of it; @top is its top face.`;
/** a loose flat rectangle on the ground; its face is @top */
export function plateAt(w, d) {
  return { kind: "v6plate", w, d, setup: [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "top" }], desc: loose(1, w, d, 0), trusted: true };
}
/** a loose box (no group); its top face is @top */
export function slabAt(w, d, h) {
  return { kind: "v6slab", w, d, h, setup: [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: h, as: "top" }], desc: loose(6, w, d, h), trusted: true };
}
const NAMES = ["house", "shed", "cabin", "garage", "studio", "barn", "kiosk", "annex", "office", "cottage", "bunker", "bench", "crate", "plinth"];
export const fxEd = (r, name = r.pick(NAMES)) => edgedAt(name, r.step(2.5, 9, 0.5), r.step(2, 7, 0.5), r.step(2, 5, 0.5));
const note = (fx, text, extra = []) => ({ ...fx, kind: fx.kind + "+", setup: [...fx.setup, ...extra], desc: fx.desc + " " + text });
const verb = (r, ...a) => r.pick(a);

// ================================================================ curves
F("curve", "polygons", 150, "medium", (r) => {
  const k = r.int(2, 4), items = [], want = [], parts = [];
  let x = r.step(-4, 2, 1);
  for (let i = 0; i < k; i++) {
    const y = r.step(-3, 3, 1);
    if (r.chance(0.3)) { // a right triangle
      const a = r.step(1, 4, 0.5), b = r.step(1, 4, 0.5);
      items.push([[x, y, 0], [r4(x + a), y, 0], [x, r4(y + b), 0]]); want.push(r4((a * b) / 2)); parts.push(`a triangle with corners ${P2(r, [x, y])}, ${P2(r, [r4(x + a), y])} and ${P2(r, [x, r4(y + b)])}`);
      x = r4(x + a + 1);
    } else {
      const a = r.step(1, 4, 0.5), b = r.step(1, 4, 0.5);
      items.push([[x, y, 0], [r4(x + a), y, 0], [r4(x + a), r4(y + b), 0], [x, r4(y + b), 0]]); want.push(r4(a * b)); parts.push(`a ${fmt(a)} by ${fmt(b)} rectangle from ${P2(r, [x, y])}`);
      x = r4(x + a + 1);
    }
  }
  const list = parts.join("; ");
  const request = r.pick([`draw ${k} separate flat shapes on the ground in one go: ${list}`, `lay out these ${k} polygons: ${list}`, `make all of these as faces at once: ${list}`, `${W[k]} flat pieces, ${list}`]);
  return { fx: null, request, commands: [{ cmd: "polygons", items }], check: { faces: { min: k, max: k }, has_face: want.map((area) => ({ normal: UP, normal_abs: true, area })) } };
});

F("curve", "spline_open", 130, "medium", (r) => {
  const n = r.int(4, 6), x0 = r.step(-3, 3, 1), dx = r.step(1.5, 3, 0.5), pts = [];
  for (let i = 0; i < n; i++) pts.push([r4(x0 + i * dx), i % 2 ? r.step(1, 2, 0.5) : r.step(-0.5, 0.5, 0.5), 0]);
  const list = pts.map((p) => P2(r, p)).join(", ");
  const request = r.pick([`draw a smooth curve through ${list}`, `spline through ${list}`, `a flowing line that passes through these points: ${list}`, `I need a curved path going through ${list}`, `${verb(r, "make", "draw", "sketch")} a smooth spline ${verb(r, "via", "through")} ${list}`]);
  return { fx: null, request, commands: [{ cmd: "spline", points: pts }], check: { bbox: { min: [pts[0][0], null, 0], max: [pts.at(-1)[0], null, 0], tol: 0.06 }, faces: { max: 0 } } };
});
F("curve", "spline_loop", 90, "medium", (r) => {
  const cx = r.step(-2, 4, 1), cy = r.step(-2, 4, 1), a = r.step(2, 4, 0.5), b = r.step(1.5, 3.5, 0.5), n = r.pick([4, 4, 6, 8]);
  const pts = Array.from({ length: n }, (_, i) => [r4(cx + a * Math.cos((2 * PI * i) / n)), r4(cy + b * Math.sin((2 * PI * i) / n)), 0]);
  const list = pts.map((p) => P2(r, p)).join(", ");
  const area = shoelace(pts);
  const request = r.pick([`draw a smooth closed shape through the points ${list}`, `a rounded blob outline that goes through ${list} and closes on itself`, `closed spline through ${list}`, `make a smooth loop through ${list}, filled`]);
  return { fx: null, request, commands: [{ cmd: "spline", points: pts, closed: true }], check: { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: r4(area * 1.15), tol: area * 0.3 }] } };
});

const bez = (p, t) => { const u = 1 - t; return [0, 1].map((i) => u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i]); };
const bbox2 = (cubics) => { const xs = [], ys = []; for (const c of cubics) for (let k = 0; k <= 200; k++) { const q = bez(c, k / 200); xs.push(q[0]); ys.push(q[1]); } return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] }; };
F("curve", "bezier", 130, "hard", (r) => {
  const x0 = r.step(-3, 2, 1), y0 = r.step(-2, 2, 1), L = r.step(3, 7, 1), h1 = r.step(1, 3, 0.5), h2 = r.step(1, 3, 0.5);
  const p = [[x0, y0, 0], [r4(x0 + L * 0.25), r4(y0 + h1), 0], [r4(x0 + L * 0.75), r4(y0 - h2), 0], [r4(x0 + L), y0, 0]];
  let pts = p, cubics = [p];
  let extra = "";
  if (r.chance(0.35)) { // a second piece
    const q = [[r4(x0 + L + L * 0.25), r4(y0 + h2), 0], [r4(x0 + L + L * 0.75), r4(y0 + h1), 0], [r4(x0 + 2 * L), y0, 0]];
    pts = [...p, ...q]; cubics = [p, [p[3], ...q]];
    extra = ` then a second piece with handles ${P2(r, q[0])} and ${P2(r, q[1])} ending at ${P2(r, q[2])}`;
  }
  const bb = bbox2(cubics.map((c) => c.map((q) => [q[0], q[1]])));
  const request = r.pick([
    `a cubic bezier from ${P2(r, p[0])} with handles at ${P2(r, p[1])} and ${P2(r, p[2])}, ending at ${P2(r, p[3])}${extra}`,
    `draw a bezier curve: anchor ${P2(r, p[0])}, handle ${P2(r, p[1])}, handle ${P2(r, p[2])}, anchor ${P2(r, p[3])}${extra}`,
    `bezier curve starting at ${P2(r, p[0])} and finishing at ${P2(r, p[3])}, control points ${P2(r, p[1])} and ${P2(r, p[2])}${extra}`,
  ]);
  return { fx: null, request, commands: [{ cmd: "bezier", points: pts }], check: { bbox: { min: [r4(bb.min[0]), r4(bb.min[1]), 0], max: [r4(bb.max[0]), r4(bb.max[1]), 0], tol: 0.12 }, faces: { max: 0 } } };
});
F("curve", "bezier_closed", 40, "hard", (r) => {
  const x0 = r.step(-2, 2, 1), y0 = r.step(-2, 2, 1), s = r.step(2, 4, 0.5);
  const a = [x0, y0, 0], b = [r4(x0 + s), y0, 0], hs = [[r4(x0 + s * 1.3), r4(y0 + s * 0.2), 0], [r4(x0 + s * 1.3), r4(y0 + s), 0]], back = [[r4(x0 + s * 0.5), r4(y0 + s * 1.3), 0], [x0, r4(y0 + s * 0.6), 0]];
  const pts = [a, hs[0], hs[1], [r4(x0 + s * 0.5), r4(y0 + s * 1.1), 0], back[0], back[1], a];
  const request = r.pick([`a closed bezier petal: anchors ${P2(r, a)} and ${P2(r, pts[3])}, the first piece with handles ${P2(r, pts[1])} and ${P2(r, pts[2])}, the second with handles ${P2(r, pts[4])} and ${P2(r, pts[5])}, back to the start`, `draw a closed two-piece bezier shape: ${pts.map((p) => P2(r, p)).join(" -> ")}`]);
  return { fx: null, request, commands: [{ cmd: "bezier", points: pts, closed: true }], check: { faces: { min: 1, max: 1 } } };
});

// make_faces: an outline with no face (a face was drawn then deleted, leaving its edges)
export const outline = (w, d, hole) => {
  const setup = [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "o" }];
  if (hole) setup.push({ cmd: "rect", from: [hole.x, hole.y, 0], to: [r4(hole.x + hole.w), r4(hole.y + hole.d), 0], as: "i" });
  setup.push({ cmd: "delete", ids: hole ? ["@o", "@i"] : ["@o"] });
  const desc = hole
    ? `Loose edges, no faces: the outline of a ${fmt(w)} m (x) by ${fmt(d)} m (y) rectangle on the ground with one corner at the origin, and inside it the outline of a ${fmt(hole.w)} by ${fmt(hole.d)} m rectangle whose corner is at (${fmt(hole.x)}, ${fmt(hole.y)}).`
    : `Loose edges, no faces: the outline of a ${fmt(w)} m (x) by ${fmt(d)} m (y) rectangle on the ground with one corner at the origin.`;
  return { kind: hole ? "v6outline2" : "v6outline", w, d, setup, desc, trusted: true };
};
F("curve", "make_faces", 130, "medium", (r) => {
  const w = r.step(2, 8, 0.5), d = r.step(2, 6, 0.5);
  const request = r.pick(["fill in the outline with a face", "the edges are open, make a face from them", "close the loops", "turn this outline into a surface", "make faces out of the loose lines", "cover the outline"]);
  return { fx: outline(w, d), request, commands: [{ cmd: "make_faces" }], check: { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: r4(w * d) }] } };
});
F("curve", "make_faces_hole", 90, "hard", (r) => {
  const w = r.step(4, 9, 0.5), d = r.step(4, 7, 0.5), hw = r.step(1, w - 2, 0.5), hd = r.step(1, d - 2, 0.5);
  const hole = { x: r4((w - hw) / 2), y: r4((d - hd) / 2), w: hw, d: hd };
  const open = r.chance(0.5);
  const request = open ? r.pick(["fill the outline but leave the inner rectangle open like a hole", "make a face of the big outline with a real hole where the small one is", "close the loops, and keep the middle empty"]) : r.pick(["close all the loops with faces", "make faces from the outlines, the small one inside the big one too", "fill in everything that is closed"]);
  const area = r4(w * d - hw * hd);
  return { fx: outline(w, d, hole), request, commands: [{ cmd: "make_faces", ...(open ? { open_holes: true } : {}) }], check: open ? { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area }] } : { faces: { min: 2, max: 2 }, has_face: [{ normal: UP, normal_abs: true, area }, { normal: UP, normal_abs: true, area: r4(hw * hd) }] } };
});
F("curve", "make_faces_ell", 50, "hard", (r) => {
  const a = r.step(4, 8, 1), b = r.step(3, 6, 1), t = r.step(1, 2, 0.5);
  const pts = [[0, 0, 0], [a, 0, 0], [a, t, 0], [t, t, 0], [t, b, 0], [0, b, 0]];
  const fx = { kind: "v6outline_l", setup: [{ cmd: "polygon", points: pts, as: "o" }, { cmd: "delete", ids: ["@o"] }], desc: `Loose edges, no faces: the outline of an L-shaped plate on the ground: one leg ${fmt(a)} m long along x, the other ${fmt(b)} m long along y, both ${fmt(t)} m wide, the corner of the L at the origin.`, trusted: true };
  return { fx, request: r.pick(["put a face on the L outline", "make this an actual surface", "close it up"]), commands: [{ cmd: "make_faces" }], check: { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: r4(shoelace(pts)) }] } };
});

F("curve", "flatten", 110, "medium", (r) => {
  const fx = fxEd(r), z = r4(r.step(0.5, fx.h - 0.5, 0.5)), L = dim(r, z, z, 0.5);
  const request = r.pick([`flatten the top of the ${fx.name} to ${metric(r, z)}`, `bring the top face down to a height of ${metric(r, z)}`, `level the roof of the ${fx.name} at z = ${fmt(z)}`, `make the ${fx.name} only ${metric(r, z)} high by flattening its top face`, `drop the top to ${metric(r, z)}`]);
  return { fx, request, commands: [{ cmd: "flatten", ids: ["@top"], z }], check: { bbox: { size: [fx.w, fx.d, z], tol: 0.05 }, has_face: [{ normal: UP, area: r4(fx.w * fx.d), z: [z - 0.05, z + 0.05] }] } };
});
F("curve", "flatten_raise", 40, "medium", (r) => {
  const fx = fxEd(r), z = r4(fx.h + r.step(0.5, 2, 0.5));
  return { fx, request: r.pick([`raise the top of the ${fx.name} to ${metric(r, z)}`, `set the top face at z = ${fmt(z)}`, `lift the roof face up to a height of ${metric(r, z)}`]), commands: [{ cmd: "flatten", ids: ["@top"], z }], check: { bbox: { size: [fx.w, fx.d, z] } } };
});

// ================================================================ loft
const ring = (n, cx, cy, z, a, b) => Array.from({ length: n }, (_, i) => [r4(cx + a * Math.cos((2 * PI * i) / n + PI / 4 * (n === 4 ? 1 : 0))), r4(cy + b * Math.sin((2 * PI * i) / n + PI / 4 * (n === 4 ? 1 : 0))), z]);
export const sq = (cx, cy, z, a, b) => [[r4(cx - a / 2), r4(cy - b / 2), z], [r4(cx + a / 2), r4(cy - b / 2), z], [r4(cx + a / 2), r4(cy + b / 2), z], [r4(cx - a / 2), r4(cy + b / 2), z]];
F("loft", "squares", 160, "hard", (r) => {
  const a1 = r.step(2, 6, 0.5), b1 = r.step(2, 5, 0.5), a2 = r.step(0.5, a1 - 0.5, 0.5), b2 = r.step(0.5, b1 - 0.5, 0.5), H = r.step(1.5, 5, 0.5);
  const seg = r.chance(0.35) ? r.pick([2, 3, 4, 6, 10, 12]) : null, caps = r.chance(0.8), smooth = r.chance(0.8);
  const prof = [{ points: sq(0, 0, 0, a1, b1), closed: true }, { points: sq(0, 0, H, a2, b2), closed: true }];
  const cmd = { cmd: "loft", profiles: prof, ...(seg ? { segments: seg } : {}), ...(smooth ? {} : { smooth: false }), ...(caps ? {} : { caps: false }) };
  const s = seg || 8;
  const request = `loft a ${fmt(a1)} by ${fmt(b1)} rectangle on the ground, centered on the origin, up to a ${fmt(a2)} by ${fmt(b2)} rectangle ${fmt(H)} m above it${seg ? `, ${seg} steps` : ""}${caps ? "" : ", leave the ends open"}${smooth ? "" : ", straight sides"}`;
  const alt = r.pick([`make a tapered solid: ${fmt(a1)} x ${fmt(b1)} at the bottom (centered at the origin), ${fmt(a2)} x ${fmt(b2)} at height ${fmt(H)}${seg ? `, with ${seg} segments` : ""}${caps ? "" : ", no caps"}${smooth ? "" : ", not smooth"}`, request]);
  return { fx: null, request: alt, commands: [cmd], check: { groups: { n: 1 }, bbox: { size: [a1, b1, H], tol: 0.05 }, faces: { min: 4 * s + (caps ? 2 : 0), max: 4 * s + (caps ? 2 : 0) } } };
});
F("loft", "polys", 70, "hard", (r) => {
  const n = r.pick([3, 5, 6, 8]), R1 = r.step(1.5, 3, 0.5), R2 = r.step(0.5, 1.4, 0.5), H = r.step(2, 5, 0.5);
  const nm = { 3: "triangle", 5: "pentagon", 6: "hexagon", 8: "octagon" }[n];
  const p1 = ring(n, 0, 0, 0, R1, R1), p2 = ring(n, 0, 0, H, R2, R2);
  const request = r.pick([`loft a regular ${nm} with corners on a ${fmt(R1)} m radius circle at the ground to a smaller one of radius ${fmt(R2)} at ${fmt(H)} m high, both around the origin, first corner pointing east`, `a ${nm} tower that narrows: ${nm} of circumradius ${fmt(R1)} at z 0, ${nm} of circumradius ${fmt(R2)} at z ${fmt(H)}, centered on the origin and starting at the east, joined by a loft`]);
  return { fx: null, request, commands: [{ cmd: "loft", profiles: [{ points: p1, closed: true }, { points: p2, closed: true }] }], check: { groups: { n: 1 }, bbox: { size: [null, null, H] }, faces: { min: n * 8 + 2 } } };
});
F("loft", "faces", 110, "hard", (r) => {
  const w = r.step(2, 5, 0.5), d = r.step(2, 5, 0.5), R = r.step(0.5, 1.5, 0.25), H = r.step(2, 5, 0.5);
  const fx = { kind: "v6loftfaces", w, d, R, H, setup: [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "lower" }, { cmd: "circle", center: [r4(w / 2), r4(d / 2), H], radius: R, as: "upper" }], desc: `Loose geometry on its own: @lower is a ${fmt(w)} m (x) by ${fmt(d)} m (y) rectangle face on the ground, one corner at the origin; @upper is a circle face of radius ${fmt(R)} m centered above its middle at height ${fmt(H)} m.`, trusted: true };
  const nm = r.pick(["vase", "funnel", "chimney", "duct", "adapter"]);
  const withName = r.chance(0.5);
  const request = r.pick([`loft between @lower and @upper${withName ? ` and call it ${nm}` : ""}`, `blend the rectangle into the circle with a loft${withName ? `, name it ${nm}` : ""}`, `make a transition piece from the lower face up to the upper circle${withName ? ` called ${nm}` : ""}`]);
  return { fx, request, commands: [{ cmd: "loft", profiles: ["@lower", "@upper"], ...(withName ? { name: nm } : {}) }], check: { groups: { n: 1, ...(withName ? { name: nm } : {}) }, bbox: { size: [Math.max(w, 2 * R), Math.max(d, 2 * R), H], tol: 0.1 }, faces: { min: 30 } } };
});
F("loft", "edit", 80, "hard", (r) => {
  const a1 = r.step(2, 5, 0.5), a2 = r.step(0.5, a1 - 0.5, 0.5), H = r.step(2, 4, 0.5), name = r.pick(["hopper", "funnel", "taper", "chute"]);
  const prof = [{ points: sq(0, 0, 0, a1, a1), closed: true }, { points: sq(0, 0, H, a2, a2), closed: true }];
  const fx = { kind: "v6loft", name, setup: [{ cmd: "loft", profiles: prof, name, as: name }], desc: `@${name} is a loft group named "${name}": a ${fmt(a1)} m square at the ground blending to a ${fmt(a2)} m square ${fmt(H)} m up, centered on the origin (8 steps, smooth, with caps).`, trusted: true };
  const seg = r.pick([2, 3, 4, 5, 6]), mode = r.pick(["seg", "sharp", "open", "both"]);
  const cmd = { cmd: "loft", group: `@${name}`, ...(mode === "seg" || mode === "both" ? { segments: seg } : {}), ...(mode === "sharp" || mode === "both" ? { smooth: false } : {}), ...(mode === "open" ? { caps: false } : {}) };
  const s = mode === "seg" || mode === "both" ? seg : 8, caps = mode !== "open";
  const request = { seg: `change the ${name} loft to ${seg} steps`, sharp: `make the ${name} loft straight instead of smooth`, open: `take the end caps off the ${name}`, both: `rebuild the ${name} with ${seg} steps and no smoothing` }[mode];
  return { fx, request, commands: [cmd], check: { groups: { n: 1 }, faces: { min: 4 * s + (caps ? 2 : 0), max: 4 * s + (caps ? 2 : 0) }, bbox: { size: [a1, a1, H] } } };
});

// ================================================================ edit / close / lock
F("edit", "add_inside", 110, "hard", (r) => {
  const fx = fxEd(r), s = r.step(0.5, Math.min(1.5, fx.w - 1), 0.5), e = r.step(0.5, 2, 0.5);
  const request = r.pick([`open the ${fx.name} for editing, add a ${fmt(s)} m square chimney ${metric(r, e)} tall on its roof at the origin corner, and close it`, `inside the ${fx.name}: build a ${fmt(s)} by ${fmt(s)} block ${metric(r, e)} high on top, starting at the top's south-west corner, then finish editing`, `edit the ${fx.name} and put a small ${fmt(s)} m stub on top of it, ${fmt(e)} m tall, then close`]);
  return { fx, request, commands: [{ cmd: "edit", id: `@${fx.name}` }, { cmd: "rect", from: [0, 0, fx.h], to: [s, s, fx.h], as: "stub" }, { cmd: "pushpull", face: "@stub", distance: e }, { cmd: "close" }], check: { parts: [{ name: fx.name, size: [fx.w, fx.d, r4(fx.h + e)], tol: 0.06 }], probes: [infoP({ path: "active_group", op: "null" })] } };
});
F("edit", "open", 70, "easy", (r) => {
  const fx = fxEd(r);
  return { fx, request: r.pick([`open the ${fx.name} for editing`, `let me edit the ${fx.name}`, `enter the ${fx.name} group`, `edit ${fx.name}`, `go inside the ${fx.name}`]), commands: [{ cmd: "edit", id: `@${fx.name}` }], check: { probes: [infoP({ path: "active_group", op: "nonnull" })] } };
});
F("edit", "close", 60, "easy", (r) => {
  const fx = note(fxEd(r), "", []);
  fx.setup = [...fx.setup, { cmd: "edit", id: `@${fx.name}` }];
  fx.desc = fx.desc.trim() + ` The group "${fx.name}" is open for editing right now.`;
  return { fx, request: r.pick(["I'm done editing", "close the group", "exit the group", "finish editing", "leave the group I'm in", "stop editing"]), commands: [{ cmd: "close" }], check: { probes: [infoP({ path: "active_group", op: "null" })] } };
});
F("edit", "lock_one", 80, "easy", (r) => {
  const fx = fxEd(r);
  return { fx, request: r.pick([`lock the ${fx.name}`, `don't let me move the ${fx.name} by accident, lock it`, `lock ${fx.name} so it can't be edited`, `freeze the ${fx.name} in place`]), commands: [{ cmd: "lock", ids: [`@${fx.name}`], locked: true }], check: { probes: [docP({ path: "locked", op: "eq", value: [fx.name] })] } };
});
F("edit", "unlock", 50, "easy", (r) => {
  const fx = fxEd(r);
  const f2 = note(fx, `The ${fx.name} is locked.`, [{ cmd: "lock", ids: [`@${fx.name}`], locked: true }]);
  return { fx: f2, request: r.pick([`unlock the ${fx.name}`, `I need to move the ${fx.name}, it's locked`, `release the lock on the ${fx.name}`, `make the ${fx.name} editable again`]), commands: [{ cmd: "lock", ids: [`@${fx.name}`], locked: false }], check: { probes: [docP({ path: "locked", op: "len", value: 0 })] } };
});
F("edit", "lock_two", 40, "medium", (r) => {
  const n = r.shuffle(["block", "box", "slab", "base", "tower", "wing", "post"]).slice(0, 2);
  const fx = twoAt(n[0], n[1], r.step(2, 5, 0.5), r.step(1.5, 4, 0.5), r.step(1.5, 4, 0.5), r.step(1, 1.5, 0.5));
  return { fx, request: r.pick([`lock both the ${n[0]} and the ${n[1]}`, `lock everything so nothing moves: ${n[0]} and ${n[1]}`, `lock the ${n[0]} and ${n[1]} groups`]), commands: [{ cmd: "lock", ids: [`@${n[0]}`, `@${n[1]}`], locked: true }], check: { probes: [docP({ path: "locked", op: "eq", value: [...n].sort() })] } };
});

// ================================================================ questions
F("ask", "components", 60, "easy", (r) => {
  const fx = r.chance(0.7) ? compAt(r.pick(["chair", "stool", "crate", "planter", "table", "locker", "pillar"]), r.pick([0.5, 0.6, 0.8, 1]), r.step(2, 5, 0.5)) : null;
  return { fx, request: r.pick(["what components are in the model?", "list my components", "which components do I have and how many are placed?", "show the component library", "do I have any components?"]), commands: [{ cmd: "components" }], check: { readonly: true } };
});
F("ask", "loop", 70, "medium", (r) => {
  const fx = fxEd(r), e = r.pick(["top_front", "top_back", "top_east", "top_west"]);
  const side = { top_front: "front", top_back: "back", top_east: "east", top_west: "west" }[e];
  const tw = r.chance(0.3);
  const cmd = { cmd: "select_loop", edge: `@${e}`, ...(tw ? { toward: [0, 0, 1] } : {}) };
  return { fx, request: r.pick([`which edges make up the loop through the ${side} top edge?`, `select the edge loop around the top edge on the ${side}`, `show me the edge loop that goes through @${e}`, `what is the outline of the face beside the ${side} top edge?`]), commands: [cmd], check: { readonly: true } };
});
F("ask", "ring", 50, "medium", (r) => {
  const fx = fxEd(r), e = r.pick(["corner", "top_front", "top_east"]);
  return { fx, request: r.pick([`which edges are in the ring across from the ${e.replace("_", " ")} edge?`, `select the edge ring through @${e}`, `show the edge ring for the ${e.replace("_", " ")}`]), commands: [{ cmd: "select_ring", edge: `@${e}` }], check: { readonly: true } };
});
F("ask", "grow", 60, "medium", (r) => {
  const fx = fxEd(r), steps = r.pick([null, 1, 2, 3]), shrink = r.chance(0.25);
  const nsteps = steps ? ` by ${steps} step${steps > 1 ? "s" : ""}` : "";
  const request = shrink ? r.pick([`shrink the top face selection${nsteps}`, `what is left if I shrink the selected top face${nsteps}?`]) : r.pick([`grow the selection of the top face${nsteps}`, `what do I get if I grow the top face selection${nsteps}?`, `expand the top face selection${steps ? nsteps : " once"}`]);
  return { fx, request, commands: [{ cmd: "select_grow", ids: ["@top"], ...(shrink ? { shrink: true } : {}), ...(steps ? { steps } : {}) }], check: { readonly: true } };
});
F("ask", "connected", 60, "medium", (r) => {
  const fx = fxEd(r), all = r.chance(0.4);
  const which = r.pick(["top", "front", "side"]);
  return { fx, request: all ? r.pick([`select everything connected to the ${which} face`, `triple-click the ${which} face: what is attached to it?`, `what is the whole thing the ${which} face belongs to, edges and faces?`]) : r.pick([`which edges surround the ${which} face?`, `double-click the ${which} face: what edges does it have?`, `list the edges of the ${which} face`]), commands: [{ cmd: "connected", id: `@${which}`, ...(all ? { all: true } : {}) }], check: { readonly: true } };
});
F("ask", "same_material", 40, "medium", (r) => {
  const w = r.step(2, 6, 0.5), d = r.step(2, 5, 0.5), col = r.pick([[[1, 0, 0], "#ff0000", "red"], [[0, 0, 1], "#0000ff", "blue"], [[0, 1, 0], "#00ff00", "green"], [[1, 1, 0], "#ffff00", "yellow"]]);
  const fx = { ...slabAt(w, d, r.step(1, 3, 0.5)) }; fx.kind = "v6slab_painted"; fx.setup = [...fx.setup, { cmd: "paint", ids: ["@top"], color: col[0] }];
  fx.desc += ` The top face is painted ${col[2]} (material "${col[1]}").`;
  return { fx, request: r.pick([`which faces are painted ${col[2]}?`, `select everything with the same material as the top`, `find all the faces that share the top face's paint`]), commands: [{ cmd: "same_as", by: "material", material: col[1] }], check: { readonly: true } };
});
F("ask", "same_tag", 40, "medium", (r) => {
  const n = r.shuffle(["block", "box", "slab", "base", "tower", "wing", "post"]).slice(0, 2), tag = r.pick(["walls", "furniture", "structure", "outside", "level1"]);
  const fx = note(twoAt(n[0], n[1], r.step(2, 5, 0.5), r.step(1.5, 4, 0.5), r.step(1.5, 4, 0.5), r.step(1, 1.5, 0.5)), `Both groups are on the tag "${tag}".`, [{ cmd: "tag", ids: [`@${n[0]}`, `@${n[1]}`], tag }]);
  return { fx, request: r.pick([`which groups are on the ${tag} tag?`, `select everything tagged ${tag}`, `what is on tag ${tag}?`]), commands: [{ cmd: "same_as", by: "tag", tag }], check: { readonly: true } };
});

// ================================================================ mesh edits
F("mesh", "insert_loop", 150, "medium", (r) => {
  const fx = fxEd(r), e = r.pick(["corner", "top_front", "top_back", "top_east", "top_west"]), count = r.pick([1, 1, 2, 3, 4]);
  const where = { corner: "the vertical corner edge", top_front: "the front top edge", top_back: "the back top edge", top_east: "the east top edge", top_west: "the west top edge" }[e];
  const useT = count === 1 && r.chance(0.35), t = r.pick([0.25, 0.3, 0.5, 0.75]);
  const cmd = { cmd: "insert_loop", edge: `@${e}`, ...(useT ? { t } : count > 1 ? { count } : {}) };
  const request = useT ? r.pick([`cut an edge loop across ${where} at ${Math.round(t * 100)} percent of its length`, `add one loop through ${where}, ${fmt(t)} of the way along`]) : count === 1 ? r.pick([`add an edge loop through ${where}`, `insert a loop at ${where}`, `cut one loop around the ${fx.name} through ${where}`]) : r.pick([`add ${count} evenly spaced loops through ${where}`, `insert ${count} edge loops at ${where}`, `cut ${W[count]} loops across ${where}`]);
  return { fx, request, commands: [cmd], check: { faces: { min: 6 + 4 * (useT ? 1 : count), max: 6 + 4 * (useT ? 1 : count) }, bbox: { size: [fx.w, fx.d, fx.h] } } };
});
const inL = (r, max) => { const v = r.step(0.1, Math.max(0.2, max), 0.05); return { v: r4(v), t: r.pick([`${fmt(v * 100)} cm`, `${fmt(v)} m`, `${fmt(v * 1000)} mm`]) }; };
F("mesh", "inset", 130, "medium", (r) => {
  const w = r.step(2, 8, 0.5), d = r.step(2, 6, 0.5), solid = r.chance(0.6), h = r.step(1, 3, 0.5);
  const fx = solid ? slabAt(w, d, h) : plateAt(w, d), D = inL(r, Math.min(w, d) / 2 - 0.3);
  const dep = r.chance(0.4) ? r.pick([-0.3, -0.2, -0.1, 0.1, 0.2]) : 0;
  const cmd = { cmd: "inset", faces: ["@top"], distance: D.v, ...(dep ? { depth: dep } : {}) };
  const request = dep ? r.pick([`inset the top face by ${D.t} and push the inner part ${dep < 0 ? "down" : "up"} ${fmt(Math.abs(dep) * 100)} cm`, `make a ${dep < 0 ? "recessed" : "raised"} panel on the top: inset ${D.t}, depth ${fmt(Math.abs(dep) * 100)} cm ${dep < 0 ? "in" : "out"}`]) : r.pick([`inset the top face by ${D.t}`, `shrink the top face inward by ${D.t} leaving a border`, `make a border ${D.t} wide around the top face`, `offset a smaller face ${D.t} in from the edge of the top`]);
  const z0 = solid ? h : 0;
  const area = r4((w - 2 * D.v) * (d - 2 * D.v));
  return { fx, request, commands: [cmd], check: { faces: { min: (solid ? 6 : 1) + 4, max: (solid ? 6 : 1) + 4 }, has_face: [{ normal: UP, area, z: [z0 + dep - 0.03, z0 + dep + 0.03] }] } };
});
F("mesh", "inset_raise", 70, "hard", (r) => {
  const w = r.step(3, 8, 0.5), d = r.step(3, 6, 0.5), h = r.step(1, 3, 0.5), fx = slabAt(w, d, h), D = inL(r, 0.6), e = r.pick([0.1, 0.2, 0.3, 0.5]);
  const request = r.pick([`make a raised panel on top: inset by ${D.t}, then pull the inner face up ${fmt(e * 100)} cm`, `inset the top ${D.t} and extrude the inner part up by ${fmt(e)} m`]);
  return { fx, request, commands: [{ cmd: "inset", faces: ["@top"], distance: D.v }, { cmd: "extrude_faces", faces: ["@top"], distance: e }], check: { bbox: { size: [w, d, r4(h + e)] }, has_face: [{ normal: UP, area: r4((w - 2 * D.v) * (d - 2 * D.v)), z: [h + e - 0.03, h + e + 0.03] }] } };
});
F("mesh", "extrude_faces", 120, "medium", (r) => {
  const w = r.step(2, 8, 0.5), d = r.step(2, 6, 0.5), h = r.step(1, 3, 0.5), fx = slabAt(w, d, h), e = r.step(0.5, 3, 0.5), neg = r.chance(0.25), dist = neg ? -Math.min(e, h - 0.5) : e;
  const mode = r.pick([null, null, "region", "individual"]);
  const m = fmt(Math.abs(dist));
  const request = neg ? r.pick([`push the top face down ${metric(r, Math.abs(dist))}`, `extrude the top face inward by ${m} m`, `sink the top face ${m} m`]) : r.pick([`push up the top face ${metric(r, Math.abs(dist))}`, `extrude the top face by ${metric(r, Math.abs(dist))}`, `pull the top up by ${m} m`]);
  return { fx, request, commands: [{ cmd: "extrude_faces", faces: ["@top"], distance: r4(dist), ...(mode ? { mode } : {}) }], check: neg ? { bbox: { size: [w, d, h] }, has_face: [{ normal: UP, area: r4(w * d), z: [h + dist - 0.03, h + dist + 0.03] }] } : { bbox: { size: [w, d, r4(h + dist)] } } };
});
F("mesh", "extrude_two", 60, "hard", (r) => {
  const fx = fxEd(r), e1 = r.step(0.5, 2, 0.5), e2 = r.step(0.5, 2, 0.5);
  const request = r.pick([`pull the front face out ${metric(r, e1)} and the east face out ${metric(r, e2)}, each in its own direction`, `extrude the front and east faces individually, front ${fmt(e1)} m and east ${fmt(e2)} m`]);
  return { fx, request, commands: [{ cmd: "extrude_faces", faces: ["@front"], distance: e1, mode: "individual" }, { cmd: "extrude_faces", faces: ["@side"], distance: e2, mode: "individual" }], check: { bbox: { size: [r4(fx.w + e2), r4(fx.d + e1), fx.h] } } };
});
F("mesh", "thicken_plate", 110, "medium", (r) => {
  const w = r.step(2, 8, 0.5), d = r.step(2, 6, 0.5), fx = plateAt(w, d), t = r.pick([0.05, 0.1, 0.15, 0.2, 0.3, 0.5]), mode = r.pick(["up", "up", "down", "both"]);
  const cmd = { cmd: "thicken", faces: ["@top"], distance: mode === "down" ? -t : t, ...(mode === "both" ? { both_sides: true } : {}) };
  const request = { up: r.pick([`thicken the plate by ${fmt(t * 100)} cm`, `give the sheet ${fmt(t * 100)} cm of thickness`, `turn the flat face into a solid ${fmt(t)} m thick`]), down: r.pick([`thicken the plate ${fmt(t * 100)} cm downward`, `make it a ${fmt(t)} m slab hanging below the ground line`]), both: r.pick([`thicken the plate to ${fmt(t * 100)} cm total, half on each side`, `give the plate a ${fmt(t)} m thickness centered on where it is`]) }[mode];
  const lo = mode === "down" ? -t : mode === "both" ? -t / 2 : 0, hi = mode === "down" ? 0 : mode === "both" ? t / 2 : t;
  return { fx, request, commands: [cmd], check: { bbox: { min: [0, 0, r4(lo)], max: [w, d, r4(hi)], tol: 0.02 }, faces: { min: 6, max: 6 } } };
});
F("mesh", "thicken_group", 50, "medium", (r) => {
  const fx = fxEd(r), t = r.pick([0.1, 0.2, 0.3, 0.5]);
  return { fx, request: r.pick([`thicken the whole ${fx.name} outward by ${fmt(t * 100)} cm`, `give the ${fx.name} a shell ${fmt(t)} m thick all around`]), commands: [{ cmd: "thicken", group: `@${fx.name}`, distance: t }], check: { bbox: { min: [-t, -t, -t], max: [r4(fx.w + t), r4(fx.d + t), r4(fx.h + t)], tol: 0.03 } } };
});
F("mesh", "joint_pushpull", 100, "medium", (r) => {
  const fx = fxEd(r), e = r.step(0.5, 2.5, 0.5), neg = r.chance(0.3), dist = neg ? -Math.min(e, fx.h - 0.5) : e;
  const request = r.pick([`joint push/pull the top of the ${fx.name} ${neg ? "down" : "up"} ${metric(r, Math.abs(dist))}`, `use joint pushpull to move the top ${neg ? "in" : "out"} by ${fmt(Math.abs(dist))} m`, `raise the roof face of the ${fx.name} by ${fmt(dist)} m keeping the neighbors joined`]);
  return { fx, request, commands: [{ cmd: "joint_pushpull", faces: ["@top"], distance: r4(dist) }], check: neg ? { bbox: { size: [fx.w, fx.d, fx.h] }, has_face: [{ normal: UP, area: r4(fx.w * fx.d), z: [fx.h + dist - 0.03, fx.h + dist + 0.03] }] } : { bbox: { size: [fx.w, fx.d, r4(fx.h + dist)] } } };
});
F("mesh", "merge_vertices", 90, "medium", (r) => {
  const fx = fxEd(r), e = r.pick(["top_front", "top_back", "top_east", "top_west", "corner"]), at = r.pick([null, null, "first", "last"]);
  const nm = e.replace("_", " ");
  const request = r.pick([`merge the two end points of the ${nm} edge${at ? ` into ${at === "first" ? "the first" : "the last"} one` : ""}`, `weld the corners of the ${nm} edge together${at ? ` at its ${at} point` : ""}`, `collapse the ${nm} edge's points into a single point${at ? ` (keep the ${at})` : ""}`]);
  return { fx, request, commands: [{ cmd: "merge_vertices", ids: [`@${e}`], ...(at ? { at } : {}) }], check: { probes: [infoP({ path: "vertices", op: "eq", value: 7 })], bbox: { size: [fx.w, fx.d, fx.h], tol: 0.06 } } };
});
F("mesh", "collapse_edge", 90, "medium", (r) => {
  const fx = fxEd(r), e = r.pick(["top_front", "top_back", "top_east", "top_west", "corner"]), nm = e.replace("_", " ");
  return { fx, request: r.pick([`collapse the ${nm} edge to a point`, `shrink the ${nm} edge down to its middle`, `squash the ${nm} edge into a single vertex`]), commands: [{ cmd: "collapse_edge", edge: `@${e}` }], check: { probes: [infoP({ path: "vertices", op: "eq", value: 7 })] } };
});
F("mesh", "merge_by_distance", 90, "medium", (r) => {
  const w = r.step(2, 5, 0.5), d = r.step(1.5, 4, 0.5), gap = r.pick([0.001, 0.002, 0.004, 0.005, 0.008]);
  const fx = { kind: "v6gap", w, d, gap, setup: [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0] }, { cmd: "rect", from: [r4(w + gap), 0, 0], to: [r4(2 * w + gap), d, 0] }], desc: `Loose geometry, 2 faces: two ${fmt(w)} m (x) by ${fmt(d)} m (y) rectangles side by side on the ground; the second starts ${fmt(gap * 1000)} mm after the first one ends, so their neighbouring corners almost touch but are not joined.`, trusted: true };
  const dist = r.pick([r4(gap * 2), r4(gap * 3), 0.01, 0.01]);
  const withD = r.chance(0.85);
  const request = r.pick([`weld the points that are closer than ${dist >= 0.01 ? fmt(dist * 100) + " cm" : fmt(dist * 1000) + " mm"}`, `merge nearby vertices within ${fmt(dist * 1000)} mm`, `the two rectangles don't quite touch, merge points closer than ${fmt(dist)} m`]);
  return { fx, request: withD ? request : "clean up near-duplicate points", commands: [{ cmd: "merge_by_distance", ...(withD ? { distance: dist } : { distance: 0.01 }) }], check: { probes: [infoP({ path: "vertices", op: "eq", value: 6 })] } };
});
// a plate cut in two by a knife line, its cut named @cut (the second line draws over the existing edge)
export const cutPlate = (w, d, c, alongY) => {
  const pts = alongY ? [[c, 0, 0], [c, d, 0]] : [[0, c, 0], [w, c, 0]];
  return { kind: "v6cut", w, d, c, alongY, pts, setup: [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "knife", points: pts }, { cmd: "line", points: pts, as: "cut" }], desc: `Loose geometry, 2 faces: a ${fmt(w)} m (x) by ${fmt(d)} m (y) plate on the ground, one corner at the origin, split in two by a straight cut ${alongY ? `along y at x = ${fmt(c)}` : `along x at y = ${fmt(c)}`}. @cut is that cut edge.`, trusted: true };
};
F("mesh", "dissolve", 100, "medium", (r) => {
  const w = r.step(3, 8, 0.5), d = r.step(2, 6, 0.5), alongY = r.chance(0.5), c = alongY ? r.step(1, w - 1, 0.5) : r.step(1, d - 1, 0.5);
  return { fx: cutPlate(w, d, c, alongY), request: r.pick(["remove the cut line so it is one face again", "dissolve the cut edge", "get rid of that edge and merge the two halves", "erase the seam between the two pieces"]), commands: [{ cmd: "dissolve", ids: ["@cut"] }], check: { faces: { min: 1, max: 1 }, has_face: [{ normal: UP, normal_abs: true, area: r4(w * d) }] } };
});
F("mesh", "knife_plate", 120, "medium", (r) => {
  const w = r.step(3, 9, 0.5), d = r.step(2, 7, 0.5), fx = plateAt(w, d), alongY = r.chance(0.5), c = alongY ? r.step(1, w - 1, 0.5) : r.step(1, d - 1, 0.5);
  const pts = alongY ? [[c, 0, 0], [c, d, 0]] : [[0, c, 0], [w, c, 0]];
  const a1 = alongY ? c * d : w * c, a2 = r4(w * d - a1);
  const request = alongY ? r.pick([`cut the plate in two with a straight line at x = ${fmt(c)}`, `knife across the plate from ${P2(r, pts[0])} to ${P2(r, pts[1])}`, `split the face along a line ${metric(r, c)} from its west edge`]) : r.pick([`cut the plate in two with a straight line at y = ${fmt(c)}`, `knife across the plate from ${P2(r, pts[0])} to ${P2(r, pts[1])}`, `split the face along a line ${metric(r, c)} from its south edge`]);
  return { fx, request, commands: [{ cmd: "knife", points: pts }], check: { faces: { min: 2, max: 2 }, has_face: [{ normal: UP, normal_abs: true, area: r4(a1) }, { normal: UP, normal_abs: true, area: a2 }] } };
});
F("mesh", "knife_solid", 60, "hard", (r) => {
  const w = r.step(3, 8, 0.5), d = r.step(2, 5, 0.5), h = r.step(1.5, 4, 0.5), fx = slabAt(w, d, h), x = r.step(1, w - 1, 0.5);
  return { fx, request: r.pick([`cut the front wall in two with a vertical line at x = ${fmt(x)}`, `knife a vertical line down the south face at x ${fmt(x)}, from the ground to the top edge`]), commands: [{ cmd: "knife", points: [[x, 0, 0], [x, 0, h]] }], check: { faces: { min: 7, max: 7 }, has_face: [{ normal: [0, -1, 0], area: r4(x * h) }, { normal: [0, -1, 0], area: r4((w - x) * h) }] } };
});
F("mesh", "flip_edge", 90, "hard", (r) => {
  const w = r.step(3, 6, 0.5), x1 = r.step(1, 2.5, 0.5), d = r.step(2, 4, 0.5), y1 = r.step(1, d - 0.5, 0.5);
  const p = [[0, 0, 0], [w, 0, 0], [r4(w - x1), d, 0], [0, y1, 0]];
  const tri = (a, b, c) => shoelace([a, b, c]);
  const A = [r4(tri(p[0], p[1], p[2])), r4(tri(p[0], p[2], p[3]))], B = [r4(tri(p[0], p[1], p[3])), r4(tri(p[1], p[2], p[3]))];
  const fx = { kind: "v6quad", p, setup: [{ cmd: "polygon", points: p, as: "q" }, { cmd: "line", points: [p[0], p[2]] }, { cmd: "line", points: [p[0], p[2]], as: "diag" }], desc: `Loose geometry, 2 faces: a four-sided plate on the ground with corners ${p.map((q) => P2(r, q)).join(", ")}, made of two triangles that share the diagonal edge @diag from ${P2(r, p[0])} to ${P2(r, p[2])}.`, trusted: true };
  return { fx, request: r.pick(["flip the diagonal", "swap the diagonal edge between the two triangles", "turn the shared edge the other way", "flip the diagonal so it runs between the other two corners"]), commands: [{ cmd: "flip_edge", edge: "@diag" }], check: { faces: { min: 2, max: 2 }, has_face: B.map((area) => ({ normal: UP, normal_abs: true, area })) } };
});

// round_corner: fillet or chamfer on the edged box (the result replaces the group)
F("mesh", "round_edge", 130, "hard", (r) => {
  const fx = fxEd(r), rad = r.pick([0.1, 0.15, 0.2, 0.25, 0.3, 0.4]), seg = r.pick([3, 4, 5, 6, 8]), chamfer = r.chance(0.3);
  const e = r.pick(["top_front", "top_back", "corner"]);
  const nm = { top_front: "front top edge", top_back: "back top edge", corner: "vertical corner edge" }[e];
  const cmd = { cmd: "round_corner", edges: [`@${e}`], radius: rad, ...(chamfer ? { mode: "chamfer" } : { segments: seg }) };
  const request = chamfer ? r.pick([`chamfer the ${nm} by ${fmt(rad * 100)} cm`, `cut a ${fmt(rad)} m bevel on the ${nm}`]) : r.pick([`round the ${nm} with a ${fmt(rad * 100)} cm radius, ${seg} segments`, `fillet the ${nm}, radius ${fmt(rad)} m, ${seg} segments`]);
  const n = chamfer ? 1 : seg, chk = { bbox: { size: [fx.w, fx.d, fx.h] }, faces: { min: 6 + n, max: 6 + n } };
  if (e === "top_front") chk.has_face = [{ normal: UP, area: r4(fx.w * (fx.d - rad)), z: [fx.h - 0.03, fx.h + 0.03] }];
  if (e === "top_back") chk.has_face = [{ normal: UP, area: r4(fx.w * (fx.d - rad)), z: [fx.h - 0.03, fx.h + 0.03] }];
  return { fx, request, commands: [cmd], check: chk };
});
F("mesh", "round_top", 80, "hard", (r) => {
  const fx = fxEd(r), rad = r.pick([0.1, 0.15, 0.2, 0.3]), seg = r.pick([3, 4, 6]), chamfer = r.chance(0.3);
  const cmd = { cmd: "round_corner", faces: ["@top"], radius: rad, ...(chamfer ? { mode: "chamfer" } : { segments: seg }) };
  const request = chamfer ? r.pick([`chamfer all the edges around the top face by ${fmt(rad * 100)} cm`, `bevel the whole roof perimeter ${fmt(rad)} m`]) : r.pick([`round all four edges of the top face with radius ${fmt(rad)} m, ${seg} segments`, `fillet the top face's edges ${fmt(rad * 100)} cm with ${seg} segments`]);
  const n = chamfer ? 1 : seg;
  return { fx, request, commands: [cmd], check: { bbox: { size: [fx.w, fx.d, fx.h] }, faces: { min: 6 + 4 * n, max: 6 + 4 * n }, has_face: [{ normal: UP, area: r4((fx.w - 2 * rad) * (fx.d - 2 * rad)), z: [fx.h - 0.03, fx.h + 0.03] }] } };
});

// ================================================================ subd and cage editing
const CUBE = (a, b, c) => ({ pts: [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], [0, 0, c], [a, 0, c], [a, b, c], [0, b, c]], faces: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] });
F("subd", "make", 120, "hard", (r) => {
  const a = r.step(1, 4, 0.5), b = r.step(1, 4, 0.5), c = r.step(1, 4, 0.5), lv = r.pick([null, 2, 2, 3, 1]), name = r.pick([null, "blob", "pebble", "cushion", "pillow"]);
  const cage = CUBE(a, b, c), s = lv || 2;
  const cmd = { cmd: "subd", points: cage.pts, faces: cage.faces, ...(lv ? { levels: lv } : {}), ...(name ? { name } : {}) };
  const request = r.pick([`make a smooth rounded ${name ? name + " " : ""}from a box cage ${fmt(a)} by ${fmt(b)} by ${fmt(c)}${lv ? `, subdivision level ${lv}` : ""}`, `subdivision surface: start from a ${fmt(a)} x ${fmt(b)} x ${fmt(c)} m cube cage at the origin${lv ? `, ${lv} levels` : ""}${name ? `, called ${name}` : ""}`, `I want a soft squishy ${name || "shape"}: smooth a box cage of ${fmt(a)} by ${fmt(b)} by ${fmt(c)}${lv ? ` (level ${lv})` : ""}`]);
  return { fx: null, request, commands: [cmd], check: { groups: { n: 1, ...(name ? { name } : {}) }, faces: { min: 6 * 4 ** s / 2 }, bbox: { size: [a * 0.9, b * 0.9, c * 0.9], tol: 0.16 * Math.max(a, b, c) + 0.1 } } };
});
F("subd", "pyramid", 40, "hard", (r) => {
  const a = r.step(2, 4, 0.5), h = r.step(1.5, 3.5, 0.5);
  const pts = [[0, 0, 0], [a, 0, 0], [a, a, 0], [0, a, 0], [r4(a / 2), r4(a / 2), h]];
  const faces = [[0, 3, 2, 1], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]];
  return { fx: null, request: r.pick([`a smooth rounded pyramid from a cage: ${fmt(a)} m square base, apex ${fmt(h)} m above its middle`, `subdivide a pyramid cage (square base ${fmt(a)}, height ${fmt(h)}) into a smooth surface`]), commands: [{ cmd: "subd", points: pts, faces }], check: { groups: { n: 1 }, faces: { min: 40 } } };
});
export const blobAt = (a, b, c, lv = 2) => {
  const cage = CUBE(a, b, c);
  return { kind: "v6blob", a, b, c, lv, setup: [{ cmd: "subd", points: cage.pts, faces: cage.faces, levels: lv, editable: true, name: "blob", as: "blob" }], desc: `@blob is an editable smooth subdivision group named "blob" (level ${lv}) made from a box cage ${fmt(a)} m (x) by ${fmt(b)} m (y) by ${fmt(c)} m tall at the origin. Cage points: 0 (0, 0, 0), 1 (${fmt(a)}, 0, 0), 2 (${fmt(a)}, ${fmt(b)}, 0), 3 (0, ${fmt(b)}, 0) on the bottom and 4, 5, 6, 7 directly above them at z = ${fmt(c)}.`, trusted: true };
};
F("subd", "cage_raise", 100, "hard", (r) => {
  const a = r.step(1.5, 3, 0.5), b = r.step(1.5, 3, 0.5), c = r.step(1.5, 3, 0.5), fx = blobAt(a, b, c), top = r4(c + r.step(0.5, 2, 0.5));
  const request = r.pick([`stretch the blob upward: move the four top cage points to z = ${fmt(top)}`, `raise cage points 4, 5, 6 and 7 of the blob to a height of ${fmt(top)} m`, `make the blob taller, its top cage corners at ${fmt(top)} m`]);
  const moves = [[4, 0, 0, top], [5, a, 0, top], [6, a, b, top], [7, 0, b, top]];
  return { fx, request, commands: [{ cmd: "cage_edit", id: "@blob", moves }], check: { bbox: { max: [null, null, r4(top * 0.94)], tol: 0.1 * top + 0.05 }, groups: { n: 1 } } };
});
F("subd", "cage_levels", 60, "medium", (r) => {
  const a = r.step(1.5, 3, 0.5), fx = blobAt(a, a, a), lv = r.pick([1, 3, 1]);
  return { fx, request: r.pick([`make the blob ${lv < 2 ? "coarser" : "smoother"}: ${lv} level${lv > 1 ? "s" : ""} of subdivision`, `set the blob's subdivision to level ${lv}`]), commands: [{ cmd: "cage_edit", id: "@blob", levels: lv }], check: { groups: { n: 1 }, faces: { min: 12 * 4 ** lv, max: 12 * 4 ** lv } } };
});

// ================================================================ components, deform, orient
F("comp", "make_unique", 90, "medium", (r) => {
  const c = r.pick(["chair", "stool", "crate", "planter", "table", "locker", "pillar"]), fx = compAt(c, r.pick([0.5, 0.6, 0.8, 1]), r.step(2, 5, 0.5));
  return { fx, request: r.pick([`make the second ${c} unique`, `I want to change just one ${c}: give @${c}2 its own definition`, `detach the ${c} at x ${fmt(fx.dx)} from the shared component`, `make ${c} number two independent of the other one`]), commands: [{ cmd: "make_unique", id: `@${c}2` }], check: { instances: { n: 2 }, probes: [{ cmd: { cmd: "components" }, expect: [{ path: "components", op: "len", value: 2 }] }] } };
});
F("deform", "taper", 130, "hard", (r) => {
  const fx = fxEd(r), f = r.pick([0.25, 0.4, 0.5, 0.6, 0.75, 1.5, 2]);
  const request = f < 1 ? r.pick([`taper the ${fx.name} so its top is ${Math.round(f * 100)}% the size of its bottom`, `make the ${fx.name} narrower toward the top: scale the top to ${fmt(f)} along its height`, `taper the ${fx.name} up its height, ending at a factor of ${fmt(f)}`]) : r.pick([`flare the ${fx.name} so the top is ${fmt(f)} times wider`, `taper the ${fx.name} outward along z, top scale ${fmt(f)}`]);
  return { fx, request, commands: [{ cmd: "deform", ids: [`@${fx.name}`], kind: "taper", axis: "z", factor: f }], check: { has_face: [{ normal: UP, area: r4(fx.w * fx.d * f * f), z: [fx.h - 0.05, fx.h + 0.05] }], groups: { n: 1 } } };
});
F("deform", "bend", 90, "hard", (r) => {
  const w = r.step(1, 3, 0.5), d = r.step(1, 3, 0.5), h = r.step(2, 5, 0.5), name = r.pick(["post", "mast", "beam", "pole", "column"]);
  const fx = edgedAt(name, w, d, h), ang = r.pick([20, 30, 45, 60, 90]);
  const th = (ang * PI) / 180, R = h / th;
  const zmax = (R + w / 2) * Math.sin(th), xmax = Math.max(w, w / 2 + R - (R - w / 2) * Math.cos(th));
  const request = r.pick([`bend the ${name} ${ang} degrees toward +x along its height`, `curve the ${name} over by ${ang} degrees, leaning east`, `bend the ${name} into a ${ang} degree arc toward the east (use ${Math.max(4, Math.round(h * 3))} segments)`]);
  const seg = /segments/.test(request) ? Math.max(4, Math.round(h * 3)) : 6;
  return { fx, request, commands: [{ cmd: "deform", ids: [`@${name}`], kind: "bend", axis: "z", angle: ang, toward: [1, 0, 0], segments: seg }], check: { bbox: { max: [r4(xmax), d, r4(zmax)], tol: 0.08 }, groups: { n: 1 } } };
});
F("deform", "twist", 70, "hard", (r) => {
  const s = r.step(1.5, 4, 0.5), h = r.step(2, 6, 0.5), name = r.pick(["tower", "column", "pylon", "spire", "pillar"]);
  const fx = edgedAt(name, s, s, h), ang = r.pick([30, 45, 60, 90]), seg = r.pick([4, 6, 8, 10]);
  // every ring k/seg of the way up is turned k/seg of the angle: the widest the square gets
  let half = 0;
  for (let k = 0; k <= seg; k++) for (let c = 0; c < 4; c++) { const a = (PI / 4) + (c * PI) / 2 + (((ang * PI) / 180) * k) / seg; half = Math.max(half, (s / Math.SQRT2) * Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))); }
  const request = r.pick([`twist the ${name} ${ang} degrees around its height, ${seg} segments so it's smooth`, `give the ${name} a ${ang} degree twist about the vertical axis using ${seg} segments`, `spin the top of the ${name} ${ang} degrees relative to its base, cut it into ${seg} pieces first`]);
  return { fx, request, commands: [{ cmd: "deform", ids: [`@${name}`], kind: "twist", axis: "z", angle: ang, segments: seg }], check: { bbox: { size: [r4(2 * half), r4(2 * half), h], tol: 0.1 }, faces: { min: 7 } } };
});
F("orient", "faces", 90, "medium", (r) => {
  const a = r.step(1.5, 4, 0.5), b = r.step(1.5, 4, 0.5), flipRight = r.chance(0.6);
  const setup = [{ cmd: "rect", from: [0, 0, 0], to: [a, b, 0], as: "left" }, { cmd: "rect", from: [a, 0, 0], to: [r4(2 * a), b, 0], as: "right" }, { cmd: "reverse", ids: [flipRight ? "@right" : "@left"] }];
  const fx = { kind: "v6orient", setup, desc: `Loose geometry, 2 faces: two ${fmt(a)} m by ${fmt(b)} m rectangles side by side on the ground sharing an edge: @left (x 0..${fmt(a)}) and @right (x ${fmt(a)}..${fmt(2 * a)}). ${flipRight ? "@right" : "@left"} is turned over (its front side faces down) while the other faces up.`, trusted: true };
  const ref = flipRight ? "left" : "right";
  return { fx, request: r.pick([`make the whole sheet face the same way as the ${ref} piece`, `the ${flipRight ? "right" : "left"} face is flipped, fix the orientation to match the ${ref} one`, `orient all faces like the ${ref} rectangle`, `unify the face directions of the two pieces`]), commands: [{ cmd: "orient_faces", face: `@${ref}` }], check: { has_face: [{ normal: UP, min: 2 }] } };
});

// weights are normalised so this area's templates sum to 1000: gen_data.mjs picks templates by weight across all v6 areas, so
// every area file sums to 1000 and the area's share of a v6 mix is set by how many areas there are (about 1/5 each)
{ const total = V6_MODEL.reduce((a, t) => a + t.weight, 0); for (const t of V6_MODEL) t.weight = Math.round((t.weight * 10000) / total) / 10; } // normalised
