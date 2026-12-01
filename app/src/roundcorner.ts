// Tools > Round corner… and the Shape strip's button: fillet or chamfer convex and concave edges, and the corners
// where three meet. The engine's `round_corner` command does the work (core/src/roundcorner.rs); this is what the
// form asks for, the command it sends and the words that come back.
import type { Sel } from "./selection";
import { parseLength } from "./units";

export type RoundMode = "round" | "chamfer" | "corner_only";
export const ROUND_MODES: RoundMode[] = ["round", "chamfer", "corner_only"];

/** What the form holds: the radius as typed (in the model's units), the segment count, the mode. */
export interface RoundForm {
  radius: string;
  segments: string;
  mode: RoundMode;
}

/** The form's start: 5 cm (2 in), 8 segments, a round. */
export const roundFormStart = (units: string): RoundForm => ({ radius: units === "ft" || units === "in" ? `2"` : "0.05", segments: "8", mode: "round" });

/** Edges or faces must be picked (inside the group being edited). */
export const canRound = (sel: Sel): boolean => sel.edges.length + sel.faces.length > 0;

/** The command, or the field that cannot be sent. */
export function roundCommand(sel: Sel, form: RoundForm, units: string): { cmd: Record<string, unknown> } | { error: "radius" | "segments" | "pick" } {
  if (!canRound(sel)) return { error: "pick" };
  const radius = parseLength(form.radius.trim(), units);
  if (!Number.isFinite(radius) || radius <= 0) return { error: "radius" };
  const segments = Number(form.segments.trim());
  if (!Number.isInteger(segments) || segments < 1 || segments > 32) return { error: "segments" };
  const cmd: Record<string, unknown> = { cmd: "round_corner", radius, segments, mode: form.mode };
  if (sel.edges.length) cmd.edges = sel.edges;
  if (sel.faces.length) cmd.faces = sel.faces;
  return { cmd };
}

type Tr = (id: string) => string;

/** The toast after a round: how many edges and corners, and the engine's note when the radius was cut back. */
export function roundSummary(r: Record<string, unknown>, t: Tr): { text: string; bad: boolean } {
  const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : 0);
  let text = t("round.done")
    .replace("{outside}", () => String(n("convex_edges")))
    .replace("{inside}", () => String(n("concave_edges")))
    .replace("{corners}", () => String(n("corners")));
  const note = typeof r.message === "string" ? r.message : "";
  if (note) text += " " + note;
  return { text, bad: false };
}
