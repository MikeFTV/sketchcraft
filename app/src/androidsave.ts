// Android: Save, Save As and the exports write where the person chose (#418).
//
// Android's file picker answers a Save with a content:// URI, never a path, and the engine can only write paths. So a save
// is staged: the picker is shown first, the engine then writes into a staging file in the app's own cache (a real path),
// and once the command succeeds the shell copies that file's bytes into the picked document (src-tauri/src/export_uri.rs).
// The page gets no file permission for this: the shell accepts only a file it staged and only a content:// target.
import { invoke } from "@tauri-apps/api/core";
import { resolveLanguage, translate } from "./locale";

/** staging path the engine will write -> the content:// document the person picked */
const pending = new Map<string, string>();

/** Android has no MIME type for most of our extensions; a filter with none leaves the system picker empty-handed (the
 *  save dialog then only offers Downloads), so say what the file is, or "any file". */
const MIME: Record<string, string> = {
  png: "image/png", pdf: "application/pdf", csv: "text/csv", mp4: "video/mp4", gif: "image/gif", zip: "application/zip",
  svg: "image/svg+xml", json: "application/json", txt: "text/plain",
};
export const mimeFor = (ext: string): string => MIME[ext.toLowerCase()] ?? "application/octet-stream";

export type Picker = (opts: { defaultPath: string; filters: { name: string; extensions: string[] }[] }) => Promise<string | null>;

/** Show the system's Save picker; the path the engine should write to (staged), or null when the person cancelled.
 *  `pick` is the dialog plugin's save(). */
export async function pickSaveAndroid(defaultName: string, ext: string, label: string, pick: Picker): Promise<string | null> {
  const name = defaultName.split("/").pop() || `model.${ext}`;
  const named = name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? name : `${name}.${ext}`;
  const uri = await pick({ defaultPath: named, filters: [{ name: label, extensions: [mimeFor(ext)] }] });
  if (!uri) return null;
  const path = await invoke<string>("export_stage", { name: named });
  pending.set(path, uri);
  return path;
}

const say = (id: string) => {
  let preference: string | null = null;
  try {
    preference = localStorage.getItem("sketchcraft.language");
  } catch {
    /* storage unavailable: the phone's own language */
  }
  return translate(resolveLanguage(preference, navigator.language), id);
};

/** A command that took a staged path has just answered: copy what it wrote to the picked document (it worked), or drop
 *  the staged file (it did not). The reply comes back with `ok: false` and a plain error if the copy fails. */
export async function settleSaves<T extends { ok: boolean; error?: string }>(cmd: Record<string, unknown>, reply: T): Promise<T> {
  if (pending.size === 0) return reply;
  const mine = Object.values(cmd).filter((v): v is string => typeof v === "string" && pending.has(v));
  let out = reply;
  for (const path of mine) {
    const uri = pending.get(path)!;
    pending.delete(path);
    if (!reply.ok) {
      await invoke("export_discard", { src: path }).catch(() => {});
      continue;
    }
    try {
      await invoke("export_deliver", { src: path, uri });
    } catch (e) {
      out = { ...out, ok: false, error: say("files.androidSaveFailed").replace("{error}", () => String(e)) };
    }
  }
  return out;
}

/** Was this path staged here (so the file is not at a place of its own, and ⌘S has nothing to write to)? */
export const isStagedPath = (p: string | null | undefined) => !!p && /\/exports\/[0-9a-f]+\/[^/]+$/.test(p);
