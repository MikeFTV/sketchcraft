// The "Trace a GIF" lesson: each step ticks when the model shows it done.
import { expect, it } from "vitest";
import type { Scene } from "../src/engine";
import { LESSONS } from "../src/learn";

const lesson = LESSONS.find((l) => l.id === "trace-gif")!;
/** A model with `boards` frames of a traced GIF, and tracing in the frames listed. */
function model(boards: number, tracedFrames: number[]): Scene {
  const groups = [
    ...Array.from({ length: boards }, (_, i) => ({ id: 100 + i, name: `Frame ${i + 1} board (100 ms)` })),
    ...Array.from({ length: boards }, (_, i) => ({ id: 200 + i, name: `Frame ${i + 1}` })),
  ];
  const edgeList = tracedFrames.map((n, i) => ({ id: i, group: 200 + n - 1, a: [0, 0, 0], b: [1, 0, 0] }));
  return { groups, edgeList, faces: [] } as unknown as Scene;
}
const ticks = (s: Scene) => lesson.steps.map((st) => st.done({ scene: s } as never, {} as never));

it("starts with nothing done", () => {
  expect(ticks(model(0, []))).toEqual([false, false, false, false]);
});
it("ticks the boards, then frame 1, then frame 2, then every frame", () => {
  expect(ticks(model(5, []))).toEqual([true, false, false, false]);
  expect(ticks(model(5, [1]))).toEqual([true, true, false, false]);
  expect(ticks(model(5, [1, 2]))).toEqual([true, true, true, false]);
  expect(ticks(model(5, [1, 2, 3, 4, 5]))).toEqual([true, true, true, true]);
});
it("points at its demo", () => {
  expect(lesson.demo).toBe("gif-tracer");
});
