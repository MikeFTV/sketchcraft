import { describe, expect, it } from "vitest";
import { DEFORM_DEFAULTS, deformCommand, deformIds, withKind } from "../src/deform";
import { EMPTY } from "../src/selection";
import { LANGUAGE_IDS, LANGUAGE_TABLE } from "../src/languages";
import { leaves } from "../src/menumodel";

const sel = { ...EMPTY, groups: [7] };

describe("Tools > Bend / Taper / Twist", () => {
  it("asks the engine for a bend with the typed angle and the segments", () => {
    const c = deformCommand(sel, { ...DEFORM_DEFAULTS, axis: "x", angle: "90", toward: "+z" });
    expect(c).toEqual({ cmd: { cmd: "deform", ids: [7], kind: "bend", axis: "x", angle: 90, toward: [0, 0, 1], segments: 16 } });
  });

  it("leaves the axis to the engine on Longest side, and skips segments when there are none", () => {
    const c = deformCommand(sel, { ...withKind(DEFORM_DEFAULTS, "taper"), factor: "0.5" });
    expect(c).toEqual({ cmd: { cmd: "deform", ids: [7], kind: "taper", factor: 0.5 } });
  });

  it("tapers one cross direction and twists", () => {
    expect(deformCommand(sel, { ...withKind(DEFORM_DEFAULTS, "taper"), axis: "z", cross: "x", factor: "2" })).toEqual({ cmd: { cmd: "deform", ids: [7], kind: "taper", axis: "z", factor: 2, cross: "x" } });
    expect(deformCommand(sel, { ...withKind(DEFORM_DEFAULTS, "twist"), angle: "-45", segments: "8" })).toEqual({ cmd: { cmd: "deform", ids: [7], kind: "twist", angle: -45, segments: 8 } });
  });

  it("says what is wrong instead of asking", () => {
    expect(deformCommand(EMPTY, DEFORM_DEFAULTS)).toEqual({ error: "deform.err.pick" });
    expect(deformCommand(sel, { ...DEFORM_DEFAULTS, angle: "0" })).toEqual({ error: "deform.err.bendAngle" });
    expect(deformCommand(sel, { ...DEFORM_DEFAULTS, angle: "400" })).toEqual({ error: "deform.err.bendAngle" });
    expect(deformCommand(sel, { ...DEFORM_DEFAULTS, angle: "abc" })).toEqual({ error: "deform.err.bendAngle" });
    expect(deformCommand(sel, { ...withKind(DEFORM_DEFAULTS, "twist"), angle: "5000" })).toEqual({ error: "deform.err.twistAngle" });
    expect(deformCommand(sel, { ...withKind(DEFORM_DEFAULTS, "taper"), factor: "1" })).toEqual({ error: "deform.err.factor" });
    expect(deformCommand(sel, { ...withKind(DEFORM_DEFAULTS, "taper"), factor: "0" })).toEqual({ error: "deform.err.factor" });
    expect(deformCommand(sel, { ...DEFORM_DEFAULTS, segments: "65" })).toEqual({ error: "deform.err.segments" });
    expect(deformCommand(sel, { ...DEFORM_DEFAULTS, segments: "2.5" })).toEqual({ error: "deform.err.segments" });
  });

  it("takes groups and components whole, then faces and edges", () => {
    expect(deformIds({ faces: [1], edges: [2], groups: [3], instances: [4] })).toEqual([3, 4, 1, 2]);
  });

  it("is in the Tools menu", () => {
    expect(leaves().map((l) => l.id)).toContain("tools.deform");
  });

  it("has every message in every language, with the same placeholders", () => {
    const en = LANGUAGE_TABLE.en.catalog as Readonly<Record<string, string | null>>;
    const ids = Object.keys(en).filter((k) => k.startsWith("deform.") || k === "menu.deform" || k === "palette.d.deform");
    expect(ids.length).toBeGreaterThan(25);
    const holes = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
    for (const lang of LANGUAGE_IDS) {
      const catalog: Readonly<Record<string, string | null>> = LANGUAGE_TABLE[lang].catalog;
      for (const id of ids) {
        expect(catalog[id], `${lang} ${id}`).toBeTruthy();
        expect(holes(catalog[id] as string), `${lang} ${id}`).toEqual(holes(en[id] as string));
      }
    }
    // each error id the form can give is a real message
    for (const id of ["pick", "factor", "bendAngle", "twistAngle", "segments"]) expect(en[`deform.err.${id}`]).toBeTruthy();
  });
});
