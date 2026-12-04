import { describe, expect, it } from "vitest";
import { attachInstanced, checkInstanced, expandInstanced, expansions, instancedBounds, instancedIds, instancedTriangles, restView, type InstancedGroup, type SceneLists } from "../src/instanced";
import { instancingFor } from "../src/viewport/instancingmode";
import type { Scene } from "../src/engine";

// a component of one triangle and one line, placed three times (the second turned, the third moved)
const group = (): InstancedGroup => ({
  def: 9,
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  colors: new Float32Array([0.5, 0.5, 0.5]),
  backColors: new Float32Array([0.1, 0.1, 0.1]),
  pbr: new Float32Array([0.7, 0]),
  edges: new Float32Array([0, 0, 0, 1, 0, 0]),
  softEdges: new Float32Array([0, 0, 0, 0, 0, 1]),
  ids: new Uint32Array([21, 22, 23]),
  // column-major: identity; a quarter turn about z at x = 10; a move of (0, 0, 5)
  mats: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1]),
});

const rest = (): SceneLists => ({
  positions: new Float32Array([5, 5, 5, 6, 5, 5, 5, 6, 5]),
  colors: new Float32Array([1, 0, 0]),
  backColors: new Float32Array([0, 0, 1]),
  pbr: new Float32Array([0.3, 0.2]),
  triFace: new Uint32Array([7]),
  triTex: new Int32Array([-1]),
  uvs: new Float32Array(0),
  edges: new Float32Array([5, 5, 5, 6, 5, 5]),
  edgeIds: new Uint32Array([7]),
  softEdges: new Float32Array(0),
});

describe("instanced groups (#33)", () => {
  it("expands to the rest's lists with every placement's triangles and lines after them, each placed by its transform", () => {
    const out = expandInstanced(rest(), [group()]);
    expect(out.triFace).toEqual(new Uint32Array([7, 21, 22, 23]));
    expect(Array.from(out.positions.subarray(9, 18))).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    // a quarter turn about z at x = 10: (1, 0, 0) -> (10, 1, 0); (0, 1, 0) -> (9, 0, 0)
    expect(Array.from(out.positions.subarray(18, 27))).toEqual([10, 0, 0, 10, 1, 0, 9, 0, 0]);
    expect(Array.from(out.positions.subarray(27, 36))).toEqual([0, 0, 5, 1, 0, 5, 0, 1, 5]);
    expect(out.colors.length).toBe(12);
    expect(Array.from(out.backColors.subarray(3, 6))).toEqual(Array.from(new Float32Array([0.1, 0.1, 0.1])));
    expect(out.pbr?.length).toBe(8);
    expect(out.triTex).toEqual(new Int32Array([-1, -1, -1, -1]));
    expect(out.edgeIds).toEqual(new Uint32Array([7, 21, 22, 23]));
    expect(Array.from(out.edges.subarray(12, 18))).toEqual([10, 0, 0, 10, 1, 0]);
    expect(out.softEdges.length).toBe(18);
    expect(Array.from(out.softEdges.subarray(12, 18))).toEqual([0, 0, 5, 0, 0, 6]);
    // lists that were empty stay empty (nothing in a group has pictures, painted corners or own pens)
    expect(out.uvs.length).toBe(0);
  });

  it("keeps the lists of a scene with groups as getters that expand once, and the rest as `rest`", () => {
    const sc: Record<string, unknown> = { ...rest(), instanced: [{ def: 9 }] };
    for (const [k, v] of Object.entries(group())) if (k !== "def") sc[`ig0.${k}`] = v;
    const before = expansions.count;
    attachInstanced(sc);
    const s = sc as unknown as Scene;
    expect(s.instanced?.[0].def).toBe(9);
    expect(sc["ig0.positions"]).toBeUndefined();
    // (the lists are not enumerable: a walk over the scene's keys, as React's development build makes, expands nothing)
    expect(Object.keys(sc)).not.toContain("positions");
    expect(Object.keys(sc)).not.toContain("rest");
    expect(s.rest?.positions.length).toBe(9);
    // reading the rest, or the view without the groups, expands nothing
    expect(restView(s).positions.length).toBe(9);
    expect(restView(s).triFace).toEqual(new Uint32Array([7]));
    expect(restView(s)).toBe(restView(s));
    expect(expansions.count).toBe(before);
    expect(JSON.stringify(Object.keys(sc))).not.toContain("edges");
    // reading a list does, once
    expect(s.triFace).toEqual(new Uint32Array([7, 21, 22, 23]));
    expect(s.positions.length).toBe(36);
    expect(s.edgeIds.length).toBe(4);
    expect(expansions.count).toBe(before + 1);
    // and it can be set, like any list
    s.positions = new Float32Array(3);
    expect(s.positions.length).toBe(3);
  });

  it("gives a scene with no groups back untouched", () => {
    const sc: Record<string, unknown> = { ...rest(), instanced: [] };
    attachInstanced(sc);
    expect(sc.instanced).toBeUndefined();
    expect(sc.rest).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(sc, "positions")?.get).toBeUndefined();
  });

  it("finds the triangles and the box of the placements asked for, without expanding", () => {
    const g = [group()];
    const out: number[] = [];
    instancedTriangles(g, new Set([22]), out);
    expect(out).toEqual([10, 0, 0, 10, 1, 0, 9, 0, 0]);
    expect(instancedIds(g)).toEqual(new Set([21, 22, 23]));
    expect(instancedBounds(g, new Set([23]))).toEqual([0, 0, 5, 1, 1, 6]);
    expect(instancedBounds(g)).toEqual([0, 0, 0, 10, 1, 6]);
    expect(instancedBounds(g, new Set([99]))).toBeNull();
  });

  it("is drawn as instances unless the look needs every triangle in one list", () => {
    const sc = { instanced: [group()], activeGroup: null, editing: null } as unknown as Scene;
    expect(instancingFor(sc, {}, null)).toBe(true);
    expect(instancingFor(sc, { face: "textured", edges: true, profiles: true }, null)).toBe(true);
    for (const st of [{ byTag: true }, { xray: true }, { backEdges: true }, { sketchy: true }, { extensions: true }, { showHidden: true }, { face: "physical" as const }, { live: true }]) expect(instancingFor(sc, st, null)).toBe(false);
    expect(instancingFor(sc, {}, 4)).toBe(false);
    expect(instancingFor({ ...sc, activeGroup: 3 } as Scene, { hideRest: true }, null)).toBe(false);
    expect(instancingFor({ ...sc, instanced: undefined } as Scene, {}, null)).toBe(false);
  });

  it("refuses a group whose colours, back colours or pbr do not match its triangles, or are missing", () => {
    expect(() => checkInstanced([group()])).not.toThrow();
    for (const name of ["colors", "backColors", "pbr"] as const) {
      expect(() => checkInstanced([{ ...group(), [name]: new Float32Array(30) }])).toThrow(/colours do not match/);
      expect(() => checkInstanced([{ ...group(), [name]: new Float32Array(0) }])).toThrow(/colours do not match/);
      expect(() => checkInstanced([{ ...group(), [name]: undefined } as unknown as InstancedGroup])).toThrow(/cut short/);
    }
  });
});
