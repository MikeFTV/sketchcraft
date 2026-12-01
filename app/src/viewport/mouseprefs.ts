// Mouse & trackpad settings (#402): what each gesture over the 3D view does, in presets or one by one.
// Which device a wheel event came from is still read in wheel.ts; this says what that device's gesture does.
// Saved as one JSON value; the old View › Scroll wheel value (#232) is the `device` field and is still written
// under its old key, so older builds and saved settings keep working.

import { WHEEL_MODES, type WheelKind, type WheelMode } from "./wheel";

export type ScrollAction = "zoom" | "orbit" | "pan";
export type PinchAction = "zoom" | "off";
export type DragAction = "orbit" | "pan" | "none";

export interface ScrollSet {
  /** scroll with no key held */
  plain: ScrollAction;
  /** Shift + scroll */
  shift: ScrollAction;
  /** Ctrl or ⌘ + scroll (Ctrl on a trackpad is a pinch, so there it is ⌘ only) */
  mod: ScrollAction;
}

export interface MousePrefs {
  /** View › Scroll wheel: tell mouse from trackpad by the events (auto), or say */
  device: WheelMode;
  /** a mouse wheel */
  wheel: ScrollSet;
  /** a trackpad's two-finger scroll */
  swipe: ScrollSet;
  pinch: PinchAction;
  middle: DragAction;
  shiftMiddle: DragAction;
  /** a right-drag; a right click still opens the menu */
  right: DragAction;
  /** 0.25 to 3, 1 is as it was */
  zoomSpeed: number;
  invertZoom: boolean;
  zoomToCursor: boolean;
}

export const SPEED_RANGE: readonly [number, number] = [0.25, 3];

export const PRESET_IDS = ["sketchcraft", "sketchup", "blender", "creabim"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

const set = (plain: ScrollAction, shift: ScrollAction, mod: ScrollAction = plain): ScrollSet => ({ plain, shift, mod });

/** SketchCraft's way from the start: a wheel zooms, a trackpad swipe orbits (Shift pans), middle-drag orbits */
const DEFAULTS: Omit<MousePrefs, "device"> = {
  wheel: set("zoom", "zoom"),
  swipe: set("orbit", "pan"),
  pinch: "zoom",
  middle: "orbit",
  shiftMiddle: "pan",
  right: "pan",
  zoomSpeed: 1,
  invertZoom: false,
  zoomToCursor: true,
};

/** A preset: everything but `device` (which stays as the person set it) */
export const PRESETS: Record<PresetId, Omit<MousePrefs, "device">> = {
  sketchcraft: DEFAULTS,
  // SketchUp: scroll zooms (also on a trackpad), Shift+scroll pans, middle-drag orbits, Shift+middle pans
  sketchup: { ...DEFAULTS, wheel: set("zoom", "zoom"), swipe: set("zoom", "pan"), right: "none" },
  blender: {
    ...DEFAULTS,
    wheel: set("zoom", "pan", "pan"),
    swipe: set("orbit", "pan", "zoom"),
    right: "none",
    zoomToCursor: false,
  },
  // CreaBIM: the wheel zooms, middle-drag orbits, right-drag or Shift+middle pans, right click opens the menu
  creabim: { ...DEFAULTS, wheel: set("zoom", "zoom"), swipe: set("zoom", "pan"), right: "pan" },
};

export const defaultPrefs = (device: WheelMode = "auto"): MousePrefs => ({ device, ...clone(DEFAULTS) });

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Apply a preset, keeping the device setting. */
export const withPreset = (p: MousePrefs, id: PresetId): MousePrefs => ({ device: p.device, ...clone(PRESETS[id]) });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The preset these settings are (ignoring the device), or null for a mix of the person's own. */
export function presetOf(p: MousePrefs): PresetId | null {
  const { device: _device, ...rest } = p;
  return PRESET_IDS.find((id) => same(rest, PRESETS[id])) ?? null;
}

const SCROLL: readonly ScrollAction[] = ["zoom", "orbit", "pan"];
const DRAG: readonly DragAction[] = ["orbit", "pan", "none"];

function scrollSet(v: unknown, fallback: ScrollSet): ScrollSet {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pick = (k: keyof ScrollSet) => (SCROLL.includes(o[k] as ScrollAction) ? (o[k] as ScrollAction) : fallback[k]);
  return { plain: pick("plain"), shift: pick("shift"), mod: pick("mod") };
}

/** Make saved or typed-in values safe: anything unknown falls back to the default. */
export function cleanPrefs(v: unknown, device: WheelMode = "auto"): MousePrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const d = DEFAULTS;
  const drag = (k: "middle" | "shiftMiddle" | "right") => (DRAG.includes(o[k] as DragAction) ? (o[k] as DragAction) : d[k]);
  const speed = typeof o.zoomSpeed === "number" && Number.isFinite(o.zoomSpeed) ? Math.min(SPEED_RANGE[1], Math.max(SPEED_RANGE[0], o.zoomSpeed)) : d.zoomSpeed;
  return {
    device: (WHEEL_MODES as readonly string[]).includes(o.device as string) ? (o.device as WheelMode) : device,
    wheel: scrollSet(o.wheel, d.wheel),
    swipe: scrollSet(o.swipe, d.swipe),
    pinch: o.pinch === "off" ? "off" : "zoom",
    middle: drag("middle"),
    shiftMiddle: drag("shiftMiddle"),
    right: drag("right"),
    zoomSpeed: speed,
    invertZoom: typeof o.invertZoom === "boolean" ? o.invertZoom : d.invertZoom,
    zoomToCursor: typeof o.zoomToCursor === "boolean" ? o.zoomToCursor : d.zoomToCursor,
  };
}

export const MOUSE_PREFS_KEY = "sketchcraft.mouse";
/** the 0.3.12 setting, still written so the two stay in step */
export const LEGACY_WHEEL_KEY = "sketchcraft.wheel";

type Read = (key: string) => string | null;

/**
 * The saved settings. No new value yet: build them from the old Scroll wheel value (Auto, Mouse or Trackpad), so
 * what someone chose before keeps working the same. A new value whose device disagrees with a later change to the
 * old key (an older build was run in between) takes the old key's device.
 */
export function loadPrefs(read: Read): MousePrefs {
  const legacyRaw = read(LEGACY_WHEEL_KEY);
  const legacy: WheelMode = (WHEEL_MODES as readonly string[]).includes(legacyRaw ?? "") ? (legacyRaw as WheelMode) : "auto";
  const raw = read(MOUSE_PREFS_KEY);
  if (raw == null) return defaultPrefs(legacy);
  try {
    const p = cleanPrefs(JSON.parse(raw), legacy);
    return legacyRaw != null ? { ...p, device: legacy } : p;
  } catch {
    return defaultPrefs(legacy);
  }
}

export function savePrefs(p: MousePrefs, write: (key: string, value: string) => void) {
  write(MOUSE_PREFS_KEY, JSON.stringify(p));
  write(LEGACY_WHEEL_KEY, p.device);
}

// ------------------------------------------------------------------ what a wheel event does

type WheelLike = { shiftKey: boolean; ctrlKey: boolean; metaKey?: boolean; deltaMode: number; deltaX: number; deltaY: number };

export type Gesture =
  | { type: "zoom"; /** natural log of the distance change: above 0 moves away */ amount: number }
  | { type: "orbit"; dx: number; dy: number }
  | { type: "pan"; dx: number; dy: number };

/** pixels per line or page step, so a wheel's steps turn and pan by about what a swipe's pixels do */
const lineSize = (mode: number) => (mode === 1 ? 16 : mode === 2 ? 400 : 1);

const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);

/**
 * What one wheel event does, once wheel.ts has said what sent it. `null`: nothing (pinch turned off, or no movement).
 * A mouse notch zooms by a fixed step; a pinch or a trackpad's scroll zooms by how far it went.
 */
export function wheelGesture(e: WheelLike, kind: WheelKind, p: MousePrefs): Gesture | null {
  let action: ScrollAction;
  if (kind === "pinch") {
    if (p.pinch === "off") return null;
    action = "zoom";
  } else {
    const s = kind === "mouse" ? p.wheel : p.swipe;
    const mod = e.metaKey || (e.ctrlKey && kind === "mouse");
    action = mod ? s.mod : e.shiftKey ? s.shift : s.plain;
  }
  const px = lineSize(e.deltaMode);
  const dx = e.deltaX * px;
  const dy = e.deltaY * px;
  if (action === "orbit") return { type: "orbit", dx, dy };
  if (action === "pan") return { type: "pan", dx, dy };
  // zoom: Shift on a mouse turns the wheel sideways on some systems, so either axis will do
  const dir = p.invertZoom ? -1 : 1;
  const along = dy || dx;
  if (!along) return null;
  const amount = kind === "pinch" ? along * 0.012 : kind === "mouse" ? sign(along) * 0.12 : along * 0.005;
  return { type: "zoom", amount: amount * p.zoomSpeed * dir };
}

// ------------------------------------------------------------------ mouse buttons

export type OrbitMouse = "rotate" | "pan" | null;

/**
 * What to hand OrbitControls for a button's action. It swaps rotate and pan when Shift, Ctrl or ⌘ is down, so to get
 * the action asked for with a key held, hand it the other one.
 */
export function dragFor(action: DragAction, keyDown: boolean): OrbitMouse {
  if (action === "none") return null;
  const rotate = action === "orbit";
  return rotate !== keyDown ? "rotate" : "pan";
}

/** What a button does with or without Shift. The right button has no Shift variant of its own. */
export function buttonAction(p: MousePrefs, button: 1 | 2, shift: boolean): DragAction {
  if (button === 2) return p.right;
  return shift ? p.shiftMiddle : p.middle;
}

// ------------------------------------------------------------------ the one-time hint

export const HINT_KEY = "sketchcraft.mouseHint";

/**
 * Show the "two-finger scroll orbits" note? Once: when Auto has decided it is a trackpad and its scroll orbited,
 * with a mouse (or trackpad) the person can still change, never on a touch-only device.
 */
export function shouldShowHint(o: { prefs: MousePrefs; kind: WheelKind; gesture: Gesture | null; seen: boolean; touchOnly: boolean }): boolean {
  return !o.seen && !o.touchOnly && o.prefs.device === "auto" && o.kind === "trackpad" && o.gesture?.type === "orbit";
}

/** A phone or tablet with no mouse or trackpad to speak of: the hint is for desktops. */
export function touchOnly(): boolean {
  try {
    return window.matchMedia("(any-pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
  } catch {
    return false;
  }
}
