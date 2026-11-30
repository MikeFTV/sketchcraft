import { describe, expect, it } from "vitest";
import { parseLatLon } from "../src/latlon";

describe("parseLatLon (a place pasted into the map picker)", () => {
  it("reads decimal pairs", () => {
    expect(parseLatLon("47.6097, -122.3422")).toEqual([47.6097, -122.3422]);
    expect(parseLatLon(" 47.6097 -122.3422 ")).toEqual([47.6097, -122.3422]);
    expect(parseLatLon("47.6;-122.3")).toEqual([47.6, -122.3]);
  });
  it("reads degrees with compass letters", () => {
    expect(parseLatLon("37.7749° N, 122.4194° W")).toEqual([37.7749, -122.4194]);
    expect(parseLatLon("33.8688° S, 151.2093° E")).toEqual([-33.8688, 151.2093]);
  });
  it("refuses what isn't a place", () => {
    expect(parseLatLon("Seattle")).toBeNull();
    expect(parseLatLon("95, 10")).toBeNull();
    expect(parseLatLon("10, 200")).toBeNull();
  });
  it("reads pairs with extra spaces", () => {
    expect(parseLatLon("47.6   ,   -122.3")).toEqual([47.6, -122.3]);
    expect(parseLatLon("\t47.6\t-122.3\n")).toEqual([47.6, -122.3]);
  });
  it("gives up on a long paste of spaces at once", () => {
    for (const n of [300, 5000, 10_000]) {
      const t0 = performance.now();
      expect(parseLatLon("1" + " ".repeat(n) + "x")).toBeNull();
      expect(parseLatLon("1" + " ".repeat(n) + "2" + " ".repeat(n) + "x")).toBeNull();
      expect(performance.now() - t0).toBeLessThan(50);
    }
  });
});
