import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import english from "../src/locale-en";
import type { Scene } from "../src/engine";

vi.mock("../src/textures", () => ({ prepareImage: async () => ({ data: "data:image/jpeg;base64,AA==", color: [0.5, 0.4, 0.3], aspect: 1, width: 1024, height: 1024 }) }));
import { ensureBuiltin, type BuiltinIndex } from "../src/builtinmaterials";

const dir = path.resolve(__dirname, "../public/textures");
const at = (f: string) => path.join(dir, f);
const index = JSON.parse(fs.readFileSync(at("index.json"), "utf8")) as BuiltinIndex;

describe("built-in materials index", () => {
  it("lists real pictures with a size, a category, a source and the CC0 license", () => {
    expect(index.textures.length).toBeGreaterThanOrEqual(40);
    const ids = new Set<string>();
    let bytes = 0;
    for (const x of index.textures) {
      expect(ids.has(x.id)).toBe(false);
      ids.add(x.id);
      expect(index.categories).toContain(x.category);
      expect(x.size).toBeGreaterThan(0.1);
      expect(x.size).toBeLessThanOrEqual(8);
      expect(x.license).toBe("CC0 1.0 (ambientCG)");
      expect(x.source).toBe(`https://ambientcg.com/view?id=${x.id}`);
      expect(fs.existsSync(at(x.file))).toBe(true);
      expect(fs.existsSync(at(x.thumb))).toBe(true);
      bytes += fs.statSync(at(x.file)).size + fs.statSync(at(x.thumb)).size;
    }
    expect(bytes).toBeLessThan(15 << 20);
    expect(fs.readFileSync(at("CREDITS.md"), "utf8")).toContain("ambientCG");
  });
  it("has a name in the language files for every category and colour material", () => {
    for (const c of index.categories) expect((english as Record<string, string>)[`builtin.cat.${c}`], c).toBeTruthy();
    for (const c of index.colors) {
      expect((english as Record<string, string>)[`builtin.m.${c.id}`], c.id).toBeTruthy();
      expect(index.categories).toContain(c.category);
    }
  });
});

describe("picking a built-in material", () => {
  const scene = (materials: unknown[] = []) => ({ materials }) as unknown as Scene;
  const fetchOk = () => vi.stubGlobal("fetch", async () => ({ ok: true, blob: async () => new Blob(["x"]) }));
  it("adds the picture at its real-world size with its finish", async () => {
    fetchOk();
    const run = vi.fn(async () => ({ ok: true }));
    const x = index.textures.find((t) => t.metalness === 1)!;
    expect(await ensureBuiltin(x, scene(), run, x.name)).toBe(x.name);
    expect(run).toHaveBeenNthCalledWith(1, expect.objectContaining({ cmd: "texture", name: x.name, width: x.size, height: x.size }));
    expect(run).toHaveBeenNthCalledWith(2, { cmd: "material", name: x.name, roughness: x.roughness, metalness: 1 });
  });
  it("reuses a material the model already has", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    const x = index.textures[0];
    expect(await ensureBuiltin(x, scene([{ name: x.name, texture: { data: "d" } }]), run, x.name)).toBe(x.name);
    expect(run).not.toHaveBeenCalled();
  });
  it("makes glass and water as colour materials, with no picture", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    const g = index.colors[0];
    expect(await ensureBuiltin(g, scene(), run, "Clear glass")).toBe("Clear glass");
    expect(run).toHaveBeenCalledWith({ cmd: "material", name: "Clear glass", color: g.color, roughness: g.roughness, glass: true });
  });
  it("gives up quietly when the picture can't be fetched", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false }));
    const run = vi.fn(async () => ({ ok: true }));
    expect(await ensureBuiltin(index.textures[0], scene(), run, "x")).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});
