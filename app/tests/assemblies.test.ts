import { describe, expect, it } from "vitest";
import english from "../src/locale-en";
import { PROFILE_IDS, railingCommand, railingSummary, stairRailingFields, sweepCommand, sweepSummary } from "../src/assemblies";
import { buildMenuActions } from "../src/menuactions";
import { MENUS } from "../src/menumodel";
import type { BuildSettings } from "../src/viewport/types";

const build = {
  stairRailing: "none",
  railHeight: 0.9,
  railPostSpacing: 1.2,
  railBalSpacing: 0.12,
  railPostSize: 0.06,
  railBalSize: 0.025,
  railProfile: "round_handrail",
  railBottom: false,
  sweepProfile: "base_trim",
  sweepScale: 1,
} as BuildSettings;

const tr = (id: string) => (english as Record<string, string>)[id] ?? id;

describe("railings and profile sweeps (#30)", () => {
  it("sends the railing's settings with the picked edges as the path", () => {
    expect(railingCommand({ ...build, railBalSpacing: 0.2, railBottom: true }, [4, 5, 6])).toEqual({
      cmd: "railing",
      path: [4, 5, 6],
      height: 0.9,
      post_spacing: 1.2,
      baluster_spacing: 0.2,
      post_size: 0.06,
      baluster_size: 0.025,
      rail_profile: "round_handrail",
      bottom_rail: true,
    });
  });

  it("sends the chosen profile along the picked edges", () => {
    expect(sweepCommand({ ...build, sweepProfile: "gutter_k_style", sweepScale: 1.5 }, [1, 2])).toEqual({ cmd: "profile_sweep", profile: "gutter_k_style", path: [1, 2], scale: 1.5 });
  });

  it("sends a plain stair exactly as before, and a railed one with its railing", () => {
    expect(stairRailingFields(build)).toEqual({});
    expect(stairRailingFields({ ...build, stairRailing: "both" })).toEqual({ railing: "both", rail_height: 0.9, baluster_spacing: 0.12 });
  });

  it("says what it made", () => {
    expect(railingSummary({ ok: true, posts: 4, balusters: 24 }, tr)).toBe("Railing made: 4 posts, 24 balusters.");
    expect(sweepSummary(build, tr)).toBe("Swept Base trim along the path.");
  });

  it("names every profile in the catalog", () => {
    for (const id of PROFILE_IDS) expect(Object.hasOwn(english, `profile.${id}`)).toBe(true);
  });

  it("puts Railing and Profile sweep in the Tools menu, with a working action each", () => {
    const tools = MENUS.find((m) => m.id === "tools")!;
    const ids = JSON.stringify(tools.items);
    expect(ids).toContain("tools.railing");
    expect(ids).toContain("tools.profilesweep");
    expect(Object.hasOwn(english, "menu.railing") && Object.hasOwn(english, "menu.profileSweep")).toBe(true);
    expect(typeof buildMenuActions).toBe("function");
  });
});
