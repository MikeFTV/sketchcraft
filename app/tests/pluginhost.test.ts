import { describe, expect, it, vi } from "vitest";

// the plugin host reaches the engine module, which asks `window` whether it runs inside Tauri when it loads
vi.stubGlobal("window", {});
const { FETCH_BUDGET_MS, MAX_CANCELS, MAX_FORMS, answerFetch, formGate, jobQueue } = await import("../src/pluginhost");
const { tilesLoadByThemselves } = await import("../src/regionpicker");

describe("jobQueue (commands a plugin fires without awaiting)", () => {
  it("runs jobs one after another, in order, and is idle only after the last", async () => {
    const q = jobQueue();
    const log: string[] = [];
    for (let i = 0; i < 50; i++)
      q.push(async () => {
        log.push(`start ${i}`);
        await new Promise((r) => setTimeout(r, 1));
        log.push(`end ${i}`);
      });
    await q.idle();
    expect(log).toHaveLength(100);
    for (let i = 0; i < 50; i++) expect(log.slice(i * 2, i * 2 + 2)).toEqual([`start ${i}`, `end ${i}`]);
  });
  it("drops what has not started once stopped, but lets the running one finish", async () => {
    const q = jobQueue();
    const ran: number[] = [];
    for (let i = 0; i < 5; i++)
      q.push(async () => {
        await new Promise((r) => setTimeout(r, 2));
        ran.push(i);
        if (i === 1) q.stop();
      });
    await q.idle();
    expect(ran).toEqual([0, 1]);
  });
  it("keeps going when a job throws", async () => {
    const q = jobQueue();
    const ran: number[] = [];
    q.push(async () => {
      throw new Error("x");
    });
    q.push(async () => void ran.push(1));
    await q.idle();
    expect(ran).toEqual([1]);
  });
  it("closes a run's undo step only after every queued command has been answered", async () => {
    const order: string[] = [];
    const q = jobQueue();
    const b = { begin: async () => void order.push("open"), end: async () => void order.push("close") };
    const done = (async () => {
      for (let i = 0; i < 3; i++)
        q.push(async () => {
          await b.begin();
          await new Promise((r) => setTimeout(r, 3));
          order.push(`cmd ${i}`);
        });
      await q.idle();
      order.push("closing");
      await b.end();
    })();
    await done;
    expect(order).toEqual(["open", "cmd 0", "open", "cmd 1", "open", "cmd 2", "closing", "close"]);
  });
});

describe("formGate (a plugin's forms)", () => {
  it("allows one form at a time", () => {
    const g = formGate();
    expect(g.open()).toBeNull();
    expect(g.open()).toBe("busy");
    g.answered({});
    expect(g.open()).toBeNull();
  });
  it("stops a plugin the person has cancelled five times in a row, but not one that is answered in between", () => {
    const g = formGate();
    for (let i = 0; i < MAX_CANCELS - 1; i++) (g.open(), expect(g.answered(null)).toBe(false));
    g.open();
    g.answered({ ok: 1 });
    for (let i = 0; i < MAX_CANCELS - 1; i++) (g.open(), expect(g.answered(null)).toBe(false));
    g.open();
    expect(g.answered(null)).toBe(true);
  });
  it("gives a run MAX_FORMS forms in all", () => {
    const g = formGate();
    for (let i = 0; i < MAX_FORMS; i++) (expect(g.open()).toBeNull(), g.answered({}));
    expect(g.open()).toBe("many");
  });
});

describe("downloads in one run", () => {
  const fakeWorker = () => {
    const sent: unknown[] = [];
    return { sent, worker: { postMessage: (m: unknown) => sent.push(m) } as unknown as Worker };
  };
  const timer = { pause: () => {}, resume: () => {} };
  const plugin = { id: "p", name: "P", commands: [], code: "", builtin: false };
  const batch = { begin: async () => {}, end: async () => {} };
  it("refuses the next download once the run has spent its time, without asking the engine", async () => {
    const { sent, worker } = fakeWorker();
    let asked = 0;
    const env = { fetch: async () => (asked++, { ok: true, text: "x" }) } as never;
    await answerFetch({ rid: 1, url: "https://a.example/x" }, worker, plugin, env, { n: 0, ms: FETCH_BUDGET_MS }, timer, batch);
    expect(asked).toBe(0);
    expect(sent[0]).toMatchObject({ reply: { ok: false } });
  });
  it("counts the time a download took against the budget", async () => {
    const { worker } = fakeWorker();
    const counter = { n: 0, ms: 0 };
    const env = { fetch: async () => (await new Promise((r) => setTimeout(r, 30)), { ok: true, text: "x" }) } as never;
    await answerFetch({ rid: 1, url: "https://a.example/x" }, worker, plugin, env, counter, timer, batch);
    expect(counter.ms).toBeGreaterThanOrEqual(25);
    expect(counter.n).toBe(1);
  });
});

describe("the region picker's map tiles", () => {
  it("loads by itself only for SketchCraft's own plugins", () => {
    expect(tilesLoadByThemselves({ builtin: true })).toBe(true);
    expect(tilesLoadByThemselves({ builtin: false })).toBe(false);
  });
});
