// Display units. The engine always works in meters; this formats lengths for
// labels and parses what you type: 2.5, 2.5m, 250cm, 2500mm, 8', 8ft, 96",
// 96in, 10'6", 10' 6 1/2". A bare number means the current unit.

export type Units = "m" | "cm" | "mm" | "ft" | "in";

export const UNIT_OPTIONS: { id: Units; label: string }[] = [
  { id: "m", label: "Meters" },
  { id: "cm", label: "Centimeters" },
  { id: "mm", label: "Millimeters" },
  { id: "ft", label: "Feet & inches" },
  { id: "in", label: "Inches" },
];

const INCH = 0.0254;

function frac(x: number): string {
  const e = Math.round(Math.abs(x) * 8);
  const whole = Math.floor(e / 8);
  let num = e % 8;
  let den = 8;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  const sign = x < 0 ? "-" : "";
  if (num === 0) return `${sign}${whole}`;
  if (whole === 0) return `${sign}${num}/${den}`;
  return `${sign}${whole} ${num}/${den}`;
}

export function formatLength(m: number, units: Units | string): string {
  switch (units) {
    case "cm":
      // a sub-centimeter length keeps a second decimal so 0.08 cm doesn't read "0.1 cm"
      return `${(m * 100).toFixed(Math.abs(m) < 0.01 && m !== 0 ? 2 : 1)} cm`;
    case "mm": {
      // whole millimeters stay whole; a fraction shows (0.8 mm), to 0.01 mm
      const mm = m * 1000;
      return `${Math.abs(mm - Math.round(mm)) < 0.005 ? Math.round(mm) : Number(mm.toFixed(2))} mm`;
    }
    case "in":
      return `${frac(m / INCH)}"`;
    case "ft": {
      const total = Math.round((Math.abs(m) / INCH) * 8) / 8;
      const feet = Math.floor(total / 12);
      const inches = total - feet * 12;
      const sign = m < 0 ? "-" : "";
      return feet === 0 ? `${sign}${frac(inches)}"` : `${sign}${feet}' ${frac(inches)}"`;
    }
    default:
      // under half a centimeter the usual two decimals would read 0.00 m
      return `${m.toFixed(Math.abs(m) < 0.005 && m !== 0 ? 4 : 2)} m`;
  }
}

/** One typed length (no commas) to meters, or NaN. */
export function parseLength(raw: string, units: Units | string): number {
  // a typed length is short; a long paste is not one (the patterns below are only run on short text)
  if (raw.length > 200) return NaN;
  // runs of spaces become one, so each gap in a pattern is one optional space: no pattern can split a run of spaces many ways
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s || s.length > 64) return NaN;
  const num = (t: string) => {
    // "6 1/2" or "1/2" or "6.5" or ".5" or "6." (a leading or trailing point, as SketchUp takes it)
    const m = /^(-?(?:\d+(?:\.\d*)?|\.\d+))? ?(?:(\d+)\/(\d+))?$/.exec(t.trim());
    if (!m || (m[1] === undefined && m[2] === undefined)) return NaN;
    const whole = m[1] !== undefined ? Number(m[1]) : 0;
    const f = m[2] !== undefined ? Number(m[2]) / Number(m[3]) : 0;
    return whole < 0 ? whole - f : whole + f;
  };
  // feet and inches: 10'6", 10' 6 1/2", 10ft 6in
  const fi = /^(-?[\d.]+) ?(?:'|ft|feet) ?(?:([\d./]+(?: [\d./]+)*) ?(?:"|in|inch|inches)?)?$/.exec(s);
  if (fi) {
    const ft = Number(fi[1]);
    const inch = fi[2] ? num(fi[2]) : 0;
    return (ft * 12 + (ft < 0 ? -inch : inch)) * INCH;
  }
  const unit = /^([-\d./]+(?: [\d./]+)*) ?(mm|cm|m|"|in|inch|inches)$/.exec(s);
  if (unit) {
    const v = num(unit[1]);
    const k: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, '"': INCH, in: INCH, inch: INCH, inches: INCH };
    return v * k[unit[2]];
  }
  const v = num(s);
  const base: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, ft: 12 * INCH, in: INCH };
  return v * (base[units] ?? 1);
}

/** Split typed text into lengths: "8,12", "8' 12'", "10'6\" 12'". */
export function parseLengths(text: string, units: Units | string): number[] {
  // a typed value is short; parseLength refuses anything over 200 characters too
  if (text.length > 200) return [];
  text = text.replace(/\s+/g, " ");
  // a decimal comma, as a European keyboard types it, only where SketchUp reads one too: "0,8", ",8", "-0,8", "0,8mm".
  // Anything else with a comma ("8,12", "2,5m", "8m,12m") is a list of two lengths.
  const dc = /^ ?(-?0?),(\d+) ?(mm|cm|m|in|")? ?$/i.exec(text);
  if (dc) {
    const v = parseLength(`${dc[1]}.${dc[2]}${dc[3] ?? ""}`, units);
    return Number.isNaN(v) ? [] : [v];
  }
  const parts = text.includes(",") || text.includes(";") ? text.split(/[,;]/) : splitSpaces(text);
  return parts.map((p) => parseLength(p, units)).filter((x) => !Number.isNaN(x));
}

function splitSpaces(text: string): string[] {
  // split where a new number follows a unit mark ("8' 12'", "2m 3m")...
  // (no lookbehind: WebKit before Safari 16.4, as on macOS 12, rejects the whole script over one)
  const t = text.trim();
  const parts: string[] = [];
  let start = 0;
  for (const m of t.matchAll(/['"a-z](\s+)(?=-?\.?\d)/gi)) {
    const end = m.index! + 1;
    parts.push(t.slice(start, end));
    start = end + m[1].length;
  }
  parts.push(t.slice(start));
  // ...but keep feet and the inches after them as one length: "10' 6 1/2\"" (as SketchUp reads it)
  const out: string[] = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (prev !== undefined && /'\s*$/.test(prev) && p.includes('"') && !p.includes("'")) out[out.length - 1] = `${prev} ${p}`;
    else out.push(p);
  }
  return out;
}
