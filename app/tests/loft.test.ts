import { describe, expect, it } from "vitest";
import english from "../src/locale-en";
import { EMPTY } from "../src/selection";
import { loftCommand, loftSummary, moved, parseSegments, parseStart, pickLabel, pickProfiles, pickRail, picksOfLoft, samePick } from "../src/loft";

const tr = (id: string) => (english as Record<string, string>)[id] ?? id;
const O = { segments: 8, smooth: true, caps: true };

describe("Loft: what is picked becomes profiles and rails (#27)", () => {
  it("takes each face and group as a profile, in the order picked, and all the edges as one", () => {
    const sel = { ...EMPTY, faces: [7, 3], groups: [11], edges: [40, 41, 42] };
    expect(pickProfiles(sel).map((p) => [p.kind, p.ids])).toEqual([
      ["face", [7]],
      ["face", [3]],
      ["group", [11]],
      ["edges", [40, 41, 42]],
    ]);
    expect(pickProfiles(EMPTY)).toEqual([]);
  });
  it("takes a rail from the edges, else the first group or face", () => {
    expect(pickRail({ ...EMPTY, edges: [5, 6], groups: [2] })).toEqual({ kind: "edges", ids: [5, 6] });
    expect(pickRail({ ...EMPTY, groups: [2, 9] })).toEqual({ kind: "group", ids: [2] });
    expect(pickRail({ ...EMPTY, faces: [4] })).toEqual({ kind: "face", ids: [4] });
    expect(pickRail(EMPTY)).toBeNull();
  });
  it("sends ids as the engine takes them", () => {
    const profiles = pickProfiles({ ...EMPTY, faces: [7, 3], edges: [40, 41] });
    const rail = pickRail({ ...EMPTY, edges: [50, 51] })!;
    expect(loftCommand(profiles, [rail], O)).toEqual({ cmd: "loft", profiles: [7, 3, [40, 41]], rails: [[50, 51]], segments: 8, smooth: true, caps: true });
  });
  it("edits a loft in place, keeping the profiles it has, and sends starts only when one was set", () => {
    const keep = picksOfLoft({
      profiles: [{ points: [[0, 0, 0], [1, 0, 0], [1, 1, 0]] }, { points: [[0, 0, 1], [1, 0, 1], [1, 1, 1]], start: 2 }],
      sources: [5, null],
      rails: [],
      segments: 4,
      smooth: false,
      caps: true,
    });
    expect(keep.options).toEqual({ segments: 4, smooth: false, caps: true });
    expect(keep.profiles.map((p) => pickLabel(p, tr))).toEqual(["Face, group or curve 5", "3 points"]);
    const cmd = loftCommand(keep.profiles, keep.rails, keep.options, 12);
    expect(cmd).toMatchObject({ group: 12, profiles: [{ keep: 0 }, { keep: 1 }], starts: [null, 2], segments: 4, smooth: false });
  });
  it("doesn't double a pick, and reorders", () => {
    const [a, b] = pickProfiles({ ...EMPTY, faces: [1, 2] });
    expect(samePick(a, a)).toBe(true);
    expect(samePick(a, b)).toBe(false);
    expect(moved([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moved([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moved([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
  it("reads a segment count and a start point", () => {
    expect(parseSegments("12")).toBe(12);
    expect(parseSegments("0")).toBeNull();
    expect(parseSegments("65")).toBeNull();
    expect(parseSegments("2.5")).toBeNull();
    expect(parseSegments("")).toBeNull();
    expect(parseStart("0")).toBe(0);
    expect(parseStart("3")).toBe(3);
    expect(parseStart("-1")).toBeNull();
    expect(parseStart("")).toBeNull();
  });
  it("says what it made", () => {
    expect(loftSummary({ faces: 120, solid: true }, tr)).toBe("Lofted a solid of 120 faces.");
    expect(loftSummary({ faces: 40, solid: false }, tr)).toBe("Lofted a surface of 40 faces.");
  });
});
