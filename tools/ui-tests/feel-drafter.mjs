#!/usr/bin/env node
// User story: "I'm drawing a small two-storey building. I want the floors beside the model, the sizes of walls, doors
// and windows in one place, dimensions, and the walls' line weight and hatch, not a wall of paint swatches." The Arch tab
// is the drafting panel (#353): Floors and levels on the left; wall, room, door and window settings, dimensions and
// notes, and each tag's line weight and hatch on the right; paint folded away. Mouse and panels only.
//   node tools/ui-tests/run.mjs feel-drafter
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8091 SKETCHCRAFT_DOC=/tmp/x.sketchcraft node tools/ui-tests/feel-drafter.mjs
//     (against a dev page that runs the browser engine itself: VITE_ENGINE=wasm npx vite --port 8091)
import { feel } from './feel-lib.mjs';

const { p, X, scene, until, camera, key, fresh, story, check, wait, done } = await feel();

/** the workspace tab (or the Desktop layout's drop-down) */
const workspace = async (name) => {
  const tab = p.locator('.ws-switch button', { hasText: name });
  if (await tab.count()) await tab.first().click();
  else await p.locator('select.su-ws').selectOption({ label: name });
  await wait(400);
};
const titles = (sel) => p.locator(sel).evaluateAll((els) => els.map((e) => e.textContent.trim()));

await story('the Arch tab: floors on the left, the drafting panel on the right', async () => {
  await fresh(async () => {
    await X({ cmd: 'room_rect', from: [0, 0, 0], to: [6, 5, 0] });
    await X({ cmd: 'room_rect', from: [0, 0, 3], to: [6, 5, 3] });
    const g = (await X({ cmd: 'begin_group', name: 'Walls' })).group;
    const f = (await X({ cmd: 'rect', from: [8, 0, 0], to: [10, 2, 0] })).face;
    await X({ cmd: 'pushpull', face: f, distance: 2 });
    await X({ cmd: 'end_group' });
    await X({ cmd: 'tag', ids: [g], tag: 'Walls' });
  });
  await workspace('Arch');
  await camera([14, -12, 9], [3, 2.5, 2]);
  await wait(400);
  check((await p.locator('#side-tab-floors[aria-selected="true"]').count()) === 1, 'the left panel opens on Floors and levels');
  check((await p.locator('.floors-panel').count()) === 1, 'the Floors panel is there');
  check((await p.locator('.arch-panel').count()) === 1, 'the right panel is the Arch panel, even with nothing picked');
  const heads = await titles('.arch-panel > .section > .section-title');
  for (const t of ['Walls, rooms, doors and windows', 'Dimensions and notes', 'Line weights and hatches']) check(heads.includes(t), `it shows ${t}`);
  check((await p.locator('.arch-panel details[open]').count()) === 0, 'paint, stairs and the model settings are folded away');
  check((await p.locator('.arch-panel .swatches:visible').count()) === 0, 'no paint swatches on show');
  check((await p.locator('.ws-strip button', { hasText: /^Ground|^3D$/ }).count()) === 0, "the strip over the model leaves the floors to the panel");
});

await story('a floor plan from the Floors panel', async () => {
  const rows = p.locator('.floors-list li');
  const n = await rows.count();
  check(n >= 2, `the model's floors are listed, with 3D (${n} rows)`);
  await rows.first().click();
  await wait(500);
  check((await p.locator('.section-ctl').count()) === 1, 'clicking a floor cuts the plan at that floor (the section controls show)');
  await p.locator('.floors-list li', { hasText: '3D' }).click();
  await wait(400);
  check((await p.locator('.section-ctl').count()) === 0, '3D puts the whole building back');
});

await story('sizes for walls, doors and windows in one place', async () => {
  const wallThick = p.locator('.arch-parts .field', { hasText: 'Thickness' }).first().locator('input');
  check((await wallThick.count()) === 1, 'Walls has a thickness and a height; Doors and Windows have their sizes; Room too');
  await wallThick.fill('0.3');
  await wallThick.press('Enter');
  await wait(300);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('sketchcraft.build') || '{}'));
  check(Math.abs((saved.wallThickness ?? 0) - 0.3) < 1e-6, `the wall thickness is remembered for the next wall (${saved.wallThickness})`);
  await p.locator('.arch-panel summary', { hasText: 'Stairs, roofs and columns' }).click();
  await wait(200);
  check((await p.locator('.arch-panel details[open] .field').count()) >= 3, 'Stairs, roofs and columns open in place');
  await p.locator('.arch-panel summary', { hasText: 'Stairs, roofs and columns' }).click();
});

await story('dimensions, and the walls\' line weight and hatch', async () => {
  await p.locator('.arch-dims button', { hasText: 'Dimension' }).click();
  await wait(200);
  check((await p.locator('nav.toolbar button.tool.on[aria-label^="Dimension"], nav.toolbar button.tool.on[title^="Dimension"]').count()) === 1, 'Dimensions › Dimension picks the Dimension tool');
  await key('Escape');
  await p.locator('.arch-dims button', { hasText: 'Dimension' }).click();
  const weight = p.getByLabel('Line weight of tag Walls');
  check((await weight.count()) === 1, 'each tag has its pen weight and line style under Line weights and hatches');
  await weight.selectOption('0.5');
  const s = await until((s) => s.tagStyles?.Walls?.weight_mm === 0.5, 3000);
  check(s.tagStyles?.Walls?.weight_mm === 0.5, `Walls at 0.5 mm (${s.tagStyles?.Walls?.weight_mm})`);
  const hatch = p.getByLabel('Hatch of tag Walls', { exact: true });
  check((await hatch.count()) === 1, 'and a hatch button');
  await hatch.click();
  await wait(400);
  check((await p.getByLabel('Hatch pattern of tag Walls').count()) === 1, 'the hatch editor opens right there, with its patterns');
});

await story('nothing is lost: paint is a click away, and Model is as it was', async () => {
  await key('Escape');
  await p.locator('.arch-panel summary', { hasText: 'Paint' }).click();
  await wait(200);
  check((await p.locator('.arch-panel .swatches:visible').count()) > 0, 'Paint opens the swatches in place');
  await workspace('Model');
  check((await p.locator('.arch-panel, .floors-panel').count()) === 0, 'Model: no Arch panels');
});

await done();
