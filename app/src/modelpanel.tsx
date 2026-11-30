// The Model workspace's right panel: a modeler's panel rather than a paint one. What's picked (name, size, where it is)
// with typed values that move, stretch, turn and flip it; the modeling actions; paint folded away; the layers (tags).
// Arch, Design and Previz keep the panel with the paint swatches and textures open.

import { useEffect, useState, type ReactNode } from "react";
import type { Reply, Scene, Vec3 } from "./engine";
import { useLocale } from "./locale";
import type { Sel } from "./selection";
import { formatLength, parseLength } from "./units";

type Run = (c: Record<string, unknown>) => Promise<Reply>;
type Box = { min: Vec3; max: Vec3 };

/** a number field that shows a value and does something with a new one on Enter (or when you leave it) */
function Field({ label, value, show, parse, commit, tip }: { label: string; value: number; show: (v: number) => string; parse: (s: string) => number; commit: (v: number) => void; tip: string }) {
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value, show]);
  const done = () => {
    const v = parse(text);
    if (Number.isFinite(v) && Math.abs(v - value) > 1e-9) commit(v);
    // a moved or stretched thing shows its new value when the model comes back; a turn starts again from 0°
    setText(show(value));
  };
  return (
    <label className="channel" title={tip}>
      <span>{label}</span>
      <input
        value={text}
        aria-label={tip.split(":")[0] + ` ${label}`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
          if (e.key === "Escape") (setText(show(value)), (e.currentTarget as HTMLInputElement).blur());
          e.stopPropagation(); // typing here isn't a tool shortcut
        }}
        onBlur={done}
      />
    </label>
  );
}

export function ModelPanel({
  scene,
  sel,
  run,
  box,
  header,
  actions,
  paint,
  layers,
  component,
}: {
  scene: Scene;
  sel: Sel;
  run: Run;
  box: Box | null;
  /** what's picked: its name, tag, solid or not (EntityInfo) */
  header: ReactNode;
  actions: ReactNode;
  paint: ReactNode;
  layers: ReactNode;
  /** a single component's own settings (faces the camera, cuts openings, attributes): folded away */
  component?: ReactNode;
}) {
  const { t } = useLocale();
  const units = scene.units || "m";
  const ids = [...sel.faces, ...sel.groups, ...sel.instances, ...sel.edges];
  // metric: the unit once, in the heading, and plain numbers in the fields (three to a row don't fit "-0.19 m");
  // feet and inches keep their marks, they're part of the number
  const metric = units === "m" || units === "cm" || units === "mm";
  const len = (v: number) => (metric ? formatLength(v, units).replace(/ (m|cm|mm)$/, "") : formatLength(v, units));
  const toLen = (s: string) => parseLength(s, units);
  const deg = (v: number) => `${+v.toFixed(2)}°`;
  const toDeg = (s: string) => Number.parseFloat(s.replace("°", ""));
  const AX = ["X", "Y", "Z"] as const;
  // a cage to smooth: one subdivision object picked
  const cage = sel.groups.length === 1 && sel.faces.length + sel.instances.length === 0 ? scene.cages?.[String(sel.groups[0])] : undefined;
  return (
    <>
      {header}
      {box && ids.length > 0 && (
        <div className="section model-transform">
          <div className="section-title">
            {t("model.transform")}
            {metric && <span className="muted"> ({units})</span>}
          </div>
          <div className="channels">
            <span className="channels-label">{t("model.position")}</span>
            {AX.map((a, k) => (
              <Field key={a} label={a} value={box.min[k]} show={len} parse={toLen} tip={t("model.positionTip")} commit={(v) => void run({ cmd: "move", ids, by: AX.map((_, j) => (j === k ? v - box.min[k] : 0)) })} />
            ))}
            <span className="channels-label">{t("model.size")}</span>
            {AX.map((a, k) => {
              const size = box.max[k] - box.min[k];
              return (
                <Field
                  key={a}
                  label={a}
                  value={size}
                  show={len}
                  parse={toLen}
                  tip={t("model.sizeTip")}
                  commit={(v) => {
                    // a flat thing has no size to stretch along its thin side
                    if (size > 1e-9 && v > 0) void run({ cmd: "scale", ids, center: box.min, factor: AX.map((_, j) => (j === k ? v / size : 1)) });
                  }}
                />
              );
            })}
            <span className="channels-label">{t("model.turn")}</span>
            {AX.map((a, k) => (
              <Field
                key={a}
                label={a}
                value={0}
                show={deg}
                parse={toDeg}
                tip={t("model.turnTip")}
                commit={(v) => {
                  const c = AX.map((_, j) => (box.min[j] + box.max[j]) / 2);
                  void run({ cmd: "rotate", ids, center: c, axis: AX.map((_, j) => (j === k ? 1 : 0)), angle: v });
                }}
              />
            ))}
            <span className="channels-label">{t("model.flip")}</span>
            {(["red", "green", "blue"] as const).map((axis, k) => (
              <button key={axis} className={`btn small ghost flip-${axis}`} title={t("model.flipTip")} onClick={() => void run({ cmd: "flip", ids, axis })}>
                {AX[k]}
              </button>
            ))}
          </div>
          {cage && (
            <label className="field" title={t("model.smoothTip")}>
              <span>{t("model.smooth")}</span>
              <select value={cage.levels} onChange={(e) => void run({ cmd: "cage_edit", id: sel.groups[0], levels: Number(e.target.value) })}>
                {[0, 1, 2, 3, 4, 5].map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {ids.length > 0 && (
        <div className="section">
          <div className="section-title">{t("model.modeling")}</div>
          {actions}
        </div>
      )}
      {component && sel.instances.length === 1 && ids.length === 1 && (
        <details className="section model-paint">
          <summary className="section-title">{t("model.component")}</summary>
          {component}
        </details>
      )}
      <details className="section model-paint">
        <summary className="section-title">{t("model.paint")}</summary>
        {paint}
      </details>
      <div className="section model-layers">
        <div className="section-title">{t("model.layers")}</div>
        {layers}
      </div>
    </>
  );
}
