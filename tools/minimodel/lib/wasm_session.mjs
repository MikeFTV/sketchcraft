// The Session of lib/engine.mjs, on SketchCraft's WebAssembly engine in this Node process (see engine.mjs). Same surface:
// init, run, inspect, close, docPath. The wasm engine has no agent-policy caller, so the agent allowlist (policy.rs MODEL +
// the agent's own undo/redo/batch) is applied here from `policy_model.json` (written by tools/minimodel/lib/export_policy.mjs).
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WasmEngine } from "../../../app/src/wasmengine.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ALLOWED = new Set(JSON.parse(readFileSync(join(here, "policy_model.json"), "utf8")));
let compiled = null;
const getModule = async () => (compiled ??= await WebAssembly.compile(readFileSync(process.env.MINIMODEL_WASM)));

export class WasmSession {
  constructor() {
    this.scratch = mkdtempSync(join(process.env.MINIMODEL_SCRATCH || tmpdir(), "mm-wsess-"));
    mkdirSync(join(this.scratch, "work"), { recursive: true });
    this.file = join(this.scratch, "work", "model.sketchcraft");
    this.e = null;
  }
  async init() { this.e = await WasmEngine.create(await getModule()); return this; }
  /** the saved document, written on demand (the `doc` probes read this path) */
  get docPath() {
    try {
      this.e.raw({ cmd: { cmd: "save", path: "/downloads/m.sketchcraft" }, as: "ui", plugin: null });
      const f = this.e.fs.get("/downloads/m.sketchcraft");
      if (f?.data) writeFileSync(this.file, f.data.subarray(0, f.size ?? f.data.length));
      this.e.fs.remove("/downloads/m.sketchcraft");
    } catch {}
    return this.file;
  }
  async run(commands) {
    const replies = [];
    let stopped = null;
    for (const c of commands) {
      let r;
      if (!c || !ALLOWED.has(c.cmd)) r = { ok: false, error: `not allowed: ${c?.cmd}` };
      else if (c.cmd === "begin_batch" || c.cmd === "end_batch") r = { ok: true };
      else r = await this.e.exec(c, "ui");
      const { files, rev, ...rest } = r;
      replies.push(rest);
      if (r.ok !== true) { stopped = `stopped at: ${c?.cmd}`; break; }
    }
    const bad = replies.findIndex((x) => x.ok !== true);
    return { ok: bad < 0 && replies.length === commands.length, replies, failedAt: bad >= 0 ? bad : null, error: bad >= 0 ? replies[bad].error : null, stopped };
  }
  async inspect() {
    const r = await this.run([{ cmd: "info" }, { cmd: "parts" }, { cmd: "faces" }]);
    const [info, parts, faces] = r.replies;
    return { info: info || {}, parts: parts?.parts || [], faces: faces?.faces || [] };
  }
  close() { this.e = null; try { rmSync(this.scratch, { recursive: true, force: true }); } catch {} }
  get pid() { return process.pid; }
}
