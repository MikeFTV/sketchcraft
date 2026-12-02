// Tools > Bend / Taper / Twist…: what to ask the engine for. The `deform` command does the work (core/src/deform.rs).
import type { Sel } from "./selection";

export type DeformKind = "bend" | "taper" | "twist";
export type AxisChoice = "auto" | "x" | "y" | "z";
export type TowardChoice = "auto" | "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
export type CrossChoice = "both" | "x" | "y" | "z";

export interface DeformForm {
  kind: DeformKind;
  axis: AxisChoice;
  /** degrees: the arc of a bend, the turn of a twist (text, so a half-typed number is allowed) */
  angle: string;
  /** a taper's scale at the far end */
  factor: string;
  toward: TowardChoice;
  cross: CrossChoice;
  /** pieces to cut the length into first (0: none) */
  segments: string;
}

export const DEFORM_DEFAULTS: DeformForm = { kind: "bend", axis: "auto", angle: "90", factor: "0.5", toward: "auto", cross: "both", segments: "16" };

/** the same form after a different kind is picked (a taper needs no cut points, a bend does) */
export function withKind(f: DeformForm, kind: DeformKind): DeformForm {
  const segments = kind === "taper" ? "0" : f.segments === "0" ? "16" : f.segments;
  const angle = kind === "twist" && f.kind !== "twist" ? "90" : f.angle;
  return { ...f, kind, segments, angle };
}

const VECTORS: Record<string, [number, number, number]> = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };

/** what the person picked, in the order the engine wants: groups and placed components whole, else faces and edges */
export function deformIds(sel: Sel): number[] {
  return [...sel.groups, ...sel.instances, ...sel.faces, ...sel.edges];
}

const num = (s: string): number | null => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null);

/** The command, or the id of what is wrong with the form (a locale key under `deform.err.`). */
export function deformCommand(sel: Sel, f: DeformForm): { cmd: Record<string, unknown> } | { error: string } {
  const ids = deformIds(sel);
  if (!ids.length) return { error: "deform.err.pick" };
  const cmd: Record<string, unknown> = { cmd: "deform", ids, kind: f.kind };
  if (f.axis !== "auto") cmd.axis = f.axis;
  if (f.kind === "taper") {
    const k = num(f.factor);
    if (k === null || k < 0.01 || k > 100 || k === 1) return { error: "deform.err.factor" };
    cmd.factor = k;
    if (f.cross !== "both") cmd.cross = f.cross;
  } else {
    const a = num(f.angle);
    const max = f.kind === "bend" ? 360 : 3600;
    if (a === null || a === 0 || Math.abs(a) > max) return { error: f.kind === "bend" ? "deform.err.bendAngle" : "deform.err.twistAngle" };
    cmd.angle = a;
    if (f.kind === "bend" && f.toward !== "auto") cmd.toward = VECTORS[f.toward];
  }
  const s = num(f.segments);
  if (s === null || s < 0 || s > 64 || !Number.isInteger(s)) return { error: "deform.err.segments" };
  if (s >= 2) cmd.segments = s;
  return { cmd };
}
