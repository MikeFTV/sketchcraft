// The teacher: for a request described by its facets, the SketchCraft commands that build it. Not AI: plain rules, varied
// by a seed (left/right, room order, open plan or not), so the same request can be answered several sensible ways.
// gen_world.mjs runs every answer in the engine and keeps it only if the engine's `check` passes the request's checks:
// the teacher proposes, the checker decides. Two families:
//   plan(...)   buildings from a room program (homes, offices, towers): one floorplan_build per 8 floors
//   parts(...)  things made of parts (tables, desks, cabinets, bookshelves, beds, sofas, chairs): grouped boards
// All sizes in metres.

export const r2 = (x) => Math.round(x * 100) / 100;
export const r3 = (x) => Math.round(x * 1000) / 1000;

export function rng(seed) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, pick: (a) => a[Math.floor(next() * a.length)], chance: (p) => next() < p, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), range: (lo, hi) => lo + next() * (hi - lo) };
}

// ---------------------------------------------------------------- programs: what rooms a building has, per floor
const HOME_AREA = { living: 22, kitchen: 13, dining: 11, family: 18, bed: 12, primary: 17, bath: 5.5, powder: 2.8, laundry: 5, office: 9, bonus: 20, mud: 5 };

/** a home's rooms, floor by floor. a: {storeys, beds, baths, garage (cars), studio, extra:[names]} */
export function homeProgram(a, R) {
  const S = a.storeys ?? 1;
  const floors = Array.from({ length: S }, () => []);
  const g = floors[0];
  if (a.studio) {
    g.push({ name: 'Studio', area: 26, row: 'A' }, { name: 'Bath', area: 5, row: 'B', wet: true }, { name: 'Kitchenette', area: 7, row: 'B' });
    return floors;
  }
  g.push({ name: 'Living Room', area: HOME_AREA.living, row: 'A', front: true });
  g.push({ name: 'Kitchen', area: HOME_AREA.kitchen, row: R.chance(0.5) ? 'A' : 'B' });
  if (R.chance(0.7)) g.push({ name: 'Dining Room', area: HOME_AREA.dining, row: 'B' });
  if (a.garage) g.push({ name: 'Garage', area: 3.2 * 6 * a.garage, row: 'A', garage: a.garage, minW: 3.2 * a.garage });
  for (const x of a.extra ?? []) g.push({ name: x, area: HOME_AREA[x.toLowerCase().split(' ')[0]] ?? 12, row: R.pick(['A', 'B']) });
  const beds = a.beds ?? 2;
  const full = Math.max(1, Math.floor(a.baths ?? 1));
  const half = (a.baths ?? 1) % 1 ? 1 : 0;
  const bedFloors = S === 1 ? [0] : floors.map((_, i) => i).slice(1);
  const bedList = Array.from({ length: beds }, (_, i) => (i === 0 ? { name: 'Primary Bedroom', area: HOME_AREA.primary } : { name: `Bedroom ${i + 1}`, area: HOME_AREA.bed }));
  const bathList = Array.from({ length: full }, (_, i) => ({ name: i === 0 && full > 1 ? 'Primary Bath' : `Bath ${i + 1}`, area: HOME_AREA.bath, wet: true }));
  if (a.suiteDown && S > 1) {
    bedFloors.unshift(0);
    g.push({ ...bedList.shift(), row: 'B' });
    if (bathList.length > 1) g.push({ ...bathList.shift(), row: 'B' });
  }
  bedList.forEach((b, i) => floors[bedFloors[i % bedFloors.length]].push({ ...b, row: i % 2 ? 'B' : 'A' }));
  bathList.forEach((b, i) => floors[bedFloors[i % bedFloors.length]].push({ ...b, row: 'B' }));
  if (half) g.push({ name: 'Powder Room', area: HOME_AREA.powder, row: 'B', wet: true });
  // an upper floor with nothing on it gets a family room
  for (const f of floors) if (!f.length) f.push({ name: 'Family Room', area: HOME_AREA.family, row: 'A' });
  return floors;
}

/** an office building's rooms. a: {storeys, offices, meeting, open (bool), reception (bool)} */
export function officeProgram(a, R) {
  const S = a.storeys ?? 1;
  const floors = Array.from({ length: S }, () => []);
  floors[0].push({ name: 'Reception', area: 16, row: 'A', front: true });
  const list = [];
  if (a.open) list.push({ name: 'Open Office', area: 40 + 6 * (a.desks ?? 8) * 0.6 });
  for (let i = 1; i <= (a.offices ?? 4); i++) list.push({ name: `Office ${i}`, area: R.pick([10, 11, 12]) });
  for (let i = 1; i <= (a.meeting ?? 1); i++) list.push({ name: a.meeting > 1 ? `Conference Room ${i}` : 'Conference Room', area: 20 });
  list.push({ name: 'Break Room', area: 12 });
  const wc = Math.max(1, Math.round(S * 1.5));
  for (let i = 1; i <= wc; i++) list.push({ name: `Restroom ${i}`, area: 5, wet: true });
  list.forEach((x, i) => floors[S === 1 ? 0 : i % S].push({ ...x, row: i % 2 ? 'B' : 'A' }));
  return floors;
}

/** a tower: a lobby on the ground, the same floor above it storeys-1 times. a: {storeys, use: apartments|offices, per_floor} */
export function towerProgram(a, R) {
  const S = a.storeys ?? 6;
  const n = a.per_floor ?? 4;
  const unit = (fl, i) => (a.use === 'offices' ? { name: `Suite ${fl}${String.fromCharCode(65 + i)}`, area: 60 } : { name: `Apartment ${fl}${String.fromCharCode(65 + i)}`, area: a.unit_area ?? 65 });
  const floors = [];
  floors.push([{ name: 'Lobby', area: 50, row: 'A', front: true }, ...Array.from({ length: Math.max(1, n - 1) }, (_, i) => ({ ...unit(1, i), row: i % 2 ? 'A' : 'B' }))]);
  for (let f = 2; f <= S; f++) floors.push(Array.from({ length: n }, (_, i) => ({ ...unit(f, i), row: i % 2 ? 'B' : 'A' })));
  return floors;
}

// ---------------------------------------------------------------- layout: rooms in two rows either side of a hall
const HALL = 1.2;
const STAIR_W = 1.2;

/**
 * program (floors of rooms) -> placed rooms, floor by floor, in metres. Every floor has the same footprint:
 *   wide:   row A (front) | hall (full width) | row B (back); the stairs at one end of row B on every floor
 *   narrow: one column of rooms front to back, the hall beside it the full depth; the stairs at the back
 * then the whole plan is scaled (x and y) so its total floor area is `area` (when given).
 */
export function layout(program, o, R) {
  const S = program.length;
  const narrow = !!o.narrow;
  const stairs = S > 1;
  const flip = R.chance(0.5); // garage and stairs on the left or the right
  let floors;
  let W, D;
  if (!narrow) {
    const dA = o.depthA ?? R.pick([4.2, 4.5, 4.8, 5.1]);
    const dB = o.depthB ?? R.pick([3.9, 4.2, 4.5]);
    const rowW = (rooms, d) => rooms.reduce((s, x) => s + Math.max(x.minW ?? 2.4, x.area / d), 0);
    const balance = (rooms) => {
      // rooms marked A/B stay there; then move the smallest movable rooms from the longer row until they're even
      const A = rooms.filter((x) => x.row !== 'B'), B = rooms.filter((x) => x.row === 'B');
      return { A, B };
    };
    const rows = program.map(balance);
    W = Math.max(...rows.map((r) => Math.max(rowW(r.A, dA), rowW(r.B, dB) + (stairs ? STAIR_W : 0))), o.minW ?? 0);
    D = dA + HALL + dB;
    floors = rows.map(({ A, B }, fi) => {
      const out = [];
      const place = (rooms, y, d, x0, x1) => {
        if (!rooms.length) return;
        const want = rooms.map((x) => Math.max(x.minW ?? 2.4, x.area / d));
        const k = (x1 - x0) / want.reduce((s, x) => s + x, 0);
        let x = x0;
        // the garage at the end (left or right as `flip`), the front room in the middle of the rest
        const order = rooms.map((r, i) => i).sort((i, j) => (rooms[i].garage ? 1 : 0) - (rooms[j].garage ? 1 : 0));
        if (flip) order.reverse();
        for (const i of order) {
          const w = want[i] * k;
          out.push({ ...rooms[i], rect: [x, y, w, d], side: y === 0 ? 'south' : 'north' });
          x += w;
        }
      };
      place(A, 0, dA, 0, W);
      out.push({ name: 'Hall', rect: [0, dA, W, HALL], hall: true });
      const sx = flip ? W - STAIR_W : 0;
      if (stairs) out.push({ name: 'Stairs', rect: [sx, dA + HALL, STAIR_W, dB], stairs: true });
      if (B.length) place(B, dA + HALL, dB, stairs && !flip ? STAIR_W : 0, stairs && flip ? W - STAIR_W : W);
      else out.push({ name: fi === 0 ? 'Storage' : 'Loft', rect: [stairs && !flip ? STAIR_W : 0, dA + HALL, W - (stairs ? STAIR_W : 0), dB], side: 'north' });
      return out;
    });
  } else {
    const cw = o.colW ?? R.pick([4.6, 5, 5.4]);
    W = cw + HALL;
    const hx = flip ? 0 : cw, cx = flip ? HALL : 0;
    const depth = program.map((rooms) => rooms.reduce((s, x) => s + Math.max(2.4, x.area / cw), 0) + (stairs ? 3.6 : 0));
    D = Math.max(...depth);
    floors = program.map((rooms) => {
      const out = [];
      const avail = D - (stairs ? 3.6 : 0);
      const want = rooms.map((x) => Math.max(2.4, x.area / cw));
      const k = avail / want.reduce((s, x) => s + x, 0);
      // the front room first, the garage before it if there is one
      const order = rooms.map((r, i) => i).sort((i, j) => (rooms[j].garage ? 1 : 0) - (rooms[i].garage ? 1 : 0) || (rooms[j].front ? 1 : 0) - (rooms[i].front ? 1 : 0));
      let y = 0;
      for (const i of order) {
        const d = want[i] * k;
        out.push({ ...rooms[i], rect: [cx, y, cw, d], side: y === 0 ? 'south' : null, out: flip ? 'east' : 'west', col: true });
        y += d;
      }
      out.push({ name: 'Hall', rect: [hx, 0, HALL, avail], hall: true });
      if (stairs) out.push({ name: 'Stairs', rect: [0, avail, W, 3.6], stairs: true });
      return out;
    });
  }
  // scale to the asked floor area (rooms only: what `check` sums)
  if (o.area) {
    // `check` measures inside the walls: each room loses about a wall thickness T on each axis. Solve
    // sum((k w - T)(k d - T)) = area for k: a k^2 + b k + c = 0
    const T = o.wall_t ?? (narrow ? 0.15 : 0.04);
    const rs = floors.flat();
    const a = rs.reduce((s, x) => s + x.rect[2] * x.rect[3], 0), b = -T * rs.reduce((s, x) => s + x.rect[2] + x.rect[3], 0), c = rs.length * T * T - o.area;
    let k = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
    // never so small the garage door or a stair won't fit
    // a stair needs 1 m of width at least
    k = Math.max(k, ...floors.flat().filter((x) => x.garage).map((x) => (2.6 * x.garage) / x.rect[2]), ...floors.flat().filter((x) => x.stairs).map((x) => Math.max(1.0 / Math.min(x.rect[2], x.rect[3]), 3.3 / Math.max(x.rect[2], x.rect[3]))));
    for (const x of floors.flat()) x.rect = x.rect.map((v) => v * k);
    W *= k;
    D *= k;
  }
  // round the edges, not the sizes, so rooms that meet still meet exactly
  for (const x of floors.flat()) {
    const [a, b, w, d] = x.rect;
    x.rect = [r2(a), r2(b), r2(r2(a + w) - r2(a)), r2(r2(b + d) - r2(b))];
  }
  return { floors, W: r2(W), D: r2(D), narrow, flip };
}

/** placed rooms -> one floorplan_build per 8 floors (doors to the hall, a front door, windows out, the stairs) */
export function planCommands(L, o = {}, R) {
  const cmds = [];
  const H = o.wall_height ?? 2.7;
  const chunks = [];
  for (let i = 0; i < L.floors.length; i += 8) chunks.push(L.floors.slice(i, i + 8));
  let windows = 0;
  chunks.forEach((chunk, ci) => {
    const floors = chunk.map((rooms, fiLocal) => {
      const fi = ci * 8 + fiLocal;
      const ops = [];
      const last = fi === L.floors.length - 1;
      for (const x of rooms) {
        if (x.hall) continue;
        if (x.stairs) {
          // the doorway is as wide as the wall it's in allows (the hall side of a 1.2 m stair is about 0.8 m clear)
          const side = Math.min(x.rect[2], x.rect[3]);
          // narrow plans: the stairs meet the hall only on the hall's 1.2 m end, walls on both sides of it
          ops.push({ kind: 'opening', between: [x.name, 'Hall'], width: L.narrow ? 0.5 : r2(Math.min(0.9, side - 0.45)) });
          continue;
        }
        ops.push({ kind: x.open ? 'open' : 'door', between: [x.name, 'Hall'] });
        // points along the outside wall: the door at a third, windows at two thirds (and a quarter), so none overlap
        const [rx, ry, rw, rd] = x.rect;
        const side = x.col ? (x.rect[1] === 0 ? 'south' : x.out) : x.side;
        const along = (f) => (side === 'south' ? [r2(rx + rw * f), ry] : side === 'north' ? [r2(rx + rw * f), r2(ry + rd)] : side === 'west' ? [rx, r2(ry + rd * f)] : [r2(rx + rw), r2(ry + rd * f)]);
        x.side = side;
        if (fi === 0 && x.front) ops.push({ kind: 'door', between: [x.name, 'outside'], side, at: along(0.3) });
        if (x.garage) ops.push({ kind: 'door', between: [x.name, 'outside'], side: x.rect[1] === 0 ? 'south' : side, width: r2(Math.min(x.rect[2] - 0.6, 2.4 * x.garage + (x.garage > 1 ? 0.4 : 0.2))), height: 2.1 });
        else if (x.side) {
          ops.push({ kind: 'window', between: [x.name, 'outside'], side, width: x.wet ? 0.6 : 1.2, at: along(fi === 0 && x.front ? 0.72 : 0.62) });
          windows++;
          // more glass where the view is (or where asked)
          if (o.glass && !x.wet && !(x.front && fi === 0) && (side === 'south' || side === 'north' ? rw : rd) > 4.2) {
            ops.push({ kind: 'window', between: [x.name, 'outside'], side, width: 1.0, at: along(0.22) });
            windows++;
          }
        }
      }
      const f = { rooms: rooms.map((x) => ({ name: x.name, rect: x.rect })), openings: ops };
      if (!last && rooms.some((x) => x.stairs)) f.stairs = [{ room: 'Stairs' }];
      return f;
    });
    const z = r2((o.elevation ?? 0) + ci * 8 * H);
    cmds.push({ cmd: 'floorplan_build', units: 'm', ...(H !== 2.7 ? { wall_height: H } : {}), ...(z || o.origin ? { origin: [o.origin?.[0] ?? 0, o.origin?.[1] ?? 0, z] } : {}), floors });
  });
  return { cmds, windows };
}

/** posts under a raised floor: every ~3 m round the footprint, from the ground up to the floor */
export function pilings(W, D, h, origin = [0, 0]) {
  const out = [];
  const nx = Math.max(1, Math.ceil(W / 3)), ny = Math.max(1, Math.ceil(D / 3));
  let i = 1;
  for (let a = 0; a <= nx; a++) for (let b = 0; b <= ny; b++) {
    if (a > 0 && a < nx && b > 0 && b < ny) continue;
    const x = origin[0] + r2((W * a) / nx - 0.15), y = origin[1] + r2((D * b) / ny - 0.15);
    out.push(...box(`Piling ${i++}`, x, y, 0, 0.3, 0.3, h));
  }
  return out;
}

// ---------------------------------------------------------------- parts: boards in groups
/** one solid board as a group: a rectangle pushed up. ids of what it makes aren't needed later */
let nextFace = 0;
export const resetNames = () => (nextFace = 0);
export function box(name, x, y, z, w, d, h) {
  const f = `f${++nextFace}`;
  return [
    { cmd: 'begin_group', name },
    { cmd: 'rect', from: [r3(x), r3(y), r3(z)], to: [r3(x + w), r3(y + d), r3(z)], as: f },
    { cmd: 'pushpull', face: `@${f}`, distance: r3(h) },
    { cmd: 'end_group' },
  ];
}

/** a thing made of parts at (x, y, z). kind: table|desk|cabinet|bookshelf|bed|sofa|chair|counter. a: sizes and counts */
export function parts(kind, a, at = [0, 0, 0], R) {
  const [X, Y, Z] = at;
  const W = a.w, Dp = a.d, H = a.h;
  const t = a.t ?? (kind === 'table' || kind === 'desk' ? 0.03 : 0.018);
  const out = [{ cmd: 'begin_group', name: a.name ?? cap(kind) }];
  const p = (name, x, y, z, w, d, h) => out.push(...box(name, X + x, Y + y, Z + z, w, d, h));
  if (kind === 'table' || kind === 'desk') {
    const legs = a.legs ?? 4;
    const lw = a.leg ?? 0.05;
    const inset = 0.04;
    p('Top', 0, 0, H - t, W, Dp, t);
    const spots = legs === 4 ? [[inset, inset], [W - inset - lw, inset], [inset, Dp - inset - lw], [W - inset - lw, Dp - inset - lw]] : [[W / 2 - lw / 2, Dp / 2 - lw / 2]];
    spots.forEach(([x, y], i) => p(`Leg ${i + 1}`, x, y, 0, lw, lw, H - t));
    if (kind === 'desk') for (let i = 1; i <= (a.drawers ?? 0); i++) p(`Drawer ${i}`, W - 0.45 - inset, 0.02, H - t - 0.16 * i, 0.4, Dp - 0.06, 0.14);
  } else if (kind === 'cabinet' || kind === 'bookshelf' || kind === 'counter') {
    p('Side 1', 0, 0, 0, t, Dp, H);
    p('Side 2', W - t, 0, 0, t, Dp, H);
    p('Bottom', t, 0, 0.08, W - 2 * t, Dp, t);
    p('Top', t, 0, H - t, W - 2 * t, Dp, t);
    p('Back', t, Dp - 0.006, 0.08 + t, W - 2 * t, 0.006, H - 0.08 - 2 * t);
    const shelves = a.shelves ?? 0;
    for (let i = 1; i <= shelves; i++) p(`Shelf ${i}`, t, 0.02, r3(0.08 + ((H - 0.08) * i) / (shelves + 1)), W - 2 * t, Dp - 0.03, t);
    const doors = a.doors ?? 0, drawers = a.drawers ?? 0;
    for (let i = 1; i <= drawers; i++) p(`Drawer ${i}`, t, -0.02, H - t - 0.18 * i, W - 2 * t, 0.02, 0.16);
    const dh = H - 0.1 - 0.18 * drawers - t;
    for (let i = 1; i <= doors; i++) p(`Door ${i}`, t + ((W - 2 * t) * (i - 1)) / doors, -0.02, 0.09, (W - 2 * t) / doors - 0.003, 0.02, dh);
  } else if (kind === 'bed') {
    p('Frame', 0, 0, 0.1, W, Dp - 0.06, 0.2);
    p('Mattress', 0.03, 0.03, 0.3, W - 0.06, Dp - 0.12, 0.22);
    p('Headboard', 0, Dp - 0.06, 0, W, 0.06, H);
    for (const [i, [x, y]] of [[0, 0], [W - 0.06, 0], [0, Dp - 0.06], [W - 0.06, Dp - 0.06]].entries()) p(`Leg ${i + 1}`, x, y, 0, 0.06, 0.06, 0.1);
  } else if (kind === 'sofa') {
    p('Base', 0.15, 0, 0, W - 0.3, Dp, 0.42);
    p('Back', 0.15, Dp - 0.2, 0.42, W - 0.3, 0.2, 0.42);
    p('Arm 1', 0, 0, 0, 0.15, Dp, 0.62);
    p('Arm 2', W - 0.15, 0, 0, 0.15, Dp, 0.62);
  } else if (kind === 'chair') {
    const lw = 0.04;
    p('Seat', 0, 0, 0.42, W, Dp, 0.03);
    for (const [i, [x, y]] of [[0, 0], [W - lw, 0], [0, Dp - lw], [W - lw, Dp - lw]].entries()) p(`Leg ${i + 1}`, x, y, 0, lw, lw, 0.42);
    p('Back', 0, Dp - 0.03, 0.45, W, 0.03, 0.45);
  }
  out.push({ cmd: 'end_group' });
  return out;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** furniture for a room by its name, placed in its middle on the floor (z): the furnish teacher */
export function furnishRoom(room, z, R) {
  const [x, y, w, d] = room.rect;
  const n = room.name.toLowerCase();
  const put = (kind, a) => parts(kind, a, [r3(x + (w - a.w) / 2), r3(y + (d - a.d) / 2), z], R);
  if (/bed/.test(n) && !/bath/.test(n)) return put('bed', { w: /primary/.test(n) ? 1.6 : 1.4, d: 2.0, h: 1.0, name: 'Bed' });
  if (/living|family|studio/.test(n)) return put('sofa', { w: Math.min(2.2, w - 0.6), d: 0.9, h: 0.84, name: 'Sofa' });
  if (/dining/.test(n)) return put('table', { w: 1.6, d: 0.9, h: 0.75, name: 'Dining Table' });
  if (/kitchen/.test(n)) return put('counter', { w: Math.min(2.4, w - 0.6), d: 0.6, h: 0.9, doors: 2, drawers: 1, name: 'Kitchen Counter' });
  if (/office|suite/.test(n)) return put('desk', { w: 1.4, d: 0.7, h: 0.75, drawers: 2, name: 'Desk' });
  if (/conference/.test(n)) return put('table', { w: Math.min(3, w - 1.2), d: 1.1, h: 0.75, name: 'Conference Table' });
  return [];
}
