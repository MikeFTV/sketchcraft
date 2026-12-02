// Mouse & trackpad settings (#402): what a wheel event does under each preset, the middle and right buttons, the
// old Scroll wheel value carried over, and the hint that is shown once.
import { describe, expect, it } from "vitest";
import {
  buttonAction,
  cleanPrefs,
  defaultPrefs,
  dragFor,
  HINT_KEY,
  LEGACY_WHEEL_KEY,
  loadPrefs,
  MOUSE_PREFS_KEY,
  presetOf,
  PRESET_IDS,
  savePrefs,
  shouldShowHint,
  wheelGesture,
  withPreset,
  type MousePrefs,
} from "../src/viewport/mouseprefs";
import { newWheelMemory, wheelKind } from "../src/viewport/wheel";

const ev = (deltaY: number, o: { deltaX?: number; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; deltaMode?: number } = {}) => ({
  deltaY,
  deltaX: o.deltaX ?? 0,
  shiftKey: !!o.shiftKey,
  ctrlKey: !!o.ctrlKey,
  metaKey: !!o.metaKey,
  deltaMode: o.deltaMode ?? 0,
});
const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { read: (k: string) => m.get(k) ?? null, write: (k: string, v: string) => void m.set(k, v), m };
};

describe("mouse settings: what a wheel event does", () => {
  it("default: a wheel notch zooms, a swipe orbits, Shift+swipe pans, a pinch zooms (as before)", () => {
    const p = defaultPrefs();
    expect(wheelGesture(ev(100), "mouse", p)).toEqual({ type: "zoom", amount: 0.12 });
    expect(wheelGesture(ev(-100), "mouse", p)).toEqual({ type: "zoom", amount: -0.12 });
    expect(wheelGesture(ev(10, { deltaX: 4 }), "trackpad", p)).toEqual({ type: "orbit", dx: 4, dy: 10 });
    expect(wheelGesture(ev(10, { deltaX: 4, shiftKey: true }), "trackpad", p)).toEqual({ type: "pan", dx: 4, dy: 10 });
    const pinch = wheelGesture(ev(5, { ctrlKey: true }), "pinch", p);
    expect(pinch?.type === "zoom" && pinch.amount).toBeCloseTo(0.06);
    // Shift on a mouse turns the wheel sideways: still a zoom step
    expect(wheelGesture(ev(0, { deltaX: 100, shiftKey: true }), "mouse", p)).toEqual({ type: "zoom", amount: 0.12 });
  });

  it("SketchUp: two-finger scroll zooms, Shift+scroll pans", () => {
    const p = withPreset(defaultPrefs(), "sketchup");
    const g = wheelGesture(ev(20), "trackpad", p);
    expect(g?.type).toBe("zoom");
    expect(g?.type === "zoom" && g.amount).toBeCloseTo(0.1);
    expect(wheelGesture(ev(20, { shiftKey: true }), "trackpad", p)).toEqual({ type: "pan", dx: 0, dy: 20 });
    expect(wheelGesture(ev(100), "mouse", p)?.type).toBe("zoom");
  });

  it("Blender: Shift or Ctrl+wheel pans, two-finger scroll orbits, ⌘+scroll zooms on a trackpad", () => {
    const p = withPreset(defaultPrefs(), "blender");
    expect(wheelGesture(ev(100, { shiftKey: true }), "mouse", p)?.type).toBe("pan");
    expect(wheelGesture(ev(100, { ctrlKey: true }), "mouse", p)?.type).toBe("pan");
    expect(wheelGesture(ev(10), "trackpad", p)?.type).toBe("orbit");
    expect(wheelGesture(ev(10, { metaKey: true }), "trackpad", p)?.type).toBe("zoom");
    expect(p.zoomToCursor).toBe(false);
  });

  it("zoom speed and invert scale and flip the step", () => {
    const p: MousePrefs = { ...defaultPrefs(), zoomSpeed: 2, invertZoom: true };
    expect(wheelGesture(ev(100), "mouse", p)).toEqual({ type: "zoom", amount: -0.24 });
  });

  it("a pinch can be turned off; a line-step wheel is stepped like a notch and orbits by lines", () => {
    const p: MousePrefs = { ...defaultPrefs(), pinch: "off" };
    expect(wheelGesture(ev(5, { ctrlKey: true }), "pinch", p)).toBeNull();
    const o: MousePrefs = { ...defaultPrefs(), wheel: { plain: "orbit", shift: "zoom", mod: "zoom" } };
    expect(wheelGesture(ev(3, { deltaMode: 1 }), "mouse", o)).toEqual({ type: "orbit", dx: 0, dy: 48 });
  });

  it("no movement does nothing", () => {
    expect(wheelGesture(ev(0), "mouse", defaultPrefs())).toBeNull();
  });

  it("Ctrl on a mouse (Mouse setting or line steps) is a key held, not a pinch; on a trackpad it is still a pinch", () => {
    const mem = newWheelMemory();
    expect(wheelKind(ev(100, { ctrlKey: true }), "mouse", 0, mem)).toBe("mouse");
    expect(wheelKind(ev(3, { ctrlKey: true, deltaMode: 1 }), "auto", 100, newWheelMemory())).toBe("mouse");
    expect(wheelKind(ev(5, { ctrlKey: true }), "auto", 200, newWheelMemory())).toBe("pinch");
    expect(wheelKind(ev(5, { ctrlKey: true }), "trackpad", 300, newWheelMemory())).toBe("pinch");
  });
});

describe("mouse settings: presets", () => {
  it("each preset is recognised, and any change makes it custom", () => {
    for (const id of PRESET_IDS) {
      const p = withPreset(defaultPrefs("mouse"), id);
      expect(presetOf(p)).toBe(id);
      expect(p.device).toBe("mouse"); // a preset leaves the device alone
      expect(presetOf({ ...p, zoomSpeed: 1.5 })).toBeNull();
    }
  });

  it("the default preset is today's behaviour", () => {
    expect(presetOf(defaultPrefs())).toBe("sketchcraft");
  });

  it("buttons: SketchUp has no right-drag, CreaBIM pans with it", () => {
    expect(withPreset(defaultPrefs(), "sketchup").right).toBe("none");
    expect(withPreset(defaultPrefs(), "creabim").right).toBe("pan");
    const p = defaultPrefs();
    expect(buttonAction(p, 1, false)).toBe("orbit");
    expect(buttonAction(p, 1, true)).toBe("pan");
    expect(buttonAction(p, 2, true)).toBe("pan");
  });

  it("dragFor hands OrbitControls the other action while a key is down (it swaps them)", () => {
    expect(dragFor("orbit", false)).toBe("rotate");
    expect(dragFor("pan", false)).toBe("pan");
    expect(dragFor("pan", true)).toBe("rotate");
    expect(dragFor("orbit", true)).toBe("pan");
    expect(dragFor("none", true)).toBeNull();
  });
});

describe("mouse settings: saved values and the old Scroll wheel setting", () => {
  it("nothing saved: the defaults, Auto", () => {
    expect(loadPrefs(store().read)).toEqual(defaultPrefs("auto"));
  });

  it("an old saved Mouse or Trackpad keeps behaving the same", () => {
    const mouse = loadPrefs(store({ [LEGACY_WHEEL_KEY]: "mouse" }).read);
    expect(mouse.device).toBe("mouse");
    expect(presetOf(mouse)).toBe("sketchcraft");
    expect(loadPrefs(store({ [LEGACY_WHEEL_KEY]: "trackpad" }).read).device).toBe("trackpad");
    expect(loadPrefs(store({ [LEGACY_WHEEL_KEY]: "junk" }).read).device).toBe("auto");
    // old Mouse: every scroll zooms, also a sideways one; old Trackpad: every straight swipe orbits
    expect(wheelKind(ev(4, { deltaX: 3 }), mouse.device, 0, newWheelMemory())).toBe("mouse");
  });

  it("saving writes both the new value and the old key; a reload gives the same settings back", () => {
    const s = store();
    const p = { ...withPreset(defaultPrefs("trackpad"), "sketchup"), zoomSpeed: 1.75 };
    savePrefs(p, s.write);
    expect(s.m.get(LEGACY_WHEEL_KEY)).toBe("trackpad");
    expect(loadPrefs(s.read)).toEqual(p);
  });

  it("the old key changed after (an older build ran): its device wins", () => {
    const s = store();
    savePrefs(withPreset(defaultPrefs("auto"), "sketchup"), s.write);
    s.m.set(LEGACY_WHEEL_KEY, "mouse");
    const p = loadPrefs(s.read);
    expect(p.device).toBe("mouse");
    expect(presetOf(p)).toBe("sketchup");
  });

  it("garbage in the saved value falls back, field by field", () => {
    expect(loadPrefs(store({ [MOUSE_PREFS_KEY]: "{not json" }).read)).toEqual(defaultPrefs("auto"));
    const p = cleanPrefs({ wheel: { plain: "fly", shift: "pan" }, middle: 7, zoomSpeed: 99, invertZoom: "yes", pinch: "off" });
    expect(p.wheel).toEqual({ plain: "zoom", shift: "pan", mod: "zoom" });
    expect(p.middle).toBe("orbit");
    expect(p.zoomSpeed).toBe(3);
    expect(p.invertZoom).toBe(false);
    expect(p.pinch).toBe("off");
    expect(cleanPrefs({ zoomSpeed: NaN }).zoomSpeed).toBe(1);
  });
});

describe("mouse settings: the one-time hint", () => {
  const orbit = { type: "orbit" as const, dx: 1, dy: 1 };
  const base = { prefs: defaultPrefs(), kind: "trackpad" as const, gesture: orbit, seen: false, touchOnly: false };

  it("shows when Auto reads a trackpad and its scroll orbits", () => {
    expect(shouldShowHint(base)).toBe(true);
  });

  it("not again once seen, never on touch-only devices", () => {
    expect(shouldShowHint({ ...base, seen: true })).toBe(false);
    expect(shouldShowHint({ ...base, touchOnly: true })).toBe(false);
  });

  it("not when the person chose the device, when it zooms or pans, or for a mouse", () => {
    expect(shouldShowHint({ ...base, prefs: defaultPrefs("trackpad") })).toBe(false);
    expect(shouldShowHint({ ...base, prefs: withPreset(defaultPrefs(), "sketchup"), gesture: { type: "zoom", amount: 0.1 } })).toBe(false);
    expect(shouldShowHint({ ...base, gesture: { type: "pan", dx: 1, dy: 1 } })).toBe(false);
    expect(shouldShowHint({ ...base, kind: "mouse" })).toBe(false);
  });

  it("the key is the one the viewport stores, so it shows once across launches", () => {
    const s = store();
    const once = () => {
      const show = shouldShowHint({ ...base, seen: s.read(HINT_KEY) != null });
      if (show) s.write(HINT_KEY, "1");
      return show;
    };
    expect([once(), once(), once()]).toEqual([true, false, false]);
  });
});
