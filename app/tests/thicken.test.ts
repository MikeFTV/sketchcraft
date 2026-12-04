import { describe, expect, it } from "vitest";
import { parseThickness, thickenCommand, thickenTargets } from "../src/thicken";
import { LANGUAGE_TABLE } from "../src/languages";

const parse = (t: string) => Number(t.replace(",", "."));

describe("Thicken (#28)", () => {
  it("reads a thickness, a minus sign, and the word for both sides in any language", () => {
    expect(parseThickness("0.2", "both", parse)).toEqual({ distance: 0.2, both: false });
    expect(parseThickness("-0.2", "both", parse)).toEqual({ distance: -0.2, both: false });
    expect(parseThickness("0.2 both", "both", parse)).toEqual({ distance: 0.2, both: true });
    expect(parseThickness("0.2 beide", "beide", parse)).toEqual({ distance: 0.2, both: true });
    expect(parseThickness("0.2 both", "beide", parse)).toEqual({ distance: 0.2, both: true });
    expect(parseThickness("0.3 les deux", "les deux", parse)).toEqual({ distance: 0.3, both: true });
    expect(parseThickness("0.2两侧", "两侧", parse)).toEqual({ distance: 0.2, both: true });
  });

  it("refuses what is not a thickness", () => {
    expect(parseThickness(null, "both", parse)).toBeNull();
    expect(parseThickness("", "both", parse)).toBeNull();
    expect(parseThickness("both", "both", parse)).toBeNull();
    expect(parseThickness("0", "both", parse)).toBeNull();
    expect(parseThickness("abc", "both", parse)).toBeNull();
  });

  it("thickens the picked faces, else the one picked group, else nothing", () => {
    expect(thickenTargets({ faces: [3, 4], groups: [9] })).toEqual({ faces: [3, 4] });
    expect(thickenTargets({ faces: [], groups: [9] })).toEqual({ group: 9 });
    expect(thickenTargets({ faces: [], groups: [1, 2] })).toBeNull();
    expect(thickenTargets({ faces: [], groups: [] })).toBeNull();
    expect(thickenCommand({ faces: [3], groups: [] }, 0.2, false)).toEqual({ cmd: "thicken", faces: [3], distance: 0.2 });
    expect(thickenCommand({ faces: [3], groups: [] }, -0.2, true)).toEqual({ cmd: "thicken", faces: [3], distance: -0.2, both_sides: true });
    expect(thickenCommand({ faces: [], groups: [] }, 0.2, false)).toBeNull();
  });

  it("has its words in all 8 languages", () => {
    const keys = ["menu.thicken", "thicken.none", "thicken.ask", "thicken.hint", "thicken.bothWord", "thicken.bad", "thicken.done", "joint.done", "palette.d.thicken"];
    const langs = Object.keys(LANGUAGE_TABLE);
    expect(langs.length).toBe(15);
    for (const l of langs) {
      const cat = (LANGUAGE_TABLE as Record<string, { catalog: Record<string, string> }>)[l].catalog;
      for (const k of keys) expect(cat[k], `${l} ${k}`).toBeTruthy();
      expect(cat["thicken.done"]).toContain("{n}");
      expect(cat["thicken.done"]).toContain("{d}");
      expect(cat["joint.done"]).toContain("{n}");
    }
  });
});
