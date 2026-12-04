// The built-in materials: ready-made pictures (CC0, from ambientCG) and glass/water, grouped like SketchUp's default
// materials. Pictures live in public/textures (served from the app's own folder, so the desktop app and the /try browser
// build both have them); only the 128 px thumbnails load for browsing, and the full picture on use.
import { useEffect, useState } from "react";
import type { Scene } from "./engine";
import { useLocale } from "./locale";
import type { Run } from "./panelkit";
import { prepareImage } from "./textures";

export interface BuiltinTexture {
  id: string;
  name: string;
  category: string;
  file: string;
  thumb: string;
  /** the picture's real-world size, in metres */
  size: number;
  roughness?: number;
  metalness?: number;
  source: string;
  license: string;
}
export interface BuiltinColor {
  id: string;
  name: string;
  category: string;
  color: [number, number, number];
  roughness?: number;
  glass?: boolean;
}
export interface BuiltinIndex {
  license: string;
  categories: string[];
  textures: BuiltinTexture[];
  colors: BuiltinColor[];
}

const base = () => `${import.meta.env.BASE_URL}textures/`;
let cached: Promise<BuiltinIndex | null> | null = null;
export function loadBuiltinIndex(): Promise<BuiltinIndex | null> {
  cached ??= fetch(`${base()}index.json`)
    .then((r) => (r.ok ? (r.json() as Promise<BuiltinIndex>) : null))
    .catch(() => null);
  return cached;
}

/** What a built-in item is called in the model (and what shows in the Textures list). */
export const materialNameOf = (item: { name: string }) => item.name;

/** Make (or reuse) the model material for a built-in item; resolves to its name, or null when it can't be had. */
export async function ensureBuiltin(item: BuiltinTexture | BuiltinColor, scene: Scene, run: Run, label: string): Promise<string | null> {
  const name = "file" in item ? materialNameOf(item) : label;
  const have = scene.materials.find((m) => m.name === name);
  if ("file" in item) {
    if (have?.texture) return name;
    const res = await fetch(`${base()}${item.file}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    const img = await prepareImage(new File([blob], item.file, { type: "image/jpeg" }));
    const r = await run({ cmd: "texture", name, data: img.data, width: item.size, height: item.size * img.aspect, color: img.color });
    if (!r.ok) return null;
    if (item.roughness !== undefined || item.metalness !== undefined) await run({ cmd: "material", name, roughness: item.roughness, metalness: item.metalness });
    return name;
  }
  if (have) return name;
  const r = await run({ cmd: "material", name, color: item.color, roughness: item.roughness, glass: item.glass });
  return r.ok ? name : null;
}

export function BuiltinMaterials({
  scene,
  run,
  choose,
  onToast,
  q,
  chosen,
}: {
  scene: Scene;
  run: Run;
  /** the material is in the model: pick it up (and paint the picked faces) */
  choose: (name: string) => void;
  onToast: (t: string, bad?: boolean) => void;
  /** the search text (the Library's own box; the Materials panel has its own) */
  q: string;
  chosen: string | null;
}) {
  const { t } = useLocale();
  const [index, setIndex] = useState<BuiltinIndex | null>(null);
  useEffect(() => {
    void loadBuiltinIndex().then(setIndex);
  }, []);
  if (!index) return null;
  const needle = q.trim().toLowerCase();
  const nameOf = (i: BuiltinTexture | BuiltinColor) => ("file" in i ? i.name : t(`builtin.m.${i.id}`));
  const pick = async (i: BuiltinTexture | BuiltinColor) => {
    try {
      const existed = scene.materials.some((m) => m.name === ("file" in i ? i.name : nameOf(i)));
      const name = await ensureBuiltin(i, scene, run, nameOf(i));
      if (name) {
        choose(name);
        if (!existed) onToast(t("builtin.added").replace("{name}", () => name));
      } else onToast(t("builtin.failed").replace("{name}", () => nameOf(i)), true);
    } catch (e) {
      onToast(String(e), true);
    }
  };
  const groups = index.categories
    .map((c) => ({
      id: c,
      label: t(`builtin.cat.${c}`),
      tex: index.textures.filter((x) => x.category === c),
      col: index.colors.filter((x) => x.category === c),
    }))
    .map((g) => {
      const all = !needle || g.label.toLowerCase().includes(needle);
      return { ...g, tex: g.tex.filter((x) => all || x.name.toLowerCase().includes(needle)), col: g.col.filter((x) => all || nameOf(x).toLowerCase().includes(needle)) };
    })
    .filter((g) => g.tex.length + g.col.length > 0);
  return (
    <div className="builtin-materials" data-testid="builtin-materials">
      {groups.length === 0 && <p className="hint-text">{t("builtin.noMatch")}</p>}
      {groups.map((g) => (
        <details key={g.id} className="collection" open={needle !== ""} data-cat={g.id}>
          <summary>{g.label}</summary>
          <div className="tiles">
            {g.tex.map((x) => (
              <div key={x.id} className={`tile comp ${chosen === materialNameOf(x) ? "on" : ""}`} title={`${x.name} (${x.size} m)`}>
                <button className="tile-hit" data-material={x.id} onClick={() => void pick(x)}>
                  <span className="tile-art thumb-art">
                    <img className="thumb" src={`${base()}${x.thumb}`} alt="" loading="lazy" draggable={false} />
                  </span>
                  <span className="tile-name">{x.name}</span>
                </button>
              </div>
            ))}
            {g.col.map((x) => (
              <div key={x.id} className={`tile comp ${chosen === nameOf(x) ? "on" : ""}`} title={nameOf(x)}>
                <button className="tile-hit" data-material={x.id} onClick={() => void pick(x)}>
                  <span className="tile-art thumb-art" style={{ background: `rgb(${x.color.map((c) => Math.round(c * 255)).join(",")})` }} />
                  <span className="tile-name">{nameOf(x)}</span>
                </button>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
