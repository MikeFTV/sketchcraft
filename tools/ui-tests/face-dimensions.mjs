#!/usr/bin/env node
// Face-aligned, editable dimensions (#445): "I dimension a wall from above and the dimension should lie in the wall,
// not float in the plane that happens to face the camera. Then let me change how far out it sits."
// Dimension tool: two corners, then pull out with the cursor over the wall: the dimension lies in that wall's plane and
// the hint says so. Click its number: Entity Info shows the offset, extension lines and plane; each edit is one Undo step.
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8093 node tools/ui-tests/face-dimensions.mjs
import { feel } from './feel-lib.mjs';

const { p, X, scene, camera, move, click, key, fresh, story, check, near, until, wait, done } = await feel();

const dims = async () => (await scene()).annotations.filter((a) => a.kind === 'dimension');
const len = (v) => Math.hypot(...v);
const number = () => p.locator('.labels .label:not(.live) > span', { hasText: /4/ }).first();

await story('a dimension on a wall lies in the wall, and its offset can be edited', async () => {
  await fresh(async () => {
    const r = await X({ cmd: 'rect', from: [0, 0, 0], to: [4, 3, 0] });
    await X({ cmd: 'pushpull', face: r.face, distance: 2, toward: [0, 0, 1] });
  });
  // seen from the front and above, so the plane facing the camera is tilted off the wall
  await camera([2, -9, 6], [2, 0, 1]);
  await wait(300);
  await key('d');
  await click([0, 0, 2]);
  await click([4, 0, 2]);
  // pull out with the cursor over the front wall
  await move([2, 0, 1]);
  await move([2.1, 0, 1.1]); // the pick under the cursor catches up a frame after it arrives
  const hint = await p.locator('.snap .snap-label').allTextContents();
  check(hint.some((t) => /face/i.test(t)), `the hint says the dimension is on the face (${JSON.stringify(hint)})`);
  await click([2.1, 0, 1.1]);
  await until((s) => s.annotations.length > 0);
  const d = (await dims())[0];
  check(!!d, 'a dimension is made');
  check(d?.plane && near(d.plane[0], 0, 0.01) && near(Math.abs(d.plane[1]), 1, 0.01) && near(d.plane[2], 0, 0.01), `it lies in the wall's plane (${JSON.stringify(d?.plane)})`);
  check(d && near(d.offset[1], 0, 0.01) && near(len(d.offset), 1, 0.3), `and is pulled out along the wall (offset ${JSON.stringify(d?.offset?.map((v) => +v.toFixed(2)))})`);
  const first = d ? len(d.offset) : 0;

  // pick it: Entity Info shows its fields
  await key('Escape');
  await number().click();
  await wait(300);
  check((await p.locator('.dimension-info').count()) === 1, 'clicking the number shows the dimension in Entity Info');
  const offsetField = p.locator('.dimension-info input[data-field=offset]');
  await offsetField.fill('2.5');
  await offsetField.press('Enter');
  await wait(400);
  const e = (await dims())[0];
  check(e && near(len(e.offset), 2.5, 0.01) && near(e.offset[1], 0, 0.01), `typing an offset moves the line out (${e && len(e.offset).toFixed(2)} m, still in the wall)`);
  check(e?.plane && near(Math.abs(e.plane[1]), 1, 0.01), 'and keeps its plane');

  // the gap of the extension lines; Undo takes each edit back in one step
  const gap = p.locator('.dimension-info input[data-field=gap]');
  await gap.fill('0.2');
  await gap.press('Enter');
  await wait(400);
  check(near((await dims())[0].gap ?? -1, 0.2, 0.001), 'the extension gap is stored');
  await X({ cmd: 'undo' });
  check((await dims())[0].gap == null, 'one Undo takes the gap back');
  check(near(len((await dims())[0].offset), 2.5, 0.01), 'and leaves the offset edit');
  await X({ cmd: 'undo' });
  check(near(len((await dims())[0].offset), first, 0.01), 'one more Undo takes the offset back');
  await X({ cmd: 'redo' });

  // the plane: aligned to the blue axis
  await wait(300);
  await number().click();
  await wait(300);
  await p.locator('.dimension-info select.dim-plane').selectOption('z');
  await wait(400);
  const f = (await dims())[0];
  check(f?.plane && near(f.plane[2], 1, 0.01), `choosing the Z plane stores it (${JSON.stringify(f?.plane)})`);
});

await story('without a face the dimension is as before', async () => {
  await fresh(async () => X({ cmd: 'rect', from: [0, 0, 0], to: [6, 4, 0] }));
  await key('d');
  await click([0, 0, 0]);
  await click([6, 0, 0]);
  await move([3, -1, 0]);
  await click([3, -1, 0]);
  await until((s) => s.annotations.length > 0);
  const d = (await dims())[0];
  check(!!d, 'a dimension is made');
});

await done();
