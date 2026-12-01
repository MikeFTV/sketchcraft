// The Arch workspace's right panel: a drafting panel. Wall, room, door and window settings first, then dimensions
// and notes, then each tag's line weight and hatch. Paint is folded away (a drafter isn't picking swatches); what's
// picked and the model's own settings sit folded too. The floors are on the left (floorspanel.tsx) (#353).

import type { ReactNode } from "react";
import { useLocale } from "./locale";

export function ArchPanel({
  picked,
  header,
  walls,
  rooms,
  doors,
  windows,
  extraParts,
  dimensions,
  lines,
  paint,
  actions,
  more,
}: {
  /** how many things are picked */
  picked: number;
  /** what's picked (EntityInfo; a wall, stair, door or window shows its own settings in it) */
  header: ReactNode;
  /** the sizes the next wall, room, door and window are drawn at */
  walls: ReactNode;
  rooms: ReactNode;
  doors: ReactNode;
  windows: ReactNode;
  /** stairs, roofs and columns, folded */
  extraParts: ReactNode;
  /** units, the Dimension and Text tools, notes and line weights */
  dimensions: ReactNode;
  /** each tag's line weight, line style and hatch */
  lines: ReactNode;
  /** colour swatches, finishes and textures, folded */
  paint: ReactNode;
  /** group, component, hide, delete */
  actions: ReactNode;
  /** the model's own settings and view style (shown when nothing is picked), folded */
  more?: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <div className="arch-panel">
      {picked > 0 && header}
      <div className="section arch-parts">
        <div className="section-title">{t("arch.parts")}</div>
        <p className="hint-text">{t("arch.partsHint")}</p>
        <div className="section-title sub">{t("build.wall")}</div>
        {walls}
        <div className="section-title sub">{t("arch.doors")}</div>
        {doors}
        <div className="section-title sub">{t("arch.windows")}</div>
        {windows}
        <div className="section-title sub">{t("build.room")}</div>
        {rooms}
      </div>
      <details className="section model-paint">
        <summary className="section-title">{t("arch.stairsEtc")}</summary>
        {extraParts}
      </details>
      <div className="section arch-dims">
        <div className="section-title">{t("arch.dims")}</div>
        {dimensions}
      </div>
      <div className="section arch-lines">
        <div className="section-title">{t("arch.lines")}</div>
        <p className="hint-text">{t("arch.linesHint")}</p>
        {lines}
      </div>
      <details className="section model-paint">
        <summary className="section-title">{t("uv.mode.paint")}</summary>
        {paint}
      </details>
      {picked > 0 && (
        <details className="section model-paint">
          <summary className="section-title">{t("app.arrange")}</summary>
          {actions}
        </details>
      )}
      {more && (
        <details className="section model-paint">
          <summary className="section-title">{t("design.modelSettings")}</summary>
          {more}
        </details>
      )}
    </div>
  );
}
