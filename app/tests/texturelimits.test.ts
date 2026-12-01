import { expect, it } from "vitest";
import { capCache, fitSize, maxSide, TEXTURE_MAX_SIDE } from "../src/viewport/texturelimits";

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

it("the cache drops the oldest and disposes them, but keeps what it is told to", () => {
  const m = new Map<string, number>();
  for (let i = 0; i < 10; i++) m.set(`k${i}`, i);
  const dropped: number[] = [];
  expect(capCache(m, 4, (v) => dropped.push(v), (v) => v === 1)).toBe(6);
  expect(m.size).toBe(4);
  expect([...m.keys()]).toEqual(["k1", "k7", "k8", "k9"]);
  expect(dropped).toEqual([0, 2, 3, 4, 5, 6]);
  expect(capCache(m, 10)).toBe(0);
});
