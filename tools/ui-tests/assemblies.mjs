#!/usr/bin/env node
// User story: "I'm building a porch. I want a railing, and I want to change its spacing without redrawing it."
// Needs the native bridge (the shipped browser engine does not have the railing command yet), see docs/dev/building.md.
//   SHOT_DIR=/some/folder node tools/ui-tests/run.mjs assemblies
// A railing along a path, picked in the viewport; its settings in Entity Info; a different baluster spacing rebuilds it
// in place (same group, same name, nothing doubled). Tools > Railing makes one along the picked edges. A stair's rise
// rebuilds the stair with its railing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { feel } from './feel-lib.mjs';

const { p, X, scene, camera, click, fresh, story, check, wait, done } = await feel();
const shots = process.env.SHOT_DIR ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sc-shots-'));
fs.mkdirSync(shots, { recursive: true });
const shot = (name) => p.screenshot({ path: path.join(shots, `${name}.png`) });
const groups = async () => (await scene()).groups ?? [];
const kids = async (g, name) => (await groups()).filter((x) => x.parent === g && x.name === name).length;
const field = (label) => p.locator('.part-settings label.field', { hasText: label }).locator('input, select').first();

let railing = null;

await story('a railing along a path, its settings in Entity Info', async () => {
  await fresh(async () => {
    railing = (await X({ cmd: 'railing', path: [[0, 0, 0], [3, 0, 0], [3, 2, 0]], post_spacing: 1.5, baluster_spacing: 0.2 })).group;
    await X({ cmd: 'rename', id: railing, name: 'Porch railing' });
  });
  await camera([5.5, -4, 2.2], [1.5, 0.8, 0.5]);
  await wait(500);
  const s = await scene();
  check((await kids(railing, 'Post')) === 5, 'five posts: the ends, the corner and one between');
  check((await kids(railing, 'Baluster')) === 22, '22 balusters between them');
  await shot('railing-before');
  // pick it: a click on its rail selects the railing as one thing
  const info = await X({ cmd: 'part_info', group: railing });
  check(info.kind === 'railing', 'the engine remembers it is a railing');
  void s;
  await click([1.5, 0, 0.875]);
  await wait(600);
  const title = await p.locator('.part-settings-title').first().textContent().catch(() => '');
  check(/Railing/.test(title ?? ''), `Entity Info shows the railing's settings ("${title}")`);
});

await story('a different baluster spacing rebuilds it in place', async () => {
  if (railing == null) throw new Error('no railing');
  const before = (await groups()).length;
  const input = field('Baluster spacing');
  await input.click();
  await input.fill('0.3');
  await input.press('Enter');
  await wait(900);
  const s = await scene();
  const same = (s.groups ?? []).find((g) => g.id === railing);
  check(!!same && same.name === 'Porch railing', 'the same group, with its name');
  check((await kids(railing, 'Baluster')) === 14, `14 balusters at 0.3 m (${await kids(railing, 'Baluster')})`);
  check((await kids(railing, 'Post')) === 5, 'still five posts');
  check((await groups()).length < before, 'the old balusters are gone, nothing is doubled');
  await shot('railing-after');
});

await story('a stair with a railing rebuilds when its rise changes', async () => {
  let stair = null;
  await fresh(async () => {
    stair = (await X({ cmd: 'stairs', at: [0, 0, 0], rise: 2.0, width: 1.1, railing: 'both' })).group;
  });
  await camera([5, -5, 3], [1.5, 0.5, 1]);
  await wait(400);
  const first = (await groups()).length;
  await X({ cmd: 'rebuild', group: stair, set: { rise: 1.2 } });
  await wait(500);
  const s = await scene();
  check((s.groups ?? []).some((g) => g.id === stair), 'the stair keeps its group');
  check((await kids(stair, 'Left railing')) === 1 && (await kids(stair, 'Right railing')) === 1, 'both railings are rebuilt with it');
  check((await groups()).length <= first, 'and nothing is left over');
  await shot('stairs-railing');
});

await done();
