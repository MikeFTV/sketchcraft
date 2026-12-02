// How big a picture may get on its way to the GPU, and how much memory the kept ones may use. Pure, so it can be tested without a canvas.

/** Never larger than this on a side, whatever the graphics card says it can do. */
export const TEXTURE_MAX_SIDE = 4096;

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

/** What the cache of pictures may hold in all, estimated as width x height x 4 bytes each (a 4096 x 4096 picture is 64 MB). */
export const TEXTURE_CACHE_BYTES = 512 * 1024 * 1024;

/** The largest side for one more picture when the pictures already kept use `used` bytes. A scene's own pictures are never
 *  dropped, so past the budget they are kept smaller instead: up to the budget at full size, up to twice it at 512 px, and
 *  beyond that as one pixel (the picture's plain colour), so a model with thousands of big pictures cannot exhaust the page. */
export function keptSide(used: number, max: number, budget = TEXTURE_CACHE_BYTES): number {
  if (used < budget) return max;
  if (used < 2 * budget) return Math.min(max, 512);
  return 1;
}

/** The estimated memory of a w x h picture. */
export const textureBytes = (w: number, h: number): number => (w > 0 && h > 0 ? Math.round(w) * Math.round(h) * 4 : 0);

/** Keep a Map (in insertion order, re-inserted when used) within `limit` bytes by dropping the oldest entries that are not in
 *  use; one that is in use is never dropped, so a scene that needs more than the limit keeps all it needs. Dropped values are
 *  handed to `drop` (to dispose a texture). Returns how many went. */
export function trimCache<K, V>(cache: Map<K, V>, limit: number, bytesOf: (v: V) => number, inUse: (k: K, v: V) => boolean, drop?: (v: V) => void): number {
  let total = 0;
  for (const v of cache.values()) total += bytesOf(v);
  let n = 0;
  for (const [k, v] of cache) {
    if (total <= limit) break;
    if (inUse(k, v)) continue;
    cache.delete(k);
    total -= bytesOf(v);
    drop?.(v);
    n++;
  }
  return n;
}
