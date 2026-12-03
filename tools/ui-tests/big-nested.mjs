#!/usr/bin/env node
// #296: a big model of many repeated, nested components never leaves the app unresponsive. Models come from code
// (`sketchcraft fixture`, core/src/bigfix.rs), never from a file in the repo.
//   * a nested model of 200,000 expanded edges and faces opens, is drawn whole, and the page keeps answering: a menu
//     opens right away and the longest stall of the page's thread stays short;
//   * a model of 8 million (the size of #296, over the limit of 2 million) is refused with a clear message that
//     names what multiplies, and the person's own document is still there and still works.
//   node tools/ui-tests/run.mjs big-nested
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { authHeaders, BRIDGE, exec, launch, PAGE, ROOT } from '../demos/lib.mjs';

if (!process.env.SKETCHCRAFT_DOC) {
  console.error('Set SKETCHCRAFT_DOC to a scratch model path (and run the bridge with the same); tools/ui-tests/run.mjs does.');
  process.exit(2);
}
const BIN = process.env.SKETCHCRAFT_BIN ?? path.join(ROOT, 'target/release/sketchcraft');
const dir = path.dirname(process.env.SKETCHCRAFT_DOC);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};
const make = (name) => {
  const f = path.join(dir, `${name}.sketchcraft`);
  execFileSync(BIN, ['fixture', name, '--seed', '1', '--out', f], { stdio: 'ignore' });
  return f;
};
const sceneIn = (p) => p.evaluate(() => window.__sketchcraftLoadScene?.() ?? null);

const b = await launch();
const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1500, height: 950 } });
await ctx.addInitScript(() => {
  localStorage.setItem('sketchcraft.help', 'off');
  localStorage.setItem('sketchcraft.lessonsDone', '[]');
  // the longest time the page's own thread was busy in one go
  window.__stall = { longest: 0 };
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__stall.longest = Math.max(window.__stall.longest, e.duration)))).observe({ entryTypes: ['longtask'] });
  } catch {}
});
const p = await ctx.newPage();
const problems = [];
p.on('pageerror', (e) => problems.push(String(e)));
p.on('dialog', (d) => d.dismiss().catch(() => {}));
await p.goto(PAGE);
await p.waitForSelector('.viewport canvas');
await wait(800);
const fileMenu = async () => {
  const t = Date.now();
  await p.locator('[role=menubar] > .menubar-item > button[data-menu="file"]').click({ timeout: 8000 });
  await p.getByRole('menu', { name: 'File', exact: true }).waitFor({ timeout: 8000 });
  const took = Date.now() - t;
  await p.keyboard.press('Escape');
  return took;
};

console.log('\n## a big nested model opens, shows, and the page keeps answering');
try {
  const f = make('nested-200k');
  const r = await exec({ cmd: 'open', path: f });
  check(r.ok === true, `File > Open of the nested model works (${JSON.stringify(r).slice(0, 80)})`);
  const want = (await sceneIn(p)).positions.length / 9;
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  const t0 = Date.now();
  let tris = 0;
  while (Date.now() - t0 < 60_000 && tris !== want) {
    tris = await p.evaluate(() => window.__sketchcraftRender?.current?.tris ?? 0);
    await wait(100);
  }
  check(want > 100_000 && tris === want, `the model shows: ${tris} of ${want} triangles are in the view (after ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const drawn0 = await p.evaluate(() => window.__sketchcraftFrames.drawn);
  await wait(1500);
  check((await p.evaluate(() => window.__sketchcraftFrames.drawn)) > drawn0, 'and it is drawn');
  const took = await fileMenu();
  check(took < 4000, `a menu opens at once with the model up (${took} ms)`);
  const stall = await p.evaluate(() => window.__stall.longest);
  check(stall < 8000, `the page's thread was never busy for long: the longest stall was ${Math.round(stall)} ms`);
  const s = await sceneIn(p);
  check(!s.notice && !s.tooHeavy, 'nothing is said about it: it is within what can be drawn');
} catch (e) {
  check(false, `stopped early: ${String(e.message ?? e).split('\n')[0]}`);
}

console.log('\n## the size of #296 is refused with a clear message and the document stays usable');
try {
  await exec({ cmd: 'new' });
  await exec({ cmd: 'rect', from: [0, 0, 0], to: [2, 2, 0] });
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  const f = make('nested-8m');
  check(fs.statSync(f).size < 5_000_000, `the file is only ${Math.round(fs.statSync(f).size / 1024)} KB: the size is all in the copies`);
  const t = Date.now();
  const r = await fetch(BRIDGE + '/exec', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ cmd: 'open', path: f }) }).then((x) => x.json());
  check(r.ok === false && /million edges and faces/.test(r.error) && /"Part"/.test(r.error) && /lighter in the program that made it/.test(r.error), `Open says why and what to do: ${String(r.error).slice(0, 120)}...`);
  check(Date.now() - t < 15_000, `and says so quickly (${Date.now() - t} ms)`);
  const s = await sceneIn(p);
  check(s.faces.length === 1, 'the open document is as it was (its one rectangle)');
  const took = await fileMenu();
  check(took < 4000, `menus work (${took} ms)`);
  const q = await exec({ cmd: 'rect', from: [3, 0, 0], to: [4, 1, 0] });
  check(q.ok === true && (await sceneIn(p)).faces.length === 2, 'and a new rectangle can be drawn');
} catch (e) {
  check(false, `stopped early: ${String(e.message ?? e).split('\n')[0]}`);
}

console.log(problems.length ? `page errors:\n${problems.join('\n')}` : 'no page errors');
console.log(failed ? `\n${failed} failed` : '\nall ok');
await b.close();
process.exit(failed || problems.length ? 1 : 0);
