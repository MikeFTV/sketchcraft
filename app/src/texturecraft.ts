// Paint in TextureCraft: send the selection to TextureCraft as a GLB with UVs, and take the textures it exports back as
// the object's material (#395). The folder, the launch and the reading of the exported pictures are the desktop side's
// (src-tauri/src/texturecraft.rs); this decides what to send, and applies what comes back as one Undo step.
//
// The selection first gets a picture of its own when it has none that is a clean layout (unwrapped if needed, its
// look baked in), exactly as "Edit texture in PhotoCraft" does, so the GLB carries UVs. Back: the base colour becomes
// that picture, and the packed map's mean roughness and metallic become the material's Finish. A normal map has no place
// in SketchCraft's materials, so it stays in the folder and the toast says so.
import { invoke } from "@tauri-apps/api/core";
import type { Reply, Scene } from "./engine";

type Sel = { faces: number[]; groups: number[]; instances?: number[] };
export type Run = (cmd: Record<string, unknown>) => Promise<Reply>;
type Say = (text: string, bad?: boolean) => void;
type Tr = (id: string) => string;

/** What the flow needs from the app; the real ones are passed by App.tsx, tests pass their own. */
export interface Io {
  run: Run;
  reload: () => Promise<Scene>;
  say: Say;
  t: Tr;
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

/** How often an export is looked for, and for how long after opening. */
export const POLL_MS = 2000;
export const WATCH_MS = 4 * 60 * 60 * 1000;

/** The groups inside the selected groups too (a nested group's faces belong to the object). */
function groupsUnder(scene: Pick<Scene, "groups">, roots: number[]): Set<number> {
  const all = new Set(roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of scene.groups) {
      if (g.parent != null && all.has(g.parent) && !all.has(g.id)) {
        all.add(g.id);
        grew = true;
      }
    }
  }
  return all;
}

/** The faces the selection holds: named faces, and the faces of the named groups (and groups inside them). */
export function selectedFaces(scene: Pick<Scene, "faces" | "groups">, sel: Sel) {
  const groups = groupsUnder(scene, sel.groups);
  const faces = new Set(sel.faces);
  return scene.faces.filter((f) => faces.has(f.id) || (f.group != null && groups.has(f.group)));
}

/** The folder name for the object: the first selected group's or component's name, else "model". */
export function objectName(scene: Pick<Scene, "groups" | "instances">, sel: Sel): string {
  const g = scene.groups.find((x) => sel.groups.includes(x.id));
  if (g?.name) return g.name;
  const i = scene.instances.find((x) => (sel.instances ?? []).includes(x.id));
  return i?.name || "model";
}

/** The picture material the whole selection already wears, when every selected face wears the same one. */
export function sharedPicture(scene: Pick<Scene, "faces" | "groups" | "materials">, sel: Sel): string | null {
  const faces = selectedFaces(scene, sel);
  if (!faces.length) return null;
  const first = faces[0].material;
  if (!first || faces.some((f) => f.material !== first)) return null;
  return scene.materials.find((m) => m.name === first)?.texture ? first : null;
}

/** The commands that apply what came back: one batch, so it is one Undo step. */
export function applyCommands(material: string, back: { base: string; roughness?: number | null; metalness?: number | null }): Record<string, unknown>[] {
  const cmds: Record<string, unknown>[] = [{ cmd: "texture", name: material, data: back.base }];
  const unit = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? Math.min(1, Math.max(0, Math.round(x * 100) / 100)) : null);
  const roughness = unit(back.roughness);
  const metalness = unit(back.metalness);
  if (roughness !== null || metalness !== null) {
    const m: Record<string, unknown> = { cmd: "material", name: material };
    if (roughness !== null) m.roughness = roughness;
    if (metalness !== null) m.metalness = metalness;
    cmds.push(m);
  }
  return cmds;
}

/** Run commands as one Undo step (a batch the engine refused to open is not ended: they then run one by one). */
export async function runAsOneStep(run: Run, cmds: Record<string, unknown>[]): Promise<boolean> {
  const opened = cmds.length > 1 ? await run({ cmd: "begin_batch" }) : null;
  const b = opened && opened.ok !== false ? opened : null;
  let ok = true;
  for (const c of cmds) {
    const r = await run(c);
    if (!r.ok) ok = false;
  }
  if (b) await run(typeof b.batch === "number" ? { cmd: "end_batch", id: b.batch } : { cmd: "end_batch" });
  return ok;
}

const watchers = new Map<string, number>();

/** Stop watching every object (a new or reopened model). */
export function stopWatching() {
  for (const id of watchers.values()) window.clearInterval(id);
  watchers.clear();
}

const call = <T>(io: Io, cmd: string, args?: Record<string, unknown>): Promise<T> => (io.invoke ?? invoke)(cmd, args) as Promise<T>;

/** Is TextureCraft installed? (False off the desktop app.) */
export async function textureCraftFound(io?: Pick<Io, "invoke">): Promise<boolean> {
  try {
    return (await ((io?.invoke ?? invoke) as <T>(c: string) => Promise<T>)<boolean>("texturecraft_status")) === true;
  } catch {
    return false;
  }
}

/** Tools › Paint in TextureCraft…: for the selection (`ids` of faces, groups, components). */
export async function paintInTextureCraft(io: Io, scene: Scene, ids: number[], sel: Sel) {
  const { run, say, t } = io;
  if (!ids.length) return say(t("tc.none"), true);
  const name = objectName(scene, sel);

  // UVs and a picture to paint on: the one the selection already wears when it is a clean layout, else a new one
  let material = sharedPicture(scene, sel);
  if (material) {
    const status = await run({ cmd: "texture_paint_status", faces: ids });
    if (!status.ok || status.paintable !== true) material = null;
  }
  if (!material) {
    const r = await run({ cmd: "texture_paint_new", faces: ids, size: 2048, unwrap: true, base: "material" });
    if (!r.ok) return;
    material = String(r.material);
    const fresh = await io.reload();
    if (!fresh.materials.find((x) => x.name === material)?.texture) return say(t("tc.nopicture"), true);
  }

  let place: { glb: string };
  try {
    place = await call(io, "texturecraft_prepare", { name });
  } catch (e) {
    return say(String(e), true);
  }
  const written = await run({ cmd: "export_glb", path: place.glb, only: ids });
  if (!written.ok) return;

  let opened: { since: number; project: boolean };
  try {
    opened = await call(io, "texturecraft_open", { name });
  } catch (e) {
    return say(String(e).includes("texturecraft-missing") ? t("tc.missing") : String(e), true);
  }
  say(t(opened.project ? "tc.reopened" : "tc.opened").replace("{name}", () => name));
  watch(io, name, material, opened.since);
}

interface Back {
  modified: number;
  base?: string;
  roughness?: number | null;
  metalness?: number | null;
  normal?: string | null;
}

function watch(io: Io, name: string, material: string, since: number) {
  const key = `${name}\u0000${material}`;
  if (watchers.has(key)) window.clearInterval(watchers.get(key));
  const started = Date.now();
  let last = since;
  let busy = false;
  let lastError = "";
  const id = window.setInterval(async () => {
    if (busy) return;
    if (Date.now() - started > WATCH_MS) {
      window.clearInterval(id);
      watchers.delete(key);
      return;
    }
    busy = true;
    try {
      const r = await call<Back>(io, "texturecraft_poll", { name, material, since: last });
      lastError = "";
      if (r.base) {
        last = r.modified;
        if (await runAsOneStep(io.run, applyCommands(material, { base: r.base, roughness: r.roughness, metalness: r.metalness }))) {
          let text = io.t("tc.back").replace("{name}", () => material);
          if (r.roughness != null || r.metalness != null) text += ` ${io.t("tc.finish")}`;
          if (r.normal) text += ` ${io.t("tc.normal").replace("{file}", () => String(r.normal))}`;
          io.say(text);
        }
      }
    } catch (e) {
      // say a problem once, not on every look
      if (String(e) !== lastError) io.say(String(e), true);
      lastError = String(e);
    } finally {
      busy = false;
    }
  }, POLL_MS);
  watchers.set(key, id);
}
