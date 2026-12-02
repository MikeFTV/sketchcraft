#!/usr/bin/env node
// User story: "I've modeled a crate. Can I finish it like a texture artist: wood on the sides, a glossy lid, the picture
// placed just so, and check the UVs, without hunting through panels?" The Design tab is the materials studio (#353):
// the Library (components, prebuilt parts, the model's textures) on the left; Fill, Finish, Textures, placing the
// picture and UVs on the right. Mouse and panels only, the way a user works.
//   node tools/ui-tests/run.mjs feel-designer
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8091 SKETCHCRAFT_DOC=/tmp/x.sketchcraft node tools/ui-tests/feel-designer.mjs
//     (against a dev page that runs the browser engine itself: VITE_ENGINE=wasm npx vite --port 8091)
import { feel } from './feel-lib.mjs';

const { p, X, scene, until, near, camera, click, key, fresh, story, check, wait, done } = await feel();

/** the workspace tab (or the Desktop layout's drop-down) */
const workspace = async (name) => {
  const tab = p.locator('.ws-switch button', { hasText: name });
  if (await tab.count()) await tab.first().click();
  else await p.locator('select.su-ws').selectOption({ label: name });
  await wait(400);
};
/** a picture of wood grain, made in the page */
const woodPng = () =>
  p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    for (let x = 0; x < 64; x++) {
      g.fillStyle = `rgb(${150 + 40 * Math.sin(x / 3)}, ${100 + 25 * Math.sin(x / 3)}, 60)`;
      g.fillRect(x, 0, 1, 64);
    }
    return c.toDataURL('image/png').split(',')[1];
  });
const top = (s) => s.faces.find((f) => f.outer.every((v) => near(v[2], 0.5, 0.001)));
const side = (s) => s.faces.find((f) => f.outer.every((v) => near(v[1], 0, 0.001)));
const look = () => camera([1.6, -1.4, 1.4], [0.25, 0.25, 0.25]);

await story('the Design tab: a materials studio, the Library at hand', async () => {
  await fresh(async () => {
    const r = await X({ cmd: 'rect', from: [0, 0, 0], to: [0.5, 0.5, 0] });
    await X({ cmd: 'pushpull', face: r.face, distance: 0.5, toward: [0, 0, 1] });
  });
  await workspace('Design');
  await look();
  const leftW = await p.evaluate(() => document.querySelector('.app > .panel.left')?.getBoundingClientRect().width ?? 0);
  check(leftW > 100, `Design shows a panel on the left (${Math.round(leftW)} px)`);
  check((await p.locator('#side-tab-library[aria-selected="true"]').count()) === 1, 'and it opens on the Library (components, prebuilt parts, textures)');
  check((await p.locator('.panel.left .section-title', { hasText: 'Textures' }).count()) === 1, "the Library has a Textures section for the model's pictures");
  check((await p.locator('.design-panel').count()) === 1, 'the right panel is the Design panel, even with nothing picked');
  for (const t of ['Fill', 'Finish', 'Textures', 'Placing the texture', 'UVs']) check((await p.locator('.design-panel .section-title', { hasText: t }).count()) > 0, `it shows ${t}`);
  check((await p.locator('.design-panel details[open]').count()) === 0, "the model's own settings are folded away");
  check((await p.locator('.model-transform').count()) === 0, "no modeling Transform here (that's the Model tab's job)");
  const tools = await p.locator('nav.toolbar button.tool').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') || b.title));
  check(tools.slice(0, 4).some((t) => /Paint Bucket/.test(t)) && tools.some((t) => /Texture Paint/.test(t)), `the paint tools lead the tool bar (${tools.slice(0, 4).map((t) => t.split(' ')[0]).join(', ')})`);
});

await story('wood on the sides, from a picture of my own', async () => {
  const before = (await scene()).materials?.length ?? 0;
  await p.locator('.design-panel .swatch.add + input[type=file]').setInputFiles({ name: 'Pine.png', mimeType: 'image/png', buffer: Buffer.from(await woodPng(), 'base64') });
  const s0 = await until((s) => (s.materials?.length ?? 0) > before, 4000);
  const mat = (s0.materials ?? []).find((m) => /pine/i.test(m.name));
  check(!!mat, `Textures › + takes a picture and makes it a material (${mat?.name ?? 'none'})`);
  const tile = p.locator('.panel.left .tile', { hasText: mat?.name ?? 'Pine' });
  await tile.first().waitFor({ timeout: 5000 }).catch(() => {});
  check((await tile.count()) === 1, 'the picture shows in the Library on the left too');
  await key('Space');
  await click([0.25, 0, 0.25]); // the front side
  await tile.locator('.tile-hit').click();
  await wait(300);
  const s = await scene();
  check(side(s)?.material === mat?.name, `pick the front, click the Library's Pine: the front is wood (${side(s)?.material})`);
});

await story('a glossy red lid', async () => {
  await key('Space');
  await click([0.25, 0.25, 0.5]);
  await p.locator('.design-fill .swatch').nth(8).click(); // the red
  await wait(250);
  await p.locator('.design-panel .finishes button', { hasText: 'Gloss' }).click();
  await wait(300);
  const s = await scene();
  const t = top(s);
  const m = (s.materials ?? []).find((m) => m.name === t?.material);
  check(!!m && m.color[0] > 0.6 && m.color[1] < 0.3, `pick the lid, a red swatch: it's red (${m?.color.map((c) => c.toFixed(2))})`);
  check(m && m.roughness != null && m.roughness < 0.2, `Finish › Gloss: shiny (roughness ${m?.roughness})`);
});

await story('placing the picture and checking the UVs', async () => {
  await key('Space');
  await click([0.25, 0, 0.25]);
  await p.locator('.design-panel button', { hasText: 'Position texture' }).click();
  await wait(400);
  check((await p.locator('[data-testid="pos-overlay"]').count()) === 1, 'with the wooden front picked, Placing › Position texture puts the picture on it with handles');
  await key('Escape');
  await wait(300);
  const box = p.locator('.design-panel label.check input');
  await box.check();
  check(await box.isChecked(), 'UVs › the checker is one tick away');
  await box.uncheck();
  await p.locator('.design-panel button', { hasText: 'UV editor' }).click();
  await wait(400);
  check((await p.locator('.uv-panel, [data-testid="uv-panel"]').count()) > 0, 'UVs › UV editor opens the 2D view of the picked faces');
  await key('Escape');
});

await story('back to Model: the modeling panels come back', async () => {
  await key('Escape');
  await workspace('Model');
  await wait(300);
  const leftW = await p.evaluate(() => document.querySelector('.app > .panel.left')?.getBoundingClientRect().width ?? 0);
  check(leftW < 1 && (await p.locator('.design-panel').count()) === 0, 'Model: no left panel, no Design panel');
});

await done();
