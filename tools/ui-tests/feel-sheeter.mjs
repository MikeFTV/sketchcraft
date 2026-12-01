#!/usr/bin/env node
// User story: "My plan is drawn. I need a sheet: a title block, the plan at 1:100, thicker walls, and the blueprint look."
// The Layout tab keeps the pages on the left and its inspector on the right (#353): Page, Title block, Blueprint look,
// the views on the page (and a picked view's scale), and the tags' line styles tucked below. Mouse and panels only.
//   node tools/ui-tests/run.mjs feel-sheeter
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8091 SKETCHCRAFT_DOC=/tmp/x.sketchcraft node tools/ui-tests/feel-sheeter.mjs
//     (against a dev page that runs the browser engine itself: VITE_ENGINE=wasm npx vite --port 8091)
import { feel } from './feel-lib.mjs';

const { p, X, scene, fresh, story, check, wait, done } = await feel();

/** the workspace tab (or the Desktop layout's drop-down) */
const workspace = async (name) => {
  const tab = p.locator('.ws-switch button', { hasText: name });
  if (await tab.count()) await tab.first().click();
  else await p.locator('select.su-ws').selectOption({ label: name });
  await wait(400);
};
const titles = (sel) => p.locator(sel).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const sheet = async () => (await X({ cmd: 'sheets_info' })).sheets?.[0];

await story('the Layout tab: pages on the left, the sheet\'s settings on the right', async () => {
  await fresh(async () => {
    const g = (await X({ cmd: 'begin_group', name: 'Walls' })).group;
    const f = (await X({ cmd: 'rect', from: [0, 0, 0], to: [4, 3, 0] })).face;
    await X({ cmd: 'pushpull', face: f, distance: 2.5 });
    await X({ cmd: 'end_group' });
    await X({ cmd: 'tag', ids: [g], tag: 'Walls' });
    const sid = (await X({ cmd: 'sheet_add', name: 'Plans', number: 'A-101', paper: 'a3' })).sheet;
    await X({ cmd: 'viewport_add', sheet: sid, view: { type: 'plan', cut_z: 1.2, floor_z: 0 }, scale: 100, rect_mm: [20, 20, 180, 150], label: 'Plan' });
  });
  await workspace('Layout');
  await p.waitForSelector('.paper-view');
  await p.locator('.page-row').first().locator('.page-main').click({ position: { x: 24, y: 12 } });
  await wait(600);
  check((await p.locator('#side-tab-pages[aria-selected="true"]').count()) === 1, 'the left panel opens on Pages');
  const heads = await titles('.layout-inspector .section-title');
  for (const t of ['Page', 'Title block', 'Blueprint look']) check(heads.some((h) => h.startsWith(t)), `the inspector shows ${t}`);
  check((await p.locator('.layout-lines').count()) === 1 && (await p.locator('.layout-lines[open]').count()) === 0, 'Line styles are folded below');
});

await story('a title block and the blueprint look', async () => {
  await p.locator('.layout-inspector label.check input[type=checkbox]').click();
  await wait(600);
  await wait(300);
  const after = await sheet();
  check(after?.fields?.blueprint === 'true', `Blueprint look › white on blue is saved on the page (${after?.fields?.blueprint})`);
});

await story('the walls drawn thicker', async () => {
  await p.locator('.layout-lines summary').click();
  await wait(200);
  const weight = p.getByLabel('Line weight of tag Walls');
  check((await weight.count()) === 1, 'Line styles lists each tag with its pen weight and line style');
  await weight.selectOption('0.7');
  await wait(400);
  const tagged = await scene();
  check(tagged?.tagStyles?.Walls?.weight_mm === 0.7, `Walls at 0.7 mm on the sheet (${tagged?.tagStyles?.Walls?.weight_mm})`);
});

await story('back to Model: as it was', async () => {
  await workspace('Model');
  check((await p.locator('.layout-inspector').count()) === 0, 'Model: no sheet inspector');
});

await done();
