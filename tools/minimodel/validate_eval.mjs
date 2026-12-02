#!/usr/bin/env node
// Validates the eval set itself: every case's reference solution (`gold`) must pass its own check
// in the real engine. Run before trusting any score. Usage: node validate_eval.mjs [--set projects] [--noop] [caseIdPrefix...]
//   --noop   also run a do-nothing answer (`info`) and list what it passes: build tasks must not (a question or a chat line may pass its hard checks)
import { loadCases, runCase } from "./lib/run_case.mjs";

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf("--" + n); return i < 0 ? undefined : args[i + 1]; };
const set = flag("set") || "core";
const only = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--set");
const cases = loadCases(set).filter((c) => !only.length || only.some((o) => c.id.startsWith(o)));
let bad = 0;
for (const c of cases) {
  const r = await runCase(c, c.gold, { reply: c.gold_reply });
  if (!r.pass) { bad++; console.log(`FAIL ${c.id} [${c.tier}] ${c.request}\n     ${r.errs.join("\n     ")}`); }
}
console.log(`${cases.length - bad}/${cases.length} gold solutions pass their checks`);
if (args.includes("--noop")) {
  let n = 0, partial = 0;
  for (const c of cases) {
    const r = await runCase(c, [{ cmd: "info" }]);
    if (r.pass) { n++; console.log(`noop passes ${c.id} [${c.cat || c.tier}] ${c.request}`); }
    partial += r.score || 0;
  }
  console.log(`noop: ${n}/${cases.length} pass${cases.some((c) => c.score) ? `, mean partial score ${(100 * partial / cases.length).toFixed(1)}%` : ""}`);
}
process.exit(bad ? 1 : 0);
