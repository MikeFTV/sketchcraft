// Tools > Simplify… (#32): what the form sends, the numbers it shows, and that the menu entry and every word are there.
import { expect, it } from "vitest";
import english from "../src/locale-en";
import { MENUS, type MenuItem } from "../src/menumodel";
import { aimFor, canSimplify, isHeavyImport, count, countCommand, countedTriangles, parsePercent, simplifyCommand, simplifyIds, simplifySummary } from "../src/simplify";
import { EMPTY } from "../src/selection";

// the menu's module reads `window` when it loads; a bare one is enough here
const g = globalThis as Record<string, unknown>;
g.window ??= globalThis;
const { contextItems } = await import("../src/contextmenu");

const ids = (items: MenuItem[]): string[] => items.flatMap((i) => ("id" in i ? [i.id] : "items" in i ? ids(i.items) : []));
const t = (id: string) => (english as Record<string, string>)[id] ?? id;

it("needs groups, components or faces picked", () => {
  expect(canSimplify(EMPTY)).toBe(false);
  expect(canSimplify({ ...EMPTY, edges: [4] })).toBe(false);
  expect(canSimplify({ ...EMPTY, groups: [3] })).toBe(true);
  expect(canSimplify({ ...EMPTY, instances: [3] })).toBe(true);
  expect(canSimplify({ ...EMPTY, faces: [3] })).toBe(true);
  expect(simplifyCommand(EMPTY, 10)).toEqual({ error: "pick" });
});

it("sends the share as a ratio, and counts first with a dry run", () => {
  const sel = { ...EMPTY, groups: [7], instances: [9], faces: [4] };
  expect(simplifyIds(sel)).toEqual([7, 9, 4]);
  expect(simplifyCommand(sel, 5)).toEqual({ cmd: { cmd: "decimate", ids: [7, 9, 4], ratio: 0.05 } });
  expect(countCommand({ ...EMPTY, groups: [7] })).toEqual({ cmd: "decimate", ids: [7], ratio: 1, dry_run: true });
  expect(simplifyCommand(sel, 0)).toEqual({ error: "percent" });
  expect(simplifyCommand(sel, 101)).toEqual({ error: "percent" });
});

it("reads a percentage the way people type it", () => {
  expect(parsePercent("5")).toBe(5);
  expect(parsePercent(" 12.5 % ")).toBe(12.5);
  expect(parsePercent("12,5")).toBe(12.5);
  expect(parsePercent("0")).toBeNull();
  expect(parsePercent("150")).toBeNull();
  expect(parsePercent("")).toBeNull();
  expect(parsePercent("abc")).toBeNull();
});

it("shows what it will aim for", () => {
  expect(aimFor(2_000_000, 5)).toBe(100_000);
  expect(aimFor(1000, 100)).toBe(1000);
  expect(aimFor(10, 1)).toBe(1);
  expect(count(2100000, "en")).toBe("2,100,000");
  expect(countedTriangles({ ok: true, triangles_before: 42 })).toBe(42);
  expect(countedTriangles({ ok: false, error: "no" })).toBeNull();
});

it("offers itself after an import of a heavy mesh, as one component, and not otherwise", () => {
  expect(isHeavyImport({ instance: 9, faces: 60_000 })).toBe(true);
  expect(isHeavyImport({ instance: 9, faces: 49_999 })).toBe(false);
  expect(isHeavyImport({ faces: 600_000 })).toBe(false);
  expect(isHeavyImport({ instance: 9 })).toBe(false);
});

it("says what happened, and what was left alone", () => {
  const done = simplifySummary({ pieces: 1, triangles_before: 2000000, triangles_after: 100000, skipped: [] }, t, "en");
  expect(done).toEqual({ text: "Simplified: 2,000,000 triangles down to 100,000.", bad: false });
  const left = simplifySummary({ pieces: 1, triangles_before: 10, triangles_after: 5, skipped: ["group 4 is locked"] }, t, "en");
  expect(left.text).toContain("1 left alone: group 4 is locked");
  expect(simplifySummary({ pieces: 0, skipped: [] }, t, "en").bad).toBe(true);
});

it("is in the Tools menu and the right-click menu, and every word it uses is in English", () => {
  expect(ids(MENUS.flatMap((m) => ("items" in m ? m.items : []))).includes("tools.simplify")).toBe(true);
  for (const k of ["menu.simplify", "palette.d.simplify", "context.simplify", "simplify.title", "simplify.note", "simplify.counting", "simplify.now", "simplify.heavy", "simplify.keep", "simplify.percent", "simplify.after", "simplify.apply", "simplify.working", "simplify.pick", "simplify.done", "simplify.skipped", "simplify.nothing", "simplify.err.percent", "simplify.err.pick", "simplify.err.generic"]) {
    expect(Object.hasOwn(english, k), k).toBe(true);
  }
  const scene = { groups: [{ id: 3, name: "Chair" }], instances: [], faces: [], edgeList: [], views: [], materials: [], units: "m" } as never;
  const run = (() => Promise.resolve({ ok: true })) as never;
  const withIt = contextItems(scene, { ...EMPTY, groups: [3] }, run, () => {}, () => {}, null, undefined, undefined, { subdivide: () => {}, subdBox: () => {}, simplify: () => {} });
  expect(withIt.some((i) => i.labelId === "context.simplify")).toBe(true);
  const without = contextItems(scene, { ...EMPTY, groups: [3] }, run, () => {}, () => {});
  expect(without.some((i) => i.labelId === "context.simplify")).toBe(false);
});
