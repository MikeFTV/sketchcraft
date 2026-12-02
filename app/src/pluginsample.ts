// A file field's sample (the "Use the sample" button).
import { exec } from "./engine";

/** A file field's sample: from the app's samples/ for a built-in plugin, else from the plugin's own folder (the engine reads that one file by its plain name). */
export async function sampleBlob(plugin: { id: string; builtin?: boolean }, name: string): Promise<Blob | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,40}\.[a-z0-9]{1,8}$/.test(name)) return null;
  if (plugin.builtin) {
    const r = await fetch(`${import.meta.env.BASE_URL}samples/${name}`).catch(() => null);
    return r?.ok ? await r.blob() : null;
  }
  const r = await exec({ cmd: "plugin_sample", id: plugin.id, name });
  if (!r.ok || typeof r.data !== "string") return null;
  try {
    const bin = atob(r.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes]);
  } catch {
    return null;
  }
}
