// #34: the page's half of a scene delta: the ops on the lists
import { describe, expect, it } from "vitest";
import { spliceList } from "../src/scenedelta";

const f = (...x: number[]) => new Float32Array(x);

describe("spliceList", () => {
  it("replaces like for like in place", () => {
    const base = f(1, 2, 3, 4, 5, 6);
    const out = spliceList(base, 2, [[1, 1, 1]], f(9, 9));
    expect(out).toBe(base);
    expect([...out]).toEqual([1, 2, 9, 9, 5, 6]);
  });
  it("takes entries out and puts new ones at the end", () => {
    const out = spliceList(f(1, 2, 3, 4, 5, 6), 2, [[0, 1, 0], [2, 0, 1]], f(7, 8));
    expect([...out]).toEqual([3, 4, 5, 6, 7, 8]);
  });
  it("does ops in order on what the ops before them left", () => {
    // [a b c d] -> remove b -> [a c d] -> remove d (now at 2) -> [a c] -> append e f
    const out = spliceList(f(1, 2, 3, 4), 1, [[1, 1, 0], [2, 1, 0], [2, 0, 2]], f(5, 6));
    expect([...out]).toEqual([1, 3, 5, 6]);
  });
  it("matches doing each op on a plain array", () => {
    const ops: [number, number, number][] = [[3, 2, 0], [0, 1, 1], [5, 0, 2], [1, 1, 0]];
    const add = f(100, 101, 102);
    const want = [...Array(8).keys()];
    let k = 0;
    for (const [at, rem, ins] of ops) {
      want.splice(at, rem, ...[...add].slice(k, k + ins));
      k += ins;
    }
    expect([...spliceList(f(...Array(8).keys()), 1, ops, add)]).toEqual(want);
  });
});
