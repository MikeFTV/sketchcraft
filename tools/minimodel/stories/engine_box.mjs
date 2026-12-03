// The desktop AI box without its window: what app/src-tauri/src/ai.rs does around the model (describe the model, run
// the answer as the untrusted agent, inside the box's allowlist), on the eval's engine session (lib/engine.mjs: the
// native `sketchcraft mcp`, or the WASI build with MINIMODEL_ENGINE=wasm). The prompt, the parsing of the answer and its
// repair are the box's own code (app/src/ai.ts, loaded as TypeScript: Node 24, or Node 22 with --experimental-strip-types).
// Used by run_stories.mjs --engine, for machines that won't run an unsigned app (Smart App Control on pc-11).
// Kept in step with ai.rs by hand: `state`, `apply`, `resolve_names` (the allowlist is read from ai.rs itself).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");

/** MODEL_ALLOW from ai.rs, or the copy written beside this file (model_allow.json) where the Rust source isn't present */
export function modelAllow() {
  const rs = path.join(root, "app/src-tauri/src/ai.rs");
  if (fs.existsSync(rs)) {
    const m = fs.readFileSync(rs, "utf8").match(/pub const MODEL_ALLOW: &\[&str\] = &\[([\s\S]*?)\];/);
    if (m) return new Set([...m[1].matchAll(/"([a-z_0-9]+)"/g)].map((x) => x[1]));
  }
  return new Set(JSON.parse(fs.readFileSync(path.join(here, "model_allow.json"), "utf8")));
}

const ident = (name) => [...name.trim().toLowerCase()].map((c) => (c === " " || c === "-" ? "_" : c)).filter((c) => /[a-z0-9_]/.test(c)).slice(0, 32).join("");
const ODD = new RegExp("[\\p{Cc}\\p{Cf}\"\\\\\\u2028\\u2029]", "u");
const cleanName = (s) => [...String(s ?? "")].filter((c) => !ODD.test(c)).slice(0, 40).join("").trim();
const n = (x) => (Number(x) || 0).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
const one = async (s, cmd) => (await s.run([cmd])).replies?.[0] ?? {};

/** ai.rs `state`: the plain-words description, and the names the answer may use (@name -> id) */
export async function state(s) {
  const names = new Map();
  const info = await one(s, { cmd: "info" });
  const parts = await one(s, { cmd: "parts" });
  for (const g of info.groups ?? []) if (g.id != null && g.name) { const k = ident(g.name); if (k) names.set(k, g.id); }
  const faces = info.faces ?? 0;
  const plist = parts.parts ?? [];
  if (faces === 0 && plist.length === 0) return { text: "empty model", names };
  const out = [];
  for (const p of plist.slice(0, 12)) {
    const name = cleanName(p.name ?? "");
    const sz = Array.isArray(p.size) ? `${n(p.size[0])} m (x) by ${n(p.size[1])} m (y) by ${n(p.size[2])} m tall` : "";
    const mat = p.material ? `, material "${cleanName(p.material)}"` : "";
    out.push(`@${ident(name)} is a ${p.kind === "component" ? "component" : "group"} named "${name}": ${sz}${mat}.`);
  }
  if (plist.length === 0 && faces > 0) {
    const fl = (await one(s, { cmd: "faces" })).faces ?? [];
    const top = fl.filter((f) => (f.normal?.[2] ?? 0) > 0.9).sort((a, b) => (b.center?.[2] ?? 0) - (a.center?.[2] ?? 0))[0];
    if (top?.id != null) {
      names.set("top", top.id);
      const b = info.bounds, d = (i) => (b?.max?.[i] ?? 0) - (b?.min?.[i] ?? 0);
      out.push(`Loose (ungrouped) geometry, ${faces} faces, ${n(d(0))} m (x) by ${n(d(1))} m (y) by ${n(d(2))} m tall, one corner at (${n(b?.min?.[0])}, ${n(b?.min?.[1])}, ${n(b?.min?.[2])}). @loose is all of it; @top is its top face.`);
    }
  }
  const b = info.bounds;
  if (Array.isArray(b?.min) && Array.isArray(b?.max)) out.push(`Everything together: x ${n(b.min[0])}..${n(b.max[0])}, y ${n(b.min[1])}..${n(b.max[1])}, z ${n(b.min[2])}..${n(b.max[2])}; ${faces} faces.`);
  const mats = (info.materials ?? []).map((m) => (typeof m === "string" ? m : m?.name)).filter(Boolean).map(cleanName).slice(0, 20);
  if (mats.length) out.push(`Materials available: ${mats.map((m) => `"${m}"`).join(", ")}.`);
  return { text: out.join(" "), names };
}

function namesIn(v, used, made) {
  if (typeof v === "string" && v.startsWith("@")) used.push(v.slice(1));
  else if (Array.isArray(v)) v.forEach((x) => namesIn(x, used, made));
  else if (v && typeof v === "object") {
    if (typeof v.as === "string") made.push(v.as.replace(/^@+/, ""));
    Object.values(v).forEach((x) => namesIn(x, used, made));
  }
}

/** ai.rs `apply` (with `resolve_names`): refused commands are skipped and reported, the rest run in order, stopping at the first error */
export async function apply(s, answer, names, allow, made0 = new Set()) {
  if (!Array.isArray(answer) || answer.length === 0) return { ok: false, error: "the model proposed no commands", rows: [], notes: [] };
  if (answer.length > 60) return { ok: false, error: `the model proposed ${answer.length} commands (limit 60); nothing was run`, rows: [], notes: [] };
  const used = [], made = [];
  answer.forEach((c) => namesIn(c, used, made));
  const notes = [];
  const known = (k) => names.has(k) || made0.has(k);
  const unknown = [...new Set(used.filter((k) => k !== "loose" && !made.includes(k) && !known(k)))];
  let rename = null;
  if (unknown.length) {
    const plist = (await one(s, { cmd: "parts" })).parts ?? [];
    const loose = ((await one(s, { cmd: "faces" })).faces ?? []).filter((f) => f.group == null).map((f) => f.id);
    const only = plist.length === 1 && loose.length === 0 ? (known(ident(plist[0].name ?? "")) ? ident(plist[0].name) : null) : plist.length === 0 && loose.length ? "loose" : null;
    if (only) { unknown.forEach((k) => notes.push(`read @${k} as @${only}, the only thing in the model`)); rename = [unknown, only]; }
  }
  const loose = used.includes("loose") || rename?.[1] === "loose" ? ((await one(s, { cmd: "faces" })).faces ?? []).filter((f) => f.group == null).map((f) => f.id) : [];
  // the box registers group names in the engine; here a known @name becomes its id, and @loose its faces
  const walk = (v) => {
    if (typeof v === "string" && v.startsWith("@")) {
      let k = v.slice(1);
      if (rename && rename[0].includes(k)) k = rename[1];
      if (k === "loose") return loose;
      return names.has(k) ? names.get(k) : `@${k}`;
    }
    if (Array.isArray(v)) return v.flatMap((x) => { const w = walk(x); return typeof x === "string" && x.startsWith("@") && Array.isArray(w) ? w : [w]; });
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const rows = [], runnable = [];
  for (const c of answer.map(walk)) {
    const name = typeof c?.cmd === "string" ? c.cmd : "";
    if (c && typeof c === "object" && allow.has(name)) { rows.push({ cmd: name, command: c, status: "pending" }); runnable.push(rows.length - 1); }
    else rows.push({ cmd: name.slice(0, 40), command: c, status: "refused", error: "not allowed for the AI box" });
  }
  if (!runnable.length) return { ok: false, error: "nothing the AI box may run", rows, notes, changed: false };
  const r = await s.run(runnable.map((i) => rows[i].command));
  runnable.forEach((ri, k) => {
    if (k < (r.replies?.length ?? 0) && (r.failedAt == null || k < r.failedAt)) Object.assign(rows[ri], { status: "ok", reply: r.replies[k] });
    else if (k === r.failedAt) Object.assign(rows[ri], { status: "error", error: r.error });
    else rows[ri].status = "skipped";
  });
  made.forEach((k) => made0.add(k));
  return { ok: !!r.ok, error: r.ok ? undefined : r.error, rows, notes };
}
