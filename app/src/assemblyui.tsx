// Railing and Profile sweep settings, with the buttons that make one along the picked edges (#30). Shown in the Arch
// panel's "Stairs, roofs and columns" fold; Tools > Railing and Tools > Profile sweep do the same from the menu.
import { useLocale } from "./locale";
import { LengthInput } from "./panelkit";
import { PROFILE_IDS } from "./assemblies";
import type { BuildSettings } from "./viewport/types";

export function AssemblyOptions({ build, setBuild, units, onRailing, onSweep }: { build: BuildSettings; setBuild: (b: BuildSettings) => void; units: string; onRailing: () => void; onSweep: () => void }) {
  const { t } = useLocale();
  const set = (k: keyof BuildSettings) => (v: unknown) => setBuild({ ...build, [k]: v });
  return (
    <div className="build-options assembly-options" data-testid="assembly-options">
      <div className="section-title sub">{t("asm.title")}</div>
      <p className="hint-text">{t("asm.hint")}</p>
      <LengthInput label={t("build.f.railHeight")} value={build.railHeight} units={units} onChange={set("railHeight")} />
      <LengthInput label={t("build.f.postSpacing")} value={build.railPostSpacing} units={units} onChange={set("railPostSpacing")} />
      <LengthInput label={t("build.f.balusterSpacing")} value={build.railBalSpacing} units={units} onChange={set("railBalSpacing")} />
      <LengthInput label={t("build.f.postSize")} value={build.railPostSize} units={units} onChange={set("railPostSize")} />
      <LengthInput label={t("build.f.balusterSize")} value={build.railBalSize} units={units} onChange={set("railBalSize")} />
      <label className="field">
        <span>{t("build.f.railProfile")}</span>
        <select value={build.railProfile} onChange={(e) => set("railProfile")(e.target.value)}>
          {PROFILE_IDS.slice(0, 3).map((id) => (
            <option key={id} value={id}>
              {t(`profile.${id}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field check">
        <input type="checkbox" checked={build.railBottom} onChange={(e) => set("railBottom")(e.target.checked)} />
        <span>{t("build.f.bottomRail")}</span>
      </label>
      <button className="btn small" onClick={onRailing} data-testid="make-railing">
        {t("asm.railingFrom")}
      </button>
      <label className="field">
        <span>{t("build.f.profile")}</span>
        <select value={build.sweepProfile} onChange={(e) => set("sweepProfile")(e.target.value)}>
          {PROFILE_IDS.map((id) => (
            <option key={id} value={id}>
              {t(`profile.${id}`)}
            </option>
          ))}
        </select>
      </label>
      <button className="btn small" onClick={onSweep} data-testid="make-sweep">
        {t("asm.sweepFrom")}
      </button>
    </div>
  );
}
