// The Arch workspace's left panel: Floors and levels. The floors come from the model (where its floors sit); one click
// shows that floor's plan (a cut a little above the floor, seen from the top), and 3D goes back to the whole building.
// The strip over the model has the same buttons when this panel is put away (#353).

import { useEffect, useState } from "react";
import { exec, type Scene } from "./engine";
import { useLocale } from "./locale";
import { formatLength } from "./units";
import type { ViewportApi } from "./Viewport";

/** the heights of the model's floors, recounted a moment after the model changes */
export function useLevels(scene: Scene): number[] {
  const [levels, setLevels] = useState<number[]>([]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => exec({ cmd: "levels" }).then((r) => live && r.ok && setLevels(r.levels as number[])), 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [scene]);
  return levels;
}

export const FLOOR_NAMES = ["wsstrip.floor.1", "wsstrip.floor.2", "wsstrip.floor.3", "wsstrip.floor.4", "wsstrip.floor.5"];

export function FloorsPanel({ scene, api, section, setSection }: { scene: Scene; api: React.MutableRefObject<ViewportApi | null>; section: boolean; setSection: (on: boolean) => void }) {
  const { t } = useLocale();
  const levels = useLevels(scene);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!section) setAt(null);
  }, [section]);
  const units = scene.units || "m";
  return (
    <div className="floors-panel">
      <div className="section-title">{t("arch.floors")}</div>
      <p className="hint-text">{levels.length === 0 ? t("wsstrip.noFloors") : t("arch.floorsHint")}</p>
      <ul className="layers views-list floors-list">
        {levels.map((z, i) => (
          <li
            key={i}
            className={at === i ? "on" : ""}
            title={t("wsstrip.floorPlanTip")}
            onClick={() => {
              api.current?.planCut(z + 1.22);
              api.current?.view("top");
              setSection(true);
              setAt(i);
            }}
          >
            <span className="name">{FLOOR_NAMES[i] ? t(FLOOR_NAMES[i]) : t("wsstrip.floorN").replace("{n}", () => String(i + 1))}</span>
            <span className="muted small">{formatLength(z, units)}</span>
          </li>
        ))}
        <li
          className={section ? "" : "on"}
          title={t("wsstrip.whole3dTip")}
          onClick={() => {
            api.current?.clearSection();
            setSection(false);
            api.current?.view("iso");
          }}
        >
          <span className="name">{t("wsstrip.floorN3d")}</span>
        </li>
      </ul>
    </div>
  );
}
