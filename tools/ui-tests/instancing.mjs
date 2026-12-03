#!/usr/bin/env node
// #33: a component placed many times is drawn as instances, far copies are simplified, and nothing that works on a
// flat scene stops working. Models come from code (`sketchcraft fixture site-1k`, core/src/bigfix.rs).
//   * the engine sends the tree once and its 1,000 placements; the page draws them as instances and never expands them
//     (opening, fitting, orbiting, hovering and selecting read no flat list);
//   * clicking a tree selects that placement (picking an instance), and it is highlighted;
//   * far copies are simplified and copies out of view are not drawn (level of detail), and that can be turned off;
//   * the same model drawn flat (the page's switch) holds the same triangles, and picking works there too;
//   * hiding one tree falls back to flat triangles (and says so by drawing nothing instanced), showing it brings the
//     instances back; moving a tree moves it.
//   node tools/ui-tests/run.mjs instancing
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { exec, launch, PAGE, ROOT } from '../demos/lib.mjs';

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
const file = path.join(dir, 'site-1k.sketchcraft');
execFileSync(BIN, ['fixture', 'site-1k', '--seed', '1', '--out', file], { stdio: 'ignore' });

const b = await launch();
const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1200, height: 800 } });
await ctx.addInitScript(() => {
  localStorage.setItem('sketchcraft.help', 'off');
  localStorage.setItem('sketchcraft.lessonsDone', '[]');
});
const p = await ctx.newPage();
const problems = [];
p.on('pageerror', (e) => problems.push(String(e)));
p.on('dialog', (d) => d.dismiss().catch(() => {}));

const up = async (setup) => {
  await p.goto(PAGE);
  if (setup) await p.evaluate(setup);
  await p.reload();
  await p.waitForSelector('.viewport canvas');
};
const state = () =>
  p.evaluate(() => {
    const T = window.__sketchcraftView.current;
    const L = window.__sketchcraftLive.current;
    return { tris: window.__sketchcraftRender.current.tris, groups: L.scene?.instanced?.length ?? 0, placements: L.scene?.instanced?.[0]?.ids.length ?? 0, layer: !!T?.inst, stats: T?.inst?.stats ?? null, expansions: window.__sketchcraftInstExpansions.count, why: window.__sketchcraftInstExpansions.last.split('\n').slice(1, 6).join(' | '), sel: L.sel, drawn: window.__sketchcraftFrames.drawn };
  });
const settle = async (want) => {
  const t0 = Date.now();
  let s = await state();
  while (Date.now() - t0 < 60_000 && (s.tris !== want || !s.drawn)) {
    await wait(150);
    s = await state();
  }
  return s;
};
// a tree: put the camera close to it and say where it is on the screen
const lookAtTree = (i) =>
  p.evaluate(async (n) => {
    const T = window.__sketchcraftView.current;
    const L = window.__sketchcraftLive.current;
    const inst = L.scene.instances[n];
    const m = inst.transform;
    const c = { x: m[12], y: m[13], z: m[14] + 2 };
    T.controls.target.set(c.x, c.y, c.z);
    T.camera.position.set(c.x + 0.5, c.y - 6, c.z + 22);
    T.controls.update();
    const d0 = window.__sketchcraftFrames.drawn;
    while (window.__sketchcraftFrames.drawn <= d0) await new Promise((r) => requestAnimationFrame(r));
    const v = new T.camera.position.constructor(c.x, c.y, c.z).project(T.camera);
    const r = T.renderer.domElement.getBoundingClientRect();
    return { id: inst.id, x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, i);

try {
  const r = await exec({ cmd: 'open', path: file });
  check(r.ok === true, `File > Open of the site works (${JSON.stringify(r).slice(0, 80)})`);
  const want = await (async () => {
    await up();
    return p.evaluate(async () => (await window.__sketchcraftLoadScene()).positions.length / 9);
  })();
  check(want > 100_000, `the site holds ${want} triangles when every tree is expanded`);

  console.log('\n## drawn as instances, never expanded');
  await up();
  let s = await settle(want);
  check(s.groups === 1 && s.placements === 1000, `the scene holds one component placed ${s.placements} times`);
  check(s.layer && s.stats.total === 1000, `and the viewport draws it as instances (${JSON.stringify(s.stats)})`);
  check(s.tris === want, `the view counts every triangle: ${s.tris} of ${want}`);
  check(s.expansions === 0, `nothing read a flat list while loading and fitting (${s.expansions} expansions) ${s.expansions ? s.why : ''}`);
  check(s.stats.boxes > 0 && s.stats.full + s.stats.faces + s.stats.boxes + s.stats.culled === 1000, `far copies are boxes (${s.stats.boxes}), near ones are not`);

  console.log('\n## picking, selecting and highlighting an instance');
  const at = await lookAtTree(37);
  await wait(300);
  await p.mouse.click(at.x, at.y);
  await wait(500);
  s = await state();
  check(s.sel.instances.length === 1 && s.sel.instances[0] === at.id, `a click on a tree selects that placement (${JSON.stringify(s.sel.instances)}, wanted ${at.id})`);
  const overlay = await p.evaluate(() => window.__sketchcraftView.current.overlay.children.length);
  check(overlay > 0, `and it is highlighted (${overlay} overlay objects)`);
  check(s.expansions === 0, `without expanding the scene (${s.expansions}) ${s.expansions ? s.why : ''}`);
  const near = await state();
  check(near.stats.full > 0 && near.stats.culled > 0, `from close in, near copies draw in full (${near.stats.full}) and copies out of view are not drawn (${near.stats.culled})`);
  await p.keyboard.press('Escape');
  await p.mouse.click(5, 5);

  console.log('\n## level of detail can be turned off');
  await up(() => localStorage.setItem('sketchcraft.labs.noLod', '1'));
  s = await settle(want);
  check(s.layer && s.stats.boxes === 0, `with it off, no copy is a box (${JSON.stringify(s.stats)})`);
  await up(() => localStorage.removeItem('sketchcraft.labs.noLod'));

  console.log('\n## drawn flat, the same');
  await up(() => localStorage.setItem('sketchcraft.labs.noInstancing', '1'));
  s = await settle(want);
  check(!s.layer && s.tris === want, `with instancing off the page expands them and draws ${s.tris} triangles as plain meshes`);
  const f = await lookAtTree(37);
  await wait(300);
  await p.mouse.click(f.x, f.y);
  await wait(500);
  s = await state();
  check(s.sel.instances.length === 1 && s.sel.instances[0] === f.id, `and a click on a tree selects the same placement (${JSON.stringify(s.sel)}, wanted ${f.id})`);
  await up(() => localStorage.removeItem('sketchcraft.labs.noInstancing'));

  console.log('\n## editing: moving and hiding a tree');
  s = await settle(want);
  const before = await p.evaluate(() => window.__sketchcraftLive.current.scene.instances[5].transform[12]);
  await p.evaluate(() => window.__sketchcraftRun({ cmd: 'move', ids: [window.__sketchcraftLive.current.scene.instances[5].id], by: [1.5, 0, 0] }));
  await wait(1200);
  const after = await p.evaluate(() => window.__sketchcraftLive.current.scene.instances[5].transform[12]);
  s = await settle(want);
  check(Math.abs(after - before - 1.5) < 1e-6 && s.layer, `a moved tree moves (${before.toFixed(2)} -> ${after.toFixed(2)}) and the rest stay instances`);
  const hid = await p.evaluate(async () => {
    const id = window.__sketchcraftLive.current.scene.instances[7].id;
    await window.__sketchcraftRun({ cmd: 'hide', ids: [id] });
    return id;
  });
  await wait(1500);
  s = await state();
  check(!s.layer && s.groups === 0, 'with a tree hidden the scene is flat triangles (no instances)');
  await p.evaluate((id) => window.__sketchcraftRun({ cmd: 'unhide', ids: [id] }), hid);
  await wait(1500);
  s = await settle(want);
  check(s.layer && s.placements === 1000, 'shown again, the instances are back');
} catch (e) {
  check(false, `stopped early: ${String(e.message ?? e).split('\n')[0]}`);
}
console.log(problems.length ? `page errors:\n${problems.join('\n')}` : 'no page errors');
console.log(failed ? `\n${failed} failed` : '\nall ok');
await b.close();
process.exit(failed || problems.length ? 1 : 0);
