// The page's half of a scene delta (#34): the ops on the lists. No window or DOM here, so tests can use it.

export type Typed = Float32Array | Uint32Array | Int32Array | Uint16Array;
export type Ops = [number, number, number][];

/** The most ops one list takes, and the most entries a list may end up with (the engine sends at most a few hundred ops,
 * and draws no more than 2 million triangles): a delta past these is not one the engine made. */
export const MAX_OPS = 4096;
export const MAX_ENTRIES = 4_000_000;

/** Throw unless `ops` are whole, non-negative numbers that stay inside the list as the ops before them left it, and the
 * entries they insert are in `add`. */
export function checkOps(len: number, stride: number, ops: Ops, add: Typed | undefined): void {
  if (!Array.isArray(ops) || ops.length > MAX_OPS) throw new Error("the engine's scene change has too many parts");
  let have = len;
  let used = 0;
  for (const op of ops) {
    if (!Array.isArray(op) || op.length !== 3) throw new Error("the engine's scene change is not in a form this page knows");
    const [at, rem, ins] = op;
    if (![at, rem, ins].every((x) => Number.isInteger(x) && x >= 0 && x <= MAX_ENTRIES)) throw new Error("the engine's scene change holds a number that cannot be right");
    if (at + rem > have) throw new Error("the engine's scene change reaches past the end of the list");
    have = have - rem + ins;
    used += ins;
    if (have > MAX_ENTRIES) throw new Error("the engine's scene change makes a list too long");
  }
  if (used * stride > (add?.length ?? 0)) throw new Error("the engine's scene change is missing the data it inserts");
}

/**
 * Do `ops` ([at, remove, insert], in lists of `stride` numbers an entry) on `base`, the inserted entries coming one op
 * after the other from `add`. Ops that only put like for like (the same number out as in) are done in place; the rest
 * make one new list: the ops are worked out on a list of pieces, then the pieces are copied once.
 */
export function spliceList<T extends Typed>(base: T, stride: number, ops: Ops, add: T | undefined): T {
  checkOps(base.length / stride, stride, ops, add);
  if (!ops.length) return base;
  if (ops.every(([, r, i]) => r === i)) {
    let k = 0;
    for (const [at, , n] of ops) {
      if (n) base.set(add!.subarray(k * stride, (k + n) * stride), at * stride);
      k += n;
    }
    return base;
  }
  type Piece = { add: boolean; from: number; len: number };
  let pieces: Piece[] = [{ add: false, from: 0, len: base.length / stride }];
  let k = 0;
  for (const [at, rem, ins] of ops) {
    const before: Piece[] = [];
    const after: Piece[] = [];
    let pos = 0;
    for (const p of pieces) {
      const s0 = pos;
      const s1 = pos + p.len;
      pos = s1;
      if (s0 < at) before.push({ add: p.add, from: p.from, len: Math.min(p.len, at - s0) });
      if (s1 > at + rem) {
        const cut = Math.max(0, at + rem - s0);
        after.push({ add: p.add, from: p.from + cut, len: p.len - cut });
      }
    }
    pieces = [...before, ...(ins ? [{ add: true, from: k, len: ins }] : []), ...after];
    k += ins;
  }
  const total = pieces.reduce((a, p) => a + p.len, 0);
  const out = new (base.constructor as { new (n: number): T })(total * stride);
  let w = 0;
  for (const p of pieces) {
    if (p.len) out.set((p.add ? add! : base).subarray(p.from * stride, (p.from + p.len) * stride), w * stride);
    w += p.len;
  }
  return out;
}

