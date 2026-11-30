// The Design workspace's right panel: a materials studio. Fill colours, finishes and textures get the room, then
// placing a picture on faces (position, project) and UVs (the editor, a checker to see stretching, export).
// What's picked and its arrange actions sit above, folded down to a line; the model's settings are folded below.
// The Library on the left holds the components, prebuilt parts and the model's textures (#353).

import type { ReactNode } from "react";
import { useLocale } from "./locale";

export function DesignPanel({
  picked,
  header,
  fill,
  materials,
  actions,
  checker,
  setChecker,
  onPosition,
  onProject,
  onUv,
  onNewPaint,
  onExport,
  more,
}: {
  /** how many things are picked */
  picked: number;
  /** what's picked (EntityInfo, compact) */
  header: ReactNode;
  /** the colour swatches */
  fill: ReactNode;
  /** finishes, textures and the chosen texture's settings */
  materials: ReactNode;
  /** group, component, hide, delete */
  actions: ReactNode;
  checker: boolean;
  setChecker: (on: boolean) => void;
  onPosition: () => void;
  onProject: () => void;
  onUv: () => void;
  onNewPaint: () => void;
  onExport: () => void;
  /** the model's own settings and view style (shown when nothing is picked), folded */
  more?: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <div className="design-panel">
      {picked > 0 && header}
      <div className="section design-fill">
        <div className="section-title">{t("tp.fill")}</div>
        {picked === 0 && <p className="hint-text">{t("design.fillHint")}</p>}
        {fill}
      </div>
      {materials}
      <div className="section">
        <div className="section-title">{t("design.placing")}</div>
        <div className="btn-grid">
          <button className="btn small" title={t("palette.d.positionTexture")} onClick={onPosition}>
            {t("menu.positionTexture")}
          </button>
          <button className="btn small" title={t("palette.d.project")} onClick={onProject}>
            {t("menu.projectTexture")}
          </button>
          <button className="btn small ghost" title={t("palette.d.newPaint")} onClick={onNewPaint}>
            {t("menu.newPaintTexture")}
          </button>
        </div>
      </div>
      <div className="section">
        <div className="section-title">{t("design.uvs")}</div>
        <div className="btn-grid">
          <button className="btn small" title={t("palette.d.uv")} onClick={onUv}>
            {t("tp.uv")}
          </button>
          <button className="btn small ghost" title={t("palette.d.exportTexture")} onClick={onExport}>
            {t("menu.exportTexture")}
          </button>
        </div>
        <label className="check" title={t("design.checkerTip")}>
          <input type="checkbox" checked={checker} onChange={(e) => setChecker(e.target.checked)} />
          <span>{t("design.checker")}</span>
        </label>
      </div>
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
