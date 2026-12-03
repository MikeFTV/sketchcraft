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
const TIMEOUT = Number(flag('timeout', 300)) * 1000;
const TAG = flag('tag', 'stories');
const only = flag('only', '') ? new Set(flag('only').split(',')) : null;
const all = JSON.parse(fs.readFileSync(flag('stories', path.join(here, 'stories.json')), 'utf8')).stories.filter((s) => !only || only.has(s.id));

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
    turns.push({ say: turn.say, ...shown, pass: g.pass, score: g.score, errs: g.errs });
    console.log(`  ${g.pass ? 'ok  ' : 'FAIL'} ${i + 1}. "${turn.say}" (${(shown.ms / 1000).toFixed(1)} s)${shown.error ? `\n       error: ${shown.error}` : ''}${g.errs.map((x) => `\n       ${x}`).join('')}`);
  }
  results.push({ id: st.id, persona: st.persona, pass: turns.every((t) => t.pass), turns });
}

const turnsAll = results.flatMap((r) => r.turns);
const summary = {
  tag: TAG,
  at: new Date().toISOString(),
  stories: results.length,
  stories_passed: results.filter((r) => r.pass).length,
  turns: turnsAll.length,
  turns_passed: turnsAll.filter((t) => t.pass).length,
  mean_score: +(turnsAll.reduce((a, t) => a + t.score, 0) / Math.max(1, turnsAll.length)).toFixed(3),
  mean_ms: Math.round(turnsAll.reduce((a, t) => a + t.ms, 0) / Math.max(1, turnsAll.length)),
};
fs.writeFileSync(OUT, JSON.stringify({ summary, results }, null, 1));
console.log(`\n${summary.stories_passed}/${summary.stories} stories, ${summary.turns_passed}/${summary.turns} turns, mean score ${(100 * summary.mean_score).toFixed(1)}%, ${(summary.mean_ms / 1000).toFixed(1)} s a turn -> ${OUT}`);
await browser.close();
