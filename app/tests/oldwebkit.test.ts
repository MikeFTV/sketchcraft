import { describe, expect, it } from "vitest";
import { parseLengths } from "../src/units";

// macOS 12's web view can be WebKit from Safari 15. One regex it can't parse (lookbehind, the `v` flag) fails the
// whole script and the app opens to a white window. The build lowers syntax (vite.config.ts), but not regexes.
const sources = import.meta.glob("../src/**/*.{ts,tsx,js,mjs}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("the app runs on older WebKit (macOS 12)", () => {
  it("has no regex lookbehind or v-flag regex in the app's code", () => {
    const bad: string[] = [];
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    for (const [f, text] of Object.entries(sources)) {
      text.split("\n").forEach((line, i) => {
        if (/\(\?<[=!]/.test(line) || /\/[dgimsuy]*v[dgimsuy]*\.(test|exec)\(|new RegExp\([^)]*,\s*["'][a-z]*v/.test(line)) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });

  it("still splits typed lengths where a new number follows a unit mark", () => {
    expect(parseLengths("8' 12'", "feet")).toHaveLength(2);
    expect(parseLengths("2m 3m", "m")).toHaveLength(2);
    expect(parseLengths("2m   3m  4m", "m")).toHaveLength(3);
    expect(parseLengths("10' 6 1/2\"", "feet")).toHaveLength(1);
    expect(parseLengths("10'6\" 12'", "feet")).toHaveLength(2);
    expect(parseLengths("5", "m")).toEqual([5]);
  });
});
