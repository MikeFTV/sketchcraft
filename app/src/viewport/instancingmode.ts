// When the viewport draws a scene's repeated components as instances (#33), and the switches for it. No window or DOM
// here beyond localStorage, so tests can use it.
import type { Scene } from "../engine";
import type { Styles } from "./types";

/** localStorage "sketchcraft.labs.noInstancing" = "1": draw every copy as plain triangles (the page expands the groups) */
export const NO_INSTANCING_KEY = "sketchcraft.labs.noInstancing";
/** localStorage "sketchcraft.labs.noLod" = "1": every copy in view draws in full, however far */
export const NO_LOD_KEY = "sketchcraft.labs.noLod";

const flag = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(key) === "1";
  } catch {
    return false;
  }
};

export const lodOn = () => !flag(NO_LOD_KEY);

/**
 * Whether to draw the scene's groups as instances. Not when the look reads every triangle in one list: colour by tag (a
 * colour per placement), the physically based and Live styles (roughness and glow per triangle), X-ray and back edges
 * (soft and dashed lines through the faces), sketchy and extended lines, hidden geometry, an open SubD cage, Hide Rest of Model.
 * Then the page expands the groups into the lists, as the engine used to send them.
 */
export function instancingFor(scene: Scene, st: Partial<Styles>, shapingGroup: number | null): boolean {
  if (!scene.instanced?.length || flag(NO_INSTANCING_KEY)) return false;
  if (st.byTag || st.xray || st.backEdges || st.sketchy || st.extensions || st.showHidden || st.face === "physical" || st.live) return false;
  if (shapingGroup != null) return false;
  if (st.hideRest && (scene.activeGroup != null || scene.editing != null)) return false;
  return true;
}
