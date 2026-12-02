// Which model dimension is picked (#445). A dimension is a note, not geometry, so it is not in the selection
// (`Sel`); clicking its number picks it here, and Entity Info shows it for editing. Picking geometry lets go of it.
import { useSyncExternalStore } from "react";

let picked: number | null = null;
const listeners = new Set<() => void>();

export const pickedDimension = () => picked;

export function pickDimension(id: number | null) {
  if (picked === id) return;
  picked = id;
  listeners.forEach((f) => f());
}

export function subscribeDimension(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** The picked dimension's id, kept up to date. */
export function usePickedDimension(): number | null {
  return useSyncExternalStore(subscribeDimension, pickedDimension);
}
