#!/usr/bin/env node
// User story: "My house is modeled and I have to show it: a couple of camera angles saved as scenes, a place around it,
// shadows on, then a render and a turntable, without wading through paint swatches." The Previz tab is the render and
// presentation panel (#353): Cameras and the saved scenes on the left; sun and shadows, the renders (photoreal and the
// Blender bridge), the animation timeline and the setting on the right; paint folded away. Mouse and panels only.
//   node tools/ui-tests/run.mjs feel-previz
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8091 SKETCHCRAFT_DOC=/tmp/x.sketchcraft node tools/ui-tests/feel-previz.mjs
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

await story('the Previz tab: scenes and cameras on the left, the presentation panel on the right', async () => {
  await fresh(async () => {
    const r = await X({ cmd: 'rect', from: [0, 0, 0], to: [4, 3, 0] });
    await X({ cmd: 'pushpull', face: r.face, distance: 2.5, toward: [0, 0, 1] });
  });
  await workspace('Previz');
  await camera([8, -8, 5], [2, 1.5, 1]);
  check((await p.locator('#side-tab-views[aria-selected="true"]').count()) === 1, 'the left panel opens on the scenes (Views)');
  check((await p.locator('.panel.left .previz-cameras').count()) === 1, 'with Cameras above them');
  check((await p.locator('.previz-panel').count()) === 1, 'the right panel is the Previz panel, even with nothing picked');
  const heads = await titles('.previz-panel > .section > .section-title');
  for (const t of ['Sun and shadows', 'Render', 'Animation', 'Environments']) check(heads.includes(t), `it shows ${t}`);
  check((await p.locator('.previz-panel details[open]').count()) === 0, 'paint and the model settings are folded away');
  check((await p.locator('.previz-panel .swatches:visible').count()) === 0, 'no paint swatches on show');
  check((await p.locator('.design-panel, .model-transform').count()) === 0, "no Design or modeling panels here");
});

await story('two scenes from two camera angles', async () => {
  await p.locator('.previz-cameras button', { hasText: 'Look around' }).click();
  await wait(200);
  check((await p.locator('.previz-cameras button[aria-pressed="true"]').innerText()) === 'Look around', 'Cameras › Look around picks the camera tool');
  await key('Escape');
  await p.locator('.previz-cameras button[aria-pressed="true"]').click().catch(() => {});
  for (const [name, eye] of [['Front door', [8, -8, 2]], ['From above', [6, -6, 9]]]) {
    await camera(eye, [2, 1.5, 1]);
    await p.locator('.panel.left input.wide-input').fill(name);
    await p.locator('.panel.left .row button', { hasText: 'Save' }).click();
    await wait(300);
  }
  const s = await scene();
  check(s.views.length === 2 && s.views.some((v) => v.name === 'From above'), `Save adds the scenes (${s.views.map((v) => v.name).join(', ')})`);
  check((await p.locator('.panel.left .views-list li', { hasText: 'Front door' }).count()) === 1, 'they list on the left');
});

await story('shadows and a place around the house', async () => {
  const sh = p.locator('.previz-sun label.check', { hasText: 'Shadows' }).locator('input');
  const was = await sh.isChecked();
  await sh.click();
  await wait(200);
  check((await sh.isChecked()) !== was, `Sun and shadows › Shadows toggles (${was} to ${!was})`);
  await p.locator('.previz-panel .env-tile', { hasText: 'Park' }).click();
  const s = await until((s) => !!s.environment, 4000);
  check(s.environment === 'park', `Environments › Park puts the house in a park (${s.environment})`);
});

await story('a render and a turntable', async () => {
  await p.locator('.previz-render button', { hasText: 'Render…' }).first().click();
  await wait(500);
  check((await p.locator('.render-dlg').count()) === 1, 'Render › Render… opens the render window (size, quality, sun)');
  await key('Escape');
  await wait(300);
  await p.locator('.previz-render button', { hasText: 'Blender' }).click();
  await wait(500);
  check((await p.locator('.render-dlg').count()) === 1, 'Render › Render with Blender… opens the same window for the Blender bridge');
  await key('Escape');
  await wait(300);
  await p.locator('.previz-anim button', { hasText: 'Timeline' }).click();
  await wait(500);
  check((await p.locator('.timeline').count()) === 1, 'Animation › Timeline opens the timeline for turntables, walkthroughs and sun studies');
  await p.locator('.timeline button', { hasText: /close|×|✕/i }).first().click().catch(() => {});
});

await story('nothing is lost: paint is a click away, and the other tabs are as they were', async () => {
  await key('Escape');
  await p.locator('.previz-panel summary', { hasText: 'Paint' }).click();
  await wait(200);
  check((await p.locator('.previz-panel .swatches:visible').count()) > 0, 'Paint opens the swatches in place');
  await workspace('Model');
  check((await p.locator('.previz-panel').count()) === 0, 'Model: no Previz panel');
});

await done();
