#!/usr/bin/env node
// AI user stories in the real desktop app: each turn of stories.json is typed into the AI box, the box asks the model and
// runs its answer as the app does, and the model it leaves is scored with the engine's read-only `check`
// (lib/project_score.mjs, the same scorer as `run_eval.mjs --set projects`). Turns of a story build on each other.
//
// The app is a test build (VITE_TEST_HOOKS=1, .github/workflows/testbuild-windows.yml) started with its WebView2 debug port:
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222
//   SketchCraft.exe
//   node tools/minimodel/stories/run_stories.mjs --cdp http://127.0.0.1:9222 --url http://127.0.0.1:11437 --out stories.json
// Options: --only builder-cabin,woodworker-bookshelf   --timeout 300 (seconds per turn)   --tag NAME (goes in the results)
// Needs playwright-core (no browser download: it attaches to the app's own WebView2). PLAYWRIGHT_MODULE overrides where from.
//
// --engine: no window. The box's own prompt, parsing and repair (app/src/ai.ts) and a port of what ai.rs does around them
// (engine_box.mjs) on the eval's engine session, for a machine that won't run an unsigned app (pc-11: Smart App Control).
//   MINIMODEL_ENGINE=wasm MINIMODEL_WASM=...sketchcraft_web.wasm node run_stories.mjs --engine --url http://127.0.0.1:11437
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreProject } from '../lib/project_score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : (args[i + 1] ?? d);
};
const CDP = flag('cdp', 'http://127.0.0.1:9222');
const URL_ = flag('url', '');
const OUT = flag('out', 'stories-results.json');
const NO_RETRY = args.includes("--no-retry");
const TIMEOUT = Number(flag('timeout', 300)) * 1000;
const TAG = flag('tag', 'stories');
const only = flag('only', '') ? new Set(flag('only').split(',')) : null;
/** what a turn left, for the scale table: total floor area, levels, rooms */
const built = (C) => ({ area_m2: C.rooms?.total_area_m2 ?? 0, levels: C.rooms?.levels ?? 0, rooms: C.rooms?.count ?? 0, floor_m: C.rooms?.list?.length ? +Math.min(...C.rooms.list.map((r) => r.z)).toFixed(2) : null });
const all = JSON.parse(fs.readFileSync(flag('stories', path.join(here, 'stories.json')), 'utf8')).stories.filter((s) => !only || only.has(s.id));

async function appRun() {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright-core');
  const browser = await chromium.connectOverCDP(CDP);
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools')) ?? null;
  if (!page) throw new Error(`no app window at ${CDP}`);
  if (!(await page.evaluate(() => typeof window.__sketchcraftRun === 'function'))) throw new Error('this build has no test hooks: build it with VITE_TEST_HOOKS=1');

  const run = (cmd) => page.evaluate((c) => window.__sketchcraftRun(c), cmd);
  /** what `check` measures, without the reply's own bookkeeping (`rev` moves on every edit, even one that changes nothing) */
  const measure = async () => {
    const { ok, rev, ...c } = await run({ cmd: 'check' });
    if (ok !== true) throw new Error(`check failed: ${JSON.stringify(c).slice(0, 200)}`);
    return c;
  };

  async function openBox() {
    if (!(await page.locator('[data-testid=ai-input]').isVisible().catch(() => false))) await page.locator('[data-testid=ai-btn]').first().click();
    await page.locator('[data-testid=ai-input]').waitFor({ timeout: 15_000 });
    if (URL_) {
      const addr = page.locator('.aibox-url input');
      if ((await addr.inputValue()) !== URL_) await addr.fill(URL_);
    }
  }

  /** type one request, wait for its answer; the answer's claim, notes and error as shown */
  async function ask(text) {
    const answers = page.locator('[data-testid=ai-answer]');
    const n0 = await answers.count();
    const input = page.locator('[data-testid=ai-input]');
    await input.fill(text);
    await input.press('Enter');
    const t0 = Date.now();
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid=ai-answer]').length > n && !document.querySelector('[data-testid=ai-input]')?.disabled, n0, { timeout: TIMEOUT, polling: 500 });
    const last = answers.nth(n0);
    return {
      ms: Date.now() - t0,
      claim: (await last.locator('[data-testid=ai-claim]').textContent().catch(() => null)) ?? null,
      notes: await last.locator('[data-testid=ai-note]').allTextContents(),
      error: (await last.locator('.aibox-err').textContent().catch(() => null)) ?? null,
    };
  }

  // a fresh install opens with help and lessons that could cover the box: off, as the UI tests have them
  if (await page.evaluate(() => localStorage.getItem('sketchcraft.help') !== 'off')) {
    await page.evaluate(() => (localStorage.setItem('sketchcraft.help', 'off'), localStorage.setItem('sketchcraft.lessonsDone', '[]')));
    await page.reload();
    await page.waitForFunction(() => typeof window.__sketchcraftRun === 'function', null, { timeout: 60_000 });
  }
  await openBox();
  const results = [];
  for (const st of all) {
    console.log(`\n== ${st.id}: ${st.persona}`);
    await run({ cmd: 'new' });
    for (const s of st.setup ?? []) await run(s);
    const turns = [];
    for (const [i, turn] of st.turns.entries()) {
      const B = await measure();
      const sigBefore = JSON.stringify(B);
      let shown;
      try {
        shown = await ask(turn.say);
      } catch (e) {
        shown = { ms: TIMEOUT, error: `no answer: ${String(e.message).split('\n')[0]}` };
      }
      const C = await measure();
      const g = scoreProject({ score: turn.score }, C, B, { sigBefore, sigAfter: JSON.stringify(C), replies: [], reply: null });
      turns.push({ say: turn.say, ...shown, built: built(C), pass: g.pass, score: g.score, errs: g.errs });
      console.log(`  ${g.pass ? 'ok  ' : 'FAIL'} ${i + 1}. "${turn.say}" (${(shown.ms / 1000).toFixed(1)} s)${shown.error ? `\n       error: ${shown.error}` : ''}${g.errs.map((x) => `\n       ${x}`).join('')}`);
    }
    results.push({ id: st.id, persona: st.persona, split: st.split, domain: st.domain, pass: turns.every((t) => t.pass), turns });
  }
  await browser.close();
  return results;
}

/** the same stories without the window: the box's code around the model, on an engine session */
async function engineRun() {
  if (!URL_) throw new Error("--engine needs --url (the model server)");
  const ai = await import("../../../app/src/ai.ts");
  const { state, apply, modelAllow } = await import("./engine_box.mjs");
  const { Session } = await import("../lib/engine.mjs");
  const allow = modelAllow();
  const results = [];
  for (const st of all) {
    console.log(`\n== ${st.id}: ${st.persona}`);
    const s = await new Session().init();
    const made = new Set();
    const measure = async () => {
      const { ok, rev, ...c } = (await s.run([{ cmd: "check" }])).replies[0] ?? {};
      if (ok !== true) throw new Error(`check failed: ${JSON.stringify(c).slice(0, 200)}`);
      return c;
    };
    try {
      for (const c of st.setup ?? []) await s.run([c]);
      const turns = [];
      for (const [i, turn] of st.turns.entries()) {
        const B = await measure();
        const t0 = Date.now();
        let shown = { error: null, notes: [], claim: null };
        try {
          const desc = await state(s);
          // what the AI box does (aibox.tsx): one retry with the engine's words when it refused and nothing changed
          for (let attempt = 0, say = turn.say; attempt < 2; attempt++) {
            // what ai_chat sends (ai.rs `chat`)
            const res = await fetch(`${URL_.replace(/\/$/, "")}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "sketchcraft-ai", messages: ai.chatMessages(desc.text, say), stream: false, options: { temperature: 0, num_predict: 3000, num_ctx: 8192 } }), signal: AbortSignal.timeout(TIMEOUT) });
            const j = await res.json();
            if (j.error) throw new Error(`the model server said: ${j.error}`);
            const raw = j.message?.content ?? "";
            // what it cost, as the server counts it (bench_claude.mjs records the same for Claude)
            shown.tokens = { input: (shown.tokens?.input ?? 0) + (j.prompt_eval_count ?? 0), output: (shown.tokens?.output ?? 0) + (j.eval_count ?? 0) };
            const parsed = ai.parseAnswer(raw);
            if (!parsed) {
              shown.error = `not commands: ${raw.slice(0, 200)}`;
              break;
            }
            const sent = ai.repair(parsed, ai.knownNames(desc.text));
            const done = await apply(s, sent, desc.names, allow, made);
            const changed = done.rows.some((r) => r.status === "ok");
            const v = ai.verdict(done.rows, changed);
            shown = { ...shown, error: done.ok ? null : done.error, notes: done.notes, claim: JSON.stringify(v).slice(0, 200), sent };
            const refusal = done.rows.find((r) => r.status === "error")?.error;
            if (changed || !refusal || attempt > 0 || NO_RETRY) break;
            shown.retried = refusal.slice(0, 200);
            say = ai.repairRequest(turn.say, refusal);
          }
        } catch (e) {
          shown.error = `no answer: ${String(e.message).split("\n")[0]}`;
        }
        shown.ms = Date.now() - t0;
        const C = await measure();
        const g = scoreProject({ score: turn.score }, C, B, { sigBefore: JSON.stringify(B), sigAfter: JSON.stringify(C), replies: [], reply: null });
        turns.push({ say: turn.say, ...shown, built: built(C), pass: g.pass, score: g.score, errs: g.errs });
        console.log(`  ${g.pass ? "ok  " : "FAIL"} ${i + 1}. "${turn.say}" (${(shown.ms / 1000).toFixed(1)} s)${shown.error ? `\n       error: ${shown.error}` : ""}${g.errs.map((x) => `\n       ${x}`).join("")}`);
      }
      results.push({ id: st.id, persona: st.persona, split: st.split, domain: st.domain, pass: turns.every((t) => t.pass), turns });
    } finally {
      s.close();
    }
  }
  return results;
}

const results = args.includes("--engine") ? await engineRun() : await appRun();
const turnsAll = results.flatMap((r) => r.turns);
const summary = {
  tag: TAG,
  at: new Date().toISOString(),
  stories: results.length,
  stories_passed: results.filter((r) => r.pass).length,
  turns: turnsAll.length,
  tokens: { input: turnsAll.reduce((a, t) => a + (t.tokens?.input ?? 0), 0), output: turnsAll.reduce((a, t) => a + (t.tokens?.output ?? 0), 0) },
  seconds_per_turn: +(turnsAll.reduce((a, t) => a + (t.ms ?? 0), 0) / 1000 / Math.max(1, turnsAll.length)).toFixed(1),
  turns_passed: turnsAll.filter((t) => t.pass).length,
  retried: turnsAll.filter((t) => t.retried).length,
  retried_passed: turnsAll.filter((t) => t.retried && t.pass).length,
  mean_score: +(turnsAll.reduce((a, t) => a + t.score, 0) / Math.max(1, turnsAll.length)).toFixed(3),
  // by split (gen_world.mjs: seen / merged / heldout) and by domain: what the next round should practise
  by_split: Object.fromEntries([...new Set(results.map((r) => r.split ?? 'stories'))].map((k) => { const T = results.filter((r) => (r.split ?? 'stories') === k).flatMap((r) => r.turns); return [k, { turns: T.length, passed: T.filter((t) => t.pass).length, mean: +(T.reduce((a, t) => a + t.score, 0) / Math.max(1, T.length)).toFixed(3) }]; })),
  by_domain: Object.fromEntries([...new Set(results.map((r) => r.domain ?? 'stories'))].map((k) => { const T = results.filter((r) => (r.domain ?? 'stories') === k).flatMap((r) => r.turns); return [k, { turns: T.length, passed: T.filter((t) => t.pass).length, mean: +(T.reduce((a, t) => a + t.score, 0) / Math.max(1, T.length)).toFixed(3) }]; })),
  mean_ms: Math.round(turnsAll.reduce((a, t) => a + t.ms, 0) / Math.max(1, turnsAll.length)),
};
// scale: the same type asked at several sizes (stories with a family and ask_m2): what was asked against what was built
const families = {};
for (const st of all.filter((x) => x.family)) {
  const r = results.find((x) => x.id === st.id);
  const b = r?.turns.at(-1)?.built;
  (families[st.family] ??= []).push({ id: st.id, ask_m2: st.ask_m2, built_m2: b?.area_m2 ?? 0, ratio: b?.area_m2 ? +(b.area_m2 / st.ask_m2).toFixed(2) : 0, floor_m: b?.floor_m ?? null, levels: b?.levels ?? 0, rooms: b?.rooms ?? 0, pass: !!r?.pass });
}
for (const [f, rows] of Object.entries(families)) {
  console.log(`\nscale, ${f}:`);
  for (const x of rows) console.log(`  ${x.id.padEnd(24)} asked ${String(x.ask_m2).padStart(6)} m2  built ${String(+x.built_m2.toFixed(1)).padStart(6)} m2  (x${x.ratio})  floor at ${x.floor_m ?? '-'} m  ${x.levels} levels, ${x.rooms} rooms  ${x.pass ? "ok" : "FAIL"}`);
}
summary.scale = families;
fs.writeFileSync(OUT, JSON.stringify({ summary: { ...summary, mode: args.includes("--engine") ? "engine" : "app" }, results }, null, 1));
for (const [k, v] of Object.entries(summary.by_split)) console.log(`  ${k}: ${v.passed}/${v.turns} turns, mean ${(100 * v.mean).toFixed(1)}%`);
console.log(`\n${summary.stories_passed}/${summary.stories} stories, ${summary.turns_passed}/${summary.turns} turns, mean score ${(100 * summary.mean_score).toFixed(1)}%, ${(summary.mean_ms / 1000).toFixed(1)} s a turn -> ${OUT}`);
