// How big a picture may get on its way to the GPU, and how many are kept. Pure, so it can be tested without a canvas.

/** Never larger than this on a side, whatever the graphics card says it can do. */
export const TEXTURE_MAX_SIDE = 4096;
/** Pictures kept in the cache at once (the oldest unused ones go first). */
export const TEXTURE_CACHE_MAX = 64;

/** The largest side to use: the card's own limit when it is smaller. */
export function maxSide(gpuMax?: number): number {
  return gpuMax && gpuMax >= 64 ? Math.min(TEXTURE_MAX_SIDE, Math.floor(gpuMax)) : TEXTURE_MAX_SIDE;
}

/** The size a w x h picture is drawn at: unchanged when it fits, else scaled down to fit `max` keeping its shape. */
export function fitSize(w: number, h: number, max: number): { w: number; h: number; scaled: boolean } {
  if (!(w > 0 && h > 0)) return { w: 1, h: 1, scaled: w !== 1 || h !== 1 };
  if (w <= max && h <= max) return { w, h, scaled: false };
  const k = max / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), scaled: true };
}

/** Keep a Map (in insertion order, re-inserted when used) to at most `limit` entries, dropping the oldest. Dropped values are
 *  handed to `drop` (to dispose a texture). Returns how many went. */
export function capCache<K, V>(cache: Map<K, V>, limit: number, drop?: (v: V) => void, keep?: (v: V) => boolean): number {
  let n = 0;
  for (const [k, v] of cache) {
    if (cache.size <= limit) break;
    if (keep?.(v)) continue;
    cache.delete(k);
    drop?.(v);
    n++;
  }
  return n;
}
