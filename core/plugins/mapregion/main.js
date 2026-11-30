// Map region: a real place from OpenStreetMap (#362). Asks for a latitude and longitude (the model's own location when
// it has one) and a size, downloads that box from the Overpass API (the only host this plugin lists), and builds:
// buildings pushed up to their height (from height, building:levels, or a default), roads and paths as strips by type,
// water and green areas as painted faces. With a location from Model › Add location, it all sits on that terrain.
// Map data © OpenStreetMap contributors, under the ODbL: the model gets a note saying so.

const OVERPASS = "https://overpass-api.de/api/interpreter";
const M_PER_DEG = 111320; // the same as Add location (core/src/geo.rs), so the map lines up with its imagery
const MAX_BUILDINGS = 1200;
const MAX_ROADS = 700;
const MAX_AREAS = 250;

const COLORS = {
  building: [0.86, 0.84, 0.8],
  road: [0.36, 0.36, 0.38],
  path: [0.66, 0.62, 0.55],
  water: [0.45, 0.65, 0.85],
  green: [0.55, 0.72, 0.45],
};

/** a road's width (m) by its kind: lanes × 3.2 when it says how many */
const ROAD_WIDTH = { motorway: 14, trunk: 12, primary: 10, secondary: 9, tertiary: 8, unclassified: 6, residential: 6, living_street: 5, service: 4, track: 3, motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 6, tertiary_link: 6 };
const PATHS = new Set(["footway", "path", "cycleway", "pedestrian", "steps", "bridleway", "corridor"]);
const SKIP_ROADS = new Set(["proposed", "construction", "abandoned", "platform", "raceway", "bus_stop", "elevator"]);

// ---- reading OSM ---------------------------------------------------------------------------------

/** The most a building may be pushed up (m): the tallest real building is under 900. Whatever the data says, no more. */
const MAX_HEIGHT = 900;
/** Names go into the model: control characters, bidi marks and other invisible characters are taken out. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffc]|\p{Cf}/gu;

/** A name from OSM (or anything else a reply holds) as a model name: text only (a number is its digits), one line, no
 * hidden characters, at most 80 long; `fallback` when nothing is left. */
function cleanName(v, fallback) {
  const s = typeof v === "string" || typeof v === "number" ? String(v) : "";
  const t = s.slice(0, 400).replace(HIDDEN, "").replace(/\s+/g, " ").trim().slice(0, 80);
  return t || fallback;
}

/** "12", "12 m", "12.5m", "40'", "40 ft" → meters (NaN if it isn't a length) */
function parseHeight(s) {
  if (s == null) return NaN;
  const t = String(s).trim().toLowerCase().replace(",", ".");
  const ft = t.match(/^([\d.]+)\s*(?:'|ft|feet)$/);
  if (ft) return Number(ft[1]) * 0.3048;
  const m = t.match(/^([\d.]+)\s*m?$/);
  return m ? Number(m[1]) : NaN;
}

/** How tall a building is: its height, else levels × 3 m (plus its roof's levels), else by kind */
function buildingHeight(tags) {
  const h = parseHeight(tags.height);
  if (Number.isFinite(h) && h > 0.5 && h < 900) return h;
  const lv = Number(tags["building:levels"]);
  const roof = Number(tags["roof:levels"]) || 0;
  // the roof's levels are data too: no more than the building could have, and never a tower of a thousand kilometers
  if (Number.isFinite(lv) && lv > 0 && lv < 300) return Math.min(MAX_HEIGHT, (lv + Math.max(0, Math.min(roof, 20))) * 3);
  const kind = tags.building;
  if (["garage", "garages", "shed", "carport", "hut", "kiosk", "roof"].includes(kind)) return 3;
  if (["house", "detached", "semidetached_house", "bungalow", "terrace", "residential"].includes(kind)) return 6;
  return 8;
}

/** where a building part starts above the ground (min_height, or building:min_level × 3 m) */
function minHeight(tags) {
  const m = parseHeight(tags.min_height);
  if (Number.isFinite(m) && m >= 0 && m < 900) return m;
  const lv = Number(tags["building:min_level"]);
  return Number.isFinite(lv) && lv > 0 && lv < 300 ? lv * 3 : 0;
}

/** is point p inside the ring (even-odd rule)? */
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** a road's width, or 0 to leave it out */
function roadWidth(tags) {
  const k = tags.highway;
  if (typeof k !== "string" || !k || SKIP_ROADS.has(k) || tags.area === "yes" || tags.tunnel === "yes" || tags.tunnel === "building_passage") return 0;
  if (PATHS.has(k)) return 2;
  const lanes = Number(tags.lanes);
  if (Number.isFinite(lanes) && lanes >= 1 && lanes <= 12) return Math.max(3, lanes * 3.2);
  // an unknown kind (or a name like "constructor") is an ordinary 5 m road
  return Object.hasOwn(ROAD_WIDTH, k) ? ROAD_WIDTH[k] : 5;
}

/** what kind of area it is: "water", "green" or null */
function areaKind(tags) {
  if (tags.natural === "water" || tags.waterway === "riverbank" || tags.water) return "water";
  if (["park", "garden", "pitch", "playground", "dog_park"].includes(tags.leisure)) return "green";
  if (["grass", "forest", "meadow", "recreation_ground", "village_green", "cemetery"].includes(tags.landuse)) return "green";
  if (tags.natural === "wood" || tags.natural === "scrub") return "green";
  return null;
}

/** The Overpass query for a box (south, west, north, east): only what was asked for. */
function query(box, want) {
  const b = `(${box.s},${box.w},${box.n},${box.e})`;
  const parts = [];
  if (want.buildings) parts.push(`way["building"]${b};`, `relation["building"]["type"="multipolygon"]${b};`, `way["building:part"]${b};`, `relation["building:part"]["type"="multipolygon"]${b};`);
  if (want.roads || want.paths) parts.push(`way["highway"]${b};`);
  if (want.water) parts.push(`way["natural"="water"]${b};`, `relation["natural"="water"]${b};`, `way["waterway"="riverbank"]${b};`);
  if (want.green) parts.push(`way["leisure"~"^(park|garden|pitch|playground|dog_park)$"]${b};`, `way["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|cemetery)$"]${b};`, `way["natural"~"^(wood|scrub)$"]${b};`);
  return `[out:json][timeout:90];(${parts.join("")});out geom;`;
}

/** The box around a center (degrees) that is `size` meters a side. */
function boxAround(lat, lon, size) {
  const dLat = size / 2 / M_PER_DEG;
  const dLon = size / 2 / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return { s: lat - dLat, n: lat + dLat, w: lon - dLon, e: lon + dLon };
}

/** lat/lon → model meters (x east, y north) around an origin, the way Add location lays its terrain */
function projector(lat0, lon0) {
  const cos = Math.cos((lat0 * Math.PI) / 180);
  return (p) => [(p.lon - lon0) * M_PER_DEG * cos, (p.lat - lat0) * M_PER_DEG];
}

// ---- geometry --------------------------------------------------------------------------------------

const area2 = (r) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

/** A ring tidied: no closing repeat, no points closer than 5 cm, no straight-through points; null if it has no area. */
function cleanRing(pts) {
  let r = [];
  for (const p of pts) if (!r.length || Math.hypot(p[0] - r[r.length - 1][0], p[1] - r[r.length - 1][1]) > 0.05) r.push(p);
  while (r.length > 1 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) <= 0.05) r.pop();
  // drop points on a straight line between their neighbours
  for (let changed = true; changed && r.length > 3; ) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cross) < 1e-4 * Math.max(1, Math.hypot(c[0] - a[0], c[1] - a[1]))) (r.splice(i, 1), (changed = true), i--);
    }
  }
  return r.length >= 3 && Math.abs(area2(r)) > 0.5 ? r : null;
}

/** Cut a ring to the box [-h, h]² (Sutherland–Hodgman, one side at a time). */
function clipRing(ring, h) {
  let out = ring;
  const sides = [[0, -h, 1], [0, h, -1], [1, -h, 1], [1, h, -1]]; // axis, value, keep where sign*(p-value) >= 0
  for (const [k, v, s] of sides) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i], b = input[(i + 1) % input.length];
      const ina = s * (a[k] - v) >= 0, inb = s * (b[k] - v) >= 0;
      if (ina) out.push(a);
      if (ina !== inb) {
        const t = (v - a[k]) / (b[k] - a[k]);
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
    if (!out.length) return [];
  }
  return out;
}

/** Cut a line to the box [-h, h]²: the pieces inside (Liang–Barsky per segment, joined where they touch). */
function clipLine(pts, h) {
  const pieces = [];
  let cur = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0 + h], [dx, h - x0], [-dy, y0 + h], [dy, h - y0]]) {
      if (p === 0) { if (q < 0) ok = false; continue; }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    }
    if (!ok || t0 > t1) { cur = null; continue; }
    const a = [x0 + t0 * dx, y0 + t0 * dy], b = [x0 + t1 * dx, y0 + t1 * dy];
    if (cur && t0 === 0) cur.push(b);
    else pieces.push((cur = [a, b]));
    if (t1 < 1) cur = null;
  }
  return pieces.filter((p) => p.length >= 2);
}

/** A line as a strip `w` wide: left side out, right side back, mitred joins (capped so sharp turns don't spike). */
function strip(pts, w) {
  const h = w / 2;
  const n = pts.length;
  const left = [], right = [];
  const dir = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  for (let i = 0; i < n; i++) {
    const d0 = i > 0 ? dir(pts[i - 1], pts[i]) : dir(pts[i], pts[i + 1]);
    const d1 = i < n - 1 ? dir(pts[i], pts[i + 1]) : d0;
    let mx = -(d0[1] + d1[1]), my = d0[0] + d1[0];
    const ml = Math.hypot(mx, my) || 1;
    (mx /= ml), (my /= ml);
    // the mitre's length: 1 / cos(half the turn), at most 2
    const cosHalf = mx * -d1[1] + my * d1[0];
    const k = h / Math.max(0.5, cosHalf);
    left.push([pts[i][0] + mx * k, pts[i][1] + my * k]);
    right.push([pts[i][0] - mx * k, pts[i][1] - my * k]);
  }
  return left.concat(right.reverse());
}

/** Triangles of a simple ring (ear clipping): index triples. */
function triangulate(ring) {
  const r = area2(ring) < 0 ? ring.slice().reverse() : ring.slice();
  const idx = r.map((_, i) => i);
  const tris = [];
  const inside = (p, a, b, c) => {
    const s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    return s(a, b, p) >= 0 && s(b, c, p) >= 0 && s(c, a, p) >= 0;
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = r[ia], b = r[ib], c = r[ic];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-9) continue; // reflex
      if (idx.some((j) => j !== ia && j !== ib && j !== ic && inside(r[j], a, b, c))) continue;
      tris.push([a, b, c]);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push(idx.map((j) => r[j]));
  return tris;
}

/** A line with extra points so no piece is longer than `max` (so it can follow the ground). */
function densify(pts, max) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / max));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** Triangles split at their longest side until every side is at most `max` (so they can follow the ground). */
function splitTris(tris, max, limit = 20000) {
  const out = [];
  const todo = tris.slice();
  while (todo.length) {
    const t = todo.pop();
    const len = [0, 1, 2].map((i) => Math.hypot(t[(i + 1) % 3][0] - t[i][0], t[(i + 1) % 3][1] - t[i][1]));
    const k = len.indexOf(Math.max(...len));
    if (len[k] <= max || out.length + todo.length > limit) {
      out.push(t);
      continue;
    }
    const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    todo.push([a, m, c], [m, b, c]);
  }
  return out;
}

/** Heights of the model's terrain under a point: from its triangles, bucketed on a 20 m grid. */
function groundOf(faces) {
  const tris = [];
  for (const f of faces) {
    const o = f.outer || [];
    for (let i = 1; i + 1 < o.length; i++) tris.push([o[0], o[i], o[i + 1]]);
  }
  if (!tris.length) return () => 0;
  const cell = 20, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  tris.forEach((t, n) => {
    const xs = t.map((p) => p[0]), ys = t.map((p) => p[1]);
    for (let i = Math.floor(Math.min(...xs) / cell); i <= Math.floor(Math.max(...xs) / cell); i++)
      for (let j = Math.floor(Math.min(...ys) / cell); j <= Math.floor(Math.max(...ys) / cell); j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(n);
      }
  });
  return (x, y) => {
    let best = null, bestD = Infinity;
    for (const n of grid.get(key(Math.floor(x / cell), Math.floor(y / cell))) || []) {
      const [a, b, c] = tris[n];
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
      const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
      const w = 1 - u - v;
      const z = u * a[2] + v * b[2] + w * c[2];
      if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) return z;
      const off = Math.max(-u, -v, -w);
      if (off < bestD) (bestD = off), (best = z);
    }
    return best ?? 0;
  };
}

/** Everything to build, from an Overpass reply: projected, cut to the box, cleaned, capped (nearest the middle first). */
function plan(osm, at, size, want) {
  const P = projector(at.lat0, at.lon0);
  const [cx, cy] = P({ lat: at.lat, lon: at.lon });
  const h = size / 2;
  // a reply is data from outside: a point that isn't an object with a finite lat and lon (null, a number, ...) is skipped
  const okPoint = (p) => p && typeof p === "object" && Number.isFinite(p.lat) && Number.isFinite(p.lon);
  const local = (g) => g.filter(okPoint).map((p) => { const [x, y] = P(p); return [x - cx, y - cy]; });
  const out = { buildings: [], roads: [], areas: [] };
  const rings = (el) => {
    if (el.type === "way" && Array.isArray(el.geometry)) return { outer: [local(el.geometry)], inner: [] };
    if (el.type === "relation" && Array.isArray(el.members)) {
      const ways = (role) => el.members.filter((m) => m && m.type === "way" && Array.isArray(m.geometry) && (m.role || "outer") === role).map((m) => local(m.geometry));
      return { outer: ways("outer"), inner: ways("inner") };
    }
    return { outer: [], inner: [] };
  };
  let tooBig = 0;
  const parts = [];
  for (const el of osm && Array.isArray(osm.elements) ? osm.elements : []) {
    if (!el || typeof el !== "object") continue;
    const tags = el.tags && typeof el.tags === "object" ? el.tags : {};
    // a building, or a part of one (a tower on a base, a setback): parts carry their own height and min_height
    const part = tags["building:part"] && tags["building:part"] !== "no";
    if (want.buildings && ((tags.building && tags.building !== "no") || part)) {
      const { outer, inner } = rings(el);
      for (const o of outer) {
        const r = cleanRing(o);
        if (!r) continue;
        const c = r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]);
        if (Math.abs(c[0]) > h || Math.abs(c[1]) > h) continue;
        // a ring that runs far outside the box (a mapping slip or worse) would make the model enormous: left out
        if (r.some((q) => Math.abs(q[0]) > 2 * h + 50 || Math.abs(q[1]) > 2 * h + 50)) {
          tooBig++;
          continue;
        }
        const holes = inner.map(cleanRing).filter(Boolean).filter((q) => Math.abs(area2(q)) < Math.abs(area2(r)));
        const top = buildingHeight(tags);
        const min = Math.max(0, Math.min(top - 0.5, minHeight(tags)));
        const addr = cleanName([cleanName(tags["addr:housenumber"], ""), cleanName(tags["addr:street"], "")].filter(Boolean).join(" "), "");
        (part ? parts : out.buildings).push({ name: cleanName(tags.name, "") || addr || (part ? "Building part" : "Building"), ring: r, holes, height: top, min, c, d: Math.hypot(c[0], c[1]) });
      }
      continue;
    }
    if (tags.highway && el.type === "way" && Array.isArray(el.geometry)) {
      const w = roadWidth(tags);
      if (!Number.isFinite(w)) continue;
      const path = PATHS.has(tags.highway);
      if (!w || (path ? !want.paths : !want.roads)) continue;
      for (const piece of clipLine(local(el.geometry), h)) {
        const len = piece.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - piece[i][0], p[1] - piece[i][1]), 0);
        if (len < 1) continue;
        out.roads.push({ name: cleanName(tags.name, cleanName(tags.highway, "Road")), pts: piece, width: w, path, bridge: tags.bridge === "yes", d: Math.min(...piece.map((p) => Math.hypot(p[0], p[1]))) });
      }
      continue;
    }
    const kind = areaKind(tags);
    if (kind && want[kind]) {
      const { outer, inner } = rings(el);
      for (const o of outer) {
        const r = cleanRing(clipRing(cleanRing(o) || [], h));
        if (!r) continue;
        const holes = inner.map((q) => cleanRing(clipRing(q, h))).filter(Boolean);
        out.areas.push({ name: cleanName(tags.name, kind === "water" ? "Water" : "Green"), kind, ring: r, holes, d: Math.min(...r.map((p) => Math.hypot(p[0], p[1]))), area: Math.abs(area2(r)) });
      }
    }
  }
  // OpenStreetMap's 3D buildings: when a building's outline holds parts, the parts are the shape (each at its own
  // height, starting at its min_height) and the outline is left out (it would stand to the full height everywhere)
  if (parts.length) {
    out.buildings = out.buildings.filter((b) => !parts.some((pt) => inRing(pt.c, b.ring)));
    out.buildings.push(...parts);
  }
  const nearest = (a, b) => a.d - b.d;
  out.buildings.sort(nearest);
  out.roads.sort((a, b) => b.width - a.width || a.d - b.d);
  out.areas.sort((a, b) => b.area - a.area);
  out.dropped = tooBig + Math.max(0, out.buildings.length - MAX_BUILDINGS) + Math.max(0, out.roads.length - MAX_ROADS) + Math.max(0, out.areas.length - MAX_AREAS);
  out.buildings = out.buildings.slice(0, MAX_BUILDINGS);
  out.roads = out.roads.slice(0, MAX_ROADS);
  out.areas = out.areas.slice(0, MAX_AREAS);
  return out;
}

// ---- the command ----------------------------------------------------------------------------------

/** "47.6062, -122.3321" (what a map app copies), "47.6062 -122.3321" or "47.6062;-122.3321" → [lat, lon] */
function parsePlace(s) {
  // short text with single spaces only: each gap in the pattern is one optional space, so it can't backtrack
  const m = String(s || "").slice(0, 200).replace(/\s+/g, " ").match(/(-?\d+(?:\.\d+)?)(?: ?[,;] ?| )(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

async function build(ctx, p, ground, onTerrain) {
  const counts = { buildings: 0, roads: 0, areas: 0, failed: 0 };
  const ok = (r) => (r && r.ok ? r : (counts.failed++, null));
  const top = ok(await ctx.run({ cmd: "begin_group", name: "OpenStreetMap" }));
  // each kind a little above the ground and the one before; each feature 2 mm above the last of its kind, so roads that
  // cross (and parks that overlap) never share a plane and never cut each other
  const base = { green: 0.02, water: 0.1, road: 0.2, path: 0.3 };
  if (onTerrain) for (const k of Object.keys(base)) base[k] += 0.25; // the terrain's own faces are straight between its points
  const step = (i) => (i % 40) * 0.002;
  const at = (q, dz) => [q[0], q[1], ground(q[0], q[1]) + dz];

  // faces go in a little faster in small groups (each new face is checked against the others in its group): many
  // polygons go in pieces of 300, each its own group inside the kind's group
  const CHUNK = 300;
  const pieces = []; // every piece's group, to paint and soften
  const many = async (items) => {
    let failed = 0;
    for (let i = 0; i < items.length; i += CHUNK) {
      const g = await ctx.run({ cmd: "begin_group", name: "part" });
      const r = await ctx.run({ cmd: "polygons", items: items.slice(i, i + CHUNK) });
      await ctx.run({ cmd: "end_group" });
      if (g && g.ok) pieces.push(g.group);
      failed += r && r.ok ? r.failed || 0 : Math.min(CHUNK, items.length - i);
    }
    return failed;
  };
  const kindGroup = async (name, fill) => {
    const g = ok(await ctx.run({ cmd: "begin_group", name }));
    if (!g) return null;
    const from = pieces.length;
    await fill();
    await ctx.run({ cmd: "end_group" });
    return { group: g.group, parts: pieces.slice(from) };
  };
  const groups = {};

  // water and green areas: on terrain in triangles that follow the ground; flat, one face each (holes cut after)
  for (const kind of ["green", "water"]) {
    const list = p.areas.filter((a) => a.kind === kind);
    if (!list.length) continue;
    ctx.progress(kind === "water" ? "water" : "green areas");
    groups[kind] = await kindGroup(kind === "water" ? "Water" : "Green areas", async () => {
      const items = [];
      const holed = [];
      list.forEach((a, i) => {
        const dz = base[kind] + step(i);
        if (onTerrain) for (const t of splitTris(triangulate(a.ring), 8)) items.push(t.map((q) => at(q, dz)));
        else if (a.holes.length) holed.push([a, dz]);
        else items.push(a.ring.map((q) => [q[0], q[1], dz]));
      });
      counts.failed += await many(items);
      for (const [a, dz] of holed) {
        const f = ok(await ctx.run({ cmd: "polygon", points: a.ring.map((q) => [q[0], q[1], dz]) }));
        if (!f) continue;
        for (const hole of a.holes) {
          const hf = await ctx.run({ cmd: "polygon", points: hole.map((q) => [q[0], q[1], dz]) });
          if (hf && hf.ok) await ctx.run({ cmd: "delete", ids: [hf.face] });
        }
      }
      counts.areas += list.length;
    });
  }

  // roads and paths: a strip each (on terrain, two triangles a segment following the ground)
  for (const kind of ["road", "path"]) {
    const list = p.roads.filter((r) => (kind === "path") === r.path);
    if (!list.length) continue;
    ctx.progress(kind === "road" ? `${list.length} roads` : `${list.length} paths`);
    groups[kind] = await kindGroup(kind === "road" ? "Roads" : "Paths", async () => {
      const items = [];
      const owner = [];
      list.forEach((r, i) => {
        const dz = base[kind] + step(i) + (r.bridge ? 0.1 : 0);
        if (onTerrain) {
          // short pieces, so the strip follows the ground between the terrain's own points
          const pts = densify(r.pts, 4);
          for (let k = 0; k + 1 < pts.length; k++) {
            const q = strip([pts[k], pts[k + 1]], r.width).map((v) => at(v, dz));
            items.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
          }
        } else {
          const ring = cleanRing(strip(r.pts, r.width));
          if (ring) (items.push(ring.map((v) => [v[0], v[1], dz])), owner.push([r, dz]));
        }
      });
      if (onTerrain) counts.failed += await many(items);
      else {
        // a strip that crosses itself (a tight bend) can't be one face: those go again a segment at a time
        const again = [];
        for (let i = 0; i < items.length; i += CHUNK) {
          const g = await ctx.run({ cmd: "begin_group", name: "part" });
          const r = await ctx.run({ cmd: "polygons", items: items.slice(i, i + CHUNK) });
          await ctx.run({ cmd: "end_group" });
          if (g && g.ok) pieces.push(g.group);
          (r && r.ok ? r.faces : items.slice(i, i + CHUNK).map(() => null)).forEach((f, j) => {
            if (f != null) return;
            const [road, dz] = owner[i + j];
            for (let k = 0; k + 1 < road.pts.length; k++) again.push(strip([road.pts[k], road.pts[k + 1]], road.width).map((v) => [v[0], v[1], dz]));
          });
        }
        if (again.length) counts.failed += await many(again);
      }
      counts.roads += list.length;
    });
  }

  // buildings: a group each (named), standing on the lowest ground under them and pushed up to their height
  const buildingGroups = [];
  for (const [i, b] of p.buildings.entries()) {
    if (i % 50 === 0) ctx.progress(`buildings ${i + 1} of ${p.buildings.length}`, i / p.buildings.length);
    const zs = onTerrain ? b.ring.map((q) => ground(q[0], q[1])) : [0];
    const floor = Math.min(...zs), sunk = Math.max(...zs) - floor;
    // a part that starts higher up (a tower on a base) starts there; one on the ground goes into the slope
    const low = floor + (b.min || 0);
    const g = ok(await ctx.run({ cmd: "begin_group", name: b.name }));
    if (!g) continue;
    const f = ok(await ctx.run({ cmd: "polygon", points: b.ring.map((q) => [q[0], q[1], low]) }));
    if (f) {
      for (const hole of b.holes) {
        const hf = await ctx.run({ cmd: "polygon", points: hole.map((q) => [q[0], q[1], low]) });
        if (hf && hf.ok) await ctx.run({ cmd: "delete", ids: [hf.face] });
      }
      ok(await ctx.run({ cmd: "pushpull", face: f.face, distance: b.height - (b.min || 0) + (b.min ? 0 : sunk), toward: [0, 0, 1] }));
    }
    await ctx.run({ cmd: "end_group" });
    buildingGroups.push(g.group);
    counts.buildings++;
  }

  // tags and colours, a command each
  const finish = async (ids, tag, color) => {
    if (!ids.length) return;
    await ctx.run({ cmd: "tag", ids, tag });
    await ctx.run({ cmd: "paint", ids, color });
  };
  await finish(buildingGroups, "Buildings", COLORS.building);
  // a kind's group gets the tag; it and its pieces get the colour
  for (const [kind, tag, color] of [["road", "Roads", COLORS.road], ["path", "Paths", COLORS.path], ["water", "Water", COLORS.water], ["green", "Green areas", COLORS.green]]) {
    const k = groups[kind];
    if (!k) continue;
    await ctx.run({ cmd: "tag", ids: [k.group], tag });
    await ctx.run({ cmd: "paint", ids: [k.group, ...k.parts], color });
  }
  const soft = ["road", "path", "water", "green"].flatMap((k) => (groups[k] ? [groups[k].group, ...groups[k].parts] : []));
  // their seams aren't edges anyone drew: on terrain every one goes soft (the triangles follow the ground), flat only
  // the seams between flat pieces
  if (soft.length) await ctx.run(onTerrain ? { cmd: "soften", ids: soft } : { cmd: "soften", ids: soft, coplanar: true });
  if (top) await ctx.run({ cmd: "end_group" });
  return { counts, top: top && top.group };
}

sketchcraft.command("map-region", async (ctx) => {
  const info = await ctx.run({ cmd: "info" });
  const loc = info && info.location;
  const groups = (info && info.groups) || [];
  const terrain = groups.find((g) => g.name === "Location terrain");
  const a = await ctx.ask({
    title: "Map region",
    text: loc ? "Drag the map to put the square where you want it. Near this model's location, it sits on its terrain." : "Drag the map to put the square where you want it, then pick what to bring in.",
    ok: "Build",
    fields: [
      { id: "region", label: "Area", type: "region", value: loc ? { lat: loc.lat, lon: loc.lon, size: 300 } : null, min: 50, max: 1000 },
      { id: "buildings", label: "Buildings", type: "check", value: true, section: "Bring in" },
      { id: "roads", label: "Roads", type: "check", value: true },
      { id: "paths", label: "Paths", type: "check", value: true },
      { id: "water", label: "Water", type: "check", value: true },
      { id: "green", label: "Parks and green", type: "check", value: true },
    ],
  });
  if (!a) return;
  // a region from the map picker, or (an older app) a typed place and size
  const reg = a.region && typeof a.region === "object" ? a.region : null;
  const place = reg ? [reg.lat, reg.lon] : parsePlace(a.place);
  if (!place) return ctx.toast("Pick a place on the map.");
  const [lat, lon] = place;
  a.size = Math.max(50, Math.min(1000, reg ? reg.size : a.size || 300));
  const want = { buildings: a.buildings, roads: a.roads, paths: a.paths, water: a.water, green: a.green };
  if (!Object.values(want).some(Boolean)) return ctx.toast("Pick something to bring in.");
  ctx.progress("downloading from OpenStreetMap (a busy city centre can take a minute)…");
  const box = boxAround(lat, lon, a.size);
  const url = `${OVERPASS}?data=${encodeURIComponent(query(box, want))}`;
  const busy = (e) => /\b(429|50[0-9])\b/.test(e || "");
  const slow = (e) => /timeout|timed out|operation too slow/i.test(e || "");
  let r = await ctx.fetch(url);
  // Overpass is shared: when it says it's busy, one more try after a short wait (not after a slow answer: that
  // would only double the wait)
  if (!r.ok && busy(r.error)) {
    ctx.progress("OpenStreetMap is busy, trying again…");
    await new Promise((res) => setTimeout(res, 5000));
    r = await ctx.fetch(url);
  }
  if (!r.ok)
    return ctx.show({
      title: "Map region",
      text: busy(r.error) || slow(r.error)
        ? "OpenStreetMap's map server is busy right now and didn't answer in time. Try again in a minute, or pick a smaller area (busy city centres take longest)."
        : `Couldn't get the map: ${r.error}`,
    });
  let osm;
  try {
    osm = JSON.parse(r.text);
  } catch {
    return ctx.toast("OpenStreetMap's reply wasn't readable: try again in a minute.");
  }
  // the model's location is the origin when it has one and the area is on its terrain (so the map lines up with its
  // terrain and imagery); somewhere else is built flat around the origin
  const near = loc && Math.hypot(...projector(loc.lat, loc.lon)({ lat, lon })) < 2500;
  const at = { lat, lon, lat0: near ? loc.lat : lat, lon0: near ? loc.lon : lon };
  const p = plan(osm, at, a.size, want);
  if (!p.buildings.length && !p.roads.length && !p.areas.length) return ctx.toast("OpenStreetMap has nothing of that kind there.");
  let ground = () => 0;
  const onTerrain = !!(near && terrain);
  if (onTerrain) {
    const t = await ctx.run({ cmd: "faces", group: terrain.id, outlines: true });
    ground = groundOf((t && t.faces) || []);
  }
  // the area's middle, in the model (its own spot when the model's location is elsewhere)
  const P = projector(at.lat0, at.lon0);
  const [cx, cy] = P({ lat, lon });
  const shift = (q) => [q[0] + cx, q[1] + cy];
  for (const b of p.buildings) (b.ring = b.ring.map(shift)), (b.holes = b.holes.map((hh) => hh.map(shift)));
  for (const rd of p.roads) rd.pts = rd.pts.map(shift);
  for (const ar of p.areas) (ar.ring = ar.ring.map(shift)), (ar.holes = ar.holes.map((hh) => hh.map(shift)));
  const { counts } = await build(ctx, p, ground, onTerrain);
  const h = a.size / 2;
  await ctx.run({ cmd: "text", at: [cx - h, cy - h, 0], text: "© OpenStreetMap contributors" });
  ctx.show({
    title: "Map region",
    text:
      `${counts.buildings} buildings, ${counts.roads} roads and paths, ${counts.areas} water and green areas, ${Math.round(a.size)} m across` +
      (onTerrain ? ", on the model's terrain." : ".") +
      (p.dropped ? ` ${p.dropped} more were left out to keep the model quick: try a smaller area.` : "") +
      (counts.failed ? ` ${counts.failed} shapes couldn't be built.` : "") +
      " Each is on its own tag (Buildings, Roads, Paths, Water, Green areas). Heights come from OpenStreetMap where it has them, else from the number of floors, else a guess." +
      " Map data © OpenStreetMap contributors, ODbL.",
  });
});

// for the tests (app/tests/mapregion.test.ts): the parts that don't need the app
if (typeof module !== "undefined" && module.exports) module.exports = { minHeight, inRing, densify, splitTris, parseHeight, buildingHeight, roadWidth, areaKind, query, boxAround, projector, cleanRing, clipRing, clipLine, strip, triangulate, groundOf, plan, parsePlace };
