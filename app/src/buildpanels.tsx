// The Build and Sandbox panels: settings for the building-block and terrain tools.
import { useEffect, useState } from "react";
import { exec, type Scene } from "./engine";
import { Icons } from "./icons";
import { useLocale } from "./locale";
import { areaText } from "./viewport/rooms";
import { type Sel } from "./selection";
import type { BuildSettings, Tool } from "./Viewport";
import { LengthInput, type Run } from "./panelkit";
import { STAIR_RAILINGS } from "./assemblies";

const BUILD_TOOLS: { id: Tool }[] = [{ id: "room" }, { id: "wall" }, { id: "wallpull" }, { id: "stairs" }, { id: "roof" }, { id: "column" }, { id: "door" }, { id: "window" }];

/** The catalog ids of the tool names that already existed under another key. */
const BUILD_NAME_KEY: Record<string, string> = { column: "tool.column", door: "room.opening.door", window: "room.opening.window" };

/** Room mode's panel: what a click on a wall adds, walls down, and the rooms by name (rename here). */
function RoomOptions({ build, set, units, scene, run }: { build: BuildSettings; set: (k: keyof BuildSettings) => (v: unknown) => void; units: string; scene: Scene | null; run: Run }) {
  const { t } = useLocale();
  const [rooms, setRooms] = useState<{ id: number; name: string; area: number }[]>([]);
  useEffect(() => {
    let current = true;
    void exec({ cmd: "rooms" }).then((r) => {
      if (current && r.ok) setRooms((r as unknown as { rooms: { id: number; name: string; area: number }[] }).rooms ?? []);
    });
    return () => {
      current = false;
    };
  }, [scene]);
  return (
    <>
      <label className="field">
        <span>{t("room.opening")}</span>
        <select value={build.roomOpening} onChange={(e) => set("roomOpening")(e.target.value)}>
          <option value="door">{t("room.opening.door")}</option>
          <option value="window">{t("room.opening.window")}</option>
        </select>
      </label>
      <label className="field">
        <span>{t("room.walls_down")}</span>
        <input type="checkbox" checked={build.wallsDown} onChange={(e) => set("wallsDown")(e.target.checked)} />
      </label>
      <div className="room-list" aria-label={t("room.list")}>
        {rooms.length === 0 && <p>{t("room.none")}</p>}
        {rooms.map((r) => (
          <label className="field" key={`${r.id}:${r.name}`}>
            <input
              defaultValue={r.name}
              aria-label={r.name}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== r.name) void run({ cmd: "rename", id: r.id, name });
                else e.target.value = r.name;
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
            <span>{areaText(r.area, units)}</span>
          </label>
        ))}
      </div>
    </>
  );
}

export function BuildTools({ tool, setTool, build, setBuild, units, scene, run }: { tool: Tool; setTool: (t: Tool) => void; build: BuildSettings; setBuild: (b: BuildSettings) => void; units: string; scene: Scene | null; run: Run }) {
  const { t } = useLocale();
  const name = (b: (typeof BUILD_TOOLS)[number]) => t(BUILD_NAME_KEY[b.id] ?? `build.${b.id}`);
  const how = (b: (typeof BUILD_TOOLS)[number]) => t(`build.${b.id}.how`);
  const active = BUILD_TOOLS.find((b) => b.id === tool);
  return (
    <>
      <div className="tiles build">
        {BUILD_TOOLS.map((b) => (
          <button key={b.id} className={`tile ${tool === b.id ? "on" : ""}`} onClick={() => setTool(tool === b.id ? "select" : b.id)} title={how(b)}>
            <span className="tile-art build-art">{Icons[b.id as "wall"]()}</span>
            <span>{name(b)}</span>
          </button>
        ))}
      </div>
      {active && <BuildOptions tool={tool} build={build} setBuild={setBuild} units={units} scene={scene} run={run} />}
    </>
  );
}

/** The tools that have settings to show while they're in use (#263: they were easy to miss, below the library). */
export const SETTINGS_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["room", "wall", "stairs", "roof", "column", "door", "window"]);

/** A build tool's settings. `compact`: just the inputs, for the card over the view while the tool is in use. */
export function BuildOptions({ tool, build, setBuild, units, scene, run, compact = false }: { tool: Tool; build: BuildSettings; setBuild: (b: BuildSettings) => void; units: string; scene: Scene | null; run: Run; compact?: boolean }) {
  const { t } = useLocale();
  const how = (b: (typeof BUILD_TOOLS)[number]) => t(`build.${b.id}.how`);
  const active = BUILD_TOOLS.find((b) => b.id === tool);
  const set = (k: keyof BuildSettings) => (v: unknown) => setBuild({ ...build, [k]: v });
  if (!active) return null;
  return (
    <div className="build-options">
      {!compact && <p>{how(active)}</p>}
      {tool === "room" && (
        <>
          <LengthInput label={t("build.f.thickness")} value={build.wallThickness} units={units} onChange={set("wallThickness")} />
          <LengthInput label={t("build.f.height")} value={build.wallHeight} units={units} onChange={set("wallHeight")} />
          {!compact && <RoomOptions build={build} set={set} units={units} scene={scene} run={run} />}
        </>
      )}
      {tool === "wall" && (
        <>
          <LengthInput label={t("build.f.thickness")} value={build.wallThickness} units={units} onChange={set("wallThickness")} />
          <LengthInput label={t("build.f.height")} value={build.wallHeight} units={units} onChange={set("wallHeight")} />
        </>
      )}
      {tool === "stairs" && (
        <>
          <LengthInput label={t("build.f.rise")} value={build.stairRise} units={units} onChange={set("stairRise")} />
          <LengthInput label={t("build.f.width")} value={build.stairWidth} units={units} onChange={set("stairWidth")} />
          <label className="field">
            <span>{t("build.f.railing")}</span>
            <select value={build.stairRailing} onChange={(e) => set("stairRailing")(e.target.value)}>
              {STAIR_RAILINGS.map((id) => (
                <option key={id} value={id}>
                  {t(`stair.rail.${id}`)}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {tool === "roof" && (
        <>
          <label className="field">
            <span>{t("build.f.type")}</span>
            <select value={build.roofKind} onChange={(e) => set("roofKind")(e.target.value)}>
              <option value="gable">{t("build.roof.gable")}</option>
              <option value="hip">{t("build.roof.hip")}</option>
              <option value="shed">{t("build.roof.shed")}</option>
            </select>
          </label>
          <label className="field">
            <span>{t("build.f.pitch")}</span>
            <input
              defaultValue={`${build.roofPitch}°`}
              title={t("build.pitch.hint")}
              onBlur={(e) => {
                const t = e.target.value.trim();
                const ratio = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
                const deg = ratio ? (Math.atan(Number(ratio[1]) / Number(ratio[2])) * 180) / Math.PI : parseFloat(t);
                if (deg > 0 && deg < 80) set("roofPitch")(Math.round(deg * 10) / 10);
                e.target.value = `${build.roofPitch}°`;
              }}
            />
          </label>
          <LengthInput label={t("build.f.overhang")} value={build.roofOverhang} units={units} onChange={set("roofOverhang")} />
        </>
      )}
      {tool === "door" && (
        <>
          <LengthInput label={t("build.f.width")} value={build.doorWidth} units={units} onChange={set("doorWidth")} />
          <LengthInput label={t("build.f.height")} value={build.doorHeight} units={units} onChange={set("doorHeight")} />
        </>
      )}
      {tool === "window" && (
        <>
          <LengthInput label={t("build.f.width")} value={build.windowWidth} units={units} onChange={set("windowWidth")} />
          <LengthInput label={t("build.f.height")} value={build.windowHeight} units={units} onChange={set("windowHeight")} />
          <LengthInput label={t("build.f.sill")} value={build.windowSill} units={units} onChange={set("windowSill")} />
        </>
      )}
      {tool === "column" && (
        <>
          <LengthInput label={t("build.f.size")} value={build.columnSize} units={units} onChange={set("columnSize")} />
          <LengthInput label={t("build.f.height")} value={build.columnHeight} units={units} onChange={set("columnHeight")} />
          <label className="field check">
            <input type="checkbox" checked={build.columnRound} onChange={(e) => set("columnRound")(e.target.checked)} />
            <span>{t("build.f.round")}</span>
          </label>
        </>
      )}
    </div>
  );
}

const SANDBOX_TOOLS: { id: Tool }[] = [{ id: "smoove" }, { id: "stamp" }, { id: "drape" }, { id: "flipedge" }];

/** SketchUp's Sandbox: terrain from contours or a grid, then sculpt it. */
export function Sandbox({ tool, setTool, build, setBuild, units, run, sel, onToast }: { tool: Tool; setTool: (t: Tool) => void; build: BuildSettings; setBuild: (b: BuildSettings) => void; units: string; run: Run; sel: Sel; onToast: (t: string, bad?: boolean) => void }) {
  const { t } = useLocale();
  const active = SANDBOX_TOOLS.find((b) => b.id === tool);
  const set = (k: keyof BuildSettings) => (v: unknown) => setBuild({ ...build, [k]: v });
  const contours = async () => {
    const ids = [...sel.edges, ...sel.groups];
    if (!ids.length) return onToast(t("build.sb.nocontours"), true);
    const r = await run({ cmd: "terrain_from_contours", ids, spacing: build.contourSpacing });
    if (r.ok) onToast(t("build.sb.contoursdone"));
  };
  const grid = async () => {
    const s = build.gridSize;
    const r = await run({ cmd: "terrain_grid", at: [-s / 2, -s / 2, 0], width: s, depth: s, spacing: build.gridSpacing });
    if (r.ok) onToast(t("build.sb.griddone"));
  };
  return (
    <>
      <div className="tiles build">
        <button className="tile" onClick={contours} title={t("build.sb.contours.tip")}>
          <span className="tile-art build-art">{Icons.terrain()}</span>
          <span>{t("build.sb.contours")}</span>
        </button>
        <button className="tile" onClick={grid} title={t("build.sb.scratch.tip")}>
          <span className="tile-art build-art">{Icons.terrain()}</span>
          <span>{t("build.sb.scratch")}</span>
        </button>
        {SANDBOX_TOOLS.map((b) => (
          <button key={b.id} className={`tile ${tool === b.id ? "on" : ""}`} onClick={() => setTool(tool === b.id ? "select" : b.id)} title={t(`build.sb.${b.id}.how`)}>
            <span className="tile-art build-art">{Icons[b.id as "smoove"]()}</span>
            <span>{t(`build.sb.${b.id}`)}</span>
          </button>
        ))}
      </div>
      <div className="build-options">
        {active && <p>{t(`build.sb.${active.id}.how`)}</p>}
        {tool === "smoove" && (
          <>
            <LengthInput label={t("build.f.radius")} value={build.smooveRadius} units={units} onChange={set("smooveRadius")} />
            <LengthInput label={t("build.f.height")} value={build.smooveHeight} units={units} onChange={set("smooveHeight")} />
          </>
        )}
        {tool === "stamp" && <LengthInput label={t("build.f.slope")} value={build.stampOffset} units={units} onChange={set("stampOffset")} />}
        {!active && (
          <>
            <LengthInput label={t("build.f.gridsize")} value={build.gridSize} units={units} onChange={set("gridSize")} />
            <LengthInput label={t("build.f.gridspacing")} value={build.gridSpacing} units={units} onChange={set("gridSpacing")} />
            <LengthInput label={t("build.f.contourspacing")} value={build.contourSpacing} units={units} onChange={set("contourSpacing")} />
          </>
        )}
      </div>
    </>
  );
}

// ----- Components (SketchUp's Components panel) --------------------------------
