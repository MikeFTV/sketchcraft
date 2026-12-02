import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { applyCommands, objectName, paintInTextureCraft, POLL_MS, runAsOneStep, selectedFaces, sharedPicture, stopWatching, textureCraftFound, type Io } from "../src/texturecraft";
import type { Scene } from "../src/engine";

const face = (id: number, group: number | null, material: string | null) => ({ id, group, material, normal: [0, 0, 1], outer: [], area: 1, hidden: false });
const scene = (over: Partial<Scene> = {}) =>
  ({
    faces: [face(1, 10, "Paint"), face(2, 10, "Paint"), face(3, 11, "Paint"), face(4, null, null)],
    groups: [
      { id: 10, name: "Crate", parent: null },
      { id: 11, name: "Lid", parent: 10 },
    ],
    instances: [{ id: 20, name: "Barrel" }],
    materials: [{ name: "Paint", color: [1, 1, 1], texture: { data: "data:image/png;base64,AA==", width: 4, height: 4, project: null } }],
    ...over,
  }) as unknown as Scene;

it("takes the faces of the selected groups, and the groups inside them", () => {
  expect(selectedFaces(scene(), { faces: [], groups: [10] }).map((f) => f.id)).toEqual([1, 2, 3]);
  expect(selectedFaces(scene(), { faces: [4], groups: [11] }).map((f) => f.id)).toEqual([3, 4]);
});

it("names the object's folder from the group, else the component, else model", () => {
  expect(objectName(scene(), { faces: [], groups: [10] })).toBe("Crate");
  expect(objectName(scene(), { faces: [], groups: [], instances: [20] })).toBe("Barrel");
  expect(objectName(scene(), { faces: [4], groups: [] })).toBe("model");
});

it("reuses a picture only when every selected face wears the same one", () => {
  expect(sharedPicture(scene(), { faces: [], groups: [10] })).toBe("Paint");
  expect(sharedPicture(scene(), { faces: [4], groups: [10] })).toBeNull();
  const colour = scene({ materials: [{ name: "Paint", color: [1, 1, 1], texture: null }] } as Partial<Scene>);
  expect(sharedPicture(colour, { faces: [], groups: [10] })).toBeNull();
});

it("applies the base colour, and roughness and metallic as the Finish", () => {
  expect(applyCommands("Paint", { base: "data:x" })).toEqual([{ cmd: "texture", name: "Paint", data: "data:x" }]);
  expect(applyCommands("Paint", { base: "data:x", roughness: 0.4567, metalness: 1.7 })).toEqual([
    { cmd: "texture", name: "Paint", data: "data:x" },
    { cmd: "material", name: "Paint", roughness: 0.46, metalness: 1 },
  ]);
  expect(applyCommands("Paint", { base: "data:x", roughness: Number.NaN, metalness: 0.5 })[1]).toEqual({ cmd: "material", name: "Paint", metalness: 0.5 });
});

it("runs several commands as one undo step, and just runs a single one", async () => {
  const seen: string[] = [];
  const run = async (c: Record<string, unknown>) => {
    seen.push(String(c.cmd));
    return { ok: true, batch: 7 };
  };
  expect(await runAsOneStep(run, [{ cmd: "texture" }, { cmd: "material" }])).toBe(true);
  expect(seen).toEqual(["begin_batch", "texture", "material", "end_batch"]);
  seen.length = 0;
  await runAsOneStep(run, [{ cmd: "texture" }]);
  expect(seen).toEqual(["texture"]);
  // a batch the engine refused to open is not ended
  seen.length = 0;
  await runAsOneStep(async (c) => (seen.push(String(c.cmd)), { ok: c.cmd !== "begin_batch" }), [{ cmd: "a" }, { cmd: "b" }]);
  expect(seen).toEqual(["begin_batch", "a", "b"]);
});

it("asks the desktop side whether TextureCraft is there, and says no when it can't ask", async () => {
  expect(await textureCraftFound({ invoke: async () => true as never })).toBe(true);
  expect(await textureCraftFound({ invoke: async () => false as never })).toBe(false);
  expect(await textureCraftFound({ invoke: async () => Promise.reject(new Error("no")) })).toBe(false);
});

// the whole flow, with a fake desktop side
type Call = [string, Record<string, unknown> | undefined];
let timers: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { window?: unknown }).window = globalThis;
  timers = [];
});
afterEach(() => {
  stopWatching();
  vi.useRealTimers();
  delete (globalThis as { window?: unknown }).window;
});

function rig(opts: { poll?: (n: number) => unknown; openError?: string; failExport?: boolean } = {}) {
  const engine: Record<string, unknown>[] = [];
  const calls: Call[] = [];
  const said: [string, boolean][] = [];
  let polls = 0;
  const io: Io = {
    run: async (c) => {
      engine.push(c);
      if (c.cmd === "texture_paint_new") return { ok: true, material: "Paint 2" };
      if (c.cmd === "texture_paint_status") return { ok: true, paintable: true };
      if (c.cmd === "export_glb") return opts.failExport ? { ok: false, error: "nope" } : { ok: true };
      return { ok: true, batch: 1 };
    },
    reload: async () => scene({ materials: [{ name: "Paint 2", color: [1, 1, 1], texture: { data: "data:image/png;base64,AA==", width: 4, height: 4, project: null } }] } as Partial<Scene>),
    say: (text, bad) => said.push([text, !!bad]),
    t: (id) => id,
    invoke: (async (cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      if (cmd === "texturecraft_prepare") return { dir: "/m/Textures/Crate", glb: "/m/Textures/Crate/Crate.glb" };
      if (cmd === "texturecraft_open") {
        if (opts.openError) throw new Error(opts.openError);
        return { since: 1000, project: false };
      }
      if (cmd === "texturecraft_poll") return opts.poll?.(++polls) ?? { modified: 1000 };
      throw new Error(cmd);
    }) as Io["invoke"],
  };
  return { io, engine, calls, said };
}

it("sends the selection as a GLB, opens TextureCraft, and applies what comes back as one step", async () => {
  const r = rig({ poll: (n) => (n >= 2 ? { modified: 5000, base: "data:image/png;base64,QQ==", roughness: 0.3, metalness: 0.9, normal: "Crate_Normal.png" } : { modified: 1000 }) });
  await paintInTextureCraft(r.io, scene({ materials: [{ name: "Paint", color: [1, 1, 1], texture: null }] } as Partial<Scene>), [10], { faces: [], groups: [10] });
  // a picture of its own first (unwrapped), then the GLB of just the selection, then the program
  expect(r.engine[0]).toMatchObject({ cmd: "texture_paint_new", faces: [10], unwrap: true, base: "material" });
  expect(r.engine[1]).toEqual({ cmd: "export_glb", path: "/m/Textures/Crate/Crate.glb", only: [10] });
  expect(r.calls.map((c) => c[0])).toEqual(["texturecraft_prepare", "texturecraft_open"]);
  expect(r.calls[0][1]).toEqual({ name: "Crate" });
  expect(r.said[0]).toEqual(["tc.opened", false]);
  // the first look finds nothing, the second finds the export
  await vi.advanceTimersByTimeAsync(POLL_MS);
  expect(r.engine.slice(2)).toEqual([]);
  await vi.advanceTimersByTimeAsync(POLL_MS);
  expect(r.engine.slice(2).map((c) => c.cmd)).toEqual(["begin_batch", "texture", "material", "end_batch"]);
  expect(r.engine[3]).toMatchObject({ cmd: "texture", name: "Paint 2" });
  expect(r.engine[4]).toMatchObject({ cmd: "material", name: "Paint 2", roughness: 0.3, metalness: 0.9 });
  const back = r.said[r.said.length - 1][0];
  expect(back).toContain("tc.back");
  expect(back).toContain("tc.finish");
  expect(back).toContain("tc.normal");
  // the poll after that asks only for what is newer than what was applied
  await vi.advanceTimersByTimeAsync(POLL_MS);
  const last = r.calls.filter((c) => c[0] === "texturecraft_poll").pop()!;
  expect(last[1]).toEqual({ name: "Crate", material: "Paint 2", since: 5000 });
});

it("reuses a clean picture the selection already wears", async () => {
  const r = rig();
  await paintInTextureCraft(r.io, scene(), [10], { faces: [], groups: [10] });
  expect(r.engine.map((c) => c.cmd)).toEqual(["texture_paint_status", "export_glb"]);
});

it("says plainly when TextureCraft isn't installed, and watches nothing", async () => {
  const r = rig({ openError: "texturecraft-missing" });
  await paintInTextureCraft(r.io, scene(), [10], { faces: [], groups: [10] });
  expect(r.said).toEqual([["tc.missing", true]]);
  await vi.advanceTimersByTimeAsync(POLL_MS * 3);
  expect(r.calls.some((c) => c[0] === "texturecraft_poll")).toBe(false);
});

it("stops when the model can't be written, and when nothing is selected", async () => {
  const r = rig({ failExport: true });
  await paintInTextureCraft(r.io, scene(), [10], { faces: [], groups: [10] });
  expect(r.calls.map((c) => c[0])).toEqual(["texturecraft_prepare"]);
  const none = rig();
  await paintInTextureCraft(none.io, scene(), [], { faces: [], groups: [] });
  expect(none.said).toEqual([["tc.none", true]]);
  expect(none.engine).toEqual([]);
});

it("says a problem with the export once, not at every look", async () => {
  const r = rig({
    poll: () => {
      throw new Error("the export has 2 texture sets");
    },
  });
  await paintInTextureCraft(r.io, scene(), [10], { faces: [], groups: [10] });
  await vi.advanceTimersByTimeAsync(POLL_MS * 4);
  expect(r.said.filter(([, bad]) => bad)).toHaveLength(1);
});

it("stops looking for exports when a new model is opened", async () => {
  const r = rig();
  await paintInTextureCraft(r.io, scene(), [10], { faces: [], groups: [10] });
  stopWatching();
  const before = r.calls.length;
  await vi.advanceTimersByTimeAsync(POLL_MS * 3);
  expect(r.calls.length).toBe(before);
  void timers;
});
