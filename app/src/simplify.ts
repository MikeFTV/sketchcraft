// Tools > Simplify… and the right-click Simplify…: cut a heavy imported mesh (furniture, a scan, entourage) to a share
// of its triangles. The engine's `decimate` command does the work (core/src/decimate.rs, #32); this is what the form
// asks for, the commands it sends and the words that come back.
import type { Sel } from "./selection";

/** A model this big is worth offering Simplify for (a laptop draws it, but every orbit and save pays). */
export const HEAVY_TRIANGLES = 100_000;

/** An import this big (faces) gets the offer to simplify it straight away. */
export const HEAVY_FACES = 50_000;

/** A mesh import (OBJ and the like come in as one component) with this many faces or more. */
export const isHeavyImport = (r: Record<string, unknown>): boolean => typeof r.instance === "number" && typeof r.faces === "number" && r.faces >= HEAVY_FACES;

/** The percentages the quick buttons set. */
export const SIMPLIFY_PRESETS = [50, 25, 10, 5] as const;

/** Groups, components, placed components or faces must be picked. */
export const canSimplify = (sel: Sel): boolean => sel.groups.length + sel.instances.length + sel.faces.length > 0;

/** What the engine is told to simplify (a component's placements share its one definition). */
export const simplifyIds = (sel: Sel): number[] => [...sel.groups, ...sel.instances, ...sel.faces];

/** A percentage as typed: a number from 1 to 100 (a trailing % is fine), or null. */
export function parsePercent(text: string): number | null {
  const n = Number(text.trim().replace(/%$/, "").trim().replace(",", "."));
  return Number.isFinite(n) && n >= 1 && n <= 100 ? n : null;
}

/** About how many triangles come out of `before` at `percent` (what the engine aims for). */
export const aimFor = (before: number, percent: number): number => Math.max(1, Math.min(before, Math.ceil((before * percent) / 100)));

/** The count with thousands separators, in the person's way of writing. */
export const count = (n: number, locale?: string): string => Math.round(n).toLocaleString(locale);

/** Count the selection's triangles without changing anything. */
export const countCommand = (sel: Sel): Record<string, unknown> => ({ cmd: "decimate", ids: simplifyIds(sel), ratio: 1, dry_run: true });

/** The command that applies it. */
export function simplifyCommand(sel: Sel, percent: number): { cmd: Record<string, unknown> } | { error: "pick" | "percent" } {
  if (!canSimplify(sel)) return { error: "pick" };
  if (!(percent >= 1 && percent <= 100)) return { error: "percent" };
  return { cmd: { cmd: "decimate", ids: simplifyIds(sel), ratio: percent / 100 } };
}

type Tr = (id: string) => string;
const num = (r: Record<string, unknown>, k: string): number => (typeof r[k] === "number" ? (r[k] as number) : 0);

/** The toast after it ran: triangles before and after, and what was left alone. */
export function simplifySummary(r: Record<string, unknown>, t: Tr, locale?: string): { text: string; bad: boolean } {
  const before = num(r, "triangles_before");
  const after = num(r, "triangles_after");
  const skipped = Array.isArray(r.skipped) ? (r.skipped as string[]) : [];
  if (num(r, "pieces") === 0) return { text: [t("simplify.nothing"), ...skipped].join(" "), bad: true };
  let text = t("simplify.done").replace("{before}", () => count(before, locale)).replace("{after}", () => count(after, locale));
  if (skipped.length) text += " " + t("simplify.skipped").replace("{n}", () => String(skipped.length)) + " " + skipped.join("; ");
  return { text, bad: false };
}

/** The triangles the dry run counted, or null when the reply is not one. */
export const countedTriangles = (r: Record<string, unknown>): number | null => (r.ok === true && typeof r.triangles_before === "number" ? (r.triangles_before as number) : null);
