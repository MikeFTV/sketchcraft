// Tools > Loft…: what to ask the engine for. The engine's `loft` command (core/src/loft.rs) does the work; this
// turns what is picked into profiles and rails, in the order they were picked, and says what it did.
import type { Sel } from "./selection";

type Tr = (id: string) => string;
type Reply = Record<string, unknown>;

/** Entity Info asks the app to open the Loft panel on a loft with this event (`detail: {group}`). */
export const EDIT_LOFT_EVENT = "sketchcraft:edit-loft";

/** The most the engine takes (core/src/loft.rs). */
export const LOFT_MAX_PROFILES = 32;
export const LOFT_MAX_RAILS = 8;
export const LOFT_MAX_SEGMENTS = 64;

/** One profile or rail in the panel: what was picked, or (editing a loft) one it already has, kept as it was. */
export interface LoftPick {
  kind: "face" | "group" | "edges" | "keep";
  /** the face or group id, or the edge ids */
  ids: number[];
  /** `keep`: which of the loft's own (from 0) */
  index?: number;
  /** `keep`: how many points it has, and the id it was picked as (when it was) */
  points?: number;
  source?: number;
  /** where a closed profile starts: an index into its points */
  start?: number;
}

/** The profiles in the selection, in the order they were picked: each face and each group is one, and all the picked
 *  edges together are one (a curve or a loop). */
export function pickProfiles(sel: Sel): LoftPick[] {
  const out: LoftPick[] = [];
  for (const id of sel.faces) out.push({ kind: "face", ids: [id] });
  for (const id of sel.groups) out.push({ kind: "group", ids: [id] });
  if (sel.edges.length) out.push({ kind: "edges", ids: [...sel.edges] });
  return out;
}

/** A rail from the selection: the picked edges (one curve), else the first group or face picked. */
export function pickRail(sel: Sel): LoftPick | null {
  if (sel.edges.length) return { kind: "edges", ids: [...sel.edges] };
  if (sel.groups.length) return { kind: "group", ids: [sel.groups[0]] };
  if (sel.faces.length) return { kind: "face", ids: [sel.faces[0]] };
  return null;
}

/** The pick as the engine takes it. */
export function pickValue(p: LoftPick): unknown {
  if (p.kind === "keep") return { keep: p.index ?? 0 };
  return p.kind === "edges" ? p.ids : p.ids[0];
}

/** Two picks are the same thing (so adding the selection twice doesn't double a profile). */
export function samePick(a: LoftPick, b: LoftPick): boolean {
  return a.kind === b.kind && a.ids.length === b.ids.length && a.ids.every((x, i) => x === b.ids[i]) && a.index === b.index;
}

export interface LoftOptions {
  segments: number;
  smooth: boolean;
  caps: boolean;
}

/** The `loft` command: a new loft, or (`group`) the settings and picks of one that exists, rebuilt in place. */
export function loftCommand(profiles: LoftPick[], rails: LoftPick[], o: LoftOptions, group?: number): Record<string, unknown> {
  const cmd: Record<string, unknown> = {
    cmd: "loft",
    profiles: profiles.map(pickValue),
    rails: rails.map(pickValue),
    segments: o.segments,
    smooth: o.smooth,
    caps: o.caps,
  };
  // only when one was set: a start the person didn't ask for is the engine's to choose
  if (profiles.some((p) => p.start != null)) cmd.starts = profiles.map((p) => p.start ?? null);
  if (group != null) cmd.group = group;
  return cmd;
}

/** A segment count typed in: a whole number from 1 to the most, else null. */
export function parseSegments(text: string): number | null {
  const n = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= LOFT_MAX_SEGMENTS ? n : null;
}

/** A start point typed in: a whole number from 0, else null. */
export function parseStart(text: string): number | null {
  const n = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(n) && n >= 0 && n < 100000 ? n : null;
}

/** Move the pick at `i` by `by` places (the order is the loft's order). */
export function moved<T>(list: T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** The profiles and rails a loft already has, from `part_info`, as picks to keep. */
export function picksOfLoft(settings: Record<string, unknown>): { profiles: LoftPick[]; rails: LoftPick[]; options: LoftOptions } {
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const src = (v: unknown, i: number) => (typeof list(v)[i] === "number" ? (list(v)[i] as number) : undefined);
  const profiles = list(settings.profiles).map((p, i): LoftPick => {
    const o = p as { points?: unknown[]; start?: number };
    return { kind: "keep", ids: [], index: i, points: list(o.points).length, source: src(settings.sources, i), start: o.start };
  });
  const rails = list(settings.rails).map((r, i): LoftPick => ({ kind: "keep", ids: [], index: i, points: list(r).length, source: src(settings.rail_sources, i) }));
  const seg = Number(settings.segments);
  return { profiles, rails, options: { segments: Number.isInteger(seg) && seg >= 1 ? seg : 8, smooth: settings.smooth !== false, caps: settings.caps !== false } };
}

/** What a pick is called in the panel. */
export function pickLabel(p: LoftPick, t: Tr): string {
  const fill = (id: string, n: number) => t(id).replace("{n}", () => String(n));
  if (p.kind === "face") return fill("loft.pick.face", p.ids[0]);
  if (p.kind === "group") return fill("loft.pick.group", p.ids[0]);
  if (p.kind === "edges") return fill("loft.pick.edges", p.ids.length);
  if (p.source != null) return fill("loft.pick.source", p.source);
  return fill("loft.pick.points", p.points ?? 0);
}

/** What to tell the person after a loft is made or rebuilt. */
export function loftSummary(r: Reply, t: Tr): string {
  const faces = typeof r.faces === "number" ? r.faces : 0;
  return t(r.solid === true ? "loft.madeSolid" : "loft.made").replace("{n}", () => String(faces));
}
