// Writes lib/policy_model.json: the agent allowlist (core/src/policy.rs MODEL + the agent's own undo/redo/begin_batch/end_batch),
// for the wasm Session. Run from the repo: node tools/minimodel/lib/export_policy.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const pol = readFileSync(join(here, "../../../core/src/policy.rs"), "utf8");
const model = [...(/const MODEL: &\[&str\] = &\[([\s\S]*?)\];/.exec(pol)[1].matchAll(/"([a-z0-9_]+)"/g))].map((m) => m[1]);
writeFileSync(join(here, "policy_model.json"), JSON.stringify([...model, "undo", "redo", "begin_batch", "end_batch"]));
console.log(model.length, "commands");
