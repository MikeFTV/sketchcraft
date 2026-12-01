// A placed wall, stair, roof or column: its settings in Entity Info, changed in place (#263, from Blender 3D
// Architect's first look at 0.3.8: "we don't have any option to change the settings for the walls, for the stairs,
// roof"). The engine keeps each part's recipe (core/src/recipe.rs); changing a setting runs `rebuild`.
import { useEffect, useState } from "react";
import { exec, type Scene } from "./engine";
import { useLocale } from "./locale";
import { EDIT_LOFT_EVENT, parseSegments } from "./loft";
import { LengthInput, type Run } from "./panelkit";
import { parsePitch } from "./pitch";
import { PROFILE_IDS, STAIR_RAILINGS } from "./assemblies";

type Info = { group: number; kind: "wall" | "stairs" | "roof" | "column" | "sweep" | "railing" | "loft" | null; settings?: Record<string, number | string | boolean>; edited?: boolean; posts?: number; balusters?: number };

const NAME_KEYS: Record<string, string> = { wall: "build.wall", stairs: "build.stairs", roof: "build.roof", column: "tool.column", sweep: "asm.sweep", railing: "asm.railing", loft: "loft.name" };

export function PartSettings({ group, scene, run }: { group: number; scene: Scene; run: Run }) {
  const { t } = useLocale();
  const [info, setInfo] = useState<Info | null>(null);
  const [replace, setReplace] = useState(false);
  useEffect(() => {
    let live = true;
    // a read-only question: ask the engine directly (run() would reload the scene and loop, see EntityInfo)
    exec({ cmd: "part_info", group }).then((r) => live && setInfo(r.ok ? (r as unknown as Info) : null));
    return () => {
      live = false;
    };
  }, [group, scene]);
  useEffect(() => setReplace(false), [group]);
  if (!info?.kind || !info.settings) return null;
  const s = info.settings;
  const units = scene.units || "m";
  const set = (k: string) => (v: number | string | boolean) => {
    if (s[k] === v) return;
    void run({ cmd: "rebuild", group, set: { [k]: v }, force: replace });
  };
  const blocked = info.edited && !replace;
  const len = (k: string, label: string) => <LengthInput key={k} label={label} value={Number(s[k])} units={units} onChange={set(k)} />;
  // a whole number or a plain factor (steps, size): typed, taken on Enter or leaving the field
  const num = (k: string, label: string, min: number, whole = false) => (
    <label className="field" key={k}>
      <span>{label}</span>
      <input
        key={`${k}-${s[k]}`}
        defaultValue={String(s[k])}
        inputMode="decimal"
        onBlur={(e) => {
          const v = Number(e.target.value.trim());
          if (Number.isFinite(v) && v >= min && (!whole || Number.isInteger(v))) set(k)(v);
          else e.target.value = String(s[k]);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
  const pick = (k: string, label: string, ids: readonly string[], name: (id: string) => string) => (
    <label className="field" key={k}>
      <span>{label}</span>
      <select value={String(s[k])} onChange={(e) => set(k)(e.target.value)}>
        {!ids.includes(String(s[k])) && <option value={String(s[k])}>{String(s[k])}</option>}
        {ids.map((id) => (
          <option key={id} value={id}>
            {name(id)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="part-settings">
      <div className="part-settings-title">{t("part.title").replace("{name}", () => String(t(NAME_KEYS[info.kind!])))}</div>
      {info.edited && (
        // outside the fieldset below, which is disabled until this is ticked
        <label className="field check part-edited" title={t("part.edited.tip")}>
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          <span>{t("part.edited")}</span>
        </label>
      )}
      <fieldset disabled={blocked}>
      {info.kind === "loft" && (
        <>
          <label className="field">
            <span>{t("loft.segments")}</span>
            <input
              key={`segments-${s.segments}`}
              inputMode="numeric"
              defaultValue={String(s.segments)}
              onBlur={(e) => {
                const n = parseSegments(e.target.value);
                if (n != null) set("segments")(n);
                else e.target.value = String(s.segments);
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </label>
          <label className="field check">
            <input type="checkbox" checked={Boolean(s.smooth)} onChange={(e) => set("smooth")(e.target.checked)} />
            <span>{t("loft.smooth")}</span>
          </label>
          <label className="field check">
            <input type="checkbox" checked={Boolean(s.caps)} onChange={(e) => set("caps")(e.target.checked)} />
            <span>{t("loft.caps")}</span>
          </label>
          <button className="btn small" onClick={() => window.dispatchEvent(new CustomEvent(EDIT_LOFT_EVENT, { detail: { group } }))}>
            {t("loft.edit")}
          </button>
        </>
      )}
      {info.kind === "wall" && [len("thickness", t("build.f.thickness")), len("height", t("build.f.height"))]}
      {info.kind === "stairs" && [
        len("rise", t("build.f.rise")),
        len("width", t("build.f.width")),
        len("tread", t("part.tread")),
        num("steps", t("build.f.steps"), 0, true),
        pick("railing", t("build.f.railing"), STAIR_RAILINGS, (id) => t(`stair.rail.${id}`)),
        ...(s.railing !== "none" ? [len("rail_height", t("build.f.railHeight")), len("baluster_spacing", t("build.f.balusterSpacing"))] : []),
      ]}
      {info.kind === "railing" && [
        len("height", t("build.f.railHeight")),
        len("post_spacing", t("build.f.postSpacing")),
        len("baluster_spacing", t("build.f.balusterSpacing")),
        len("post_size", t("build.f.postSize")),
        len("baluster_size", t("build.f.balusterSize")),
        pick("rail_profile", t("build.f.railProfile"), ["none", ...PROFILE_IDS.slice(0, 3)], (id) => t(`profile.${id}`)),
        <label className="field check" key="bottom_rail">
          <input type="checkbox" checked={Boolean(s.bottom_rail)} onChange={(e) => set("bottom_rail")(e.target.checked)} />
          <span>{t("build.f.bottomRail")}</span>
        </label>,
        <p className="hint-text" key="count">
          {t("asm.parts").replace("{posts}", () => String(info.posts ?? 0)).replace("{balusters}", () => String(info.balusters ?? 0))}
        </p>,
      ]}
      {info.kind === "sweep" && [pick("profile", t("build.f.profile"), PROFILE_IDS, (id) => t(`profile.${id}`)), num("scale", t("build.f.scale"), 0.01)]}
      {info.kind === "column" && (
        <>
          {len("size", t("build.f.size"))}
          {len("height", t("build.f.height"))}
          <label className="field check">
            <input type="checkbox" checked={Boolean(s.round)} onChange={(e) => set("round")(e.target.checked)} />
            <span>{t("build.f.round")}</span>
          </label>
        </>
      )}
      {info.kind === "roof" && (
        <>
          <label className="field">
            <span>{t("build.f.type")}</span>
            <select value={String(s.style)} onChange={(e) => set("style")(e.target.value)}>
              <option value="gable">{t("build.roof.gable")}</option>
              <option value="hip">{t("build.roof.hip")}</option>
              <option value="shed">{t("build.roof.shed")}</option>
            </select>
          </label>
          <label className="field">
            <span>{t("build.f.pitch")}</span>
            <input
              key={`pitch-${s.pitch}`}
              defaultValue={`${s.pitch}°`}
              title={t("build.pitch.hint")}
              onBlur={(e) => {
                const deg = parsePitch(e.target.value);
                if (deg != null) set("pitch")(deg);
                else e.target.value = `${s.pitch}°`;
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </label>
          {len("overhang", t("build.f.overhang"))}
          {len("thickness", t("build.f.thickness"))}
        </>
      )}
      </fieldset>
      {(info.kind === "stairs" || info.kind === "sweep" || info.kind === "railing") && (
        <button className="btn small" title={t("asm.rebuildTip")} disabled={blocked} onClick={() => void run({ cmd: "rebuild", group, set: {}, force: replace })} data-testid="part-rebuild">
          {t("asm.rebuild")}
        </button>
      )}
    </div>
  );
}

type OpeningInfo = { instance: number; kind: "door" | "window" | null; width?: number; height?: number; sill?: number | null; resizable?: boolean };

/** A door or window from the Door or Window tool: its size, and a window's sill, changed in place (#264). */
export function OpeningSettings({ instance, scene, run }: { instance: number; scene: Scene; run: Run }) {
  const { t } = useLocale();
  const [info, setInfo] = useState<OpeningInfo | null>(null);
  useEffect(() => {
    let live = true;
    exec({ cmd: "opening_info", instance }).then((r) => live && setInfo(r.ok ? (r as unknown as OpeningInfo) : null));
    return () => {
      live = false;
    };
  }, [instance, scene]);
  if (!info?.kind) return null;
  const units = scene.units || "m";
  const set = (k: "width" | "height" | "sill") => (v: number) => {
    if (info[k] === v) return;
    void run({ cmd: "opening_edit", instance, [k]: v });
  };
  return (
    <div className="part-settings">
      <div className="part-settings-title">{t(info.kind === "door" ? "part.opening.door" : "part.opening.window")}</div>
      {!info.resizable && <p className="hint">{t("part.opening.fixed")}</p>}
      <fieldset disabled={!info.resizable}>
        <LengthInput label={t("build.f.width")} value={Number(info.width)} units={units} onChange={set("width")} />
        <LengthInput label={t("build.f.height")} value={Number(info.height)} units={units} onChange={set("height")} />
        {info.kind === "window" && info.sill != null && <LengthInput label={t("build.f.sill")} value={info.sill} units={units} onChange={set("sill")} />}
      </fieldset>
    </div>
  );
}
