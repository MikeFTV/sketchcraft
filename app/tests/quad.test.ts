import { describe, expect, it } from "vitest";
import { paneAt, paneBox, PANES } from "../src/viewport/quad";

describe("four views", () => {
  it("are Top and Perspective over Front and Right", () => {
    expect(PANES).toEqual(["top", "persp", "front", "right"]);
  });

  it("split the view into halves that cover it exactly, on whole pixels", () => {
    const [w, h] = [1001, 667];
    const boxes = [0, 1, 2, 3].map((i) => paneBox(i, w, h));
    expect(boxes[0]).toEqual({ x: 0, y: 0, w: 500, h: 333 });
    expect(boxes[1]).toEqual({ x: 500, y: 0, w: 501, h: 333 });
    expect(boxes[2]).toEqual({ x: 0, y: 333, w: 500, h: 334 });
    expect(boxes[3]).toEqual({ x: 500, y: 333, w: 501, h: 334 });
    expect(boxes.reduce((a, b) => a + b.w * b.h, 0)).toBe(w * h);
  });

  it("find the pane under a point, the dividing line going to the right and lower pane", () => {
    expect(paneAt(10, 10, 800, 600)).toBe(0);
    expect(paneAt(400, 10, 800, 600)).toBe(1);
    expect(paneAt(399, 300, 800, 600)).toBe(2);
    expect(paneAt(799, 599, 800, 600)).toBe(3);
    for (let i = 0; i < 4; i++) {
      const b = paneBox(i, 800, 600);
      expect(paneAt(b.x + b.w / 2, b.y + b.h / 2, 800, 600)).toBe(i);
    }
  });
});
