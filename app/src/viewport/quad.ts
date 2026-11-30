// Four views (View › Four Views): the model view split into Top, Perspective, Front and Right, as in Maya or Blender's
// quad view. One renderer draws all four; each pane keeps its own camera, and the pane under the pointer is the one the
// tools and the camera controls work in (Viewport.tsx swaps its camera in).

export type PaneName = "top" | "persp" | "front" | "right";

/** In reading order: top-left, top-right, bottom-left, bottom-right. */
export const PANES: PaneName[] = ["top", "persp", "front", "right"];

/** Where each flat pane looks from (top: a hair off straight down, so "up" on screen stays +y). */
export const PANE_DIRS: Record<Exclude<PaneName, "persp">, [number, number, number]> = {
  top: [0, -0.001, 1],
  front: [0, -1, 0],
  right: [1, 0, 0],
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pane `i`'s box in a view `w` × `h` CSS pixels, from its top-left corner (the halves split on whole pixels). */
export function paneBox(i: number, w: number, h: number): Box {
  const w0 = Math.floor(w / 2);
  const h0 = Math.floor(h / 2);
  const right = i % 2 === 1;
  const bottom = i >= 2;
  return { x: right ? w0 : 0, y: bottom ? h0 : 0, w: right ? w - w0 : w0, h: bottom ? h - h0 : h0 };
}

/** Which pane the point (x, y), from the view's top-left corner, is in. */
export function paneAt(x: number, y: number, w: number, h: number): number {
  return (y >= Math.floor(h / 2) ? 2 : 0) + (x >= Math.floor(w / 2) ? 1 : 0);
}

const KEY = "sketchcraft.fourViews";

export function readFourViews(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function saveFourViews(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private window: not kept */
  }
}
