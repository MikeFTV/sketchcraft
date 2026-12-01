// Railings, profile sweeps and stairs with a railing (#30): the commands the Tools menu and the Arch panel send, and
// what they say back. The engine side is core/src/assemblies.rs.
import type { BuildSettings } from "./viewport/types";

/** The built-in profiles (the engine's `assemblies::PROFILES`). */
export const PROFILE_IDS = ["round_handrail", "flat_handrail", "square_rail", "gutter_half_round", "gutter_k_style", "base_trim", "crown_trim"] as const;

export const STAIR_RAILINGS = ["none", "left", "right", "both"] as const;
export type StairRailing = (typeof STAIR_RAILINGS)[number];

type Tr = (id: string) => string;
type Reply = Record<string, unknown>;

/** `railing` along the picked edges, from the Railing settings. */
export function railingCommand(b: BuildSettings, edges: number[]): Record<string, unknown> {
  return {
    cmd: "railing",
    path: edges,
    height: b.railHeight,
    post_spacing: b.railPostSpacing,
    baluster_spacing: b.railBalSpacing,
    post_size: b.railPostSize,
    baluster_size: b.railBalSize,
    rail_profile: b.railProfile,
    bottom_rail: b.railBottom,
  };
}

/** `profile_sweep` of the chosen profile along the picked edges. */
export function sweepCommand(b: BuildSettings, edges: number[]): Record<string, unknown> {
  return { cmd: "profile_sweep", profile: b.sweepProfile, path: edges, scale: b.sweepScale };
}

/** What the Railing tool says it made (or why not). */
export function railingSummary(r: Reply, tr: (id: string) => string): string {
  return tr("asm.railMade").replace("{posts}", () => String(r.posts ?? 0)).replace("{balusters}", () => String(r.balusters ?? 0));
}

/** What the Profile sweep tool says it made. */
export function sweepSummary(b: BuildSettings, tr: Tr): string {
  return tr("asm.sweepMade").replace("{name}", () => tr(`profile.${b.sweepProfile}`));
}

/** The stairs command's extra fields: left out when there is no railing, so a plain stair is sent exactly as before. */
export function stairRailingFields(b: BuildSettings): Record<string, unknown> {
  return b.stairRailing === "none" ? {} : { railing: b.stairRailing, rail_height: b.railHeight, baluster_spacing: b.railBalSpacing };
}
