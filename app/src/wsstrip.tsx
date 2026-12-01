// The strip over the model with the quick actions for the workspace you're
// in: floors and drawings for Arch, solid and edge tools for Model, scenes
// and rendering for Previz. It says what to select when nothing fits yet.

import { useEffect, useState } from "react";
import { FLOOR_NAMES, useLevels } from "./floorspanel";
import { ask } from "./ask";
import { useLocale } from "./locale";
import { type Reply, type Scene } from "./engine";
import { contextItems } from "./contextmenu";
import { canRound } from "./roundcorner";
import { ENVIRONMENTS } from "./environments";
import type { Sel } from "./selection";
import type { ViewportApi } from "./Viewport";
import type { WorkspaceId } from "./workspace";

interface Props {
  ws: WorkspaceId;
  scene: Scene;
  sel: Sel;
  setSel: (s: Sel) => void;
  run: (c: Record<string, unknown>) => Promise<Reply>;
  api: React.MutableRefObject<ViewportApi | null>;
  section: boolean;
  setSection: (on: boolean) => void;
  /** Arch: the floors are in the left panel, so the strip leaves them out */
  floorsInPanel?: boolean;
  actions: {
    blueprint: () => void;
    sheets: () => void;
    /** go to the Layout workspace */
    layout: () => void;
    location: () => void;
    render: () => void;
    animation: () => void;
    /** go to a scene with everything it remembers */
    showView: (v: { name: string; eye: [number, number, number]; target: [number, number, number]; fov: number; photo?: string | null }) => void;
    /** the style and section to remember in a new scene */
    sceneProps: () => Record<string, unknown>;
    /** open Tools > Round corner… */
    roundCorner?: () => void;
  };
}

export function WorkspaceStrip(p: Props) {
  if (p.ws === "arch") return <ArchStrip {...p} />;
  // solids, bevels and rounds are modeling: the Model tab has them (Design is for materials, #353)
  if (p.ws === "model") return <ShapeStrip {...p} />;
  if (p.ws === "previz") return <PrevizStrip {...p} />;
  return null;
}

/** Pick the setting around the model, right from the strip. */
function SettingPicker({ scene, run }: { scene: Scene; run: Props["run"] }) {
  const { t } = useLocale();
  return (
    <label className="strip-select" title={t("wsstrip.settingTip")}>
      <span className="lbl">{t("wsstrip.setting")}</span>
      <select value={scene.environment ?? ""} onChange={(e) => run({ cmd: "environment", kind: e.target.value || "none" })}>
        <option value="">{t("wsstrip.none")}</option>
        {ENVIRONMENTS.map((x) => (
          <option key={x.id} value={x.id}>
            {t(`env.${x.id}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

function ArchStrip({ scene, api, section, setSection, actions, run, floorsInPanel }: Props) {
  const { t } = useLocale();
  const levels = useLevels(scene);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!section) setAt(null);
  }, [section]);
  return (
    <div className="ws-strip" role="toolbar" aria-label={t("wsstrip.ws.arch")}>
      {!floorsInPanel && (
      <>
      <span className="lbl">{t("wsstrip.floors")}</span>
      {levels.length === 0 && <span className="hint">{t("wsstrip.noFloors")}</span>}
      {levels.map((z, i) => (
        <button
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
          {FLOOR_NAMES[i] ? t(FLOOR_NAMES[i]) : t("wsstrip.floorN").replace("{n}", () => String(String(i + 1)))}
        </button>
      ))}
      <button
        className={section ? "" : "on"}
        title={t("wsstrip.whole3dTip")}
        onClick={() => {
          api.current?.clearSection();
          setSection(false);
          api.current?.view("iso");
        }}
      >
        {t("wsstrip.floorN3d")}
      </button>
      <span className="sep" />
      </>
      )}
      <span className="lbl">{t("wsstrip.drawings")}</span>
      <button onClick={actions.blueprint} title={t("wsstrip.blueprintTip")}>
        {t("wsstrip.blueprint")}
      </button>
      <button onClick={actions.layout} title={t("wsstrip.layoutTip")}>
        {t("wsstrip.layout")}
      </button>
      <button onClick={actions.sheets} title={t("wsstrip.sheetsTip")}>
        {t("wsstrip.sheets")}
      </button>
      <button onClick={actions.location} title={t("wsstrip.siteTip")}>
        {t("wsstrip.site")}
      </button>
      <span className="sep" />
      <SettingPicker scene={scene} run={run} />
    </div>
  );
}

const DESIGN_ACTIONS = /^(Solid: |Bevel|Round|Divide|Slice|Intersect Faces|Flip Along)/;

function ShapeStrip({ scene, sel, setSel, run, api, actions }: Props) {
  const { t } = useLocale();
  const items = contextItems(scene, sel, run, setSel, () => api.current?.fit(), api.current?.sectionPlane() ?? undefined, undefined, undefined, undefined, undefined, t).filter((i) => i.label && DESIGN_ACTIONS.test(i.label));
  const solids = sel.groups.length + sel.instances.length;
  const roundable = canRound(sel) && !!actions.roundCorner;
  const hint = sel.edges.length ? "" : solids === 1 ? t("wsstrip.hint.second") : t("wsstrip.hint.two");
  return (
    <div className="ws-strip" role="toolbar" aria-label={t("wsstrip.shape")}>
      <span className="lbl">{t("wsstrip.shape")}</span>
      {items.length === 0 && !roundable && <span className="hint">{hint}</span>}
      {items.map((i) => (
        <button key={i.label} onClick={() => i.run?.()} title={i.labelId ? t(i.labelId) : i.label}>
          {i.short ? t(i.short) : i.labelId ? t(i.labelId) : i.label!.replace(/^Solid: /, "").replace(/ \(first cuts second(, kept)?\)/, "")}
        </button>
      ))}
      {roundable && (
        <button data-action="round-corner" onClick={() => actions.roundCorner?.()} title={t("wsstrip.roundCornerTip")}>
          {t("wsstrip.roundCorner")}
        </button>
      )}
    </div>
  );
}

function PrevizStrip({ scene, run, api, actions }: Props) {
  const { t } = useLocale();
  const [on, setOn] = useState<string | null>(null);
  return (
    <div className="ws-strip" role="toolbar" aria-label={t("wsstrip.ws.previz")}>
      <span className="lbl">{t("wsstrip.scenes")}</span>
      {scene.views.length === 0 && <span className="hint">{t("wsstrip.noScenes")}</span>}
      {scene.views.map((v) => (
        <button
          key={v.name}
          className={on === v.name ? "on" : ""}
          onClick={() => {
            actions.showView(v);
            setOn(v.name);
          }}
        >
          {v.name}
        </button>
      ))}
      <button
        title={t("wsstrip.saveSceneTip")}
        onClick={async () => {
          const name = await ask(t("wsstrip.nameScene"), t("wsstrip.sceneDefault").replace("{n}", () => String(String(scene.views.length + 1))));
          if (name && api.current) {
            const r = await run({ cmd: "save_view", name, ...api.current.camera(), ...actions.sceneProps() });
            if (r.ok) setOn(name);
          }
        }}
      >
        {t("wsstrip.addScene")}
      </button>
      <span className="sep" />
      <SettingPicker scene={scene} run={run} />
      <span className="sep" />
      <button onClick={actions.animation} title={t("wsstrip.timelineTip")}>
        {t("wsstrip.timeline")}
      </button>
      <button className="on" onClick={actions.render} title={t("wsstrip.renderTip")}>
        {t("menu.render")}
      </button>
    </div>
  );
}
