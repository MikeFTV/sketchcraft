// v6 templates: every area file exports an array of templates ({name, family, tier, cat, weight, fn}) like templates_v5.mjs.
import { V6_MODEL } from "./templates_v6_model.mjs";
import { V6_ARCH } from "./templates_v6_arch.mjs";
import { V6_SCENE } from "./templates_v6_scene.mjs";
import { V6_WOOD } from "./templates_v6_wood.mjs";
import { V6_LAYOUT } from "./templates_v6_layout.mjs";
import { V6_EXTRA } from "./templates_v6_extra.mjs";
import { V6_CTX } from "./templates_v6_ctx.mjs";
export const V6 = [...V6_MODEL, ...V6_ARCH, ...V6_SCENE, ...V6_WOOD, ...V6_LAYOUT, ...V6_EXTRA, ...V6_CTX];
