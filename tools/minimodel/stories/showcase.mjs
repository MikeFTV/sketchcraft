#!/usr/bin/env node
// The real window: every sentence of said.txt typed into the installed app's AI box, a screenshot of what it built.
// For seeing, not scoring (run_stories.mjs scores): works with a release build (no test hooks; the labs switch turns the
// box on) started with WebView2's debug port:
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222  then start SketchCraft
//   node showcase.mjs --cdp http://127.0.0.1:9222 --url http://127.0.0.1:11437 --out shots
// Each sentence starts from a new model. Writes <out>/said-NNN.png and <out>/showcase.json (the box's answer as shown).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : (args[i + 1] ?? d);
};
const CDP = flag('cdp', 'http://127.0.0.1:9222');
const URL_ = flag('url', '');
const OUT = flag('out', 'shots');
const TIMEOUT = Number(flag('timeout', 300)) * 1000;
const said = fs.readFileSync(flag('said', path.join(here, 'said.txt')), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
fs.mkdirSync(OUT, { recursive: true });

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright-core');
const browser = await chromium.connectOverCDP(CDP);
const page = browser.contexts().flatMap((c) => c.pages())[0];
const exec = (cmd) => page.evaluate((c) => window.__TAURI_INTERNALS__.invoke('exec', { cmd: c }), cmd);
const settle = async () => {
  await page.waitForLoadState();
  await page.locator('[data-testid=ai-btn]:visible').first().waitFor({ timeout: 60_000 });
  // the start screen and lessons, if they show
  const close = page.getByRole('button', { name: 'Close', exact: true });
  if (await close.isVisible().catch(() => false)) await close.click();
};

// the AI box is in labs in the release: on, and help off, for this window's profile. The Classic tray off too: with it
// showing, the AI button picks a side panel that can't show (0.3.14). Put back as found at the end.
const KEYS = ['sketchcraft.labs.ai', 'sketchcraft.help', 'sketchcraft.tray'];
const before = await page.evaluate((ks) => Object.fromEntries(ks.map((k) => [k, localStorage.getItem(k)])), KEYS);
await page.evaluate(() => (localStorage.setItem('sketchcraft.labs.ai', '1'), localStorage.setItem('sketchcraft.help', 'off'), localStorage.setItem('sketchcraft.tray', '0')));
const rows = [];
for (const [i, text] of said.entries()) {
  const id = `said-${String(i + 1).padStart(3, '0')}`;
  await exec({ cmd: 'new' });
  await page.reload();
  await settle();
  // the visible one of the two AI buttons (one per toolbar layout)
  await page.locator('[data-testid=ai-btn]:visible').first().click();
  try {
    await page.locator('[data-testid=ai-input]:visible').waitFor({ timeout: 15_000 });
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, `${id}-no-box.png`) });
    throw e;
  }
  if (URL_) await page.locator('.aibox-url input').fill(URL_);
  const t0 = Date.now();
  await page.locator('[data-testid=ai-input]:visible').fill(text);
  await page.locator('[data-testid=ai-input]:visible').press('Enter');
  let shown = '';
  try {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=ai-answer]').length > 0 && !document.querySelector('[data-testid=ai-input]')?.disabled, null, { timeout: TIMEOUT, polling: 500 });
    shown = (await page.locator('[data-testid=ai-answer]').last().innerText()).trim();
  } catch (e) {
    shown = `no answer: ${String(e.message).split('\n')[0]}`;
  }
  const ms = Date.now() - t0;
  // see all of it, from the corner
  for (const name of ['Iso', 'Fit']) await page.getByRole('button', { name, exact: true }).first().click().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, `${id}.png`) });
  const info = await exec({ cmd: 'info' }).catch(() => ({}));
  rows.push({ id, said: text, ms, shown, faces: info.faces ?? null, groups: (info.groups ?? []).map((g) => g.name) });
  console.log(`${id} (${(ms / 1000).toFixed(1)} s) "${text}"\n  ${shown.replace(/\n/g, ' / ').slice(0, 200)}`);
}
fs.writeFileSync(path.join(OUT, 'showcase.json'), JSON.stringify(rows, null, 1));
await page.evaluate((b) => { for (const [k, v] of Object.entries(b)) v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); }, before);
await browser.close();
