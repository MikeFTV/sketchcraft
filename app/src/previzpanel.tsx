// The Previz workspace: a render and presentation panel. Right: the setting around the model, sun and shadows, the
// renders (photoreal and the Blender bridge) and the animation timeline; paint folded away. Live render sits on top:
// its switch, and its controls while it runs (the floating Live panel stays away while this panel shows). Left (CamerasSection, above
// the saved scenes): where to stand and look. Lamps you place are not here yet: they need engine and render work (#353).

import type { ReactNode } from "react";
import { useLocale } from "./locale";
import type { Backdrop, Styles, Tool } from "./Viewport";

export function PrevizPanel({
  picked,
  setting,
  styles,
  setStyles,
  onLocation,
  onRender,
  onBlender,
  onTimeline,
  paint,
  more,
  live,
}: {
  /** how many things are picked */
  picked: number;
  /** the environments (a place around the model) */
  setting: ReactNode;
  styles: Styles;
  setStyles: (f: (s: Styles) => Styles) => void;
  onLocation: () => void;
  onRender: () => void;
  onBlender: () => void;
  onTimeline: () => void;
  /** colour swatches, finishes and textures of what's picked, folded */
  paint: ReactNode;
  /** the model's own settings and view style (shown when nothing is picked), folded */
  more?: ReactNode;
  /** Live render: its switch, and its controls while it is on (absent where it can't run) */
  live?: { on: boolean; set: (on: boolean) => void; controls: ReactNode };
}) {
  const { t } = useLocale();
  return (
    <div className="previz-panel">
      {live && (
        <div className="section previz-live">
          <label className="field check section-title" title={t("previz.liveTip")}>
            <input type="checkbox" checked={live.on} onChange={(e) => live.set(e.target.checked)} data-testid="previz-live" />
            <span>{t("live.title")}</span>
          </label>
          {live.on ? live.controls : <p className="hint-text">{t("previz.liveTip")}</p>}
        </div>
      )}
      <div className="section previz-sun">
        <div className="section-title">{t("previz.sun")}</div>
        <label className="field check" title={t("previz.shadowsTip")}>
          <input type="checkbox" checked={!!styles.shadows} onChange={(e) => setStyles((s) => ({ ...s, shadows: e.target.checked }))} />
          <span>{t("menu.shadows")}</span>
        </label>
        <label className="field check">
          <input type="checkbox" checked={!!styles.ao} onChange={(e) => setStyles((s) => ({ ...s, ao: e.target.checked }))} />
          <span>{t("menu.ao")}</span>
        </label>
        <div className="kv">
          <span>{t("menu.background")}</span>
          <select className="units-select" value={styles.background ?? "sky"} onChange={(e) => setStyles((s) => ({ ...s, background: e.target.value as Backdrop }))}>
            <option value="sky">{t("menu.bg.default")}</option>
            <option value="daylight">{t("app.bg.daylight")}</option>
            <option value="default">{t("app.bg.default")}</option>
            <option value="grey">{t("menu.bg.grey")}</option>
            <option value="paper">{t("menu.bg.paper")}</option>
            <option value="blueprint">{t("menu.bg.blueprint")}</option>
            <option value="night">{t("menu.bg.night")}</option>
          </select>
        </div>
        <p className="hint-text">{t("previz.sunHint")}</p>
        <button className="btn small ghost" title={t("wsstrip.siteTip")} onClick={onLocation}>
          {t("menu.location")}
        </button>
      </div>
      <div className="section previz-render">
        <div className="section-title">{t("previz.render")}</div>
        <div className="btn-grid">
          <button className="btn small primary" title={t("wsstrip.renderTip")} onClick={onRender}>
            {t("menu.render")}
          </button>
          <button className="btn small" title={t("previz.blenderTip")} onClick={onBlender}>
            {t("menu.renderBlender")}
          </button>
        </div>
        <p className="hint-text">{t("previz.renderHint")}</p>
      </div>
      <div className="section previz-anim">
        <div className="section-title">{t("previz.animation")}</div>
        <button className="btn small" title={t("wsstrip.timelineTip")} onClick={onTimeline}>
          {t("menu.timeline")}
        </button>
        <p className="hint-text">{t("wsstrip.timelineTip")}</p>
      </div>
      <div className="section previz-setting">
        <div className="section-title">{t("classictray.environments")}</div>
        {setting}
      </div>
      <details className="section model-paint">
        <summary className="section-title">{picked > 0 ? t("previz.paint") : t("uv.mode.paint")}</summary>
        {paint}
      </details>
      {more && (
        <details className="section model-paint">
          <summary className="section-title">{t("design.modelSettings")}</summary>
          {more}
        </details>
      )}
    </div>
  );
}

/** The left panel's Cameras: where to stand and look; the saved scenes (Views) are right below. */
export function CamerasSection({ tool, setTool }: { tool: Tool; setTool: (t: Tool) => void }) {
  const { t } = useLocale();
  const cams: [Tool, string, string][] = [
    ["position", "previz.camPosition", "tool.position"],
    ["lookaround", "previz.camLook", "tool.lookaround"],
    ["walk", "previz.camWalk", "tool.walk"],
  ];
  return (
    <div className="section previz-cameras">
      <div className="section-title">{t("previz.cameras")}</div>
      <div className="btn-grid">
        {cams.map(([id, label, tip]) => (
          <button key={id} className={`btn small ${tool === id ? "primary" : ""}`} aria-pressed={tool === id} title={t(tip)} onClick={() => setTool(tool === id ? "select" : id)}>
            {t(label)}
          </button>
        ))}
      </div>
      <p className="hint-text">{t("previz.cameraHint")}</p>
    </div>
  );
}
