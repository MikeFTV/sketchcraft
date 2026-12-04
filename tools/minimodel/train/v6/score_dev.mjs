// Scores generated answers for synthetic dev rows through the engine: node score_dev.mjs DEV.jsonl GEN.jsonl OUT.json
// DEV rows carry {id, setup, check, template, family}; GEN rows {id, text}. Pass = the answer parses, every command is accepted
// by the engine and the row's check holds on the result (lib/run_case.mjs runCase), the same grading as the eval sets.
import { readFileSync, writeFileSync } from "node:fs";
import { runCase } from "./lib/run_case.mjs";
const [devF, genF, outF] = process.argv.slice(2);
const lines = (f) => readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
const dev = new Map(lines(devF).map((r) => [r.id, r]));
const gen = lines(genF);
function parse(text) {
  let t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const tryJson = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
  let v = tryJson(t);
  if (v === undefined) { const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a >= 0 && b > a) v = tryJson(t.slice(a, b + 1)); }
  if (Array.isArray(v)) return v;
  if (v && Array.isArray(v.commands)) return v.commands;
  return null;
}
let pass = 0; const byFamily = {}, stages = {}, fails = [];
for (const g of gen) {
  const row = dev.get(g.id);
  if (!row) continue;
  const { inst_at, ...check } = row.check || {};
  const cmds = parse(g.text);
  const res = cmds && cmds.length ? await runCase({ setup: row.setup, check }, cmds) : { pass: false, stage: "parse", errs: ["unparseable"] };
  if (res.pass) pass++;
  else if (fails.length < 80) fails.push({ id: g.id, request: row.request, stage: res.stage, err: res.errs?.[0], got: g.text.slice(0, 300) });
  const f = row.family || row.template || "-";
  (byFamily[f] ||= [0, 0]); byFamily[f][1]++; if (res.pass) byFamily[f][0]++;
  stages[res.stage] = (stages[res.stage] || 0) + 1;
}
writeFileSync(outF, JSON.stringify({ pass, n: gen.length, byFamily, stages, fails }, null, 1));
console.log(`dev pass ${pass}/${gen.length}`);
