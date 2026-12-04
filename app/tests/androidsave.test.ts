import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: [string, Record<string, unknown>][] = [];
let failDeliver: string | null = null;
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push([cmd, args]);
    if (cmd === "export_stage") return `/cache/exports/ab12/${args.name}`;
    if (cmd === "export_deliver" && failDeliver) throw failDeliver;
    return 5;
  },
}));

import { isStagedPath, mimeFor, pickSaveAndroid, settleSaves } from "../src/androidsave";

const URI = "content://com.android.externalstorage.documents/document/primary%3ADocuments%2Fhouse.sketchcraft";
beforeEach(() => {
  calls.length = 0;
  failDeliver = null;
});

describe("Android save (#418)", () => {
  it("gives the picker a MIME type so it is not left with nothing to offer", () => {
    expect(mimeFor("png")).toBe("image/png");
    expect(mimeFor("PDF")).toBe("application/pdf");
    expect(mimeFor("sketchcraft")).toBe("application/octet-stream");
    expect(mimeFor("obj")).toBe("application/octet-stream");
  });

  it("stages a file after the person picks, and cancelling stages nothing", async () => {
    let seen: unknown;
    expect(await pickSaveAndroid("House.sketchcraft", "sketchcraft", "SketchCraft model", async (o) => ((seen = o), null))).toBeNull();
    expect(calls).toEqual([]);
    expect(seen).toEqual({ defaultPath: "House.sketchcraft", filters: [{ name: "SketchCraft model", extensions: ["application/octet-stream"] }] });
    const path = await pickSaveAndroid("Untitled", "sketchcraft", "x", async () => URI);
    expect(path).toBe("/cache/exports/ab12/Untitled.sketchcraft");
    expect(calls).toEqual([["export_stage", { name: "Untitled.sketchcraft" }]]);
    expect(isStagedPath(path)).toBe(true);
    expect(isStagedPath("/home/me/House.sketchcraft")).toBe(false);
  });

  it("copies the staged file to the picked document once the engine command worked", async () => {
    const path = (await pickSaveAndroid("a.png", "png", "PNG", async () => URI))!;
    calls.length = 0;
    const r = await settleSaves({ cmd: "render", out: path, width: 10 }, { ok: true });
    expect(r.ok).toBe(true);
    expect(calls).toEqual([["export_deliver", { src: path, uri: URI }]]);
    // delivered once only
    calls.length = 0;
    await settleSaves({ cmd: "render", out: path }, { ok: true });
    expect(calls).toEqual([]);
  });

  it("drops the staged file when the engine command failed", async () => {
    const path = (await pickSaveAndroid("a.obj", "obj", "OBJ", async () => URI))!;
    calls.length = 0;
    const r = await settleSaves({ cmd: "export_obj", path }, { ok: false, error: "nothing to export" });
    expect(r).toEqual({ ok: false, error: "nothing to export" });
    expect(calls).toEqual([["export_discard", { src: path }]]);
  });

  it("turns a failed copy into an error the person can read", async () => {
    const path = (await pickSaveAndroid("a.pdf", "pdf", "PDF", async () => URI))!;
    failDeliver = "permission denied";
    const r = await settleSaves<{ ok: boolean; error?: string }>({ cmd: "export_pdf", path }, { ok: true });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("permission denied");
    expect(r.error).not.toContain("{error}");
  });

  it("leaves commands that name no staged file alone", async () => {
    await pickSaveAndroid("a.png", "png", "PNG", async () => URI);
    calls.length = 0;
    const r = await settleSaves({ cmd: "save", path: "/data/user/0/app/files/live.sketchcraft" }, { ok: true });
    expect(r.ok).toBe(true);
    expect(calls).toEqual([]);
  });
});
