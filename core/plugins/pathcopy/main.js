// Copy along a path: pick a component (or group) and a path of connected edges (a line, an arc, a curve, a closed
// loop), and place copies along it by spacing or by count. Copies can turn to follow the path. They are component
// instances (change one and they all change), grouped together, and the whole run is one Undo step.
//
// A second command, "Copy along a path: sample fence", draws a post and a curved path to try it on.

const MAX_COPIES = 2000;

sketchcraft.command("copy-along-path", async (ctx) => {
  const sel = ctx.selection || {};
  const edges = sel.edges || [];
  const things = [...(sel.instances || []), ...(sel.groups || [])];
  if (!edges.length) return ctx.toast("Select the path first (its edges, or an arc or curve), plus the component to copy.");
  if (things.length !== 1) return ctx.toast("Select one component or group to copy, along with the path's edges.");

  const p = await ctx.run({ cmd: "path_points", path: edges });
  if (!p.ok) return ctx.toast("The path edges aren't one connected chain: " + (p.error || "try selecting them again"));
  const path = { points: p.points, closed: p.closed, length: p.length };
  if (path.length < 1e-6) return ctx.toast("That path has no length.");

  const fmt = lengthFormatter(ctx.units);
  let o = {
    mode: "Every distance",
    spacing: Math.max(0.01, niceStep(path.length / 10)),
    count: 10,
    start: 0,
    end: 0,
    first: true,
    last: true,
    follow: true,
    slope: false,
    turn: 0,
    original: false,
    name: "Copies along path",
  };

  // the form, then what it would build: the count and spacing, with a chance to go back before anything is placed
  let plan = null;
  for (;;) {
    const a = await ctx.ask({
      title: "Copy along a path",
      text: `The path is ${fmt(path.length)} long (${path.closed ? "a closed loop" : "open"}). Pick how to space the copies; you'll see the count and spacing before anything is built.`,
      ok: "Next",
      fields: [
        { id: "mode", label: "Place copies", type: "choice", options: ["Every distance", "A number of copies"], value: o.mode, hint: "Every distance uses Spacing; A number of copies spreads that many evenly", section: "How many" },
        { id: "spacing", label: "Spacing", type: "length", value: o.spacing, min: 0.001, max: 1000 },
        { id: "count", label: "Number of copies", type: "number", value: o.count, min: 1, max: MAX_COPIES },
        { id: "start", label: "Start offset", type: "length", value: o.start, min: 0, max: 100000, hint: "Leave this much of the path before the first copy (on a loop: where the first copy sits)" },
        { id: "end", label: "End offset", type: "length", value: o.end, min: 0, max: 100000, hint: "Leave this much of the path after the last copy (open paths)" },
        { id: "first", label: "A copy at the start", type: "check", value: o.first },
        { id: "last", label: "A copy at the end", type: "check", value: o.last },
        { id: "follow", label: "Turn each copy to follow the path", type: "check", value: o.follow, section: "How they sit" },
        { id: "slope", label: "Tip copies up and down with a sloping path", type: "check", value: o.slope },
        { id: "turn", label: "Extra turn (degrees)", type: "number", value: o.turn, min: -360, max: 360, hint: "Added to the direction: 90 stands a rail across the path" },
        { id: "original", label: "Remove the original", type: "check", value: o.original, section: "Result" },
        { id: "name", label: "Group name", type: "text", value: o.name },
      ],
    });
    if (!a) return; // cancelled
    o = { ...o, ...a, count: Math.round(a.count), name: (a.name || "").trim() || "Copies along path" };

    plan = planCopies(path, o);
    const lines = [];
    if (plan.error) lines.push(plan.error);
    else
      lines.push(
        `${plan.spots.length} ${plan.spots.length === 1 ? "copy" : "copies"}` +
          (plan.spots.length > 1 ? `, ${fmt(plan.spacing)} apart` : "") +
          ` along ${fmt(path.length)} of path.`,
        o.follow ? "They turn to follow the path." : "They keep the way the original faces.",
      );
    const b = await ctx.ask({
      title: "Copy along a path",
      text: lines.join("\n"),
      ok: plan.error ? "Back" : "Build",
      fields: plan.error ? [] : [{ id: "back", label: "Go back and change the settings", type: "check", value: false }],
    });
    if (!b) return;
    if (plan.error || b.back) continue;
    break;
  }

  // the component to copy: a placed component as it is, or a group made into one (its own placement stays)
  let def;
  let original;
  const only = things[0];
  const info = await ctx.run({ cmd: "info" });
  const inst = (info.instances || []).find((i) => i.id === only);
  if (inst) {
    def = inst.component;
    original = only;
  } else {
    const g = (info.groups || []).find((x) => x.id === only);
    const made = await ctx.run({ cmd: "make_component", ids: [only], name: (g && g.name) || "Copied part" });
    if (!made.ok) return ctx.toast("Couldn't make a component of that group: " + (made.error || ""));
    def = made.component;
    original = made.instance;
  }

  await ctx.run({ cmd: "begin_group", name: o.name });
  let placed = 0;
  for (const s of plan.spots) {
    const r = await ctx.run({ cmd: "place", component: def, at: s.at, rotate: s.yaw, tilt: s.tilt, center: true });
    if (r.ok) placed++;
  }
  await ctx.run({ cmd: "end_group" });
  if (o.original) await ctx.run({ cmd: "delete", ids: [original] });
  ctx.toast(`Placed ${placed} ${placed === 1 ? "copy" : "copies"} along the path.`);
});

sketchcraft.command("copy-along-path-sample", async (ctx) => {
  // a curved fence to try the plugin on: a post (a component) and an arc to run it along
  const g = await ctx.run({ cmd: "begin_group", name: "Fence post" });
  const f = await ctx.run({ cmd: "rect", from: [-0.1, -0.1, 0], to: [0.1, 0.1, 0] });
  if (!g.ok || !f.ok) return ctx.toast("Couldn't draw the sample.");
  await ctx.run({ cmd: "pushpull", face: f.face, distance: 1.2 });
  await ctx.run({ cmd: "end_group" });
  const c = await ctx.run({ cmd: "make_component", ids: [g.group], name: "Fence post" });
  await ctx.run({ cmd: "move", ids: [c.instance], by: [-1.5, -1.5, 0] });
  await ctx.run({ cmd: "arc", start: [0, 0, 0], end: [6, 0, 0], bulge: 1.5, segments: 24 });
  ctx.toast("Click the post, Shift+click the curve, then File › Plugins › Copy along a path…");
});

// ---- the working-out (plain functions, no engine) -----------------------------------------------------------------

/** Where the copies go, from the path's points: [{ at, yaw (degrees), tilt (degrees) }], the spacing, or { error }. */
function planCopies(path, o) {
  const pts = path.points.slice();
  if (path.closed) pts.push(pts[0]);
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = sub(pts[i], pts[i - 1]);
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-9) continue;
    segs.push({ a: pts[i - 1], dir: [d[0] / len, d[1] / len, d[2] / len], len, from: total });
    total += len;
  }
  if (!segs.length) return { error: "That path has no length." };

  // positions along the path (distances from its start)
  const at = [];
  let spacing;
  const s0 = o.start;
  if (path.closed) {
    const room = total;
    const n = o.mode === "A number of copies" ? o.count : Math.floor(room / o.spacing + 1e-9);
    spacing = o.mode === "A number of copies" ? room / Math.max(1, n) : o.spacing;
    if (n > MAX_COPIES) return { error: `That would be ${n} copies; the most in one go is ${MAX_COPIES}. Try a bigger spacing.` };
    for (let k = 0; k < n; k++) at.push(s0 + k * spacing);
  } else {
    const s1 = total - o.end;
    if (s1 < s0 - 1e-9) return { error: "The offsets are longer than the path." };
    const span = s1 - s0;
    if (o.mode === "A number of copies") {
      const n = o.count;
      if (n > MAX_COPIES) return { error: `That would be ${n} copies; the most in one go is ${MAX_COPIES}. Try a bigger spacing.` };
      // n copies, so the gaps depend on which ends are used
      const gaps = n - 1 + (o.first ? 0 : 1) + (o.last ? 0 : 1);
      spacing = gaps > 0 ? span / gaps : 0;
      const k0 = o.first ? 0 : 1;
      for (let k = 0; k < n; k++) at.push(s0 + (k0 + k) * spacing);
    } else {
      spacing = o.spacing;
      if (!(spacing > 0)) return { error: "The spacing must be more than zero." };
      // stop as soon as the cap is passed, so a tiny spacing never builds a huge list
      for (let s = s0; s <= s1 + 1e-9 && at.length <= MAX_COPIES; s += spacing) at.push(Math.min(s, s1));
      if (!o.first) at.shift();
      const lastAt = at.length ? at[at.length - 1] : -Infinity;
      if (o.last && s1 - lastAt > 1e-6) at.push(s1);
      else if (!o.last && at.length && Math.abs(lastAt - s1) < 1e-6) at.pop();
    }
  }
  if (!at.length) return { error: "No copies fit with those settings." };
  if (at.length > MAX_COPIES) return { error: `That would be ${at.length} copies; the most in one go is ${MAX_COPIES}. Try a bigger spacing.` };

  const spots = at.map((s) => {
    s = path.closed ? ((s % total) + total) % total : s;
    const { point, tangent } = along(segs, s, path.closed);
    const flat = Math.hypot(tangent[0], tangent[1]);
    const yaw = (o.follow && flat > 1e-9 ? (Math.atan2(tangent[1], tangent[0]) * 180) / Math.PI : 0) + o.turn;
    const tilt = o.follow && o.slope ? (Math.atan2(tangent[2], Math.max(flat, 1e-12)) * 180) / Math.PI : 0;
    return { at: point, yaw, tilt };
  });
  return { spots, spacing };
}

/** The point at distance s along the segments, and the way the path runs there. A smooth stretch (short bends, an arc
 * drawn in pieces) is turned gradually from piece to piece; a sharp corner keeps its pieces' own directions. */
function along(segs, s, closed) {
  let i = segs.findIndex((g) => s <= g.from + g.len + 1e-12);
  if (i < 0) i = segs.length - 1;
  const g = segs[i];
  const t = Math.min(1, Math.max(0, (s - g.from) / g.len));
  const point = [g.a[0] + g.dir[0] * g.len * t, g.a[1] + g.dir[1] * g.len * t, g.a[2] + g.dir[2] * g.len * t];
  const n = segs.length;
  const prev = i > 0 ? segs[i - 1] : closed ? segs[n - 1] : null;
  const next = i < n - 1 ? segs[i + 1] : closed ? segs[0] : null;
  const smooth = (a, b) => dot(a.dir, b.dir) > Math.cos((25 * Math.PI) / 180);
  // at the very ends of an open path, carry the bend on from the neighbouring piece
  const away = (other) => ({ dir: [2 * g.dir[0] - other.dir[0], 2 * g.dir[1] - other.dir[1], 2 * g.dir[2] - other.dir[2]] });
  const before = prev || (next && smooth(g, next) ? away(next) : null);
  const after = next || (prev && smooth(g, prev) ? away(prev) : null);
  let d = g.dir;
  if (t < 0.5 && before && (prev ? smooth(g, prev) : true)) d = mix(g.dir, norm(before.dir), 0.5 - t);
  else if (t >= 0.5 && after && (next ? smooth(g, next) : true)) d = mix(g.dir, norm(after.dir), t - 0.5);
  else if (t < 1e-9 && prev) d = mix(g.dir, prev.dir, 0.5);
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  return { point, tangent: [d[0] / len, d[1] / len, d[2] / len] };
}

const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, w) => [a[0] * (1 - w) + b[0] * w, a[1] * (1 - w) + b[1] * w, a[2] * (1 - w) + b[2] * w];

/** A tidy spacing near a length: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(x) {
  if (!(x > 0)) return 0.5;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / e;
  return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * e;
}

/** Meters as text in the model's units. */
function lengthFormatter(units) {
  const u = { mm: [1000, "mm", 0], cm: [100, "cm", 1], ft: [3.280839895, "ft", 2], in: [39.37007874, "in", 1], m: [1, "m", 3] }[units] || [1, "m", 3];
  return (m) => `${parseFloat((m * u[0]).toFixed(u[2]))} ${u[1]}`;
}
