// Live render (#297): an Enscape-style real-time view. This file is the plain logic (no WebGL): what the view
// switches on, the quality presets, the frame-time governor that keeps a big model interactive, and the sample
// pattern for the progressive refinement. The drawing itself is viewport/liverig.ts.
import type { Styles } from "./types";

export type LiveQuality = "draft" | "good" | "best";
export const LIVE_QUALITIES: LiveQuality[] = ["draft", "good", "best"];

export interface LivePreset {
  /** the sharpest the canvas gets (device pixels per CSS pixel) */
  maxDpr: number;
  /** side of the sun's shadow map */
  shadowMap: number;
  /** ambient occlusion while the camera is still */
  ao: boolean;
  /** glow round bright things while the camera is still */
  bloom: boolean;
  /** jittered samples blended once the camera stops (soft shadows, smooth edges, clean occlusion) */
  samples: number;
}

export const LIVE_PRESETS: Record<LiveQuality, LivePreset> = {
  draft: { maxDpr: 1, shadowMap: 1024, ao: false, bloom: false, samples: 4 },
  good: { maxDpr: 1.5, shadowMap: 2048, ao: true, bloom: true, samples: 16 },
  best: { maxDpr: 2, shadowMap: 4096, ao: true, bloom: true, samples: 48 },
};

/** Whether Live can run here: it draws on a desktop-class pointer and screen; a phone or tablet held by touch keeps the ordinary view. */
export function liveAvailable(): boolean {
  try {
    return !window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(pointer: fine)").matches;
  } catch {
    return true;
  }
}

export const isLiveQuality = (q: unknown): q is LiveQuality => q === "draft" || q === "good" || q === "best";
export const qualityOf = (s: Pick<Styles, "liveQuality">): LiveQuality => (isLiveQuality(s.liveQuality) ? s.liveQuality : "good");

/**
 * The look Live puts the view in. Nothing here is saved to the model or to the chosen style: it is worn over the
 * styles while Live is on (and the person's own are back the moment it is off).
 */
export function liveStyles(s: Styles): Styles {
  if (!s.live) return s;
  const preset = LIVE_PRESETS[qualityOf(s)];
  return {
    ...s,
    face: "physical",
    shadows: true,
    xray: false,
    backEdges: false,
    profiles: false,
    sketchy: false,
    extensions: false,
    checker: false,
    edges: !!s.liveEdges,
    // a drawn sky or nothing: the grey, paper and blueprint backdrops are drawing looks
    background: s.background === "sky" || s.background === "daylight" ? s.background : "daylight",
    ao: preset.ao,
  };
}

/** Whether a quality applies at all: it is capped for a model too big to keep interactive. */
export function effectiveQuality(want: LiveQuality, triangles: number): LiveQuality {
  if (triangles > 600_000) return "draft";
  if (triangles > 250_000 && want === "best") return "good";
  return want;
}

/** What 0 stops on the exposure slider means for the renderer: the sky and sun are in physical-ish units, brighter than a screen. */
export const LIVE_BASE_EXPOSURE = 0.7;

/** The exposure slider's -2..+2 stops as the renderer's multiplier. */
export const exposureOf = (s: Pick<Styles, "liveExposure">): number => 2 ** Math.max(-3, Math.min(3, s.liveExposure ?? 0));

/** How strongly the sky lights the model (the scene's environment intensity) for a sun `up` high (its direction's
 *  height, 0 at the horizon, 1 overhead). The sky's own light fades much faster than the sun's as the sun sinks, so
 *  the fill is raised for a low sun: shaded walls stay readable on a winter afternoon instead of going black. */
export const liveFill = (up: number): number => 1 + LOW_SUN_FILL * (1 - Math.min(1, Math.max(0, up) * 1.6));
const LOW_SUN_FILL = 1.8;

/** Van der Corput / Halton: a low-discrepancy sequence, so every prefix of the samples covers the pixel evenly. */
export function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = index + 1;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** Sample `i`'s sub-pixel shift of the picture, each of x and y in -0.5..0.5 pixels. */
export function pixelJitter(i: number): [number, number] {
  return [halton(i, 2) - 0.5, halton(i, 3) - 0.5];
}

/** Sample `i`'s point on the sun's disc (unit radius), for soft shadows. */
export function sunDiscJitter(i: number): [number, number] {
  const r = Math.sqrt(halton(i, 5));
  const a = 2 * Math.PI * halton(i, 7);
  return [r * Math.cos(a), r * Math.sin(a)];
}

/**
 * The picture's resolution while the camera moves. Each frame's interval is fed in; when frames run slow the canvas
 * drops to a lower scale (and comes back up when there is room), so a big model stays interactive. It never
 * changes on one slow frame, and never faster than `holdFrames` apart, so the picture does not pump.
 */
export class FrameGovernor {
  static readonly SCALES = [1, 0.75, 0.6, 0.5];
  private level = 0;
  private recent: number[] = [];
  private since = 0;
  /** the average frame time (ms) while moving, for the panel and the tests */
  avg = 0;

  constructor(
    private readonly slowMs = 38,
    private readonly fastMs = 20,
    private readonly holdFrames = 24
  ) {}

  get scale(): number {
    return FrameGovernor.SCALES[this.level];
  }

  /** A moving frame took `ms` (draw to draw). Returns the scale to use from now on. */
  moved(ms: number): number {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 1000) return this.scale; // a pause, not a frame
    this.recent.push(ms);
    if (this.recent.length > this.holdFrames) this.recent.shift();
    this.since++;
    this.avg = this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
    if (this.since >= this.holdFrames && this.recent.length >= this.holdFrames / 2) {
      if (this.avg > this.slowMs && this.level < FrameGovernor.SCALES.length - 1) this.step(1);
      else if (this.avg < this.fastMs && this.level > 0) this.step(-1);
    }
    return this.scale;
  }

  private step(by: number) {
    this.level += by;
    this.recent = [];
    this.since = 0;
  }

  reset() {
    this.level = 0;
    this.recent = [];
    this.since = 0;
    this.avg = 0;
  }
}

/** What the view tells the panel (and the dev-build tests) about the live picture. */
export interface LiveStats {
  on: boolean;
  quality: LiveQuality;
  /** samples blended so far of `total` (the picture is finished when they meet) */
  samples: number;
  total: number;
  /** the average frame time while moving, ms */
  frameMs: number;
  /** the canvas scale the governor holds while moving (1 is full) */
  scale: number;
  triangles: number;
  moving: boolean;
}
