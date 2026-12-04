import { describe, expect, it } from "vitest";
import { LiveLink, MAX_WAIT_MS, SETTLE_MS, waitFor, type LinkConfig } from "../src/livelink";
import { buildMenuActions } from "../src/menuactions";
import { leaves, MENUS } from "../src/menumodel";

/** a clock and timers the test turns by hand, and an export that finishes when the test says so */
function rig(exportMs = 10) {
  let now = 0;
  let rev = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const writes: LinkConfig[] = [];
  let running = 0;
  let maxRunning = 0;
  const link = new LiveLink({
    write: async (cfg) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      writes.push(cfg);
      now += exportMs;
      await Promise.resolve();
      running--;
      return null;
    },
    revision: () => rev,
    now: () => now,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimer: (id) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const advance = async (ms: number) => {
    now += ms;
    for (const t of timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)) {
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { link, writes, advance, change: () => (rev++, link.notify()), timers, max: () => maxRunning };
}
const cfg: LinkConfig = { format: "fbx", path: "/tmp/m.fbx" };

describe("live link (#299)", () => {
  it("exports once when switched on, then waits for changes", async () => {
    const r = rig();
    r.link.start(cfg);
    await r.advance(0);
    expect(r.writes).toHaveLength(1);
    await r.advance(10000);
    expect(r.writes).toHaveLength(1);
    expect(r.link.get().updatedAt).not.toBeNull();
  });

  it("debounces a burst of changes into one export after they settle", async () => {
    const r = rig();
    r.link.start(cfg);
    await r.advance(0);
    for (let i = 0; i < 20; i++) {
      r.change();
      await r.advance(100);
    }
    expect(r.writes).toHaveLength(1);
    await r.advance(SETTLE_MS + 50);
    expect(r.writes).toHaveLength(2);
  });

  it("ignores refreshes that did not change the model (selection, camera)", async () => {
    const r = rig();
    r.link.start(cfg);
    await r.advance(0);
    r.link.notify();
    r.link.notify();
    expect(r.timers).toHaveLength(0);
    await r.advance(5000);
    expect(r.writes).toHaveLength(1);
  });

  it("never runs two exports at once, and exports again after a change made during one", async () => {
    const r = rig(3000);
    r.link.start(cfg);
    await r.advance(0);
    r.change();
    await r.advance(SETTLE_MS + 10);
    r.change();
    r.change();
    await r.advance(10000);
    expect(r.max()).toBe(1);
    expect(r.writes.length).toBeGreaterThanOrEqual(2);
  });

  it("waits longer after a slow export, and says so, up to a limit", () => {
    expect(waitFor(null)).toBe(SETTLE_MS);
    expect(waitFor(200)).toBe(SETTLE_MS);
    expect(waitFor(6000)).toBe(18000);
    expect(waitFor(10 * 60 * 1000)).toBe(MAX_WAIT_MS);
  });

  it("stops: no timer, no more exports, and a late export finishing does not turn it back on", async () => {
    const r = rig();
    r.link.start(cfg);
    await r.advance(0);
    r.change();
    r.link.stop();
    await r.advance(10000);
    expect(r.writes).toHaveLength(1);
    expect(r.link.get().on).toBe(false);
  });

  it("keeps going after a failed export and shows the error", async () => {
    let fail = true;
    let rev = 0;
    const l = new LiveLink({ write: async () => (fail ? "disk full" : null), revision: () => rev, now: () => 0, setTimer: (fn) => (fn(), 1), clearTimer: () => {} });
    l.start(cfg);
    await Promise.resolve();
    await Promise.resolve();
    expect(l.get().error).toBe("disk full");
    fail = false;
    rev++;
    l.notify();
    await Promise.resolve();
    await Promise.resolve();
    expect(l.get().error).toBeNull();
    expect(l.get().count).toBe(1);
  });
});

describe("live link menu", () => {
  it("File > Live link… is in the menu and opens its dialog, desktop only", () => {
    expect(leaves(MENUS).some((i) => "id" in i && i.id === "file.livelink")).toBe(true);
    const calls: string[] = [];
    const mk = (desktop: boolean) =>
      buildMenuActions({ selection: { total: 0, faces: 0, edges: 0, groups: 0, instances: 0 }, styles: {}, onPaper: false, desktop, leftTabs: [], file: new Proxy({}, { get: () => () => {} }), edit: new Proxy({}, { get: () => () => {} }), open: new Proxy({}, { get: (_t, k) => () => calls.push(String(k)) }) } as never);
    const a = mk(true)["file.livelink"];
    a.run();
    expect(calls).toEqual(["liveLink"]);
    expect(a.hidden).toBeFalsy();
    expect(mk(false)["file.livelink"].hidden).toBe(true);
  });
});
