// Places as people paste them from a map app.

/**
 * A latitude and longitude as people paste them: "47.6097, -122.3422", "47.6097 -122.3422", or with degrees and
 * compass letters, "37.7749° N, 122.4194° W". Null if it isn't one.
 */
export function parseLatLon(raw: string): [number, number] | null {
  // a place is short; a long paste is not one (and the pattern below is only ever run on short text)
  if (raw.length > 200) return null;
  // runs of spaces become one, so each gap in the pattern is one optional space, never several that can trade characters
  const s = raw.trim().replace(/\s+/g, " ");
  if (s.length > 64) return null;
  const m = s.match(/^(-?\d+(?:\.\d+)?) ?°?(?: ?([NSns]))?(?: ?[,;] ?| )(-?\d+(?:\.\d+)?) ?°?(?: ?([EWew]))?$/);
  if (!m) return null;
  let lat = Number(m[1]), lon = Number(m[3]);
  if (m[2] && /s/i.test(m[2])) lat = -Math.abs(lat);
  if (m[4] && /w/i.test(m[4])) lon = -Math.abs(lon);
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}
