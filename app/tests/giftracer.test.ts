// The Trace a GIF plugin (core/plugins/giftracer/main.js, #361) under Node: a whole run against a recording ctx with a
// made-up gif_frames reply, and the flipbook bar's logic (app/src/flipbook.ts) over the groups that run makes.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { boardsOn, changes, currentOf, exportPlan, findFrames, frameTag, gifFps, onionTags, parseFps, step, wanted } from "../src/flipbook";
import type { GroupInfo } from "../src/engine";

type Cmd = Record<string, unknown>;
const code = fs.readFileSync(path.resolve(__dirname, "../../core/plugins/giftracer/main.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../core/plugins/giftracer/plugin.json"), "utf8"));

function load() {
  const commands: Record<string, (ctx: unknown) => Promise<void>> = {};
  const box = { module: { exports: {} as Record<string, (...a: never[]) => unknown> }, sketchcraft: { command: (id: string, fn: (ctx: unknown) => Promise<void>) => (commands[id] = fn), tool: () => {} } };
  vm.runInContext(code, vm.createContext(box as unknown as Record<string, unknown>));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { lib: box.module.exports as any, commands };
}
const { lib, commands } = load();

/** A recording ctx: engine replies from `reply`, the file the person picks, the form answers. */
function recorder(file: { name: string; bytes: Uint8Array } | null, answers: Record<string, unknown> | null, reply: (c: Cmd) => Cmd) {
  const log: Cmd[] = [];
  const toasts: string[] = [];
  const shown: { text?: string }[] = [];
  let gid = 100;
  const ctx = {
    selection: { faces: [], edges: [], groups: [], instances: [] },
    units: "m",
    pickFile: async () => file,
    ask: async () => answers,
    run: async (c: Cmd) => {
      log.push(c);
      const r = reply(c);
      if (r) return r;
      if (c.cmd === "begin_group") return { ok: true, group: ++gid };
      return { ok: true };
    },
    toast: (t: string) => toasts.push(t),
    show: (r: { text?: string }) => shown.push(r),
    progress: () => {},
  };
  return { ctx, log, toasts, shown };
}

const FRAMES = [1, 2, 3].map((i) => ({ data: `data:image/png;base64,AAA${i}`, delay_ms: i === 2 ? 250 : 100 }));
const gifReply = (c: Cmd): Cmd => (c.cmd === "gif_frames" ? { ok: true, width: 120, height: 90, frames: FRAMES } : (undefined as unknown as Cmd));

describe("the plugin's manifest", () => {
  it("has one command with an icon", () => {
    expect(manifest.commands).toHaveLength(1);
    expect(manifest.commands[0].id).toBe("trace-gif");
    expect(String(manifest.commands[0].icon)).toContain("<svg");
    expect(manifest.network).toBeUndefined();
  });
});

describe("base64", () => {
  it("matches Buffer for every length", () => {
    for (let n = 0; n < 40; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
      expect(lib.toBase64(b)).toBe(btoa(String.fromCharCode(...b)));
    }
  });
});

describe("Trace a GIF", () => {
  it("makes a locked, see-through board per frame, with its delay in the name and only the first showing", async () => {
    const f = { name: "Parrot.gif", bytes: new Uint8Array([71, 73, 70, 56, 57, 97, 1, 2, 3]) };
    const r = recorder(f, { width: 2, plane: "Front" }, gifReply);
    await commands["trace-gif"](r.ctx);
    const send = r.log.find((c) => c.cmd === "gif_frames")!;
    expect(send.data).toBe(btoa(String.fromCharCode(...f.bytes)));
    const names = r.log.filter((c) => c.cmd === "begin_group").map((c) => c.name);
    expect(names).toEqual(["Frame 1 board (100 ms)", "Frame 2 board (250 ms)", "Frame 3 board (100 ms)"]);
    expect(r.log.filter((c) => c.cmd === "texture").map((c) => c.name)).toEqual(["Flipbook Parrot 1", "Flipbook Parrot 2", "Flipbook Parrot 3"]);
    expect(r.log.filter((c) => c.cmd === "opacity")).toHaveLength(3);
    expect(r.log.filter((c) => c.cmd === "lock")).toHaveLength(3);
    expect(r.log.filter((c) => c.cmd === "tag").map((c) => c.tag)).toEqual(["Board 1", "Board 2", "Board 3"]);
    expect(r.log.filter((c) => c.cmd === "tag_visible").map((c) => [c.tag, c.visible])).toEqual([["Board 2", false], ["Board 3", false]]);
    // the boards are 2 m wide and 1.5 m tall (the GIF's 4:3), standing on the front plane
    const poly = r.log.find((c) => c.cmd === "polygon")!.points as number[][];
    expect(poly[0]).toEqual([-1, 0, 0]);
    expect(poly[2]).toEqual([1, 0, 1.5]);
    expect(r.shown[0].text).toContain("3 frames");
    // it only uses commands a plugin may send
    expect(r.log.every((c) => ["gif_frames", "info", "begin_group", "polygon", "end_group", "texture", "paint", "opacity", "tag", "lock", "tag_visible"].includes(String(c.cmd)))).toBe(true);
  });

  it("stands the boards on the side plane when asked", async () => {
    const r = recorder({ name: "a.gif", bytes: new Uint8Array(12) }, { width: 1, plane: "Side" }, gifReply);
    await commands["trace-gif"](r.ctx);
    const tex = r.log.find((c) => c.cmd === "texture")!;
    expect(tex.project).toEqual([-1, 0, 0]);
    expect((r.log.find((c) => c.cmd === "polygon")!.points as number[][])[0][0]).toBe(0);
  });

  it("does nothing when cancelled, and says what the engine said when the GIF can't be read", async () => {
    const none = recorder(null, null, gifReply);
    await commands["trace-gif"](none.ctx);
    expect(none.log).toEqual([]);
    const cancelled = recorder({ name: "a.gif", bytes: new Uint8Array(12) }, null, gifReply);
    await commands["trace-gif"](cancelled.ctx);
    expect(cancelled.log.map((c) => c.cmd)).toEqual(["gif_frames"]);
    const bad = recorder({ name: "a.gif", bytes: new Uint8Array(12) }, { width: 1, plane: "Front" }, () => ({ ok: false, error: "that GIF has more than 120 frames" }));
    await commands["trace-gif"](bad.ctx);
    expect(bad.toasts).toEqual(["that GIF has more than 120 frames"]);
  });

  it("won't pile a second flipbook onto the first", async () => {
    const r = recorder({ name: "a.gif", bytes: new Uint8Array(12) }, { width: 1, plane: "Front" }, (c) => (c.cmd === "info" ? { ok: true, groups: [{ id: 5, name: "Frame 1 board (100 ms)" }] } : gifReply(c)));
    await commands["trace-gif"](r.ctx);
    expect(r.log.some((c) => c.cmd === "begin_group")).toBe(false);
    expect(r.toasts[0]).toContain("already has a flipbook");
  });
});

const g = (id: number, name: string, tag: string | null): GroupInfo => ({ id, name, faces: 1, tag, hidden: false, parent: null, locked: false });
const GROUPS = [g(1, "Frame 1 board (100 ms)", "Board 1"), g(2, "Frame 2 board (250 ms)", "Board 2"), g(3, "Frame 3 board (100 ms)", "Board 3"), g(9, "House", null), g(20, "Frame 2", "Frame 2")];

describe("finding the frames again", () => {
  it("reads order, delays and tracing groups from the names", () => {
    const fs = findFrames(GROUPS);
    expect(fs.map((f) => [f.n, f.board, f.trace, f.delay])).toEqual([[1, 1, null, 100], [2, 2, 20, 250], [3, 3, null, 100]]);
  });
  it("ignores look-alikes", () => {
    const odd = [g(1, "Frame 1 board (100 ms)", "Board 1"), g(2, "Frame 1", "Other"), g(3, "frame 1 board (5 ms)", null), g(4, "Frame 0 board (100 ms)", null), g(5, "Frame 999 board (100 ms)", null)];
    const fs = findFrames(odd);
    expect(fs).toHaveLength(1);
    expect(fs[0].trace).toBeNull();
    expect(findFrames([])).toEqual([]);
  });
});

describe("what the bar shows", () => {
  const frames = findFrames(GROUPS);
  const view = (cur: number, o: Partial<{ boards: boolean; before: number; after: number }> = {}) => ({ cur, boards: true, before: 0, after: 0, ...o });
  it("shows one frame at a time, with its board", () => {
    expect(wanted(frames, view(2))).toEqual({ "Frame 1": false, "Board 1": false, "Frame 2": true, "Board 2": true, "Frame 3": false, "Board 3": false });
    expect(wanted(frames, view(2, { boards: false }))["Board 2"]).toBe(false);
  });
  it("adds the neighbours' lines for the onion skin", () => {
    expect(wanted(frames, view(2, { before: 1 }))["Frame 1"]).toBe(true);
    expect(wanted(frames, view(2, { before: 1 }))["Frame 3"]).toBe(false);
    expect(wanted(frames, view(2, { before: 1, after: 1 }))["Frame 3"]).toBe(true);
    expect(wanted(frames, view(1, { before: 1 }))["Frame 1"]).toBe(true);
    expect(onionTags(frames, view(2, { before: 1, after: 1 }))).toEqual({ before: ["Frame 1"], after: ["Frame 3"] });
    expect(onionTags(frames, view(1, { before: 1, after: 1 }))).toEqual({ before: [], after: ["Frame 2"] });
  });
  it("only changes what differs, counting an unset tag as showing", () => {
    expect(changes({ "Frame 1": false, "Frame 2": true }, {})).toEqual([["Frame 1", false]]);
    expect(changes({ "Frame 1": false }, { "Frame 1": false })).toEqual([]);
  });
  it("steps around the ends", () => {
    expect(step(frames, 3, 1)).toBe(1);
    expect(step(frames, 1, -1)).toBe(3);
    expect(step(frames, 1, 1)).toBe(2);
  });
  it("finds the frame and the boards setting a saved model was left at", () => {
    const tags = { "Board 1": false, "Board 2": true, "Board 3": false, "Frame 1": false, "Frame 2": true, "Frame 3": false };
    expect(currentOf(frames, tags)).toBe(2);
    expect(boardsOn(frames, tags)).toBe(true);
    expect(boardsOn(frames, { "Board 1": false, "Board 2": false, "Board 3": false })).toBe(false);
    expect(currentOf(frames, {})).toBe(1);
  });
});

describe("what an export is sent", () => {
  const frames = findFrames(GROUPS);
  it("lists every flipbook tag to turn off, then each frame's own, with its delay", () => {
    const p = exportPlan(frames, { boards: false, fps: null });
    expect(p.hide).toHaveLength(6);
    expect(p.frames).toEqual([{ show: ["Frame 1"], delay_ms: 100 }, { show: ["Frame 2"], delay_ms: 250 }, { show: ["Frame 3"], delay_ms: 100 }]);
    expect(p.fps).toBeUndefined();
    expect(exportPlan(frames, { boards: true, fps: 12 }).frames[0].show).toEqual(["Frame 1", "Board 1"]);
    expect(exportPlan(frames, { boards: true, fps: 12 }).fps).toBe(12);
  });
  it("works out the GIF's own rate and takes a typed one", () => {
    expect(gifFps(frames)).toBe(6.7);
    expect(parseFps("12")).toBe(12);
    expect(parseFps(" 7,5 ")).toBe(7.5);
    expect(parseFps("0")).toBeNull();
    expect(parseFps("61")).toBeNull();
    expect(parseFps("fast")).toBeNull();
    expect(frameTag(4)).toBe("Frame 4");
  });
});

import { beginPlayback } from "../src/flipbook";
describe("playing a flipbook", () => {
  it("is one batch, begun once and ended once, however many frames show", async () => {
    const sent: Record<string, unknown>[] = [];
    const end = await beginPlayback(async (c) => {
      sent.push(c);
      return c.cmd === "begin_batch" ? { ok: true, batch: 7 } : { ok: true };
    });
    expect(sent).toEqual([{ cmd: "begin_batch" }]);
    await end();
    expect(sent).toEqual([{ cmd: "begin_batch" }, { cmd: "end_batch", id: 7 }]);
  });
  it("ends nothing when no batch was begun", async () => {
    const sent: Record<string, unknown>[] = [];
    const end = await beginPlayback(async (c) => (sent.push(c), { ok: false }));
    await end();
    expect(sent).toHaveLength(1);
  });
  it("a long play renews its batch before the engine would close it, and puts the model back first so nothing is kept", async () => {
    const sent: Record<string, unknown>[] = [];
    let clock = 0;
    let id = 0;
    const pb = await beginPlayback(async (c) => (sent.push(c), c.cmd === "begin_batch" ? { ok: true, batch: ++id } : { ok: true }), () => clock);
    let restored = 0;
    const restore = async () => void (restored++, sent.push({ cmd: "restore" }));
    // 160 s of frames every 100 ms: never past the engine's 150 s with the same batch
    let renewals = 0;
    let longest = 0;
    let began = 0;
    for (clock = 100; clock <= 160_000; clock += 100) {
      if (await pb.renew(restore)) {
        renewals++;
        longest = Math.max(longest, clock - began);
        began = clock;
      }
    }
    longest = Math.max(longest, clock - began);
    expect(renewals).toBe(1);
    expect(longest).toBeLessThan(150_000);
    expect(restored).toBe(1);
    expect(sent.map((c) => c.cmd)).toEqual(["begin_batch", "restore", "end_batch", "begin_batch"]);
    await pb();
    expect(sent.at(-1)).toEqual({ cmd: "end_batch", id: 2 });
  });
  it("a gap longer than the engine's quiet time starts a fresh batch (the old one may be closed already)", async () => {
    const sent: string[] = [];
    let clock = 0;
    const pb = await beginPlayback(async (c) => (sent.push(String(c.cmd)), { ok: true, batch: 1 }), () => clock);
    let restored = 0;
    clock = 28_000;
    expect(await pb.renew(async () => void restored++)).toBe(true);
    expect(restored).toBe(0);
    expect(sent).toEqual(["begin_batch", "end_batch", "begin_batch"]);
    clock = 28_100;
    expect(await pb.renew(async () => void restored++)).toBe(false);
  });
});
