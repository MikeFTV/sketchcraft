import { describe, expect, it, vi } from "vitest";

// the plugin host reaches the engine module, which asks `window` whether it runs inside Tauri when it loads
vi.stubGlobal("window", {});
// a stand-in engine: every command that changes something moves its revision, as the real engine's replies do
const fake = vi.hoisted(() => ({ rev: 10, log: [] as string[] }));
vi.mock("../src/engine", async (orig) => ({
  ...(await orig<typeof import("../src/engine")>()),
  modelRevision: () => fake.rev,
  exec: async (cmd: { cmd: string }) => {
    fake.log.push(cmd.cmd);
    return { ok: true, batch: 1, rev: fake.rev };
  },
}));
const { FETCH_BUDGET_MS, MAX_CANCELS, MAX_FORMS, answerFetch, batcher, eventGate, formGate, jobQueue } = await import("../src/pluginhost");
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
  const plugin = { id: "p", name: "P", commands: [], code: "", builtin: false, network: ["a.example"] };
  const batch = { begin: async () => {}, end: async () => {}, endIfUnchanged: async () => false };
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

describe("a run's undo step across downloads", () => {
  const timer = { pause: () => {}, resume: () => {} };
  const worker = { postMessage: () => {} } as unknown as Worker;
  const net = { id: "p", name: "P", commands: [], code: "", builtin: false, network: ["a.example"] };
  const env = { fetch: async () => ({ ok: true, text: "x" }) } as never;
  const go = (b: ReturnType<typeof batcher>, p = net) => answerFetch({ rid: 1, url: "https://a.example/x" }, worker, p, env, { n: 0, ms: 0 }, timer, b);

  it("keeps the step open through a download once the model has changed in it", async () => {
    fake.log.length = 0;
    const b = batcher();
    await b.begin();
    fake.rev++; // a command of the run changed the model
    for (let i = 0; i < 300; i++) await go(b);
    expect(fake.log).toEqual(["begin_batch"]); // 300 downloads, no end_batch
    await b.end();
    expect(fake.log).toEqual(["begin_batch", "end_batch"]);
  });
  it("closes it for a download when nothing in it has changed the model", async () => {
    fake.log.length = 0;
    const b = batcher();
    await b.begin();
    await go(b);
    expect(fake.log).toEqual(["begin_batch", "end_batch"]);
  });
  it("does not trust a revision it cannot read: the step stays open", async () => {
    fake.log.length = 0;
    const save = fake.rev;
    fake.rev = -1;
    const b = batcher();
    await b.begin();
    await go(b);
    expect(fake.log).toEqual(["begin_batch"]);
    fake.rev = save;
    await b.end();
  });
  it("a fetch the engine would refuse leaves the batch alone, and the engine unasked", async () => {
    fake.log.length = 0;
    let asked = 0;
    const counting = { fetch: async () => (asked++, { ok: true, text: "x" }) } as never;
    const b = batcher();
    await b.begin();
    const sent: unknown[] = [];
    const w = { postMessage: (m: unknown) => sent.push(m) } as unknown as Worker;
    for (const p of [{ ...net, network: undefined }, { ...net, network: [] }, { ...net, network_on: false }])
      await answerFetch({ rid: 1, url: "https://a.example/x" }, w, p, counting, { n: 0, ms: 0 }, timer, b);
    expect(fake.log).toEqual(["begin_batch"]);
    expect(asked).toBe(0);
    expect(sent).toHaveLength(3);
    for (const m of sent) expect(m).toMatchObject({ reply: { ok: false } });
    await b.end();
  });
});

describe("a tool's handled answers", () => {
  it("counts one per event the host sent, ignoring extras and unknown seqs", () => {
    const g = eventGate();
    let ended = 0;
    // the host sends 3 events; the plugin posts 300 handled for each, with right and wrong seqs
    for (let ev = 1; ev <= 3; ev++) {
      g.sent(ev);
      for (let i = 0; i < 300; i++) for (const seq of [ev, 0, ev + 100, undefined, "x"]) if (g.accept(seq)) ended++;
    }
    expect(ended).toBe(3);
  });
  it("accepts nothing before the first event", () => {
    expect(eventGate().accept(0)).toBe(false);
    expect(eventGate().accept(1)).toBe(false);
  });
});

describe("the region picker's map tiles", () => {
  it("loads by itself only for SketchCraft's own plugins", () => {
    expect(tilesLoadByThemselves({ builtin: true })).toBe(true);
    expect(tilesLoadByThemselves({ builtin: false })).toBe(false);
  });
});
