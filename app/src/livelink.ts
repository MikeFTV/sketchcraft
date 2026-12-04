// Live link (#299): keeps an exported copy of the model up to date for a renderer that reloads files (D5 Render's
// model update, Twinmotion, Lumion, Blender). The renderer's own live protocol is not open, so this does the part we
// can: after changes settle, export the whole model again to the same file. The engine writes the file whole (a
// temporary name, then a rename), so the renderer never reads half of it. This file is the timing and the queue; the
// export itself and the clock are handed in, so the tests drive both.

export type LinkFormat = "fbx" | "glb";
export const LINK_FORMATS: { id: LinkFormat; label: string }[] = [
  { id: "fbx", label: "FBX (D5 Render, Twinmotion, Lumion, Blender)" },
  { id: "glb", label: "glTF (.glb: D5 Render, Blender)" },
];

/** A moment after the last change, not on every one. */
export const SETTLE_MS = 1500;
/** A model that takes this long to export is "big": updates wait longer, so exports never pile up. */
export const SLOW_MS = 4000;
/** Never wait more than this between a change and its export, however big the model. */
export const MAX_WAIT_MS = 60000;

export interface LinkConfig {
  format: LinkFormat;
  path: string;
}

export interface LinkStatus {
  on: boolean;
  path: string | null;
  /** an export is running now */
  busy: boolean;
  /** a change is waiting for its export */
  pending: boolean;
  /** when the last export finished, ms since the epoch */
  updatedAt: number | null;
  /** how long the last one took */
  lastMs: number | null;
  /** the wait before an export after a change settles: longer for a big model */
  waitMs: number;
  error: string | null;
  /** how many exports have gone out since it was switched on */
  count: number;
}

export interface LinkDeps {
  /** write the model to `cfg.path` (the engine's export command); resolves to an error text, or null when it worked */
  write: (cfg: LinkConfig) => Promise<string | null>;
  /** the model's revision: moves on every change, undo and redo */
  revision: () => number;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: unknown) => void;
}

/** The wait after a change settles: the settle time, or three times the last export when that is longer (so a big
 *  model exports about a quarter of the time at most), never past `MAX_WAIT_MS`. */
export function waitFor(lastMs: number | null): number {
  if (lastMs == null || lastMs < SLOW_MS / 3) return SETTLE_MS;
  return Math.min(MAX_WAIT_MS, Math.max(SETTLE_MS, Math.round(lastMs * 3)));
}

export class LiveLink {
  private cfg: LinkConfig | null = null;
  private timer: unknown = null;
  private busy = false;
  private seen = -1;
  private status: LinkStatus = LiveLink.idle();
  private listeners = new Set<(s: LinkStatus) => void>();

  constructor(private d: LinkDeps) {}

  static idle(): LinkStatus {
    return { on: false, path: null, busy: false, pending: false, updatedAt: null, lastMs: null, waitMs: SETTLE_MS, error: null, count: 0 };
  }

  get(): LinkStatus {
    return this.status;
  }

  subscribe(fn: (s: LinkStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<LinkStatus>) {
    this.status = { ...this.status, ...patch };
    for (const fn of this.listeners) fn(this.status);
  }

  /** Switch on: the first export goes out at once (so the renderer has something to import), then every settled change. */
  start(cfg: LinkConfig) {
    this.stop();
    this.cfg = cfg;
    this.seen = this.d.revision();
    this.set({ ...LiveLink.idle(), on: true, path: cfg.path, pending: true });
    void this.exportNow();
  }

  stop() {
    if (this.timer != null) this.d.clearTimer(this.timer);
    this.timer = null;
    this.cfg = null;
    this.set({ ...LiveLink.idle(), updatedAt: this.status.updatedAt });
  }

  /** The app calls this whenever its picture of the model refreshes: only a changed revision schedules an export. */
  notify() {
    if (!this.cfg) return;
    const rev = this.d.revision();
    if (rev === this.seen) return;
    this.seen = rev;
    this.schedule();
  }

  private schedule() {
    if (!this.cfg) return;
    if (this.timer != null) this.d.clearTimer(this.timer);
    this.set({ pending: true });
    // while one is running, the change waits for it: exportNow looks again when it ends
    if (this.busy) {
      this.timer = null;
      return;
    }
    this.timer = this.d.setTimer(() => {
      this.timer = null;
      void this.exportNow();
    }, this.status.waitMs);
  }

  private async exportNow() {
    const cfg = this.cfg;
    if (!cfg || this.busy) return;
    this.busy = true;
    const revBefore = this.d.revision();
    this.seen = revBefore;
    this.set({ busy: true, pending: false });
    const t0 = this.d.now();
    let error: string | null;
    try {
      error = await this.d.write(cfg);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    this.busy = false;
    if (this.cfg !== cfg) return; // switched off (or re-pointed) while it ran
    const ms = this.d.now() - t0;
    this.set({ busy: false, error, lastMs: ms, waitMs: waitFor(ms), ...(error ? {} : { updatedAt: this.d.now(), count: this.status.count + 1 }) });
    // changed while it ran: one more, after the settle time; a failed export is tried again with the next change
    if (this.d.revision() !== revBefore && !error) {
      this.seen = this.d.revision();
      this.schedule();
    }
  }
}

// ---- remembered per model: its format and destination (not that it was on: nothing writes files until it is asked) ----
const KEY = "sketchcraft.liveLink";

export function rememberedLink(model: string | null): LinkConfig | null {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Partial<LinkConfig>>;
    const c = all[model ?? ""];
    return c && (c.format === "fbx" || c.format === "glb") && typeof c.path === "string" && c.path ? { format: c.format, path: c.path } : null;
  } catch {
    return null;
  }
}

export function rememberLink(model: string | null, cfg: LinkConfig) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, LinkConfig>;
    all[model ?? ""] = cfg;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable: the choice is just not remembered */
  }
}

/** "12:03:41"-style time for the indicator. */
export const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
