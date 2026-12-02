import { expect, it } from "vitest";
import { fitSize, keptSide, maxSide, textureBytes, TEXTURE_CACHE_BYTES, TEXTURE_MAX_SIDE, trimCache } from "../src/viewport/texturelimits";

it("a picture over the limit is scaled down, keeping its shape; one under it is left alone", () => {
  expect(fitSize(8000, 8000, 4096)).toEqual({ w: 4096, h: 4096, scaled: true });
  expect(fitSize(8000, 2000, 4096)).toEqual({ w: 4096, h: 1024, scaled: true });
  expect(fitSize(100, 40000, 4096)).toEqual({ w: 10, h: 4096, scaled: true });
  expect(fitSize(4096, 4096, 4096).scaled).toBe(false);
  expect(fitSize(512, 256, 4096)).toEqual({ w: 512, h: 256, scaled: false });
});

it("the limit is 4096 or the card's own, whichever is less", () => {
  expect(maxSide()).toBe(TEXTURE_MAX_SIDE);
  expect(maxSide(16384)).toBe(4096);
  expect(maxSide(2048)).toBe(2048);
  expect(maxSide(0)).toBe(4096);
});

const MB = 1024 * 1024;

it("a picture's memory is estimated from its size", () => {
  expect(textureBytes(4096, 4096)).toBe(64 * MB);
  expect(textureBytes(0, 10)).toBe(0);
});

it("the cache is held to a byte budget, dropping the oldest unused pictures and disposing them", () => {
  // 64 pictures of 4096 x 4096 (what the old count cap allowed: 4 GB) now come to the budget, not past it
  const m = new Map<string, number>();
  for (let i = 0; i < 64; i++) m.set(`k${i}`, textureBytes(4096, 4096));
  const dropped: number[] = [];
  const n = trimCache(m, TEXTURE_CACHE_BYTES, (v) => v, () => false, (v) => dropped.push(v));
  expect(n).toBe(64 - TEXTURE_CACHE_BYTES / (64 * MB));
  expect([...m.values()].reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(TEXTURE_CACHE_BYTES);
  expect([...m.keys()][0]).toBe(`k${n}`); // the oldest went first
  expect(dropped).toHaveLength(n);
  expect(TEXTURE_CACHE_BYTES).toBeLessThanOrEqual(1024 * MB);
});

it("a picture in use is never dropped, however far over the budget the scene is; the unused ones go instead", () => {
  // 100 small pictures all in use (more than the old count of 64): nothing is dropped, so nothing is reloaded each rebuild
  const m = new Map<string, number>();
  for (let i = 0; i < 100; i++) m.set(`s${i}`, 1 * MB);
  expect(trimCache(m, 10 * MB, (v) => v, () => true)).toBe(0);
  expect(m.size).toBe(100);
  // mixed: old ones in use stay, newer unused ones go
  const q = new Map<string, number>([["a", 40 * MB], ["b", 40 * MB], ["c", 40 * MB]]);
  expect(trimCache(q, 50 * MB, (v) => v, (k) => k === "a")).toBe(2);
  expect([...q.keys()]).toEqual(["a"]);
  // under the budget: nothing goes
  expect(trimCache(new Map([["x", 1]]), 10, (v) => v, () => false)).toBe(0);
});

it("past the budget, more pictures are kept at 512 px, and past twice it as their plain colour", () => {
  expect(keptSide(0, 4096)).toBe(4096);
  expect(keptSide(TEXTURE_CACHE_BYTES - 1, 4096)).toBe(4096);
  expect(keptSide(TEXTURE_CACHE_BYTES, 4096)).toBe(512);
  expect(keptSide(TEXTURE_CACHE_BYTES, 256)).toBe(256);
  expect(keptSide(2 * TEXTURE_CACHE_BYTES, 4096)).toBe(1);
  // thousands of 8000 x 8000 pictures stay near twice the budget, not 256 MB each
  let used = 0;
  for (let i = 0; i < 3000; i++) {
    const f = fitSize(8000, 8000, keptSide(used, 4096));
    used += textureBytes(f.w, f.h);
  }
  expect(used).toBeLessThan(2 * TEXTURE_CACHE_BYTES + 64 * MB + 3000 * 4);
});
