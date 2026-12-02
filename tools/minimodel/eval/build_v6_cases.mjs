// Generates eval/v6_cases.jsonl: the v6 held-out eval set for the commands v6 teaches (everything core in the agent
// allowlist that v5 did not know). Each area lives in eval/v6/<area>.mjs and exports `CASES`: a list of
// {tier, request, fx, gold, check} (fx = a fixture {kind, setup, desc} or null), written by hand from the engine's behaviour,
// NEVER from a training template or a generated request. This file joins them, numbers them, and (--validate) proves every
// gold answer passes its own check and that a do-nothing answer does not (lib/heldout.mjs keeps the training data apart from it).
//   node tools/minimodel/eval/build_v6_cases.mjs [--validate]
//   node tools/minimodel/run_eval.mjs --model MODEL --mode free --prompt short --set v6
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const AREAS = ["model", "arch", "scene", "wood", "layout", "extra", "ctx"];
const cases = [];
for (const a of AREAS) {
  const { CASES } = await import(`./v6/${a}.mjs`);
  for (const c of CASES) cases.push({ id: `w${String(cases.length + 1).padStart(3, "0")}`, tier: c.tier, cat: "v6", area: a, request: c.request, fixture: c.fx?.kind || null, state: c.fx?.desc || "empty model", setup: c.fx?.setup || [], gold: c.gold, check: c.check });
}
writeFileSync(join(here, "v6_cases.jsonl"), cases.map((c) => JSON.stringify(c)).join("\n") + "\n");
const byArea = {};
for (const c of cases) byArea[c.area] = (byArea[c.area] || 0) + 1;
console.log(`${cases.length} v6 cases -> eval/v6_cases.jsonl`, JSON.stringify(byArea));
if (process.argv.includes("--validate")) {
  const { runCase } = await import("../lib/run_case.mjs");
  let bad = 0;
  for (const c of cases) { const r = await runCase(c, c.gold); if (!r.pass) { bad++; console.log("GOLD FAILS", c.id, c.request, r.errs); } }
  console.log(bad ? `${bad} gold failures` : `${cases.length}/${cases.length} gold solutions pass their checks`);
  let leaks = 0;
  for (const c of cases.filter((c) => !c.check.readonly)) { const r = await runCase(c, [{ cmd: "info" }]); if (r.pass) { leaks++; console.log("NOOP PASSES", c.id, c.request); } }
  console.log(leaks ? `${leaks} cases a no-op passes` : "no-op controls: 0 pass");
  process.exit(bad || leaks ? 1 : 0);
}
