// Plugins as downloads: the "Get more plugins…" button, a plugin's own sample file, and the one-time upgrade note.
import { describe, expect, it, vi } from "vitest";

const { exec } = vi.hoisted(() => ({ exec: vi.fn() }));
vi.mock("../src/engine", () => ({ exec, inTauri: false }));

import english from "../src/locale-en";
import { LINKS } from "../src/links";
import { buildMenuActions } from "../src/menuactions";
import { leaves, MENUS, type MenuItem } from "../src/menumodel";
import { LESSONS } from "../src/learn";
import { NOTICE_KEY, showMovedNotice } from "../src/pluginsnotice";
import { sampleBlob } from "../src/pluginsample";

describe("Get more plugins…", () => {
  it("opens the plugin library page", () => {
    expect(LINKS.plugins).toBe("https://trysketchcraft.com/plugins/");
    expect(english["menu.getPlugins"]).toBe("Get more plugins…");
  });
  it("is in File › Plugins, after Manage plugins…", () => {
    const sub = MENUS.find((m) => m.id === "file")!.items.find((i): i is Extract<MenuItem, { items: MenuItem[] }> => "items" in i && i.label === "menu.plugins")!;
    const ids = sub.items.map((i) => ("id" in i ? i.id : "slot" in i ? `slot:${i.slot}` : "-"));
    expect(ids).toEqual(["slot:plugins", "win.plugins", "file.getplugins"]);
    expect(leaves(MENUS).some((l) => l.id === "file.getplugins")).toBe(true);
  });
  it("runs openLink('plugins')", () => {
    const calls: string[] = [];
    const rec = (): unknown => new Proxy(() => {}, { get: () => rec(), apply: () => undefined });
    const ctx = new Proxy({ openLink: (w: string) => calls.push(w), selection: { total: 0 }, styles: {}, leftTabs: [] } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : rec()) });
    const actions = buildMenuActions(ctx as never);
    expect(actions["file.getplugins"].enabled).toBe(true);
    actions["file.getplugins"].run();
    expect(calls).toEqual(["plugins"]);
  });
});

describe("a plugin's own sample", () => {
  it("is read through the engine from the plugin's folder, by its plain name", async () => {
    exec.mockResolvedValueOnce({ ok: true, data: btoa("GIF89a") });
    const blob = await sampleBlob({ id: "trace-a-gif", builtin: false }, "dancing-bird.gif");
    expect(exec).toHaveBeenLastCalledWith({ cmd: "plugin_sample", id: "trace-a-gif", name: "dancing-bird.gif" });
    expect(await blob!.text()).toBe("GIF89a");
  });
  it("is null when the engine refuses or sends rubbish", async () => {
    exec.mockResolvedValueOnce({ ok: false, error: "no" });
    expect(await sampleBlob({ id: "x", builtin: false }, "a.gif")).toBeNull();
    exec.mockResolvedValueOnce({ ok: true, data: "***not base64***" });
    expect(await sampleBlob({ id: "x", builtin: false }, "a.gif")).toBeNull();
  });
  it("never asks for a name that isn't plain", async () => {
    exec.mockClear();
    for (const bad of ["../a.gif", "a/b.gif", "..", ".gif", "A.gif", "a.gif?x", "http://x/a.gif", ""]) expect(await sampleBlob({ id: "x", builtin: false }, bad)).toBeNull();
    expect(exec).not.toHaveBeenCalled();
  });
});

describe("the upgrade note", () => {
  const say = "Trace a GIF, Shelf unit and Stud wall are now free downloads";
  it("says what moved", () => {
    expect(english["plugins.moved.title"]).toBe(say);
  });
  it("shows once to someone who used the app before, and not again once dismissed", () => {
    expect(showMovedNotice(() => null, true, false)).toBe(true);
    expect(showMovedNotice((k) => (k === NOTICE_KEY ? "seen" : null), true, false)).toBe(false);
  });
  it("is not shown to a new install, or under automation", () => {
    expect(showMovedNotice(() => null, false, false)).toBe(false);
    expect(showMovedNotice(() => null, true, true)).toBe(false);
  });
});

describe("the Trace a GIF lesson", () => {
  it("starts with getting the plugin, and shows the button for it", () => {
    const first = LESSONS.find((l) => l.id === "trace-gif")!.steps[0];
    expect(first.button).toBe("getPlugins");
    expect(first.do).toMatch(/^Get Trace a GIF/);
    expect(english["learn.step.trace-gif.0.how"]).toContain("Get more plugins…");
  });
});
