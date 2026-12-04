// Run one eval case: scratch engine -> fixture -> the model's commands -> inspect -> grade.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Session } from "./engine.mjs";
import { READONLY_V6 } from "./spec.mjs";
import { grade } from "./check.mjs";
import { probeErrs, probePre } from "./probe.mjs";
import { scoreProject } from "./project_score.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const evalDir = join(here, "../eval");
// set "plans": the route 2 plan cases (eval/plan_cases.jsonl, written by gen_plans.mjs --eval, with the owner's townhouse)
export const loadCases = (set = "core") => readFileSync(join(evalDir, ({ plans: "plan_cases.jsonl", new: "new_cases.jsonl", v5: "v5_cases.jsonl", v6: "v6_cases.jsonl", projects: "projects_cases.jsonl" })[set] || "cases.jsonl"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
export const loadFixture = (name) => readFileSync(join(evalDir, "fixtures", `${name}.jsonl`), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => JSON.parse(l));
export const fixtureDesc = (name) => JSON.parse(readFileSync(join(evalDir, "fixtures.json"), "utf8"))[name];

export const INSPECT = new Set(["info", "parts", "faces", "volume", "pick", "components", "levels", "report", "room_info", "rooms", "room_preview", "wall_info", "texture_uv", "texture_frame", "vertex_colors", "texture_paint_status", "uv_info", "texture_pixels", "check", ...READONLY_V6]);
export const sig = (s) => JSON.stringify([s.info.faces, s.info.bounds, (s.info.groups || []).length, (s.info.instances || []).length, s.faces.map((f) => f.material).join("|")]);

/** @returns {{pass:boolean, errs:string[], stage:string, engineMs:number}} */
export async function runCase(c, commands, extra = {}) {
  const t0 = Date.now();
  const s = await new Session().init();
  try {
    // a case may carry its own starting model as commands (`setup`, e.g. a floorplan_build), else a named fixture
    if (c.setup?.length || c.fixture) {
      const f = await s.run(c.setup?.length ? c.setup : loadFixture(c.fixture));
      if (!f.ok) return { pass: false, errs: [`fixture failed: ${f.error}`], stage: "fixture", engineMs: Date.now() - t0 };
    }
    const before = c.check.readonly || c.score ? await s.inspect() : null;
    // a project case is scored on the engine's own `check` of the result; the same measurement before, for edits
    const measure = async () => (await s.run([{ cmd: "check" }])).replies[0] || {};
    const checkBefore = c.score ? await measure() : null;
    if (!Array.isArray(commands) || commands.length === 0) return { pass: false, errs: ["no commands"], stage: "empty", engineMs: Date.now() - t0, score: 0 };
    const pre = await probePre(s, c.check);
    const r = await s.run(commands);
    if (!r.ok) return { pass: false, errs: [`engine rejected command ${r.failedAt}: ${r.error || r.stopped || "unknown"}`], stage: "engine", engineMs: Date.now() - t0, score: c.score ? 0 : undefined };
    const after = await s.inspect();
    let errs = grade(c.check, after, r.replies);
    errs.push(...(await probeErrs(s, c.check, pre)));
    let sub, score;
    if (c.score) {
      const sc = scoreProject(c, await measure(), checkBefore, { replies: r.replies, reply: extra.reply, sigBefore: sig(before), sigAfter: sig(after) });
      errs.push(...sc.sub.filter((x) => !x.pass && !x.soft).map((x) => `[${x.name}] ${x.got}`));
      sub = sc.sub; score = sc.score;
      return { pass: sc.pass && errs.length === 0, errs, stage: errs.length ? "check" : "ok", engineMs: Date.now() - t0, sub, score };
    }
    if (c.check.readonly) {
      if (!commands.some((x) => INSPECT.has(x.cmd))) errs.push("no read-only inspect command was used");
      if (sig(before) !== sig(after)) errs.push("a question changed the model");
    }
    return { pass: errs.length === 0, errs, stage: errs.length ? "check" : "ok", engineMs: Date.now() - t0 };
  } finally {
    s.close();
  }
}
