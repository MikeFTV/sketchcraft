import { describe, expect, it } from "vitest";
import { defaultGap, planeChoice } from "../src/dimensioninfo";

describe("dimension info (#445)", () => {
  it("names the plane a stored normal is", () => {
    expect(planeChoice(undefined)).toBe("auto");
    expect(planeChoice([0, 0, 1])).toBe("z");
    expect(planeChoice([0, -1, 0])).toBe("y");
    expect(planeChoice([1, 0, 0])).toBe("x");
    expect(planeChoice([0.6, 0.8, 0])).toBe("face");
  });
  it("shows the gap the drawing uses when none is stored", () => {
    expect(defaultGap(0.2)).toBeCloseTo(0.04);
    expect(defaultGap(5)).toBe(0.1);
  });
});
