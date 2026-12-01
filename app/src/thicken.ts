// Tools › Thicken… and joint push/pull (#28): what the person types, and the engine commands it becomes.

import type { Sel } from "./selection";

/** The faces to thicken: the picked faces, or (nothing picked but a group) the group's own faces. */
export function thickenTargets(sel: Pick<Sel, "faces" | "groups">): { faces?: number[]; group?: number } | null {
  if (sel.faces.length) return { faces: sel.faces };
  if (sel.groups.length === 1) return { group: sel.groups[0] };
  return null;
}

/**
 * "0.2", "-0.2", "0.2 both" (or the word in the person's language, or "both"): a thickness and whether it splits
 * half each side. Null when no length can be read from it, or when it is zero.
 */
export function parseThickness(raw: string | null, bothWord: string, parse: (text: string) => number): { distance: number; both: boolean } | null {
  if (raw == null) return null;
  let text = raw.trim();
  let both = false;
  for (const w of [bothWord, "both"]) {
    const word = w.trim().toLowerCase();
    if (word && text.toLowerCase().endsWith(word)) {
      both = true;
      text = text.slice(0, text.length - word.length).trim();
      break;
    }
  }
  if (!text) return null;
  const distance = parse(text);
  return Number.isFinite(distance) && distance !== 0 ? { distance, both } : null;
}

export function thickenCommand(sel: Pick<Sel, "faces" | "groups">, distance: number, both: boolean): Record<string, unknown> | null {
  const t = thickenTargets(sel);
  return t ? { cmd: "thicken", ...t, distance, ...(both ? { both_sides: true } : {}) } : null;
}
