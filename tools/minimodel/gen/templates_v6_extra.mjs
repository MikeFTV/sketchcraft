// v6 "extra" templates: the last core commands. report, render (no file), section (no file), the animation timeline (timeline,
// timeline_frames), custom hatch patterns (hatch_pattern), the push_pull alias, and hide / unhide.
// Same contract as templates_v5.mjs: fn(r) -> {fx, request, commands, check}; checks read the RESULT (the saved document through
// lib/probe.mjs docState, read-only probes, a read-only reply), never the command text; gen_data.mjs verifies every pair.
// None of these teaches a command form that writes a file (report path, render out, section path).
import { fmt, r4, fxHouse } from "./templates.mjs";

export const V6_EXTRA = [];
const F = (family, name, weight, tier, fn) => V6_EXTRA.push({ name: `v6extra_${family}_${name}`, family: `v6extra_${family}`, tier, cat: "v6", weight, fn });
const doc = (...expect) => ({ doc: true, expect });
const S = (r, ...a) => r.pick(a);
const FT = 0.3048;

// ---------------------------------------------------------------- fixtures
const GNAMES = ["house", "shed", "garage", "fence", "pool", "deck", "tower", "studio", "barn", "kiosk", "bench", "planter", "workshop", "gazebo", "carport", "greenhouse", "pavilion", "cabin"];
const VIEWS = ["Front", "Back", "Plan", "Overview", "Street", "Entrance", "Corner", "Aerial", "Kitchen", "Hero", "Option A", "Option B", "Before", "After", "Detail 1"];
/** 1-4 box groups in a row, described the way the app's state line does; optional saved views, a timeline, hidden groups */
export function fxBoxes(r, { n = r.int(1, 4), views = 0, timeline = null, hide = 0 } = {}) {
  const names = r.shuffle(GNAMES).slice(0, n);
  let x = 0;
  const groups = names.map((name) => {
    const w = r.step(1.5, 6, 0.5), d = r.step(1.5, 5, 0.5), h = r.step(1, 4, 0.5);
    const g = { name, x, w, d, h };
    x = r4(x + w + r.step(1, 3, 0.5));
    return g;
  });
  const setup = [];
  for (const g of groups) setup.push({ cmd: "begin_group", name: g.name, as: g.name }, { cmd: "rect", from: [g.x, 0, 0], to: [r4(g.x + g.w), g.d, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: g.h }, { cmd: "end_group" });
  const vlist = r.shuffle(VIEWS).slice(0, views);
  vlist.forEach((v, i) => setup.push({ cmd: "save_view", name: v, eye: [r.step(-10, 10, 1), -12, r.step(3, 8, 1)], target: [r4(x / 2), 2, 1] }));
  if (timeline) setup.push({ cmd: "timeline", clips: timeline.clips });
  const hidden = hide ? groups.slice(0, Math.min(hide, groups.length - 1)) : [];
  if (hidden.length) setup.push({ cmd: "hide", ids: hidden.map((g) => `@${g.name}`) });
  const gs = groups.map((g) => `@${g.name} is a group named "${g.name}": ${fmt(g.w)} m (x) by ${fmt(g.d)} m (y) by ${fmt(g.h)} m tall, corner at (${fmt(g.x)}, 0, 0).`).join(" ");
  const top = Math.max(...groups.map((g) => g.h)), deep = Math.max(...groups.map((g) => g.d)), right = r4(groups.at(-1).x + groups.at(-1).w);
  let desc = gs + (hidden.length ? "" : ` Everything together: x 0..${fmt(right)}, y 0..${fmt(deep)}, z 0..${fmt(top)}; ${6 * groups.length} faces.`);
  if (vlist.length) desc += ` Saved views: ${vlist.map((v) => `"${v}"`).join(", ")}.`;
  if (timeline) desc += ` ${timeline.say}`;
  if (hidden.length) desc += ` Hidden: ${hidden.map((g) => "@" + g.name).join(", ")}.`;
  return { kind: "xboxes", groups, views: vlist, hidden, setup, desc, trusted: true };
}
const GROUPNAMES = (g) => g.map((x) => x.name);

// ---------------------------------------------------------------- report
F("report", "table", 4, "easy", (r) => {
  const fx = fxBoxes(r);
  const q = S(r, "give me a report of everything in the model", "list every part with its size, area and volume", "make a parts report", "a table of all the groups with their volumes please", "I need a quantity takeoff: every group, its size and volume", "report on all the parts", "show the volume and surface area of each group", "run the report");
  return { fx, request: q, commands: [{ cmd: "report" }], check: { readonly: true, reply_has: ["rows"], probes: [{ cmd: { cmd: "report" }, expect: [{ path: "rows", op: "len", value: fx.groups.length }] }] } };
});
F("report", "ask", 3, "medium", (r) => {
  const fx = fxBoxes(r, { n: r.int(2, 4) });
  const q = S(r, "which group has the biggest volume? check the numbers", "what is the total volume of all my parts? use the report", "how much surface area does each group have?", "tell me each group's volume in cubic meters", "give me the numbers for every group so I can total the material");
  return { fx, request: q, commands: [{ cmd: "report" }], check: { readonly: true, reply_has: ["rows"] } };
});

// ---------------------------------------------------------------- render (camera only)
F("render", "camera", 6, "easy", (r) => {
  const fx = r.chance(0.7) ? fxBoxes(r) : null;
  const q = S(r, "where is the render camera right now?", "what camera would a render use?", "tell me the current camera position and field of view", "which view will the render be taken from?", "where is the camera looking?", "what is the render camera set to?", "show me the camera a render would use", "give me the render camera");
  return { fx, request: q, commands: [{ cmd: "render" }], check: { readonly: true, reply_has: ["camera"] } };
});

// ---------------------------------------------------------------- section (no file)
const AX = { z: { n: [0, 0, 1], lo: 2 }, x: { n: [1, 0, 0], lo: 0 }, y: { n: [0, 1, 0], lo: 1 } };
F("section", "cut", 6, "medium", (r) => {
  const fx = fxBoxes(r, { n: r.int(1, 3) });
  const ax = r.pick(["z", "z", "x", "y"]);
  let at, cut;
  if (ax === "z") { const hmin = Math.min(...fx.groups.map((g) => g.h)); at = r.step(0.5, Math.max(0.5, hmin - 0.5), 0.5); if (at >= hmin) return null; cut = fx.groups.length; }
  else if (ax === "x") { const g = r.pick(fx.groups); at = r4(g.x + r.step(0.5, Math.max(0.5, g.w - 0.5), 0.5)); if (at >= g.x + g.w) return null; cut = fx.groups.filter((q) => at > q.x + 0.01 && at < q.x + q.w - 0.01).length; }
  else { const dmin = Math.min(...fx.groups.map((g) => g.d)); at = r.step(0.5, Math.max(0.5, dmin - 0.5), 0.5); if (at >= dmin) return null; cut = fx.groups.length; }
  const origin = ax === "z" ? [0, 0, at] : ax === "x" ? [at, 0, 0] : [0, at, 0];
  const where = { z: S(r, `${fmt(at)} m above the ground`, `at height ${fmt(at)} m`, `at z = ${fmt(at)}`, `at ${fmt(r4(at * 100))} cm up`), x: S(r, `at x = ${fmt(at)}`, `${fmt(at)} m along x`, `across x at ${fmt(at)} m`), y: S(r, `at y = ${fmt(at)}`, `${fmt(at)} m along y`, `across y at ${fmt(at)} m`) }[ax];
  const kind = { z: S(r, "a floor-plan cut", "a horizontal section", "a plan section"), x: S(r, "a vertical section across x", "an elevation cut", "a vertical slice"), y: S(r, "a vertical section across y", "an elevation cut", "a vertical slice") }[ax];
  const q = S(r, `cut a section through the model ${where}`, `show me ${kind} ${where}`, `section the model ${where}`, `what does the cut look like ${where}?`, `slice everything ${where} and tell me what the cut is`);
  return { fx, request: q, commands: [{ cmd: "section", origin, normal: AX[ax].n }], check: { readonly: true, reply_has: ["fill"], reply: cut ? [{ key: "regions", approx: cut, tol: 0.1 }] : [] } };
});

// ---------------------------------------------------------------- timeline
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function dateOf(r) {
  const k = r.int(0, 5);
  if (k === 0) return { iso: "2026-06-21", say: S(r, "the summer solstice", "June 21", "21 June", "midsummer's day", "2026-06-21") };
  if (k === 1) return { iso: "2026-12-21", say: S(r, "the winter solstice", "December 21", "21 December", "midwinter") };
  if (k === 2) return { iso: "2026-03-20", say: S(r, "the spring equinox", "March 20", "20 March") };
  if (k === 3) return { iso: "2026-09-22", say: S(r, "the autumn equinox", "September 22", "22 September", "the fall equinox") };
  const m = r.int(1, 12), d = r.int(1, 28);
  return { iso: `2026-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, say: S(r, `${MONTHS[m - 1]} ${d}`, `${d} ${MONTHS[m - 1]}`, `${MONTHS[m - 1]} ${d}th`.replace(/(1|2|3)th$/, "$1th")) };
}
function clock(r, h, m = 0) {
  const hh = String(h).padStart(2, "0"), mm = String(m).padStart(2, "0");
  const h12 = h % 12 === 0 ? 12 : h % 12, ap = h < 12 ? "am" : "pm";
  const say = m === 0 ? r.pick([`${h12}${ap}`, `${h12} ${ap.toUpperCase()}`, `${hh}:${mm}`, `${h12} o'clock ${h < 12 ? "in the morning" : h < 18 ? "in the afternoon" : "in the evening"}`]) : r.pick([`${h12}:${mm}${ap}`, `${hh}:${mm}`, `${h12}:${mm} ${ap}`]);
  return { t: `${hh}:${mm}`, say };
}
const tlP = (...expect) => doc(...expect);
function turntable(r) {
  const seconds = r.pick([6, 8, 10, 12, 15, 20, 30, 45, 60]);
  const turns = r.chance(0.5) ? 1 : r.pick([2, 0.5, 3]);
  const tsay = turns === 1 ? S(r, "one full turn", "a full circle", "once around") : turns === 0.5 ? S(r, "a half turn", "half a circle") : `${turns} full turns`;
  return { seconds, turns, tsay, clip: { kind: "turntable", seconds, ...(turns !== 1 ? { turns } : {}) } };
}
F("tl", "turntable", 7, "easy", (r) => {
  const fx = r.chance(0.6) ? fxBoxes(r) : null;
  const t = turntable(r);
  const secs = r.pick([`${t.seconds} seconds`, `${t.seconds} s`, `${t.seconds}-second`, `${t.seconds} sec`]);
  const q = t.turns === 1
    ? S(r, `a ${secs} turntable around the model`, `make an animation that circles the model in ${secs}`, `spin the camera around everything, ${secs}`, `set up a ${secs} turntable`, `orbit the model for ${secs}`)
    : S(r, `a turntable of ${secs} with ${t.tsay}`, `circle the model, ${t.tsay}, over ${secs}`, `turntable animation, ${t.tsay} in ${secs}`);
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [t.clip] }], check: { probes: [], timelineDoc: 1 }, _t: t };
});
// the real check is built below (needs the clip); wrap so every timeline template shares one builder
const tlCheck = (clips) => ({ probes: [doc({ path: "timeline.clips", op: "len", value: clips.length }, { path: "timeline.clips.*.kind", op: "eq", value: clips.map((c) => c.kind) }, { path: "timeline.clips.*.seconds", op: "approx", value: clips.map((c) => c.seconds), tol: 0.01 }, ...extraExpect(clips))] });
function extraExpect(clips) {
  const out = [];
  clips.forEach((c, i) => {
    if (c.kind === "turntable") out.push({ path: `timeline.clips.${i}.turns`, op: "approx", value: c.turns ?? 1, tol: 0.01 });
    if (c.kind === "sun") out.push({ path: `timeline.clips.${i}.date`, op: "eq", value: c.date }, { path: `timeline.clips.${i}.from`, op: "eq", value: c.from }, { path: `timeline.clips.${i}.to`, op: "eq", value: c.to });
    if (c.kind === "walk") out.push({ path: `timeline.clips.${i}.path`, op: "approx", value: c.path, tol: 0.02 });
    if (c.kind === "scenes") out.push({ path: `timeline.clips.${i}.views`, op: "eq", value: c.views }, { path: `timeline.clips.${i}.hold`, op: "approx", value: c.hold ?? 1, tol: 0.01 });
  });
  return out;
}
// replace the placeholder check of the turntable template (kept simple: one clip)
V6_EXTRA.at(-1).fn = ((fn) => (r) => { const x = fn(r); if (!x) return x; const t = x._t; delete x._t; x.check = tlCheck([t.clip.turns ? { ...t.clip } : { ...t.clip, turns: 1 }]); return x; })(V6_EXTRA.at(-1).fn);

function sunClip(r) {
  const d = dateOf(r), h1 = r.int(5, 11), h2 = r.int(13, 20), m1 = r.pick([0, 0, 0, 30]), m2 = r.pick([0, 0, 0, 30]);
  const a = clock(r, h1, m1), b = clock(r, h2, m2), seconds = r.pick([6, 8, 10, 12, 15, 20, 30]);
  return { d, a, b, seconds, clip: { kind: "sun", seconds, date: d.iso, from: a.t, to: b.t } };
}
F("tl", "sun", 7, "medium", (r) => {
  const fx = r.chance(0.6) ? fxBoxes(r) : null;
  const s = sunClip(r);
  const q = S(r, `a sun study on ${s.d.say} from ${s.a.say} to ${s.b.say}, ${s.seconds} seconds long`, `animate the sun across the model on ${s.d.say}, ${s.a.say} until ${s.b.say}, in ${s.seconds} seconds`, `shadow study for ${s.d.say}: ${s.a.say} to ${s.b.say}, ${s.seconds} s`, `make a ${s.seconds} second video of the sun moving from ${s.a.say} to ${s.b.say} on ${s.d.say}`);
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [s.clip] }], check: tlCheck([s.clip]) };
});
F("tl", "sundef", 2, "medium", (r) => {
  const seconds = r.pick([8, 10, 12, 15, 20]);
  const q = S(r, `a sun study over ${seconds} seconds, default dates and times`, `${seconds} second sun path animation, the usual summer day`, `a ${seconds}-second sun study with the standard settings`);
  const clip = { kind: "sun", seconds };
  return { fx: null, request: q, commands: [{ cmd: "timeline", clips: [clip] }], check: tlCheck([{ ...clip, date: "2026-06-21", from: "07:00", to: "19:00" }]) };
});
function walkPath(r) {
  const n = r.int(2, 4);
  const pts = [];
  let x = r.step(-8, 2, 1), y = r.step(-12, -4, 1);
  for (let i = 0; i < n; i++) { pts.push([x, y, 0]); if (r.chance(0.5)) x = r4(x + r.step(3, 9, 1)); else y = r4(y + r.step(3, 9, 1)); }
  return pts;
}
F("tl", "walk", 6, "medium", (r) => {
  const fx = r.chance(0.6) ? fxBoxes(r) : null;
  const path = walkPath(r), seconds = r.pick([6, 8, 10, 12, 15, 20, 30]);
  const ps = path.map(([x, y]) => `(${fmt(x)}, ${fmt(y)})`).join(S(r, " to ", " then ", " -> "));
  const q = S(r, `a walkthrough: walk along ${ps} over ${seconds} seconds`, `animate a person walking ${ps}, ${seconds} s`, `walk-through video, ${seconds} seconds, path ${ps}`, `set up a ${seconds} second walk from ${ps}`);
  const clip = { kind: "walk", seconds, path };
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [clip] }], check: tlCheck([clip]) };
});
F("tl", "scenes", 7, "medium", (r) => {
  const k = r.int(2, 4);
  const fx = fxBoxes(r, { n: r.int(1, 3), views: k });
  const seconds = r.pick([6, 8, 10, 12, 15, 20, 30]);
  const order = r.chance(0.5) ? fx.views : r.shuffle(fx.views);
  const all = order.length === fx.views.length && order.every((v, i) => v === fx.views[i]);
  const list = order.map((v) => `"${v}"`).join(r.pick([", ", " then ", ", "]));
  const q = all
    ? S(r, `play all the saved views in order over ${seconds} seconds`, `a ${seconds} second tour of my saved views`, `animate through every saved view, ${seconds} seconds total`, `make a camera tour through the scenes, ${seconds} s`)
    : S(r, `tour ${list}, ${seconds} seconds in total`, `animate the views ${list} over ${seconds} s`, `go through ${list} in ${seconds} seconds`);
  const clip = { kind: "scenes", seconds, views: order };
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [clip] }], check: tlCheck([clip]) };
});
F("tl", "hold", 3, "hard", (r) => {
  const k = r.int(2, 4), fx = fxBoxes(r, { n: r.int(1, 3), views: k });
  const hold = r.pick([1, 2, 3, 4]), seconds = hold * k;
  const q = S(r, `go through my saved views, holding each for ${hold} seconds`, `scene tour, ${hold} s on each saved view`, `show every saved view for ${hold} seconds each, in order`);
  const clip = { kind: "scenes", seconds, views: fx.views, hold };
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [clip] }], check: tlCheck([clip]) };
});
F("tl", "combo", 5, "hard", (r) => {
  const fx = fxBoxes(r, { n: r.int(1, 3) });
  const t = turntable(r), s = sunClip(r);
  const clips = r.chance(0.5) ? [t.clip, s.clip] : [s.clip, t.clip];
  const parts = clips.map((c) => (c.kind === "turntable" ? `a ${c.seconds} second turntable${c.turns && c.turns !== 1 ? ` (${t.tsay})` : ""}` : `a ${c.seconds} second sun study on ${s.d.say} from ${s.a.say} to ${s.b.say}`));
  const q = S(r, `make the video ${parts[0]}, then ${parts[1]}`, `timeline: first ${parts[0]}, after that ${parts[1]}`, `I want ${parts[0]} followed by ${parts[1]}`);
  return { fx, request: q, commands: [{ cmd: "timeline", clips }], check: tlCheck(clips.map((c) => (c.kind === "turntable" ? { ...c, turns: c.turns ?? 1 } : c))) };
});
F("tl", "clear", 3, "easy", (r) => {
  const t = turntable(r);
  const fx = fxBoxes(r, { timeline: { clips: [t.clip], say: `The timeline has 1 clip: a ${t.seconds} s turntable.` } });
  const q = S(r, "clear the timeline", "remove all the animation clips", "empty the timeline", "start the animation over, nothing in it", "delete the animation");
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [] }], check: { probes: [doc({ path: "timeline.clips", op: "null" })] } };
});
F("tl", "replace", 3, "medium", (r) => {
  const t = turntable(r), s = sunClip(r);
  const fx = fxBoxes(r, { timeline: { clips: [t.clip, s.clip], say: `The timeline has 2 clips: a ${t.seconds} s turntable, then a ${s.seconds} s sun study.` } });
  const n = r.pick([5, 8, 10, 15, 20]);
  const q = S(r, `replace the animation with a single ${n} second turntable`, `scrap the timeline and just do a ${n}-second turntable`, `forget what's there, ${n} seconds around the model is all I want`);
  const clip = { kind: "turntable", seconds: n };
  return { fx, request: q, commands: [{ cmd: "timeline", clips: [clip] }], check: tlCheck([{ ...clip, turns: 1 }]) };
});

// ---------------------------------------------------------------- timeline_frames
F("frames", "fps", 6, "easy", (r) => {
  const t = turntable(r);
  const fx = fxBoxes(r, { timeline: { clips: [t.clip], say: `The timeline has 1 clip: a ${t.seconds} s turntable.` } });
  const fps = r.pick([1, 2, 5, 10, 12, 24, 30]);
  const q = S(r, `give me the camera for every frame of the animation at ${fps} frames per second`, `list the timeline frames at ${fps} fps`, `what are the frames of the timeline at ${fps} per second?`, `dump the animation frames, ${fps} fps`);
  return { fx, request: q, commands: [{ cmd: "timeline_frames", fps }], check: { readonly: true, reply_has: ["frames"], reply: [{ key: "fps", approx: fps, tol: 0.01 }] } };
});
F("frames", "plain", 5, "easy", (r) => {
  const sun = r.chance(0.5), s = sunClip(r), t = turntable(r);
  const clip = sun ? s.clip : t.clip;
  const fx = fxBoxes(r, { timeline: { clips: [clip], say: `The timeline has 1 clip: a ${clip.seconds} s ${sun ? "sun study" : "turntable"}.` } });
  const q = S(r, "show me all the frames of the animation", "what frames does the timeline make?", "list the frames the video will have", "how many frames will my animation have?", "give me the animation's camera path frame by frame", "preview the timeline frames");
  return { fx, request: q, commands: [{ cmd: "timeline_frames" }], check: { readonly: true, reply_has: ["frames"] } };
});

// ---------------------------------------------------------------- hatch_pattern
const HNAMES = ["ribs", "slats", "pinstripe", "lattice", "stripes", "louver", "corduroy", "scratch", "weave", "plaid", "mesh", "netting", "trellis", "bars", "ticks", "herringish", "wicker", "planking", "ripple", "furrows", "basket", "tweed", "gridlines", "railing", "shingles"];
const ANG = [[0, "horizontal"], [90, "vertical"], [45, "diagonal"], [135, "diagonal the other way"], [30, "at 30 degrees"], [60, "at 60 degrees"], [15, "at 15 degrees"]];
function spacing(r) {
  if (r.chance(0.3)) { const [v, say] = r.pick([[0.125, "1/8 inch"], [0.25, "a quarter inch"], [0.5, "half an inch"], [0.0625, "1/16 inch"], [0.375, "3/8 inch"], [1, "1 inch"], [0.25, "0.25 in"]]); return { units: "inch", n: v, mm: r4(v * 25.4), say }; }
  const v = r.pick([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20]);
  return { units: "mm", n: v, mm: v, say: r.pick([`${v} mm`, `${v} millimeters`, `${fmt(v / 10)} cm`]) };
}
const patP = (name, fams) => ({ cmd: { cmd: "hatch_patterns" }, expect: [{ path: "patterns", find: { name }, get: "families", op: "len", value: fams.length }, ...fams.flatMap((f, i) => [{ path: "patterns", find: { name }, get: `families.${i}.angle`, op: "approx", value: f.angle, tol: 0.01 }, { path: "patterns", find: { name }, get: `families.${i}.delta.1`, op: "approx", value: f.mm, tol: 0.02 }])] });
const unitsField = (r, sp) => (sp.units === "inch" || r.chance(0.2) ? { units: sp.units } : {});
F("hatch", "lines", 8, "medium", (r) => {
  const name = r.pick(HNAMES), [angle, aw] = r.pick(ANG), sp = spacing(r);
  const txt = `*${name.toUpperCase()}, ${name}\n${angle}, 0,0, 0,${sp.n}`;
  const q = S(r, `a new hatch pattern called ${name}: ${aw} lines ${sp.say} apart`, `make me a hatch named ${name}, ${aw} lines, spacing ${sp.say}`, `define the hatch "${name}" as ${aw} lines every ${sp.say}`, `add a custom hatch ${name} with ${aw} lines, ${sp.say} between them`);
  return { fx: null, request: q, commands: [{ cmd: "hatch_pattern", name: name.toUpperCase(), text: txt, ...unitsField(r, sp) }], check: { probes: [patP(name, [{ angle, mm: sp.mm }])] } };
});
F("hatch", "cross", 5, "hard", (r) => {
  const name = r.pick(HNAMES), sp = spacing(r), a = r.pick([0, 45, 30]);
  const txt = `*${name.toUpperCase()}, ${name}\n${a}, 0,0, 0,${sp.n}\n${a + 90}, 0,0, 0,${sp.n}`;
  const q = S(r, `a crosshatch pattern called ${name}, lines every ${sp.say} in both directions, starting ${a === 0 ? "horizontal" : "at " + a + " degrees"} and crossing at 90`, `hatch ${name}: two sets of lines ${sp.say} apart, one at ${a} degrees and one at ${a + 90}`, `make a custom grid hatch named ${name}, ${sp.say} spacing, rotated ${a} degrees`);
  return { fx: null, request: q, commands: [{ cmd: "hatch_pattern", name: name.toUpperCase(), text: txt, ...unitsField(r, sp) }], check: { probes: [patP(name, [{ angle: a, mm: sp.mm }, { angle: a + 90, mm: sp.mm }])] } };
});
F("hatch", "dashed", 3, "hard", (r) => {
  const name = r.pick(HNAMES), sp = spacing(r);
  const [onn, offn] = sp.units === "inch" ? [r.pick([0.1, 0.2, 0.25, 0.5]), r.pick([0.05, 0.1, 0.125])] : [r.pick([2, 3, 4, 5, 10]), r.pick([1, 2, 3, 5])];
  const txt = `*${name.toUpperCase()}, ${name}\n0, 0,0, 0,${sp.n}, ${onn},-${offn}`;
  const q = S(r, `a dashed hatch called ${name}: horizontal lines ${sp.say} apart, dashes ${onn} long with ${offn} gaps (in ${sp.units === "inch" ? "inches" : "millimeters"})`, `hatch pattern ${name} with dashed horizontal lines every ${sp.say}, dash ${onn} then gap ${offn}, ${sp.units === "inch" ? "inch" : "mm"} units`);
  return { fx: null, request: q, commands: [{ cmd: "hatch_pattern", name: name.toUpperCase(), text: txt, units: sp.units }], check: { probes: [{ cmd: { cmd: "hatch_patterns" }, expect: [{ path: "patterns", find: { name }, get: "families.0.dash", op: "approx", value: [r4(onn * (sp.units === "inch" ? 25.4 : 1)), -r4(offn * (sp.units === "inch" ? 25.4 : 1))], tol: 0.05 }, { path: "patterns", find: { name }, get: "families.0.delta.1", op: "approx", value: sp.mm, tol: 0.02 }] }] } };
});
function fxPatterns(r) {
  const n = r.int(2, 3), names = r.shuffle(HNAMES).slice(0, n).map((x) => x.toUpperCase());
  const setup = names.map((nm, i) => ({ cmd: "hatch_pattern", name: nm, text: `*${nm}, ${nm.toLowerCase()}\n${r.pick([0, 45, 90])}, 0,0, 0,${r.pick([2, 3, 5, 8])}`, units: "mm" }));
  return { kind: "xpatterns", names, setup, desc: `empty model. Custom hatch patterns kept in the model: ${names.map((x) => `"${x}"`).join(", ")}.`, trusted: true };
}
F("hatch", "delete", 4, "easy", (r) => {
  const fx = fxPatterns(r), gone = r.pick(fx.names);
  const q = S(r, `delete the ${gone} hatch`, `remove the hatch pattern "${gone}"`, `I don't need the ${gone.toLowerCase()} pattern anymore, get rid of it`, `drop the custom hatch ${gone}`);
  return { fx, request: q, commands: [{ cmd: "hatch_pattern", name: gone, delete: true }], check: { probes: [doc({ path: "hatches", op: "eq", value: fx.names.filter((x) => x !== gone).sort() })] } };
});
F("hatch", "list", 2, "easy", (r) => {
  const fx = r.chance(0.5) ? fxPatterns(r) : null;
  const q = S(r, "what hatch patterns can I use?", "list the hatch patterns", "which hatches are available for the tag cut surfaces?", "show me the hatch patterns, built in and mine");
  return { fx, request: q, commands: [{ cmd: "hatch_patterns" }], check: { readonly: true, reply_has: ["patterns"] } };
});
F("hatch", "use", 4, "hard", (r) => {
  const name = r.pick(HNAMES).toUpperCase(), [angle, aw] = r.pick(ANG), sp = spacing(r), tag = r.pick(["Walls", "Floors", "Roof", "Structure", "Concrete"]);
  const g = r.pick(["wall", "slab", "block", "column"]);
  const fx = { kind: "xtagged", setup: [{ cmd: "begin_group", name: g, as: g }, { cmd: "rect", from: [0, 0, 0], to: [4, 0.3, 0], as: "f" }, { cmd: "pushpull", face: "@f", distance: 2.5 }, { cmd: "end_group" }, { cmd: "tag", ids: [`@${g}`], tag }], desc: `@${g} is a group named "${g}": 4 m (x) by 0.3 m (y) by 2.5 m tall. Tags: "${tag}" (shown) holds @${g}.`, trusted: true };
  const txt = `*${name}, ${name.toLowerCase()}\n${angle}, 0,0, 0,${sp.n}`;
  const q = S(r, `make a hatch called ${name}, ${aw} lines ${sp.say} apart, and use it for the cut surfaces of ${tag}`, `new pattern ${name} (${aw} lines, ${sp.say} spacing) as the section hatch of the ${tag} tag`, `define ${name} as ${aw} lines every ${sp.say} and put it on ${tag}`);
  return { fx, request: q, commands: [{ cmd: "hatch_pattern", name, text: txt, ...unitsField(r, sp) }, { cmd: "tag_style", tag, hatch: { pattern: name } }], check: { probes: [patP(name, [{ angle, mm: sp.mm }]), doc({ path: `tagStyles.${tag}.cut.hatch.pattern`, op: "eq", value: name })] } };
});

// ---------------------------------------------------------------- push_pull (the old name of pushpull)
F("pp", "box", 4, "easy", (r) => {
  const w = r.step(1, 8, 0.5), d = r.step(1, 6, 0.5), h = r.step(0.5, 5, 0.5);
  const q = S(r, `draw a ${fmt(w)} by ${fmt(d)} m rectangle on the ground and push_pull it up ${fmt(h)} m`, `use push_pull to make a ${fmt(w)} x ${fmt(d)} x ${fmt(h)} m block`, `a ${fmt(w)} by ${fmt(d)} footprint, push_pull to ${fmt(h)} m high`);
  return { fx: null, request: q, commands: [{ cmd: "rect", from: [0, 0, 0], to: [w, d, 0], as: "f" }, { cmd: "push_pull", face: "@f", distance: h }], check: { bbox: { size: [w, d, h], tol: 0.03 } } };
});
F("pp", "top", 2.5, "easy", (r) => {
  const fx = fxHouse(r, { sel: false });
  const up = r.step(0.5, 3, 0.5);
  const q = S(r, `push_pull the top of the ${fx.name} up ${fmt(up)} m`, `make the ${fx.name} ${fmt(up)} m taller with push_pull on its top face`, `push_pull @top by ${fmt(up)}`);
  return { fx, request: q, commands: [{ cmd: "push_pull", face: "@top", distance: up }], check: { bbox: { size: [fx.w, fx.d, r4(fx.h + up)], tol: 0.03 } } };
});

// ---------------------------------------------------------------- hide / unhide
const sayG = (r, gs) => (gs.length === 1 ? `the ${gs[0].name}` : gs.map((g) => `the ${g.name}`).slice(0, -1).join(", ") + ` and the ${gs.at(-1).name}`);
F("hide", "hide", 4, "easy", (r) => {
  const fx = fxBoxes(r, { n: r.int(2, 4) });
  const k = r.int(1, fx.groups.length - 1), gs = r.shuffle(fx.groups).slice(0, k);
  const q = S(r, `hide ${sayG(r, gs)}`, `make ${sayG(r, gs)} invisible`, `I want ${sayG(r, gs)} out of sight for now`, `hide ${gs.map((g) => "@" + g.name).join(" and ")}`);
  return { fx, request: q, commands: [{ cmd: "hide", ids: gs.map((g) => `@${g.name}`) }], check: { probes: [doc({ path: "hidden", op: "eq", value: gs.map((g) => g.name).sort() })] } };
});
F("hide", "only", 2, "medium", (r) => {
  const fx = fxBoxes(r, { n: r.int(2, 4) });
  const keep = r.pick(fx.groups), rest = fx.groups.filter((g) => g !== keep);
  const q = S(r, `hide everything except the ${keep.name}`, `show me only the ${keep.name}, hide the rest`, `isolate the ${keep.name}`);
  return { fx, request: q, commands: [{ cmd: "hide", ids: rest.map((g) => `@${g.name}`) }], check: { probes: [doc({ path: "hidden", op: "eq", value: rest.map((g) => g.name).sort() })] } };
});
F("hide", "unhide", 4, "easy", (r) => {
  const fx = fxBoxes(r, { n: r.int(2, 4), hide: r.int(1, 3) });
  const g = r.pick(fx.hidden);
  const rest = fx.hidden.filter((x) => x !== g);
  const q = S(r, `bring back the ${g.name}`, `unhide the ${g.name}`, `show the ${g.name} again`, `make ${"@" + g.name} visible`);
  return { fx, request: q, commands: [{ cmd: "unhide", ids: [`@${g.name}`] }], check: { probes: [doc({ path: "hidden", op: "eq", value: rest.map((x) => x.name).sort() })] } };
});
F("hide", "unhideall", 3, "easy", (r) => {
  const fx = fxBoxes(r, { n: r.int(2, 4), hide: r.int(1, 3) });
  const q = S(r, "unhide everything", "show everything again", "bring all the hidden things back", "make it all visible", "show all");
  return { fx, request: q, commands: [{ cmd: "unhide" }], check: { probes: [doc({ path: "hidden", op: "eq", value: [] })] } };
});
