import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FrameWatch } from "../src/viewport/framewatch";
import { FrameGovernor, LIVE_PRESETS, LIVE_QUALITIES, effectiveQuality, exposureOf, halton, liveFill, liveStyles, pixelJitter, qualityOf, sunDiscJitter } from "../src/viewport/live";
import type { Styles } from "../src/viewport/types";

const base: Styles = { xray: true, backEdges: true, shadows: false, edges: true, parallel: false, face: "textured", background: "paper", profiles: true, sketchy: true, extensions: true, ao: false, checker: true };

describe("live render (#297): what the view wears", () => {
  it("changes nothing while it is off", () => {
    expect(liveStyles(base)).toBe(base);
    expect(liveStyles({ ...base, live: false })).toEqual({ ...base, live: false });
  });

  it("is physically based with sun shadows, and drops the drawing looks", () => {
    const s = liveStyles({ ...base, live: true });
    expect(s.face).toBe("physical");
    expect(s.shadows).toBe(true);
    expect(s).toMatchObject({ xray: false, backEdges: false, profiles: false, sketchy: false, extensions: false, checker: false, edges: false });
    // a drawing backdrop (paper, blueprint, grey) is not a sky: Live draws daylight, and keeps a sky it was given
    expect(s.background).toBe("daylight");
    expect(liveStyles({ ...base, live: true, background: "sky" }).background).toBe("sky");
  });

  it("keeps the edges only when they are asked for", () => {
    expect(liveStyles({ ...base, live: true, liveEdges: true }).edges).toBe(true);
  });

  it("takes ambient occlusion from the quality, not from the person's own switch", () => {
    expect(liveStyles({ ...base, live: true, liveQuality: "draft", ao: true }).ao).toBe(false);
    expect(liveStyles({ ...base, live: true, liveQuality: "good" }).ao).toBe(true);
    expect(liveStyles({ ...base, live: true, liveQuality: "best" }).ao).toBe(true);
  });

  it("never alters the styles it was given", () => {
    const given = { ...base, live: true };
    const copy = JSON.stringify(given);
    liveStyles(given);
    expect(JSON.stringify(given)).toBe(copy);
  });
});

describe("live render: quality", () => {
  it("is Good unless set, and ignores nonsense", () => {
    expect(qualityOf({})).toBe("good");
    expect(qualityOf({ liveQuality: "best" })).toBe("best");
    expect(qualityOf({ liveQuality: "ultra" as never })).toBe("good");
  });

  it("steps up in samples, sharpness and shadow detail", () => {
    const p = LIVE_QUALITIES.map((q) => LIVE_PRESETS[q]);
    for (let i = 1; i < p.length; i++) {
      expect(p[i].samples).toBeGreaterThan(p[i - 1].samples);
      expect(p[i].maxDpr).toBeGreaterThanOrEqual(p[i - 1].maxDpr);
      expect(p[i].shadowMap).toBeGreaterThan(p[i - 1].shadowMap);
    }
    expect(LIVE_PRESETS.draft.ao).toBe(false);
  });

  it("caps itself on a model too big to stay interactive", () => {
    expect(effectiveQuality("best", 50_000)).toBe("best"); // a 50k-face model is fine
    expect(effectiveQuality("best", 300_000)).toBe("good");
    expect(effectiveQuality("good", 300_000)).toBe("good");
    expect(effectiveQuality("good", 900_000)).toBe("draft");
    expect(effectiveQuality("draft", 10)).toBe("draft");
  });

  it("reads the exposure slider as stops", () => {
    expect(exposureOf({})).toBe(1);
    expect(exposureOf({ liveExposure: 1 })).toBe(2);
    expect(exposureOf({ liveExposure: -1 })).toBe(0.5);
    expect(exposureOf({ liveExposure: 40 })).toBe(8);
  });
});

describe("live render: the samples that refine a still picture", () => {
  it("covers the pixel evenly, inside half a pixel each way", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 64; i++) {
      const [x, y] = pixelJitter(i);
      expect(Math.abs(x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.5);
      seen.add(`${x.toFixed(4)},${y.toFixed(4)}`);
    }
    expect(seen.size).toBe(64); // never the same sample twice
    // the first sixteen already reach every quarter of the pixel
    const quads = new Set<string>();
    for (let i = 0; i < 16; i++) {
      const [x, y] = pixelJitter(i);
      quads.add(`${Math.floor((x + 0.5) * 2)}${Math.floor((y + 0.5) * 2)}`);
    }
    expect(quads.size).toBe(4);
  });

  it("is the Halton sequence", () => {
    expect([0, 1, 2, 3].map((i) => halton(i, 2))).toEqual([0.5, 0.25, 0.75, 0.125]);
    expect(halton(0, 3)).toBeCloseTo(1 / 3);
  });

  it("puts the sun's samples on its disc", () => {
    for (let i = 0; i < 100; i++) {
      const [x, y] = sunDiscJitter(i);
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe("live render: the frame-time governor", () => {
  const feed = (g: FrameGovernor, ms: number, n: number) => {
    for (let i = 0; i < n; i++) g.moved(ms);
  };

  it("holds full resolution while frames are quick", () => {
    const g = new FrameGovernor();
    feed(g, 16, 200);
    expect(g.scale).toBe(1);
  });

  it("steps the canvas down when frames run slow, a step at a time, down to a floor", () => {
    const g = new FrameGovernor();
    feed(g, 60, 24);
    expect(g.scale).toBe(0.75);
    feed(g, 60, 24);
    expect(g.scale).toBe(0.6);
    feed(g, 60, 500);
    expect(g.scale).toBe(0.5);
  });

  it("does not react to one slow frame, or to a pause", () => {
    const g = new FrameGovernor();
    feed(g, 16, 30);
    g.moved(400); // one hitch
    expect(g.scale).toBe(1);
    g.moved(5000); // the tab was in the background: not a frame at all
    g.moved(5000);
    expect(g.scale).toBe(1);
    expect(g.avg).toBeLessThan(40);
  });

  it("comes back up when there is room", () => {
    const g = new FrameGovernor();
    feed(g, 60, 24);
    expect(g.scale).toBe(0.75);
    feed(g, 10, 30);
    expect(g.scale).toBe(1);
  });

  it("does not pump: a step needs a full window of frames after the last", () => {
    const g = new FrameGovernor();
    feed(g, 60, 24);
    const first = g.scale;
    feed(g, 10, 5);
    expect(g.scale).toBe(first);
  });

  it("starts over on reset", () => {
    const g = new FrameGovernor();
    feed(g, 60, 24);
    g.reset();
    expect(g.scale).toBe(1);
    expect(g.avg).toBe(0);
  });
});

describe("live render: the picture keeps refining without the slow beat redrawing it", () => {
  const renderer = (toneMapping = 0) => ({
    domElement: { width: 100, height: 100 },
    getPixelRatio: () => 1,
    getClearColor: (c: THREE.Color) => c.set(0xffffff),
    getClearAlpha: () => 1,
    shadowMap: { enabled: true },
    toneMapping,
    toneMappingExposure: 1,
    localClippingEnabled: false,
    clippingPlanes: [],
  });

  it("draws on the heartbeat normally, and not at all when Live asks for none", () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera();
    const w = new FrameWatch();
    expect(w.shouldDraw(0, renderer(), scene, cam)).toBe(true);
    expect(w.shouldDraw(500, renderer(), scene, cam)).toBe(false);
    expect(w.shouldDraw(1500, renderer(), scene, cam)).toBe(true); // the beat
    w.heartbeatMs = Infinity;
    expect(w.shouldDraw(9000, renderer(), scene, cam)).toBe(false);
    expect(w.shouldDraw(99999, renderer(), scene, cam)).toBe(false);
  });

  it("still sees a change: the camera moving, or the tone mapping Live turns on", () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera();
    const w = new FrameWatch(Infinity);
    expect(w.shouldDraw(0, renderer(), scene, cam)).toBe(true);
    expect(w.shouldDraw(10, renderer(), scene, cam)).toBe(false);
    cam.position.x += 1;
    expect(w.shouldDraw(20, renderer(), scene, cam)).toBe(true);
    expect(w.shouldDraw(30, renderer(), scene, cam)).toBe(false);
    expect(w.shouldDraw(40, renderer(7), scene, cam)).toBe(true);
  });
});

describe("live render: the sky's fill against the sun", () => {
  it("is plain at a high sun and raised for a low one, so winter's shaded walls stay readable", () => {
    expect(liveFill(1)).toBe(1);
    expect(liveFill(0.7)).toBe(1);
    expect(liveFill(0.3)).toBeGreaterThan(1.5);
    expect(liveFill(0)).toBeCloseTo(2.8);
    // never less light as the sun sinks
    for (let up = 0; up < 1; up += 0.05) expect(liveFill(up)).toBeGreaterThanOrEqual(liveFill(up + 0.05));
  });
});
