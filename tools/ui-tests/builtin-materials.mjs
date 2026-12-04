#!/usr/bin/env node
// User story: "SketchUp gives me brick, wood and glass out of the box. Can I paint a wall with brick from the Library
// without hunting for a photo?" The built-in materials (#348): CC0 pictures from ambientCG in the Library (Design) and
// the Textures section, grouped by kind, searchable, painted at their real-world size.
//   node tools/ui-tests/run.mjs builtin-materials
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8091 SKETCHCRAFT_DOC=/tmp/x.sketchcraft node tools/ui-tests/builtin-materials.mjs
import { feel } from './feel-lib.mjs';

const { p, X, scene, until, camera, fresh, story, check, wait, done } = await feel();

const workspace = async (name) => {
  const tab = p.locator('.ws-switch button', { hasText: name });
  if (await tab.count()) await tab.first().click();
  else await p.locator('select.su-ws').selectOption({ label: name });
  await wait(400);
};

await story('the Library has Materials, grouped like SketchUp', async () => {
  await fresh(async () => {
    const r = await X({ cmd: 'rect', from: [0, 0, 0], to: [3, 0.2, 0] });
    await X({ cmd: 'pushpull', face: r.face, distance: 2.5, toward: [0, 0, 1] });
  });
  await workspace('Design');
  await camera([4, -5, 3], [1.5, 0, 1]);
  const sec = p.locator('.panel.left .builtin-materials');
  check((await sec.count()) === 1, 'the Library shows a Materials section');
  const cats = (await sec.locator('details > summary').allTextContents()).map((t) => t.trim());
  check(cats.length === 13 && cats[0] === 'Wood' && cats.includes('Brick') && cats.includes('Glass and water'), `with the kinds (${cats.join(', ')})`);
  await sec.locator('details[data-cat="brick"] > summary').click();
  await wait(1200);
  const imgs = await sec.locator('details[data-cat="brick"] img.thumb').evaluateAll((a) => a.filter((i) => i.complete && i.naturalWidth === 128).length);
  check(imgs >= 3, `Brick opens with its thumbnails (${imgs})`);
  await p.screenshot({ path: process.env.SHOT || '/tmp/builtin-materials.png' });
});

await story('searching by name, then a click paints with the picture at its real size', async () => {
  await p.locator('.panel.left .lib-search').fill('brick');
  await wait(300);
  const names = (await p.locator('.panel.left .builtin-materials .tile-name').allInnerTexts()).map((t) => t.trim());
  check(names.length >= 3 && names.every((n) => /^Bricks/.test(n)), `"brick" leaves the bricks (${names.join(', ')})`);
  await p.locator('.panel.left .builtin-materials [data-material="Bricks060"]').click();
  const s = await until((s) => s.materials.some((m) => m.texture && m.name === 'Bricks 060'), 6000);
  const m = s.materials.find((m) => m.name === 'Bricks 060');
  check(!!m?.texture, 'the model now has the material with its picture');
  check(Math.abs(m.texture.width - 1.05) < 0.01, `at its real-world size (${m?.texture?.width} m)`);
  // the tool switch can land a frame after the material does (#474): wait for it rather than read it once
  const onTool = () => p.locator('nav.toolbar button.tool.on').first().getAttribute('aria-label', { timeout: 500 }).catch(() => '');
  let tool = await onTool();
  for (let i = 0; i < 30 && !/paint/i.test(tool || ''); i++) { await wait(100); tool = await onTool(); }
  check(/paint/i.test(tool || ''), `and the paint bucket is up (${tool})`);
});

await story('glass and water are colour materials, no picture', async () => {
  await p.locator('.panel.left .lib-search').fill('glass');
  await wait(300);
  await p.locator('.panel.left .builtin-materials [data-material="glass-clear"]').click();
  const s = await until((s) => s.materials.some((m) => m.name === 'Clear glass'));
  const g = s.materials.find((m) => m.name === 'Clear glass');
  check(!!g && !g.texture, 'Clear glass is in the model without a picture');
  check(g?.glass === true, 'and it is glass (renders see through it)');
});

await done();
