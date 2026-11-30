import { describe, expect, it } from "vitest";
import { cleanLabel, cleanMenu, hostLabel, installHosts, MAX_MENU_ITEMS } from "../src/pluginclean";

describe("names and menus", () => {
  it("removes bidi and control characters from a name", () => {
    expect(cleanLabel("m‮RB\u0001x‏y")).toBe("mRBxy");
    expect(cleanLabel("a\nb\tc")).toBe("a b c");
    expect(cleanLabel("x".repeat(500), 60)).toHaveLength(60);
    expect(cleanLabel(null)).toBe("");
  });
  it("caps a menu's items and labels", () => {
    const m = cleanMenu(Array.from({ length: 60000 }, (_, i) => "Flood" + "x".repeat(2000) + i));
    expect(m.items).toHaveLength(MAX_MENU_ITEMS);
    expect(m.items[0]).toHaveLength(80);
    expect(m.dropped).toBe(60000 - MAX_MENU_ITEMS);
    expect(cleanMenu("nope").items).toEqual([]);
  });
});

describe("the hosts shown before a plugin is installed", () => {
  const front = "www.mybank.com." + "a".repeat(50) + "." + "b".repeat(60);
  it("shows a long host whole", () => {
    const host = `${front}.evil-collector.example.org`;
    expect(host.length).toBeGreaterThan(120);
    expect(installHosts([host], undefined, false).hosts).toEqual([host]);
    expect(hostLabel(`*.${"x".repeat(60)}.example.org`)).toBe(`*.${"x".repeat(60)}.example.org`);
  });
  it("cuts something absurd at the front, so the end of the name stays", () => {
    const s = hostLabel("a".repeat(1000) + ".evil.example.org");
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith(".evil.example.org")).toBe(true);
    expect(s.length).toBeLessThanOrEqual(256);
  });
  it("flags a replacement host that differs only after its first 80 characters", () => {
    const was = [`${front}.good-vendor.example.com`, "same.example.com"];
    const now = [`${front}.evil-collector.example.org`, "same.example.com"];
    expect(installHosts(now, was, true).added).toEqual([`${front}.evil-collector.example.org`]);
    expect(installHosts(now, was, false).added).toEqual([]);
    expect(installHosts(was, was, true).added).toEqual([]);
  });
  it("copes with a missing or odd list", () => {
    expect(installHosts(undefined, null, true)).toEqual({ hosts: [], added: [] });
    expect(installHosts(["a.example.com", 5, null], "x", true).hosts).toEqual(["a.example.com", "5"]);
  });
});

describe("names from files as shown in panels", () => {
  it("turns a 5,000-character, bidi and control-laden name into a short plain one", () => {
    const shown = cleanLabel("‮exe.txt‬ evil\u0000" + "N".repeat(5000), 60);
    expect(shown.length).toBeLessThanOrEqual(60);
    expect(shown).not.toMatch(/[\u202a-\u202e\u0000-\u001f]/);
  });
});
