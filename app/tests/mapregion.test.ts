// The Map region plugin (core/plugins/mapregion/main.js, #362) under Node: its OSM reading and geometry, and a whole
// run against a recording ctx with a made-up Overpass reply (no network, no OSM data in the repo).
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

type Pt = [number, number];
type Cmd = Record<string, unknown>;
const code = fs.readFileSync(path.resolve(__dirname, "../../core/plugins/mapregion/main.js"), "utf8");

function load() {
  const commands: Record<string, (ctx: unknown) => Promise<void>> = {};
  const box = { module: { exports: {} as Record<string, (...a: never[]) => unknown> }, sketchcraft: { command: (id: string, fn: (ctx: unknown) => Promise<void>) => (commands[id] = fn), tool: () => {} } };
  vm.runInContext(code, vm.createContext(box as unknown as Record<string, unknown>));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { lib: box.module.exports as any, commands };
}
const { lib, commands } = load();

// a made-up place at 10°N 20°E: one courtyard building, a tall tower, a road through the middle (and out of the box),
// a footway, a pond and a park
const LAT = 10, LON = 20;
const d = (m: number) => m / 111320; // meters → degrees of latitude
const dl = (m: number) => m / (111320 * Math.cos((LAT * Math.PI) / 180));
const ll = (x: number, y: number) => ({ lat: LAT + d(y), lon: LON + dl(x) });
const sq = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)];
const OSM = {
  elements: [
    { type: "relation", tags: { building: "yes", type: "multipolygon", name: "Courtyard" }, members: [{ type: "way", role: "outer", geometry: sq(-40, -40, -10, -10) }, { type: "way", role: "inner", geometry: sq(-32, -32, -18, -18) }] },
    { type: "way", tags: { building: "office", height: "45 m" }, geometry: sq(10, 10, 30, 30) },
    { type: "way", tags: { building: "house", "building:levels": "2" }, geometry: sq(40, -40, 50, -30) },
    { type: "way", tags: { building: "yes" }, geometry: sq(500, 500, 510, 510) }, // outside the box
    { type: "way", tags: { highway: "primary", name: "Main St" }, geometry: [ll(-300, 0), ll(0, 0), ll(300, 0)] },
    { type: "way", tags: { highway: "footway" }, geometry: [ll(0, -50), ll(0, 50)] },
    { type: "way", tags: { highway: "proposed" }, geometry: [ll(-50, 60), ll(50, 60)] },
    { type: "way", tags: { natural: "water", name: "Pond" }, geometry: sq(-60, 20, -40, 40) },
    { type: "way", tags: { leisure: "park", name: "Big Park" }, geometry: sq(60, 60, 400, 400) }, // cut to the box
  ],
};

describe("reading OpenStreetMap", () => {
  it("knows building heights", () => {
    expect(lib.parseHeight("12")).toBe(12);
    expect(lib.parseHeight("12.5 m")).toBe(12.5);
    expect(lib.parseHeight("40'")).toBeCloseTo(12.192);
    expect(lib.parseHeight("tall")).toBeNaN();
    expect(lib.buildingHeight({ height: "30" })).toBe(30);
    expect(lib.buildingHeight({ "building:levels": "4", "roof:levels": "1" })).toBe(15);
    expect(lib.buildingHeight({ building: "garage" })).toBe(3);
    expect(lib.buildingHeight({ building: "house" })).toBe(6);
    expect(lib.buildingHeight({ building: "yes", height: "-3" })).toBe(8);
  });
  it("knows road widths and leaves some out", () => {
    expect(lib.roadWidth({ highway: "primary" })).toBe(10);
    expect(lib.roadWidth({ highway: "residential", lanes: "3" })).toBeCloseTo(9.6);
    expect(lib.roadWidth({ highway: "footway" })).toBe(2);
    expect(lib.roadWidth({ highway: "proposed" })).toBe(0);
    expect(lib.roadWidth({ highway: "primary", tunnel: "yes" })).toBe(0);
    expect(lib.roadWidth({ highway: "pedestrian", area: "yes" })).toBe(0);
  });
  it("tells water from green", () => {
    expect(lib.areaKind({ natural: "water" })).toBe("water");
    expect(lib.areaKind({ leisure: "park" })).toBe("green");
    expect(lib.areaKind({ landuse: "forest" })).toBe("green");
    expect(lib.areaKind({ landuse: "industrial" })).toBeNull();
  });
  it("asks Overpass only for what was picked, in the box", () => {
    const b = lib.boxAround(LAT, LON, 300);
    expect((b.n - b.s) * 111320).toBeCloseTo(300, 3);
    const q = lib.query(b, { buildings: true, roads: false, paths: false, water: false, green: false });
    expect(q).toContain('way["building"]');
    expect(q).toContain('way["building:part"]');
    expect(q).not.toContain("highway");
    expect(q).toContain("out geom");
    expect(lib.query(b, { paths: true })).toContain('way["highway"]');
  });
  it("reads a place pasted from a map", () => {
    expect(lib.parsePlace("47.6062, -122.3321")).toEqual([47.6062, -122.3321]);
    expect(lib.parsePlace(" 47.6062 -122.3321 ")).toEqual([47.6062, -122.3321]);
    expect(lib.parsePlace("47.6;-122.3")).toEqual([47.6, -122.3]);
    expect(lib.parsePlace("Seattle")).toBeNull();
    expect(lib.parsePlace("95, 10")).toBeNull();
  });
});

describe("geometry", () => {
  it("projects the way Add location does (x east, y north, meters)", () => {
    const P = lib.projector(LAT, LON);
    const [x, y] = P(ll(100, -50));
    expect(x).toBeCloseTo(100, 6);
    expect(y).toBeCloseTo(-50, 6);
  });
  it("tidies rings", () => {
    const r = lib.cleanRing([[0, 0], [5, 0], [10, 0], [10, 10], [0, 10], [0, 0]]);
    expect(r).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
    expect(lib.cleanRing([[0, 0], [1, 0], [2, 0]])).toBeNull();
  });
  it("cuts rings and lines to the box", () => {
    const r = lib.clipRing([[0, 0], [200, 0], [200, 200], [0, 200]], 100) as Pt[];
    expect(Math.max(...r.map((p) => p[0]))).toBeCloseTo(100);
    expect(lib.clipRing([[300, 300], [400, 300], [400, 400]], 100)).toEqual([]);
    const pieces = lib.clipLine([[-300, 0], [0, 0], [300, 0]], 100) as Pt[][];
    expect(pieces).toHaveLength(1);
    expect(pieces[0][0][0]).toBeCloseTo(-100);
    expect(pieces[0][pieces[0].length - 1][0]).toBeCloseTo(100);
    // in, out, back in: two pieces
    expect(lib.clipLine([[0, 0], [0, 200], [10, 200], [10, 0]], 100)).toHaveLength(2);
  });
  it("makes a road strip its width, with mitred bends", () => {
    const s = lib.strip([[0, 0], [10, 0]], 4) as Pt[];
    expect(s).toEqual([[0, 2], [10, 2], [10, -2], [0, -2]]);
    const bend = lib.strip([[0, 0], [10, 0], [10, 10]], 2) as Pt[];
    expect(bend[1][0]).toBeCloseTo(9);
    expect(bend[1][1]).toBeCloseTo(1);
  });
  it("triangulates an L shape into ears that cover it", () => {
    const L: Pt[] = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
    const tris = lib.triangulate(L) as Pt[][];
    expect(tris).toHaveLength(4);
    const area = tris.reduce((a, [p, q, r]) => a + Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2, 0);
    expect(area).toBeCloseTo(300);
  });
  it("reads the ground's height off terrain triangles", () => {
    const g = lib.groundOf([{ outer: [[0, 0, 0], [100, 0, 10], [100, 100, 20]] }, { outer: [[0, 0, 0], [100, 100, 20], [0, 100, 10]] }]);
    expect(g(100, 0)).toBeCloseTo(10);
    expect(g(50, 50)).toBeCloseTo(10);
    expect(g(25, 75)).toBeCloseTo(10);
    expect(g(75, 25)).toBeCloseTo(10);
    expect(lib.groundOf([])(5, 5)).toBe(0);
  });
});

describe("a hostile reply", () => {
  const all = { buildings: true, roads: true, paths: true, water: true, green: true };
  const at = { lat: LAT, lon: LON, lat0: LAT, lon0: LON };
  it("does not throw on null or non-object points, elements or replies", () => {
    for (const bad of [null, 5, "x", [], {}, { elements: null }, { elements: 5 }]) expect(() => lib.plan(bad, at, 300, all)).not.toThrow();
    const hostile = {
      elements: [
        null,
        7,
        { type: "way", tags: { building: "yes" }, geometry: [null, 1, "a", { lat: "x", lon: 1 }, { lat: NaN, lon: 0 }] },
        { type: "way", tags: { highway: "primary" }, geometry: [null, undefined, ll(-50, 0), ll(50, 0)] },
        { type: "way", tags: { natural: "water" }, geometry: [null, ...sq(-60, 20, -40, 40)] },
        { type: "relation", tags: { building: "yes" }, members: [null, { type: "way", role: "outer", geometry: [null, ...sq(-40, -40, -10, -10)] }] },
      ],
    };
    let p: { buildings: unknown[]; roads: unknown[]; areas: unknown[] } | undefined;
    expect(() => (p = lib.plan(hostile, at, 300, all))).not.toThrow();
    // the good points of a bad element still count; a ring with no good points builds nothing
    expect(p!.buildings).toHaveLength(1);
    expect(p!.roads).toHaveLength(1);
    expect(p!.areas).toHaveLength(1);
  });
});

describe("a plan from a reply", () => {
  const all = { buildings: true, roads: true, paths: true, water: true, green: true };
  const p = lib.plan(OSM, { lat: LAT, lon: LON, lat0: LAT, lon0: LON }, 300, all);
  it("keeps what's in the box, with heights and holes", () => {
    expect(p.buildings).toHaveLength(3);
    const court = p.buildings.find((b: { name: string }) => b.name === "Courtyard");
    expect(court.holes).toHaveLength(1);
    expect(p.buildings.find((b: { height: number }) => b.height === 45)).toBeTruthy();
    expect(p.buildings.find((b: { height: number }) => b.height === 6)).toBeTruthy();
  });
  it("cuts roads to the box and leaves proposed ones out", () => {
    expect(p.roads).toHaveLength(2);
    const main = p.roads.find((r: { name: string }) => r.name === "Main St");
    expect(Math.min(...main.pts.map((q: Pt) => q[0]))).toBeCloseTo(-150);
    expect(Math.max(...main.pts.map((q: Pt) => q[0]))).toBeCloseTo(150);
    expect(p.roads.find((r: { path: boolean }) => r.path)).toBeTruthy();
  });
  it("cuts a big park to the box", () => {
    const park = p.areas.find((a: { name: string }) => a.name === "Big Park");
    expect(Math.max(...park.ring.map((q: Pt) => q[0]))).toBeCloseTo(150);
    expect(p.areas.find((a: { kind: string }) => a.kind === "water")).toBeTruthy();
  });
  it("leaves out what wasn't picked", () => {
    const only = lib.plan(OSM, { lat: LAT, lon: LON, lat0: LAT, lon0: LON }, 300, { buildings: true });
    expect(only.roads).toHaveLength(0);
    expect(only.areas).toHaveLength(0);
  });
});

describe("odd or vandalised OpenStreetMap data", () => {
  const at = { lat: LAT, lon: LON, lat0: LAT, lon0: LON };
  const plan = (elements: unknown[], size = 300) => lib.plan({ elements }, at, size, { buildings: true, roads: true, paths: true, water: true, green: true });
  it("never builds a building taller than 900 m, whatever its roof levels say", () => {
    expect(lib.buildingHeight({ "building:levels": "2", "roof:levels": "1000000" })).toBeLessThanOrEqual(900);
    expect(lib.buildingHeight({ "building:levels": "299", "roof:levels": "299" })).toBeLessThanOrEqual(900);
    expect(lib.buildingHeight({ "building:levels": "2", "roof:levels": "-5" })).toBe(6);
    expect(lib.buildingHeight({ "building:levels": "2", "roof:levels": "1" })).toBe(9);
  });
  it("leaves out a building whose ring runs 200 km across", () => {
    const huge = { type: "way", tags: { building: "yes", name: "Huge" }, geometry: sq(-100_000, -100_000, 100_000, 100_000) };
    const ok = { type: "way", tags: { building: "yes", name: "Fine" }, geometry: sq(-10, -10, 10, 10) };
    const p = plan([huge, ok]);
    expect(p.buildings.map((b: { name: string }) => b.name)).toEqual(["Fine"]);
    expect(p.dropped).toBe(1);
  });
  it("keeps a big building that only reaches a little past the box", () => {
    expect(plan([{ type: "way", tags: { building: "yes" }, geometry: sq(-100, -100, 160, 100) }]).buildings).toHaveLength(1);
  });
  it("gives a road of an unknown or odd kind 5 m, never NaN", () => {
    for (const k of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf", "something_new"]) expect(lib.roadWidth({ highway: k })).toBe(5);
    expect(lib.roadWidth({ highway: { a: 1 } })).toBe(0);
    expect(lib.roadWidth({ highway: 5 })).toBe(0);
    const p = plan([{ type: "way", tags: { highway: "constructor", name: "X" }, geometry: [ll(-50, 0), ll(50, 0)] }]);
    expect(p.roads).toHaveLength(1);
    expect(Number.isFinite(p.roads[0].width)).toBe(true);
  });
  it("cleans names: no control or bidi characters, text only, at most 80 long", () => {
    const names = ["\u202eevil\u202c.txt", "a\u0000b\nc", "\u0007bell", "x".repeat(100_000), 12345, { a: 1 }, ["z"], null, "\u200b\u200e"];
    const p = plan(names.map((name, i) => ({ type: "way", tags: { building: "yes", name }, geometry: sq(i * 12, 0, i * 12 + 8, 8) })));
    const got = p.buildings.map((b: { name: string }) => b.name);
    expect(got).toHaveLength(names.length);
    for (const n of got) {
      expect(typeof n).toBe("string");
      expect(n.length).toBeGreaterThan(0);
      expect(n.length).toBeLessThanOrEqual(80);
      expect(n).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/);
    }
    expect(got).toContain("evil.txt");
    expect(got).toContain("12345");
  });
  it("copes with elements that are not what they should be", () => {
    expect(() => plan([null, 5, "x", { type: "way", tags: "x", geometry: "no" }, { type: "relation", tags: { building: "yes" }, members: "no" }, { type: "way", tags: { highway: "primary" }, geometry: 3 }])).not.toThrow();
    expect(() => lib.plan({ elements: "no" }, at, 300, { buildings: true })).not.toThrow();
  });
  it("reads a pasted place in a few milliseconds whatever the spaces", () => {
    const t0 = performance.now();
    expect(lib.parsePlace("1" + " ".repeat(20_000) + "x")).toBeNull();
    expect(lib.parsePlace("1" + " ".repeat(150) + "2" + " ".repeat(150) + "x")).toEqual([1, 2]);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(lib.parsePlace("47.6   ,   -122.3")).toEqual([47.6, -122.3]);
  });
});

describe("a whole run", () => {
  it("downloads once from Overpass and builds groups, tags and the credit", async () => {
    const sent: Cmd[] = [];
    let id = 100;
    const fetched: string[] = [];
    let shown = "";
    const ctx = {
      run: async (c: Cmd) => {
        sent.push(c);
        if (c.cmd === "info") return { ok: true, groups: [], location: null };
        if (c.cmd === "begin_group") return { ok: true, group: ++id };
        if (c.cmd === "polygon") return { ok: true, face: ++id };
        if (c.cmd === "polygons") return { ok: true, faces: (c.items as unknown[]).map(() => ++id), failed: 0 };
        return { ok: true };
      },
      ask: async () => ({ region: { lat: LAT, lon: LON, size: 300 }, buildings: true, roads: true, paths: true, water: true, green: true }),
      fetch: async (url: string) => (fetched.push(url), { ok: true, text: JSON.stringify(OSM) }),
      progress: () => {},
      toast: (t: string) => (shown = t),
      show: (r: { text: string }) => (shown = r.text),
    };
    await commands["map-region"](ctx);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].startsWith("https://overpass-api.de/api/interpreter?data=")).toBe(true);
    const tags = sent.filter((c) => c.cmd === "tag").map((c) => c.tag);
    expect(tags).toEqual(["Buildings", "Roads", "Paths", "Water", "Green areas"]);
    // three buildings pushed up, the tower to 45 m
    const pushes = sent.filter((c) => c.cmd === "pushpull");
    expect(pushes).toHaveLength(3);
    expect(pushes.map((c) => c.distance)).toContain(45);
    // the courtyard's hole: drawn, then its face deleted
    expect(sent.filter((c) => c.cmd === "delete")).toHaveLength(1);
    // begin and end groups match (one around it all)
    expect(sent.filter((c) => c.cmd === "begin_group").length).toBe(sent.filter((c) => c.cmd === "end_group").length);
    expect(sent.some((c) => c.cmd === "text" && String(c.text).includes("OpenStreetMap contributors"))).toBe(true);
    expect(shown).toMatch(/3 buildings, 2 roads and paths, 2 water and green areas/);
  });
  it("sits on the model's terrain when it has a location", async () => {
    const sent: Cmd[] = [];
    let id = 100;
    const ctx = {
      run: async (c: Cmd) => {
        sent.push(c);
        if (c.cmd === "info") return { ok: true, groups: [{ id: 7, name: "Location terrain" }], location: { lat: LAT, lon: LON, elevation: 50 } };
        // a slope: 1 m up for every 10 m east
        if (c.cmd === "faces") return { ok: true, faces: [{ outer: [[-500, -500, -50], [500, -500, 50], [500, 500, 50]] }, { outer: [[-500, -500, -50], [500, 500, 50], [-500, 500, -50]] }] };
        if (c.cmd === "begin_group") return { ok: true, group: ++id };
        if (c.cmd === "polygon") return { ok: true, face: ++id };
        if (c.cmd === "polygons") return { ok: true, faces: (c.items as unknown[]).map(() => ++id), failed: 0 };
        return { ok: true };
      },
      ask: async (form: { fields: { id: string; value: unknown }[] }) => ({ ...Object.fromEntries(form.fields.map((f) => [f.id, f.value])), buildings: true, roads: false, paths: false, water: false, green: false }),
      fetch: async () => ({ ok: true, text: JSON.stringify(OSM) }),
      progress: () => {},
      toast: () => {},
      show: () => {},
    };
    await commands["map-region"](ctx);
    // the tower (x 10..30) stands on the ground at its low corner (x = 10: z = 1) and is sunk by the slope across it
    const tower = sent.findIndex((c) => c.cmd === "pushpull" && Math.abs(Number(c.distance) - 47) < 1e-6);
    expect(tower).toBeGreaterThan(-1);
    const base = sent.slice(0, tower).reverse().find((c) => c.cmd === "polygon") as { points: number[][] };
    expect(base.points[0][2]).toBeCloseTo(1, 6);
  });
});

describe("following the ground", () => {
  it("densifies a line to short pieces", () => {
    const d = lib.densify([[0, 0], [10, 0]], 4) as Pt[];
    expect(d).toHaveLength(4);
    expect(d[1][0]).toBeCloseTo(10 / 3);
  });
  it("splits big triangles until every side is short", () => {
    const t = lib.splitTris([[[0, 0], [40, 0], [0, 40]]], 8) as Pt[][];
    const side = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    expect(t.every((x) => side(x[0], x[1]) <= 8 && side(x[1], x[2]) <= 8 && side(x[2], x[0]) <= 8)).toBe(true);
    const area = t.reduce((s, [p, q, r]) => s + Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2, 0);
    expect(area).toBeCloseTo(800);
  });
});

describe("far from the model's location", () => {
  it("builds flat around the origin", async () => {
    const sent: Cmd[] = [];
    let id = 100;
    const ctx = {
      run: async (c: Cmd) => {
        sent.push(c);
        if (c.cmd === "info") return { ok: true, groups: [{ id: 7, name: "Location terrain" }], location: { lat: LAT + 5, lon: LON, elevation: 50 } };
        if (c.cmd === "begin_group") return { ok: true, group: ++id };
        if (c.cmd === "polygon") return { ok: true, face: ++id };
        if (c.cmd === "polygons") return { ok: true, faces: (c.items as unknown[]).map(() => ++id), failed: 0 };
        return { ok: true };
      },
      ask: async () => ({ region: { lat: LAT, lon: LON, size: 300 }, buildings: true }),
      fetch: async () => ({ ok: true, text: JSON.stringify(OSM) }),
      progress: () => {},
      toast: () => {},
      show: () => {},
    };
    await commands["map-region"](ctx);
    expect(sent.some((c) => c.cmd === "faces")).toBe(false); // the terrain isn't read
    const tower = sent.find((c) => c.cmd === "pushpull" && c.distance === 45);
    expect(tower).toBeTruthy();
    const polys = sent.filter((c) => c.cmd === "polygon") as unknown as { points: number[][] }[];
    expect(Math.max(...polys.flatMap((p) => p.points.map((q) => Math.abs(q[0]))))).toBeLessThan(200);
  });
});

describe("buildings mapped in parts (OpenStreetMap's 3D buildings)", () => {
  const PARTS = {
    elements: [
      // a base outline that says 443 m (the antenna), holding a 20 m podium and a slim tower from 20 m to 380 m
      { type: "way", tags: { building: "yes", height: "443", name: "Tower" }, geometry: sq(-40, -40, 40, 40) },
      { type: "way", tags: { "building:part": "yes", height: "20" }, geometry: sq(-40, -40, 40, 40) },
      { type: "way", tags: { "building:part": "yes", height: "380", min_height: "20" }, geometry: sq(-10, -10, 10, 10) },
      // a plain building with no parts stays as it was
      { type: "way", tags: { building: "house" }, geometry: sq(60, 60, 70, 70) },
    ],
  };
  it("builds the parts and leaves the outline out", () => {
    const p = lib.plan(PARTS, { lat: LAT, lon: LON, lat0: LAT, lon0: LON }, 300, { buildings: true });
    expect(p.buildings.map((b: { height: number; min: number }) => [b.height, b.min]).sort((a: number[], b: number[]) => a[0] - b[0])).toEqual([[6, 0], [20, 0], [380, 20]]);
  });
  it("starts a part at its min_height and pushes it to its own top", async () => {
    const sent: Cmd[] = [];
    let id = 100;
    const ctx = {
      run: async (c: Cmd) => {
        sent.push(c);
        if (c.cmd === "info") return { ok: true, groups: [], location: null };
        if (c.cmd === "begin_group") return { ok: true, group: ++id };
        if (c.cmd === "polygon") return { ok: true, face: ++id };
        return { ok: true };
      },
      ask: async () => ({ region: { lat: LAT, lon: LON, size: 300 }, buildings: true }),
      fetch: async () => ({ ok: true, text: JSON.stringify(PARTS) }),
      progress: () => {},
      toast: () => {},
      show: () => {},
    };
    await commands["map-region"](ctx);
    const i = sent.findIndex((c) => c.cmd === "pushpull" && c.distance === 360);
    expect(i).toBeGreaterThan(-1);
    const base = sent.slice(0, i).reverse().find((c) => c.cmd === "polygon") as { points: number[][] };
    expect(base.points[0][2]).toBe(20);
    expect(sent.some((c) => c.cmd === "pushpull" && c.distance === 443)).toBe(false);
  });
  it("reads min_height and min levels", () => {
    expect(lib.minHeight({ min_height: "20 m" })).toBe(20);
    expect(lib.minHeight({ "building:min_level": "4" })).toBe(12);
    expect(lib.minHeight({})).toBe(0);
    expect(lib.inRing([0, 0], [[-1, -1], [1, -1], [1, 1], [-1, 1]])).toBe(true);
    expect(lib.inRing([2, 0], [[-1, -1], [1, -1], [1, 1], [-1, 1]])).toBe(false);
  });
});
