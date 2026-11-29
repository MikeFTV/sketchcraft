// The SubD mode bar: what to do now, the component switch, and every cage
// operation as a button with its key, so nothing has to be memorized.

import type { CageEditor, CageUi } from "./cage";
import { useLocale } from "./locale";

const AXES = ["red", "green", "blue"];

export function CageBar({ ui, ed, onDone }: { ui: CageUi; ed: CageEditor; onDone: () => void }) {
  const { t } = useLocale();
  const hint =
    ui.tool === "loop"
      ? t("cage.hint.loop")
      : ui.selected
        ? t("cage.sel")
            .replace("{count}", () => String(t(`cage.sel.${ui.mode}.${ui.selected === 1 ? "one" : "many"}`).replace("{n}", () => String(String(ui.selected)))))
            .replace("{along}", () => String(ui.lock != null ? ` ${t("cage.along").replace("{axis}", () => String(t(`cage.axis.${AXES[ui.lock!]}`)))}` : ""))
            .replace("{follow}", () => String(ui.symmetric ? `, ${t("cage.follow")}` : ""))
        : ui.mode === "vertex"
          ? t("cage.hint.vertex")
          : ui.mode === "edge"
            ? t("cage.hint.edge")
            : t("cage.hint.face");
  const btn = (label: string, k: string, on: boolean, act: () => void, title?: string, disabled = false) => (
    <button className={on ? "on" : ""} onClick={act} title={title ?? `${label} (${k})`} disabled={disabled}>
      {label} <kbd>{k}</kbd>
    </button>
  );
  return (
    <>
      <div className="coach subd-coach" aria-live="polite">
        <div className="coach-head">
          <b>SubD</b>
          <span className="muted small">
            {t("cage.stats").replace("{points}", () => String(String(ui.points))).replace("{faces}", () => String(String(ui.faces))).replace("{levels}", () => String(String(ui.levels)))}
          </span>
        </div>
        <div className="coach-step">{hint}</div>
        <div className="coach-keys">
          <span>
            <kbd>→ ← ↑</kbd> {t("cage.k.lock")}
          </span>
          <span>
            <kbd>{t("cage.k.shiftclick")}</kbd> {t("cage.k.shift.what")}
          </span>
          <span>
            <kbd>{t("cage.k.middrag")}</kbd> {t("cage.k.orbit")}
          </span>
          <span>
            <kbd>Tab</kbd> {t("cage.k.tab.what")}, <kbd>Enter</kbd> {t("cage.k.enter.what")}
          </span>
        </div>
      </div>
      <div className="ws-strip subd-bar" role="toolbar" aria-label="SubD">
        <span className="lbl">{t("cage.pick")}</span>
        {btn(t("uv.mode.vertex"), "1", ui.mode === "vertex" && ui.tool === "select", () => ed.setMode("vertex"))}
        {btn(t("uv.mode.edge"), "2", ui.mode === "edge" && ui.tool === "select", () => ed.setMode("edge"))}
        {btn(t("cage.faces"), "3", ui.mode === "face" && ui.tool === "select", () => ed.setMode("face"))}
        <span className="sep" />
        {btn(t("cage.loop"), "L", ui.tool === "loop", () => ed.setTool(ui.tool === "loop" ? "select" : "loop"), t("cage.loop.tip"))}
        {btn(t("cage.extrude"), "E", false, () => void ed.extrude(), t("cage.extrude.tip"), ui.mode !== "face" || !ui.selected)}
        {btn(t("cage.crease"), "C", false, () => void ed.crease(), t("cage.crease.tip"), ui.mode !== "edge" || !ui.selected)}
        {btn(t("cage.merge"), "M", false, () => void ed.merge(), t("cage.merge.tip"), ui.mode !== "vertex" || ui.selected < 2)}
        {btn(t("context.delete"), "⌫", false, () => void ed.remove(), t("cage.delete.tip"), ui.mode !== "face" || !ui.selected)}
        <span className="sep" />
        {btn(t(ui.symmetric ? "cage.sym.on" : "cage.sym.off"), "", ui.symmetric, () => void ed.toggleSymmetry(), t("cage.sym.tip"))}
        <label className="strip-select" title={t("cage.soft.tip")}>
          <span className="lbl">{t("vp.falloff.smooth")}</span>
          <input type="range" min={0} max={Math.max(0.01, ed.size() * 0.5)} step={ed.size() / 200 || 0.001} value={ui.soft} onChange={(e) => ed.setSoft(Number(e.target.value))} />
        </label>
        <label className="strip-select" title={t("cage.level.tip")}>
          <span className="lbl">{t("cage.level")}</span>
          <select value={ui.levels} onChange={(e) => void ed.setLevels(Number(e.target.value))}>
            {[0, 1, 2, 3, 4].map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {btn(t(ui.display === "both" ? "cage.display.both" : "cage.display.cage"), "Tab", false, () => ed.setDisplay(ui.display === "both" ? "cage" : "both"), t("cage.display.tip"))}
        <span className="sep" />
        <button className="on" onClick={onDone} title={t("cage.done.tip").replace("{how}", () => String(t("subdiv.how")))}>
          {t("pos.done")} <kbd>↵</kbd>
        </button>
      </div>
    </>
  );
}
