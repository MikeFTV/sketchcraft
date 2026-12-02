// Each tag's drawing style: pen weight and line style, how it looks when cut, and its hatch. The Outliner shows these
// under every tag; the Arch workspace (line weights, hatches) and Layout (line styles) show the same rows without the
// rest of the Outliner (#353). One list of tags, the same commands, so a change here shows there.

import { cleanLabel } from "./pluginclean";
import { type Reply, type Scene } from "./engine";
import { CutStyleControls } from "./cutstyle";
import { HatchControls } from "./hatchstyle";
import { LineStyleControls } from "./linestyle";
import { useLocale } from "./locale";

export function TagStyles({ scene, run, hatches = true }: { scene: Scene; run: (c: Record<string, unknown>) => Promise<Reply>; /** the cut fill and hatch rows (plans); Layout's line styles leave them out */ hatches?: boolean }) {
  const { t } = useLocale();
  const tags = Object.keys(scene.tags).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!tags.length) return <p className="hint-text">{t("outliner.tagsEmpty")}</p>;
  return (
    <ul className="tag-styles">
      {tags.map((tag) => (
        <li key={tag}>
          <span className="name">{cleanLabel(tag, 80)}</span>
          <div className="tag-line">
            <LineStyleControls label={`tag ${tag}`} none={t("outliner.default")} value={scene.tagStyles?.[tag] ?? {}} onChange={(c) => run({ cmd: "tag_style", tag, ...c })} />
            {hatches && <CutStyleControls tag={tag} style={scene.tagStyles?.[tag]} run={run} />}
            {hatches && <HatchControls tag={tag} value={scene.tagStyles?.[tag]?.cut?.fill === "hatch" ? scene.tagStyles?.[tag]?.cut?.hatch : null} run={run} />}
          </div>
        </li>
      ))}
    </ul>
  );
}
