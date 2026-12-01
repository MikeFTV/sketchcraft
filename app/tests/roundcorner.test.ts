// Tools > Round corner…: what the form sends, and that the menu entry and the words are all there.
import { expect, it } from "vitest";
import english from "../src/locale-en";
import { MENUS, type MenuItem } from "../src/menumodel";
import { canRound, roundCommand, roundFormStart, roundSummary, ROUND_MODES } from "../src/roundcorner";
import { EMPTY } from "../src/selection";

const ids = (items: MenuItem[]): string[] => items.flatMap((i) => ("id" in i ? [i.id] : "items" in i ? ids(i.items) : []));
const t = (id: string) => (english as Record<string, string>)[id] ?? id;

it("needs edges or faces picked", () => {
  expect(canRound(EMPTY)).toBe(false);
  expect(canRound({ ...EMPTY, groups: [3] })).toBe(false);
  expect(canRound({ ...EMPTY, edges: [4] })).toBe(true);
  expect(canRound({ ...EMPTY, faces: [4] })).toBe(true);
  expect(roundCommand(EMPTY, roundFormStart("m"), "m")).toEqual({ error: "pick" });
});

it("sends the radius in meters, the segments and the mode", () => {
  const sel = { ...EMPTY, edges: [4, 5], faces: [9] };
  expect(roundCommand(sel, { radius: "0.05", segments: "8", mode: "round" }, "m")).toEqual({
    cmd: { cmd: "round_corner", radius: 0.05, segments: 8, mode: "round", edges: [4, 5], faces: [9] },
  });
  expect(roundCommand({ ...EMPTY, edges: [1] }, { radius: "10", segments: "1", mode: "chamfer" }, "mm")).toEqual({
    cmd: { cmd: "round_corner", radius: 0.01, segments: 1, mode: "chamfer", edges: [1] },
  });
  const inch = roundCommand({ ...EMPTY, edges: [1] }, roundFormStart("in"), "in");
  expect(inch).toEqual({ cmd: { cmd: "round_corner", radius: 0.0508, segments: 8, mode: "round", edges: [1] } });
});

it("refuses a radius or segment count that cannot be sent", () => {
  const sel = { ...EMPTY, edges: [1] };
  expect(roundCommand(sel, { radius: "", segments: "8", mode: "round" }, "m")).toEqual({ error: "radius" });
  expect(roundCommand(sel, { radius: "-1", segments: "8", mode: "round" }, "m")).toEqual({ error: "radius" });
  expect(roundCommand(sel, { radius: "0", segments: "8", mode: "round" }, "m")).toEqual({ error: "radius" });
  expect(roundCommand(sel, { radius: "0.1", segments: "0", mode: "round" }, "m")).toEqual({ error: "segments" });
  expect(roundCommand(sel, { radius: "0.1", segments: "33", mode: "round" }, "m")).toEqual({ error: "segments" });
  expect(roundCommand(sel, { radius: "0.1", segments: "2.5", mode: "round" }, "m")).toEqual({ error: "segments" });
});

it("says what was rounded and adds the engine's note about a reduced radius", () => {
  const plain = roundSummary({ convex_edges: 12, concave_edges: 3, corners: 8 }, t);
  expect(plain.text).toBe("Rounded 12 outside and 3 inside edges, 8 corners.");
  const cut = roundSummary({ convex_edges: 1, concave_edges: 0, corners: 0, message: "The radius was reduced from 5 to 0.25 m: that is the most the faces next to the edges allow." }, t);
  expect(cut.text).toContain("reduced from 5 to 0.25 m");
});

it("is in the Tools menu, and every word it uses is in English", () => {
  expect(ids(MENUS.flatMap((m) => ("items" in m ? m.items : []))).includes("tools.roundcorner")).toBe(true);
  for (const k of ["menu.roundCorner", "palette.d.roundCorner", "round.title", "round.note", "round.radius", "round.segments", "round.mode", "round.apply", "round.pick", "round.done", "round.err.radius", "round.err.segments", "round.err.pick", "round.err.generic", "wsstrip.roundCorner", "wsstrip.roundCornerTip", ...ROUND_MODES.map((m) => `round.mode.${m}`)]) {
    expect(Object.hasOwn(english, k), k).toBe(true);
  }
});
