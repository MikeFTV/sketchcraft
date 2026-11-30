import { describe, expect, it } from "vitest";
import { drainOpenRequests } from "../src/openrequest";

describe("files the system asks the app to open (#377)", () => {
  it("opens each queued file in order, and stops when none are left", async () => {
    const queue = ["/a/B.sketchcraft", "/a/C.sketchcraft"];
    const opened: string[] = [];
    const n = await drainOpenRequests(async () => queue.shift() ?? null, async (p) => (opened.push(p), true), () => {});
    expect(n).toBe(2);
    expect(opened).toEqual(["/a/B.sketchcraft", "/a/C.sketchcraft"]);
  });

  it("does nothing when nothing was double-clicked (the remembered file is left alone)", async () => {
    let opens = 0;
    expect(await drainOpenRequests(async () => null, async () => (opens++, true), () => {})).toBe(0);
    expect(opens).toBe(0);
  });

  it("reports a file that can't be opened and goes on to the next", async () => {
    const queue = ["/bad.sketchcraft", "/ok.sketchcraft"];
    const failed: string[] = [];
    const n = await drainOpenRequests(async () => queue.shift() ?? null, async (p) => p === "/ok.sketchcraft", (p) => failed.push(p));
    expect(n).toBe(1);
    expect(failed).toEqual(["/bad.sketchcraft"]);
  });
});
