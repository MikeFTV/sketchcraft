// Scoring for the real-project set (`--set projects`). The mcculloch discipline: one scorer per sub-check, each grading the
// RESULT (what the engine's read-only `check` command measures after the answer ran), never the text of the commands.
//
// A case carries `score: [ {name, kind, ...}, ... ]`. Every sub-check is named, so the report says what failed; `pass` means
// every non-soft sub-check passed, and `score` is the fraction of all sub-checks that passed (partial credit). A `soft`
// sub-check is reported but does not decide `pass`: the replies (the model has no reply channel yet).
//
// kinds (C = the reply of `check` after the answer, B = the same before it, for cases that start from a model):
//   rooms {min,max}                    number of rooms
//   room {match, area:[lo,hi]}         the first room whose name matches the regex has a floor area in m2 in the range
//   rooms_matching {match,min,max}     rooms whose names match
//   reachable | enclosed               every room can be reached from an exterior door / every room's walls are closed all round
//   exterior_door {min}                exterior doorways (rooms), or placed doors when there are no rooms
//   windows {min}                      windows seen in room walls (or placed window components)
//   closed {min_checked}               every solid part is closed, and at least min_checked solids exist
//   no_floating | no_overlaps          nothing floats / no two parts overlap
//   bounds {long:[lo,hi], short:[lo,hi], height:[lo,hi]}   the overall box: the longer and shorter side in plan, and the height
//   door_width {min}                   an exterior doorway at least that wide
//   total_area {range:[lo,hi]}         sum of the rooms' floor areas
//   count {of: groups|components|parts|named, match, min, max}   things by name (named = groups, components and parts)
//   parts_where {dx,dy,dz (each [lo,hi]), min, max}              parts whose size on each axis is in range
//   spacing {match, max_gap, min_count, min_span}   parts matching the name, ordered along their long direction: neighbours' centres at most max_gap apart
//   stairs {min, rise:[lo,hi], step_rise:[lo,hi]}
//   levels {n}                         storeys
//   unchanged                          the model is exactly as it was (a question or a chat line)
//   room_wider {match, by, tol}        before -> after the matching room's floor area grew by `by` m2 (area, not width: sizes differ by plan)
//   moved {of: stairs, dx:[lo,hi]}     the first stair group moved by that much in x
//   window_on {side}                   a window sits on that side of the building (north = largest y)
//   asked_room {room}                  some reply of the answer was room_info about that room
//   reply {match, soft}                the answer's reply text matches
//   short_reply {max, soft}            the answer has a reply of at most max characters
//   room_on {match, level}             a room whose name matches is on that level (0 = the ground floor)
//   doubled {of: rooms|stairs|exterior_doors}   before -> after the count exactly doubled (a mirrored copy: a duplex)
//   has {match, min}                   rooms, groups, components and parts named so, together (a patio may be any of them)
//   plan_kept {tol}                    before -> after: the same rooms and the total floor area within tol (fraction): a new elevation, the same plan
//   mirrored {tol}                     before -> after: every door is where its reflection across the house's middle (x or y) would be: the plan flipped
//   raised {min, max}                  the lowest room's floor is between min and max m above the ground (on pilings in a flood zone; max: at grade)
//   area_scaled {factor, tol}          before -> after: the total floor area times factor, within tol (fraction)

const inRange = (x, r) => typeof x === "number" && x >= r[0] && x <= r[1];
const fmt = (x) => (typeof x === "number" ? +x.toFixed(2) : x);
const names = (C) => [
  ...Object.entries(C.counts?.by_group_name || {}).flatMap(([n, k]) => Array(k).fill(n)),
  ...Object.entries(C.counts?.by_component || {}).flatMap(([n, k]) => Array(k).fill(n)),
];

export function partsMatching(C, f) {
  return (C.parts?.list || []).filter((p) => {
    const [dx, dy, dz] = p.size;
    return (!f.dx || inRange(dx, f.dx)) && (!f.dy || inRange(dy, f.dy)) && (!f.dz || inRange(dz, f.dz));
  });
}

function oneCheck(s, C, B, ctx) {
  const rooms = C.rooms || { count: 0, list: [] };
  const n = (x, spec) => (spec.n != null && x !== spec.n ? `${x}, want ${spec.n}` : spec.min != null && x < spec.min ? `${x}, want >= ${spec.min}` : spec.max != null && x > spec.max ? `${x}, want <= ${spec.max}` : null);
  switch (s.kind) {
    case "rooms": return n(rooms.count, s);
    case "room": {
      const r = rooms.list.find((x) => new RegExp(s.match, "i").test(x.name));
      return !r ? `no room /${s.match}/ (rooms: ${rooms.list.map((x) => x.name).join(", ") || "none"})` : inRange(r.area_m2, s.area) ? null : `${r.name} is ${fmt(r.area_m2)} m2, want ${s.area[0]}-${s.area[1]}`;
    }
    case "rooms_matching": return n(rooms.list.filter((x) => new RegExp(s.match, "i").test(x.name)).length, s);
    case "reachable": return rooms.count === 0 ? "no rooms" : rooms.all_reachable ? null : `not reachable from an exterior door: ${(rooms.unreachable || []).join(", ")}`;
    case "enclosed": return rooms.count === 0 ? "no rooms" : rooms.list.every((x) => x.enclosed) ? null : `not enclosed: ${rooms.list.filter((x) => !x.enclosed).map((x) => x.name).join(", ")}`;
    case "exterior_door": return n(rooms.count ? rooms.exterior_doors : C.counts?.doors || 0, { min: s.min ?? 1 });
    case "windows": return n((rooms.exterior_windows || 0) + (C.counts?.windows || 0), { min: s.min ?? 1 });
    case "closed": return (C.solids?.checked || 0) < (s.min_checked ?? 1) ? `${C.solids?.checked || 0} solids, want >= ${s.min_checked ?? 1}` : C.solids.all_closed ? null : `open: ${C.solids.open_parts.map((p) => p.name).slice(0, 4).join(", ")}`;
    case "no_floating": return C.floating?.count === 0 ? null : `floating: ${(C.floating?.parts || []).map((p) => p.name).slice(0, 4).join(", ")}`;
    case "no_overlaps": return C.overlaps?.count === 0 ? null : `${C.overlaps.count} overlapping pairs: ${C.overlaps.pairs.slice(0, 2).map((p) => `${p.a.name}/${p.b.name}`).join(", ")}`;
    case "bounds": {
      const sz = C.bounds?.size;
      if (!sz) return "empty model";
      const plan = [sz[0], sz[1]].sort((a, b) => b - a);
      if (s.long && !inRange(plan[0], s.long)) return `long side ${fmt(plan[0])} m, want ${s.long[0]}-${s.long[1]}`;
      if (s.short && !inRange(plan[1], s.short)) return `short side ${fmt(plan[1])} m, want ${s.short[0]}-${s.short[1]}`;
      if (s.height && !inRange(sz[2], s.height)) return `height ${fmt(sz[2])} m, want ${s.height[0]}-${s.height[1]}`;
      return null;
    }
    case "door_width": return rooms.list.some((r) => r.doors.some((d) => d.to === "outside" && d.width_m >= s.min)) ? null : `no exterior door at least ${s.min} m wide`;
    case "total_area": return rooms.count && inRange(rooms.total_area_m2, s.range) ? null : `${fmt(rooms.total_area_m2 || 0)} m2, want ${s.range[0]}-${s.range[1]}`;
    case "count": {
      const re = new RegExp(s.match, "i");
      const k = s.of === "groups" ? Object.entries(C.counts?.by_group_name || {}).filter(([x]) => re.test(x)).reduce((a, [, v]) => a + v, 0)
        : s.of === "components" ? Object.entries(C.counts?.by_component || {}).filter(([x]) => re.test(x)).reduce((a, [, v]) => a + v, 0)
        : s.of === "parts" ? (C.parts?.list || []).filter((p) => re.test(p.name)).length
        : names(C).filter((x) => re.test(x)).length || (C.parts?.list || []).filter((p) => re.test(p.name)).length;
      return n(k, s);
    }
    case "parts_where": return n(partsMatching(C, s).length, s);
    case "spacing": {
      const ps = (C.parts?.list || []).filter((p) => new RegExp(s.match, "i").test(p.name));
      if (ps.length < (s.min_count ?? 2)) return `${ps.length} ${s.match} parts, want >= ${s.min_count ?? 2}`;
      const c = ps.map((p) => [(p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2]);
      const spanX = Math.max(...c.map((x) => x[0])) - Math.min(...c.map((x) => x[0])), spanY = Math.max(...c.map((x) => x[1])) - Math.min(...c.map((x) => x[1]));
      const k = spanX >= spanY ? 0 : 1;
      const o = c.map((x) => x[k]).sort((a, b) => a - b);
      const gaps = o.slice(1).map((x, i) => x - o[i]);
      const worst = Math.max(...gaps);
      if (worst > s.max_gap + 0.05) return `largest gap ${fmt(worst)} m, want <= ${s.max_gap}`;
      if (s.min_span && Math.max(spanX, spanY) < s.min_span) return `span ${fmt(Math.max(spanX, spanY))} m, want >= ${s.min_span}`;
      return null;
    }
    case "stairs": {
      const st = C.stairs || [];
      if (st.length < (s.min ?? 1)) return `${st.length} stairs, want >= ${s.min ?? 1}`;
      if (s.rise && !st.some((x) => inRange(x.rise_m, s.rise))) return `rise ${st.map((x) => fmt(x.rise_m)).join(", ")} m, want ${s.rise[0]}-${s.rise[1]}`;
      if (s.step_rise && !st.some((x) => inRange(x.step_rise_m, s.step_rise))) return `step rise ${st.map((x) => fmt(x.step_rise_m)).join(", ")} m, want ${s.step_rise[0]}-${s.step_rise[1]}`;
      return null;
    }
    case "room_on": {
      const on = rooms.list.filter((x) => new RegExp(s.match, "i").test(x.name));
      return !on.length ? `no room /${s.match}/` : on.some((x) => x.level === s.level) ? null : `${on.map((x) => `${x.name} on level ${x.level}`).join(", ")}, want level ${s.level}`;
    }
    case "doubled": {
      const of = (X) => (s.of === "stairs" ? (X?.stairs || []).length : s.of === "exterior_doors" ? X?.rooms?.exterior_doors || 0 : X?.rooms?.count || 0);
      const [a, b] = [of(B), of(C)];
      return a === 0 ? `no ${s.of} before` : b === 2 * a ? null : `${s.of} went from ${a} to ${b}, want ${2 * a}`;
    }
    case "plan_kept": {
      const a = B?.rooms, b = C.rooms;
      if (!a?.count) return "no rooms before";
      if ((b?.count || 0) !== a.count) return `${a.count} rooms before, ${b?.count || 0} after`;
      const d = Math.abs((b.total_area_m2 || 0) - (a.total_area_m2 || 0)) / a.total_area_m2;
      return d <= (s.tol ?? 0.05) ? null : `floor area ${fmt(a.total_area_m2)} -> ${fmt(b.total_area_m2)} m2 (${fmt(100 * d)}% change)`;
    }
    case "mirrored": {
      const doors = (X) => (X?.rooms?.list || []).flatMap((r) => r.doors.map((d) => d.at));
      const [a, b] = [doors(B), doors(C)];
      if (!a.length || !B.bounds?.min || !C.bounds?.min) return "no doors to compare";
      const mid = (X, i) => (X.bounds.min[i] + X.bounds.max[i]) / 2;
      const tol = s.tol ?? 0.3;
      const fits = (ax) => a.filter((p) => {
        const q = [0, 1].map((i) => (i === ax ? mid(C, i) - (p[i] - mid(B, i)) : p[i] - mid(B, i) + mid(C, i)));
        return b.some((d) => Math.hypot(d[0] - q[0], d[1] - q[1]) <= tol);
      }).length / a.length;
      const best = Math.max(fits(0), fits(1));
      const same = a.filter((p) => b.some((d) => Math.hypot(d[0] - p[0], d[1] - p[1]) <= tol)).length / a.length;
      return best >= 0.8 && same < 0.99 ? null : `${Math.round(100 * best)}% of doors where a mirror puts them${same >= 0.99 ? " (nothing moved)" : ""}`;
    }
    case "raised": {
      if (!rooms.count) return "no rooms";
      const z = Math.min(...rooms.list.map((x) => x.z)); // above the ground (z = 0), not above the lowest geometry: a house raised with nothing under it is not at grade
      return (s.min == null || z >= s.min) && (s.max == null || z <= s.max) ? null : `lowest floor ${fmt(z)} m above the ground, want ${s.min ?? 0}${s.max != null ? `-${s.max}` : "+"}`;
    }
    case "area_scaled": {
      const a = B?.rooms?.total_area_m2 || 0, b = rooms.total_area_m2 || 0;
      if (!a) return "no floor area before";
      return Math.abs(b / a - s.factor) <= (s.tol ?? 0.08) ? null : `floor area x${fmt(b / a)}, want x${s.factor}`;
    }
    case "has": {
      const re = new RegExp(s.match, "i");
      const k = rooms.list.filter((x) => re.test(x.name)).length + names(C).filter((x) => re.test(x)).length + (C.parts?.list || []).filter((p) => re.test(p.name)).length;
      return n(k, { min: s.min ?? 1 });
    }
    case "levels": return rooms.levels === s.n ? null : `${rooms.levels} levels, want ${s.n}`;
    case "unchanged": return ctx.sigBefore === ctx.sigAfter ? null : "the model changed";
    case "room_wider": {
      const find = (X) => (X?.rooms?.list || []).find((x) => new RegExp(s.match, "i").test(x.name));
      const [a, b] = [find(B), find(C)];
      if (!a || !b) return `room /${s.match}/ missing (before ${!!a}, after ${!!b})`;
      const d = b.area_m2 - a.area_m2;
      return Math.abs(d - s.by) <= (s.tol ?? 1.0) ? null : `${a.name} area changed by ${fmt(d)} m2, want ${s.by}`;
    }
    case "rooms_added": return rooms.count - (B?.rooms?.count || 0) === s.n ? null : `${rooms.count - (B?.rooms?.count || 0)} rooms added, want ${s.n}`;
    case "moved": {
      const [a, b] = [(B?.stairs || [])[0], (C.stairs || [])[0]];
      if (!a || !b) return "no stairs";
      const dx = b.min[0] - a.min[0];
      return inRange(dx, s.dx) && Math.abs(b.min[1] - a.min[1]) < 0.1 && Math.abs(b.min[2] - a.min[2]) < 0.1 ? null : `stairs moved ${fmt(dx)} m in x (y ${fmt(b.min[1] - a.min[1])}, z ${fmt(b.min[2] - a.min[2])})`;
    }
    case "window_on": {
      const hi = C.bounds?.max, lo = C.bounds?.min;
      if (!hi) return "empty model";
      const ws = [...rooms.list.flatMap((r) => r.windows.filter((w) => w.to === "outside").map((w) => w.at)), ...(C.openings || []).filter((o) => o.kind === "window").map((o) => [o.center[0], o.center[1]])];
      const edge = { north: [1, hi[1]], south: [1, lo[1]], east: [0, hi[0]], west: [0, lo[0]] }[s.side];
      return ws.some((w) => Math.abs(w[edge[0]] - edge[1]) <= 0.4) ? null : `no window on the ${s.side} wall (windows at ${ws.map((w) => `[${fmt(w[0])},${fmt(w[1])}]`).join(" ") || "none"})`;
    }
    case "asked_room": return ctx.replies.some((x) => x && x.room && new RegExp(s.room, "i").test(x.room) && typeof x.area_m2 === "number") ? null : `no room_info reply about ${s.room}`;
    case "reply": return typeof ctx.reply === "string" && new RegExp(s.match, "i").test(ctx.reply) ? null : ctx.reply ? `reply "${ctx.reply.slice(0, 60)}" does not say it` : "no reply";
    case "short_reply": return typeof ctx.reply === "string" && ctx.reply.length > 0 && ctx.reply.length <= (s.max ?? 240) ? null : ctx.reply ? `reply is ${ctx.reply.length} characters` : "no reply";
    default: return `unknown sub-check kind ${s.kind}`;
  }
}

/** @returns {{sub:{name:string, pass:boolean, soft:boolean, got:string|null}[], pass:boolean, score:number, errs:string[]}} */
export function scoreProject(c, C, B, ctx) {
  const sub = c.score.map((s) => {
    let got;
    try { got = oneCheck(s, C, B, ctx); } catch (e) { got = `scorer error: ${e.message}`; }
    return { name: s.name, pass: got == null, soft: !!s.soft, got };
  });
  const hard = sub.filter((x) => !x.soft);
  return { sub, pass: hard.every((x) => x.pass), score: sub.filter((x) => x.pass).length / sub.length, errs: sub.filter((x) => !x.pass).map((x) => `[${x.name}] ${x.got}`) };
}
