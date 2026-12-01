// The flipbook (#361): the frames the Trace a GIF plugin (core/plugins/giftracer/main.js) makes, found again from the
// model by their names, so a saved model brings them back with no extra storage:
//
//   board group   "Frame N board (D ms)"  on tag "Board N"   (D: how long the frame shows)
//   tracing group "Frame N"               on tag "Frame N"   (made when you start tracing the frame)
//
// Which frame is showing, and whether the boards are on, is the tags' own visibility (also saved).

import type { GroupInfo } from "./engine";

export interface FlipFrame {
  n: number;
  /** the board group's id */
  board: number;
  /** the tracing group's id, once there is one */
  trace: number | null;
  /** how long the frame shows, ms */
  delay: number;
}

const BOARD = /^Frame (\d+) board \((\d+) ms\)$/;
const TRACE = /^Frame (\d+)$/;

export const frameTag = (n: number) => `Frame ${n}`;
export const boardTag = (n: number) => `Board ${n}`;
export const traceName = (n: number) => `Frame ${n}`;

/** The most frames a flipbook has (the same as the plugin's and the engine's limit). */
export const MAX_FRAMES = 120;

/** The frames in the model, in order. Empty when it holds no flipbook. */
export function findFrames(groups: GroupInfo[]): FlipFrame[] {
  const boards = new Map<number, FlipFrame>();
  for (const g of groups) {
    const m = BOARD.exec(g.name);
    const n = m ? Number(m[1]) : 0;
    if (m && n >= 1 && n <= MAX_FRAMES && !boards.has(n)) boards.set(n, { n, board: g.id, trace: null, delay: Math.min(60_000, Math.max(20, Number(m[2]))) });
  }
  for (const g of groups) {
    const m = TRACE.exec(g.name);
    const f = m ? boards.get(Number(m[1])) : undefined;
    if (f && g.tag === frameTag(f.n) && f.trace === null) f.trace = g.id;
  }
  return [...boards.values()].sort((a, b) => a.n - b.n);
}

export interface FlipView {
  /** the frame being traced (its number) */
  cur: number;
  /** show the frame boards under your lines */
  boards: boolean;
  /** onion skin: how many frames before / after show faintly (0 or 1) */
  before: number;
  after: number;
}

/** Which frame the model is showing now: the first whose tracing or board tag is on (the first frame when none is). */
export function currentOf(frames: FlipFrame[], tags: Record<string, boolean>): number {
  const on = frames.find((f) => tags[boardTag(f.n)] !== false) ?? frames.find((f) => tags[frameTag(f.n)] !== false);
  return on?.n ?? frames[0]?.n ?? 1;
}

/** Are the boards on (any board tag shows)? */
export function boardsOn(frames: FlipFrame[], tags: Record<string, boolean>): boolean {
  return frames.some((f) => tags[boardTag(f.n)] !== false);
}

/** The tag visibility a view asks for: only the current frame's tracing (and board), plus the onion neighbours' tracing. */
export function wanted(frames: FlipFrame[], v: FlipView): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const at = frames.findIndex((f) => f.n === v.cur);
  for (const [i, f] of frames.entries()) {
    const near = (i >= at - v.before && i < at) || (i > at && i <= at + v.after);
    out[frameTag(f.n)] = i === at || near;
    out[boardTag(f.n)] = v.boards && i === at;
  }
  return out;
}

/** Only the tags whose visibility differs from the model's (a tag nobody set shows). */
export function changes(want: Record<string, boolean>, have: Record<string, boolean>): [string, boolean][] {
  return Object.entries(want).filter(([t, on]) => (have[t] !== false) !== on);
}

/** The faint colours of the onion skin: before, after (the model view colours these tags' lines). */
export const ONION_BEFORE = "#7f95c4";
export const ONION_AFTER = "#c48f7f";

/** Which tags carry the onion colours for this view: the one before and the one after the current frame. */
export function onionTags(frames: FlipFrame[], v: FlipView): { before: string[]; after: string[] } {
  const at = frames.findIndex((f) => f.n === v.cur);
  return {
    before: v.before && at > 0 ? [frameTag(frames[at - 1].n)] : [],
    after: v.after && at >= 0 && at < frames.length - 1 ? [frameTag(frames[at + 1].n)] : [],
  };
}

/** The next frame number (wrapping), going `dir` (1 forward, -1 back). */
export function step(frames: FlipFrame[], cur: number, dir: 1 | -1): number {
  if (!frames.length) return cur;
  const i = frames.findIndex((f) => f.n === cur);
  return frames[(i + dir + frames.length) % frames.length].n;
}

/** What `flipbook_export` is sent: every flipbook tag to turn off first, and per frame the tags that show. */
export function exportPlan(frames: FlipFrame[], opts: { boards: boolean; fps: number | null }): { hide: string[]; frames: { show: string[]; delay_ms: number }[]; fps?: number } {
  const hide = frames.flatMap((f) => [frameTag(f.n), boardTag(f.n)]);
  return {
    hide,
    frames: frames.map((f) => ({ show: opts.boards ? [frameTag(f.n), boardTag(f.n)] : [frameTag(f.n)], delay_ms: f.delay })),
    ...(opts.fps ? { fps: opts.fps } : {}),
  };
}

/** The frame rate the GIF's own timing comes to (frames per second over the whole run), for the export dialog. */
export function gifFps(frames: FlipFrame[]): number {
  const total = frames.reduce((t, f) => t + f.delay, 0);
  return total > 0 ? Math.round((frames.length * 10000) / total) / 10 : 10;
}

/** Parse a typed frame rate: 1 to 60, or null when it isn't one. */
export function parseFps(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return Number.isFinite(n) && n >= 1 && n <= 60 ? n : null;
}

/** The engine closes any batch after 150 s and an app batch that goes quiet after 30 s; the Play batch is renewed well before. */
export const PLAY_RENEW_MS = 100_000;
export const PLAY_QUIET_MS = 25_000;

export type Playback = (() => Promise<void>) & {
  /** Call before each frame is shown. When the batch is old (or has gone quiet) it is renewed: `restore` puts the model back
   *  as Play found it first, so the batch that ends changed nothing and leaves no undo step (the caller then shows its frame
   *  again). True when it was renewed. */
  renew(restore: () => Promise<void>): Promise<boolean>;
};

type Run = (cmd: Record<string, unknown>) => Promise<{ ok?: boolean; batch?: unknown }>;

/** Playing a flipbook only shows frames, so the whole run is one batch: one undo step at most, however long it plays. A long
 *  Play renews its batch (see `PLAY_RENEW_MS`) so the engine never closes it behind our back and the rest becomes undo steps.
 *  Edits the person makes while it plays join the batch (one Undo takes them with the visibility changes).
 *  Returns what ends it (call once the last frame change has finished). */
export async function beginPlayback(run: Run, now: () => number = Date.now): Promise<Playback> {
  let b = await run({ cmd: "begin_batch" });
  let since = now();
  let last = since;
  const close = async () => {
    if (b && b.ok) await run(typeof b.batch === "number" ? { cmd: "end_batch", id: b.batch } : { cmd: "end_batch" });
  };
  const fn = (async () => close()) as Playback;
  fn.renew = async (restore) => {
    const t = now();
    const old = t - since >= PLAY_RENEW_MS;
    const quiet = t - last >= PLAY_QUIET_MS;
    last = t;
    if (!old && !quiet) return false;
    // an old batch is put back as it was so it is dropped; a quiet one the engine may have closed already
    if (old && !quiet) await restore();
    await close();
    b = await run({ cmd: "begin_batch" });
    since = last = now();
    return true;
  };
  return fn;
}
