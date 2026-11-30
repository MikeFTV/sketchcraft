// The Car model example (examples/car_model.sketchcraft): a four-door sedan built as SubD panels on one shared cage,
// front toward +X, Z up, metres. `build(exec, engine)` runs the commands through any engine (the /try page's WebAssembly
// engine in Node, tools/web/engine-node.mjs); LEVELS=2 is what ships.
const L = 4.485, W = 1.725, WB = 2.67, R_TIRE = 0.3125, TRACK = 1.49, AXLE_Z = 0.33;
const XF = L / 2 - 0.8, XR = XF - WB; // axles
const ARCH = 0.38;
// stations front to rear: x, half width w, bottom zb, rocker zr, shoulder zs, and either hood/deck zh or a cabin
// measured off the blueprints (side, top and front, from the first Car file), front toward +X
const C = (wr, zw, rw, ze, zt) => ({ wr, zw, rw, ze, zt });
const st = [
  { x: 2.2, w: 0.58, zb: 0.26, zr: 0.3, zs: 0.52, zh: 0.6 },
  { x: 2.14, w: 0.76, zb: 0.2, zr: 0.24, zs: 0.6, zh: 0.67 },
  { x: 2.02, w: 0.82, zb: 0.18, zr: 0.22, zs: 0.66, zh: 0.745 },
  { x: XF + 0.4, w: 0.845, zb: 0.19, zr: 0.24, zs: 0.72, zh: 0.81 },
  { x: XF + 0.26, w: 0.85, zb: 0.2, zr: 0.26, zs: 0.75, zh: 0.85 },
  { x: XF, w: 0.855, zb: 0.2, zr: 0.26, zs: 0.79, zh: 0.9 },
  { x: XF - 0.26, w: 0.86, zb: 0.2, zr: 0.26, zs: 0.83, zh: 0.935 },
  { x: XF - 0.38, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.85, zh: 0.95 },
  { x: 0.92, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.87, cab: C(0.765, 0.93, 0.72, 0.95, 0.975) },
  { x: 0.62, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.88, cab: C(0.765, 0.94, 0.65, 1.13, 1.17) },
  { x: 0.3, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.89, cab: C(0.76, 0.95, 0.53, 1.35, 1.37) },
  { x: 0.1, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.9, cab: C(0.755, 0.96, 0.525, 1.39, 1.425) },
  { x: -0.2, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.905, cab: C(0.75, 0.965, 0.525, 1.395, 1.43) },
  { x: -0.3, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.91, cab: C(0.75, 0.967, 0.525, 1.395, 1.43) },
  { x: -0.4, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.915, cab: C(0.748, 0.97, 0.525, 1.395, 1.43) },
  { x: XR + 0.38, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.93, cab: C(0.745, 0.98, 0.52, 1.39, 1.425) },
  { x: XR + 0.26, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.935, cab: C(0.742, 0.985, 0.515, 1.38, 1.41) },
  { x: -1.08, w: 0.8625, zb: 0.2, zr: 0.26, zs: 0.94, cab: C(0.738, 0.99, 0.5, 1.355, 1.38) },
  { x: XR, w: 0.86, zb: 0.2, zr: 0.26, zs: 0.95, cab: C(0.725, 1.0, 0.49, 1.27, 1.3) },
  { x: XR - 0.26, w: 0.858, zb: 0.21, zr: 0.27, zs: 0.96, cab: C(0.71, 1.005, 0.5, 1.15, 1.18) },
  { x: XR - 0.38, w: 0.855, zb: 0.22, zr: 0.28, zs: 0.97, zh: 1.1 },
  { x: -1.85, w: 0.83, zb: 0.25, zr: 0.3, zs: 0.98, zh: 1.075 },
  { x: -2.04, w: 0.78, zb: 0.3, zr: 0.34, zs: 0.96, zh: 1.06 },
  { x: -2.13, w: 0.7, zb: 0.32, zr: 0.36, zs: 0.9, zh: 1.035 },
  { x: -2.18, w: 0.58, zb: 0.34, zr: 0.38, zs: 0.8, zh: 0.95 },
];
// the side's wedge: the character line from the top of the front arch rises to the taillight
const charZ = (x) => (x > 1.24 ? 0.67 - (x - 1.24) * 0.1 : x < -1.84 ? 0.92 : 0.67 + ((1.24 - x) * 0.25) / 3.08);
const archZ = (x) => {
  for (const xa of [XF, XR]) {
    const d = Math.abs(x - xa);
    if (d < ARCH - 1e-6) return AXLE_Z + 0.03 + Math.sqrt(ARCH * ARCH - d * d);
  }
  return null;
};
// half profile p0..p7 as [y, z]
function half(s) {
  const a = archZ(s.x);
  const p = [[0, s.zb]];
  if (a != null) p.push([0.6, a], [s.w, a]);
  else p.push([s.w * 0.8, s.zb + 0.01], [s.w, s.zr]);
  p.push([s.w, Math.min(s.zs - 0.04, Math.max(charZ(s.x), (a ?? s.zr) + 0.06))], [s.w * 0.975, s.zs]);
  if (s.cab) p.push([s.cab.wr, s.cab.zw], [s.cab.rw, s.cab.ze], [0, s.cab.zt]);
  else p.push([s.w * 0.86, s.zh - 0.01], [s.w * 0.45, s.zh], [0, s.zh + 0.005]);
  return p;
}
const N = 14;
const points = [];
const ringStart = [];
for (const s of st) {
  ringStart.push(points.length);
  const h = half(s);
  const ring = [...h, ...h.slice(1, 7).reverse().map(([y, z]) => [-y, z])];
  for (const [y, z] of ring) points.push([s.x, y, z]);
}
const faces = [], materials = [];
const inCab = (s) => !!s.cab;
for (let i = 0; i + 1 < st.length; i++) {
  const a = st[i], b = st[i + 1];
  for (let k = 0; k < N; k++) {
    const k1 = (k + 1) % N;
    faces.push([ringStart[i] + k, ringStart[i + 1] + k, ringStart[i + 1] + k1, ringStart[i] + k1]);
    const mid = (a.x + b.x) / 2;
    let m = 'Car paint';
    if (k === 0 || k === 13) m = 'Car underside';
    if ((k === 5 || k === 8) && inCab(a) && inCab(b) && mid < 0.85 && mid > -1.15) m = 'Car glass';
    if ((k === 5 || k === 8) && Math.abs(mid + 0.25) < 0.01) m = 'Car trim'; // B-pillar, blacked out
    if ((k === 6 || k === 7) && inCab(a) && inCab(b) && (mid > 0.2 || mid < -1.03)) m = 'Car glass';
    if ((k === 3 || k === 10 || k === 4 || k === 9) && i === 0) m = 'Car headlight';
    if ((k === 3 || k === 10) && i >= st.length - 3) m = 'Car taillight';
    if ((k === 1 || k === 12) && (i <= 1 || i >= st.length - 3)) m = 'Car trim';
    materials.push(m);
  }
}
// ends: an inner ring a little further out and drawn in, then a cap, so the nose and tail round over instead of
// meeting one flat many-sided face
const capFaces = { front: [], rear: [], frontK: [], rearK: [] };
function endCap(ri, dir, mat, ringMat) {
  const into = dir > 0 ? capFaces.front : capFaces.rear;
  const base = ringStart[ri];
  const ring = [...Array(N).keys()].map((k) => points[base + k]);
  const cy = 0, cz = ring.reduce((a, p) => a + p[2], 0) / N;
  const inner = points.length;
  for (const p of ring) points.push([p[0] + dir * 0.035, cy + (p[1] - cy) * 0.55, cz + (p[2] - cz) * 0.6]);
  for (let k = 0; k < N; k++) {
    const k1 = (k + 1) % N;
    const q = [base + k, base + k1, inner + k1, inner + k];
    faces.push(dir > 0 ? q.reverse() : q);
    into.push(faces[faces.length - 1]);
    (dir > 0 ? capFaces.frontK : capFaces.rearK).push([k, faces[faces.length - 1]]);
    materials.push(ringMat(k));
  }
  const cap = [...Array(N).keys()].map((k) => inner + k);
  faces.push(dir > 0 ? cap : cap.reverse());
  into.push(faces[faces.length - 1]);
  materials.push(mat);
}
endCap(0, 1, 'Car paint', (k) => (k === 3 || k === 4 || k === 9 || k === 10 ? 'Car headlight' : k === 0 || k === 13 ? 'Car trim' : 'Car paint'));
endCap(st.length - 1, -1, 'Car paint', (k) => (k === 3 || k === 10 ? 'Car taillight' : k === 0 || k === 13 || k === 1 || k === 12 ? 'Car trim' : 'Car paint'));
// crease the wheel-arch lips (p2 along arch stations)
const creases = [];
for (let i = 0; i + 1 < st.length; i++) if (archZ(st[i].x) != null || archZ(st[i + 1].x) != null) {
  creases.push([ringStart[i] + 2, ringStart[i + 1] + 2], [ringStart[i] + 12, ringStart[i + 1] + 12]);
}

// the rocker line: creased bottom corner all along, so the sill stays straight between the wheels
for (let i = 0; i + 1 < st.length; i++) if (archZ(st[i].x) == null && archZ(st[i + 1].x) == null) creases.push([ringStart[i] + 2, ringStart[i + 1] + 2], [ringStart[i] + 12, ringStart[i + 1] + 12], [ringStart[i] + 1, ringStart[i + 1] + 1], [ringStart[i] + 13, ringStart[i + 1] + 13]);
// the character line, creased from arch to arch and on to the taillights
for (let i = 2; i + 3 < st.length; i++) creases.push([ringStart[i] + 3, ringStart[i + 1] + 3], [ringStart[i] + 11, ringStart[i + 1] + 11]);
// the window line: creased along the cabin so the glass meets the body on a crisp edge
for (let i = 0; i + 1 < st.length; i++) if (st[i].cab && st[i + 1].cab) creases.push([ringStart[i] + 5, ringStart[i + 1] + 5], [ringStart[i] + 9, ringStart[i + 1] + 9]);

const MATS = [
  ['Car paint', [0.07, 0.13, 0.3]], ['Car glass', [0.06, 0.07, 0.09]], ['Car underside', [0.08, 0.08, 0.08]],
  ['Car trim', [0.12, 0.12, 0.13]], ['Car headlight', [0.86, 0.9, 0.95]], ['Car plate', [0.93, 0.93, 0.9]], ['Car taillight', [0.78, 0.08, 0.06]],
  ['Car tire', [0.07, 0.07, 0.075]], ['Car rim', [0.72, 0.73, 0.75]], ['Car chrome', [0.85, 0.86, 0.88]], ['Car gap', [0.02, 0.02, 0.025]],
];

async function wheel(ex) {
  const wg = (await ex({ cmd: 'begin_group', name: 'Wheel' })).group;
  const t = (await ex({ cmd: 'circle', center: [0, 0, R_TIRE], radius: R_TIRE, normal: [0, 1, 0], segments: 48 })).face;
  const cap = (await ex({ cmd: 'pushpull', face: t, distance: 0.215 })).face;
  const tire = [];
  const rim = [];
  // shoulder and sidewall, then the rim's lip, its dish and the hub: each an Inset with depth
  tire.push(...(await ex({ cmd: 'inset', faces: [cap], distance: 0.022, depth: -0.014 })).border);
  tire.push(...(await ex({ cmd: 'inset', faces: [cap], distance: 0.055, depth: -0.012 })).border);
  rim.push(...(await ex({ cmd: 'inset', faces: [cap], distance: 0.014, depth: 0.004 })).border);
  rim.push(...(await ex({ cmd: 'inset', faces: [cap], distance: 0.012, depth: -0.045 })).border);
  rim.push(...(await ex({ cmd: 'inset', faces: [cap], distance: 0.12, depth: 0.03 })).border);
  rim.push(cap);
  const all = (await ex({ cmd: 'faces' })).faces.filter((f) => f.group === wg).map((f) => f.id);
  await ex({ cmd: 'paint', ids: all, material: 'Car tire' });
  await ex({ cmd: 'paint', ids: rim, material: 'Car rim' });
  await ex({ cmd: 'end_group' });
  return await ex({ cmd: 'make_component', ids: [wg], name: 'Wheel' });
}

async function box(ex, name, a, b, mat) {
  await ex({ cmd: 'begin_group', name });
  const f = (await ex({ cmd: 'rect', from: [a[0], a[1], a[2]], to: [b[0], b[1], a[2]] })).face;
  await ex({ cmd: 'pushpull', face: f, distance: b[2] - a[2] });
  const ids = (await ex({ cmd: 'faces' })).faces.filter((x) => x.group != null).map((x) => x.id);
  await ex({ cmd: 'end_group' });
  return ids;
}

async function solid(ex, name, a, b, mat) {
  const g = (await ex({ cmd: 'begin_group', name })).group;
  const f = (await ex({ cmd: 'rect', from: a, to: [b[0], b[1], a[2]] })).face;
  await ex({ cmd: 'pushpull', face: f, distance: b[2] - a[2] });
  const ids = (await ex({ cmd: 'faces' })).faces.filter((x) => x.group === g).map((x) => x.id);
  await ex({ cmd: 'paint', ids, material: mat });
  await ex({ cmd: 'end_group' });
  return { g, ids };
}

async function cylinder(ex, name, c, r, n, len, mat) {
  const g = (await ex({ cmd: 'begin_group', name })).group;
  const f = (await ex({ cmd: 'circle', center: c, radius: r, normal: n, segments: 20 })).face;
  const cap = (await ex({ cmd: 'pushpull', face: f, distance: len })).face;
  await ex({ cmd: 'inset', faces: [cap], distance: 0.006, depth: -0.04 }); // the pipe's open end
  const ids = (await ex({ cmd: 'faces' })).faces.filter((x) => x.group === g).map((x) => x.id);
  await ex({ cmd: 'paint', ids, material: mat });
  await ex({ cmd: 'end_group' });
}

let engine = null;
async function details(ex) {
  // door mirrors at the A-pillar base, and door handles
  for (const sgn of [1, -1]) {
    const side = sgn > 0 ? 'left' : 'right';
    const ys = (a, b) => [Math.min(sgn * a, sgn * b), Math.max(sgn * a, sgn * b)];
    const [ma, mb] = ys(0.74, 0.93);
    await solid(ex, `Mirror ${side}`, [0.57, ma, 0.97], [0.69, mb, 1.06], 'Car paint');
    for (const x of [0.12, -0.62]) {
      const [ha, hb] = ys(0.855, 0.875);
      await solid(ex, `Door handle ${side}`, [x - 0.07, ha, 0.85], [x + 0.07, hb, 0.875], 'Car chrome');
    }
  }
  // the nose and tail as built: how far forward (or back) the body is at a height and side offset
  const P = engine.scene().positions;
  const surf = (y, z, sign) => {
    let best = null;
    for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - y) < 0.03 && Math.abs(P[i + 2] - z) < 0.03) best = best == null ? P[i] : sign > 0 ? Math.max(best, P[i]) : Math.min(best, P[i]);
    return best;
  };
  // the face: quad round headlights, a wide grille, the mesh intake and the fog lights
  for (const sg of [1, -1]) {
    for (const [y, r] of [[0.635, 0.06], [0.49, 0.045]]) {
      const x = surf(sg * y, 0.56, 1) ?? 2.1;
      await lamp(ex, `Headlamp ${sg > 0 ? 'left' : 'right'}`, [x - 0.03, sg * y, 0.56], r, 'Car headlight');
    }
    const xf = surf(sg * 0.66, 0.31, 1) ?? 2.15;
    await lamp(ex, `Fog light ${sg > 0 ? 'left' : 'right'}`, [xf - 0.025, sg * 0.66, 0.31], 0.045, 'Car headlight');
  }
  const xg = surf(0, 0.565, 1) ?? 2.15;
  await solid(ex, 'Grille', [xg - 0.04, -0.36, 0.5], [xg + 0.008, 0.36, 0.63], 'Car chrome');
  await solid(ex, 'Grille mesh', [xg - 0.03, -0.33, 0.515], [xg + 0.014, 0.33, 0.615], 'Car trim');
  const xi = surf(0, 0.31, 1) ?? 2.15;
  await solid(ex, 'Intake', [xi - 0.04, -0.4, 0.25], [xi + 0.006, 0.4, 0.37], 'Car trim');
  await solid(ex, 'Front plate', [xi - 0.01, -0.24, 0.385], [xi + 0.012, 0.24, 0.48], 'Car plate');
  const xr = surf(0, 0.57, -1) ?? -2.18;
  await solid(ex, 'Rear plate', [xr - 0.012, -0.24, 0.5], [xr + 0.01, 0.24, 0.64], 'Car plate');
  const xe = surf(-0.45, 0.4, -1) ?? -2.15;
  await cylinder(ex, 'Exhaust', [xe + 0.06, -0.45, 0.36], 0.04, [-1, 0, 0], 0.1, 'Car chrome');
}

// a round lamp facing forward: a short cylinder, its lens inset and dished
async function lamp(ex, name, c, r, mat) {
  const g = (await ex({ cmd: 'begin_group', name })).group;
  const f = (await ex({ cmd: 'circle', center: c, radius: r, normal: [1, 0, 0], segments: 24 })).face;
  const cap = (await ex({ cmd: 'pushpull', face: f, distance: 0.05 })).face;
  const ring = (await ex({ cmd: 'inset', faces: [cap], distance: r * 0.15, depth: -0.012 })).border;
  const ids = (await ex({ cmd: 'faces' })).faces.filter((x) => x.group === g).map((x) => x.id);
  await ex({ cmd: 'paint', ids, material: 'Car chrome' });
  await ex({ cmd: 'paint', ids: [cap], material: mat });
  await ex({ cmd: 'end_group' });
}

// ---------------------------------------------------------------- panels
// every cage quad between station i and i+1, ring segment k (0..13; 0..6 the +Y side, 7..13 its mirror k -> 13 - k)
const quad = (i, k) => [ringStart[i] + k, ringStart[i + 1] + k, ringStart[i + 1] + ((k + 1) % N), ringStart[i] + ((k + 1) % N)];
const segs = (a, b) => [...Array(b - a + 1).keys()].map((j) => a + j);
const left = (ks) => ks, right = (ks) => ks.map((k) => 13 - k);
const sel = (is, ks) => is.flatMap((i) => ks.map((k) => [i, k]));
const capK = (which, ks) => capFaces[which + 'K'].filter(([k]) => ks.includes(k)).map(([, f]) => f);
const capCentre = (which) => capFaces[which].filter((f) => f.length > 4);
// stations: 0 nose .. 8 cowl (0.92), 10 windshield top (0.3), 12/13 B-pillar, 15/16 rear arch front, 17 C-pillar top,
// 19 rear-window base, 20 deck, 24 tail
const PANELS = [
  ['Hood', sel(segs(0, 7), [5, 6, 7, 8]), 'Car paint', capK('front', [5, 6, 7, 8])],
  ['Fender left', sel(segs(2, 7), left([1, 2, 3, 4])), 'Car paint'],
  ['Fender right', sel(segs(2, 7), right([1, 2, 3, 4])), 'Car paint'],
  ['Front bumper', sel(segs(0, 1), [0, 1, 2, 3, 10, 11, 12, 13]), 'Car paint', [...capK('front', [0, 1, 2, 3, 10, 11, 12, 13]), ...capCentre('front')]],
  ['Headlights', sel(segs(0, 1), [4, 9]), 'Car headlight', capK('front', [4, 9])],
  ['A-pillar left', sel(segs(8, 9), left([5])), 'Car trim'],
  ['A-pillar right', sel(segs(8, 9), right([5])), 'Car trim'],
  ['Windshield', sel(segs(8, 9), [6, 7]), 'Car glass'],
  ['Front door left', sel(segs(8, 11), left([1, 2, 3, 4])), 'Car paint'],
  ['Front door right', sel(segs(8, 11), right([1, 2, 3, 4])), 'Car paint'],
  ['Front door glass left', sel(segs(10, 11), left([5])), 'Car glass'],
  ['Front door glass right', sel(segs(10, 11), right([5])), 'Car glass'],
  ['B-pillar left', sel([12], left([1, 2, 3, 4, 5])), 'Car trim'],
  ['B-pillar right', sel([12], right([1, 2, 3, 4, 5])), 'Car trim'],
  ['Roof', sel(segs(10, 16), [6, 7]), 'Car paint'],
  ['Rear door left', [...sel(segs(13, 14), left([1, 2, 3, 4])), ...sel([15, 16], left([3, 4]))], 'Car paint'],
  ['Rear door right', [...sel(segs(13, 14), right([1, 2, 3, 4])), ...sel([15, 16], right([3, 4]))], 'Car paint'],
  ['Rear door glass left', sel(segs(13, 15), left([5])), 'Car glass'],
  ['Rear door glass right', sel(segs(13, 15), right([5])), 'Car glass'],
  ['C-pillar left', sel(segs(16, 18), left([5])), 'Car paint'],
  ['C-pillar right', sel(segs(16, 18), right([5])), 'Car paint'],
  ['Rear window', sel(segs(17, 18), [6, 7]), 'Car glass'],
  ['Rear fender left', [...sel(segs(15, 21), left([1, 2])), ...sel(segs(17, 20), left([3, 4]))], 'Car paint'],
  ['Rear fender right', [...sel(segs(15, 21), right([1, 2])), ...sel(segs(17, 20), right([3, 4]))], 'Car paint'],
  ['Trunk', sel(segs(19, 23), [5, 6, 7, 8]), 'Car paint', capK('rear', [5, 6, 7, 8])],
  ['Taillight left', sel(segs(21, 23), [3, 4]), 'Car taillight', capK('rear', [3, 4])],
  ['Taillight right', sel(segs(21, 23), [9, 10]), 'Car taillight', capK('rear', [9, 10])],
  ['Rear bumper', sel(segs(22, 23), [0, 1, 2, 11, 12, 13]), 'Car paint', [...capK('rear', [0, 1, 2, 11, 12, 13]), ...capCentre('rear')]],
  ['Underbody', sel(segs(2, 21), [0, 13]), 'Car underside'],
];
const GAP = 0.003;
const LEVELS = +(process.env.LEVELS ?? 2);

function panelCage(cells, extra = []) {
  const fs = [...cells.map(([i, k]) => quad(i, k)), ...extra];
  const used = [...new Set(fs.flat())];
  const idx = new Map(used.map((v, j) => [v, j]));
  const pts = used.map((v) => [...points[v]]);
  const pf = fs.map((f) => f.map((v) => idx.get(v)));
  // the panel's outline (edges only one of its faces uses) is pulled in by GAP, so neighbours leave a shut line
  const key = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
  const n = new Map();
  for (const f of pf) for (let j = 0; j < f.length; j++) { const kk = key(f[j], f[(j + 1) % f.length]); n.set(kk, (n.get(kk) ?? 0) + 1); }
  const rim = new Set();
  for (const [kk, c] of n) if (c === 1) for (const v of kk.split(',')) rim.add(+v);
  const centre = new Map();
  for (const f of pf) {
    const c = [0, 1, 2].map((a) => f.reduce((s, v) => s + pts[v][a], 0) / f.length);
    for (const v of f) { const e = centre.get(v) ?? [0, 0, 0, 0]; centre.set(v, [e[0] + c[0], e[1] + c[1], e[2] + c[2], e[3] + 1]); }
  }
  const moved = pts.map((p, v) => {
    if (!rim.has(v)) return p;
    const c = centre.get(v); const d = [c[0] / c[3] - p[0], c[1] / c[3] - p[1], c[2] / c[3] - p[2]];
    const l = Math.hypot(...d) || 1;
    return [p[0] + (d[0] / l) * GAP, p[1] + (d[1] / l) * GAP, p[2] + (d[2] / l) * GAP];
  });
  return { points: moved, faces: pf };
}

async function panels(ex) {
  const used = new Set();
  for (const [name, cells, mat, extra] of PANELS) {
    for (const [i, k] of cells) {
      if (used.has(i + ':' + k)) console.log('twice', name, i + ':' + k);
      used.add(i + ':' + k);
    }
    const { points: p, faces: f } = panelCage(cells, extra ?? []);
    await ex({ cmd: 'subd', name, points: p, faces: f, materials: f.map(() => mat), levels: LEVELS });
  }
  const missing = [];
  for (let i = 0; i + 1 < st.length; i++) for (let k = 0; k < N; k++) if (!used.has(i + ':' + k)) missing.push(i + ':' + k);
  if (missing.length) console.log('not on any panel:', missing.join(' '));
  // behind the panels: the whole body drawn in a little, dark, so the gaps read as shut lines
  const inner = points.map((p) => [p[0] * 0.995, p[1] * 0.99, 0.62 + (p[2] - 0.62) * 0.99]);
  await ex({ cmd: 'subd', name: 'Inner shell', points: inner, faces, materials: faces.map(() => 'Car gap'), levels: 1, editable: false });
}

export async function build(ex, e) {
  engine = e;
  for (const [name, color] of MATS) await ex({ cmd: 'material', name, color });
  await panels(ex);
  const w = await wheel(ex);
  const comp = w.component ?? w.id ?? 'Wheel';
  const yIn = TRACK / 2 - 0.1075;
  for (const xa of [XF, XR]) {
    // the component's origin is its box's corner, half a wheel behind the hub
    await ex({ cmd: 'place', component: 'Wheel', at: [xa - R_TIRE, yIn, 0] });
    await ex({ cmd: 'place', component: 'Wheel', at: [xa + R_TIRE, -yIn, 0], rotate: 180 });
  }
  // the original wheel stays where it was built: remove that instance
  await ex({ cmd: 'delete', ids: [w.instance] }); // the wheel as built, at the origin
  await details(ex);
  return comp;
}
