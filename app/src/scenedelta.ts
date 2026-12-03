// The page's half of a scene delta (#34): the ops on the lists. No window or DOM here, so tests can use it.

export type Typed = Float32Array | Uint32Array | Int32Array | Uint16Array;
export type Ops = [number, number, number][];

/**
 * Do `ops` ([at, remove, insert], in lists of `stride` numbers an entry) on `base`, the inserted entries coming one op
 * after the other from `add`. Ops that only put like for like (the same number out as in) are done in place; the rest
 * make one new list: the ops are worked out on a list of pieces, then the pieces are copied once.
 */
export function spliceList<T extends Typed>(base: T, stride: number, ops: Ops, add: T | undefined): T {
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

