#!/usr/bin/env node
// User story (#27): "I drew three circles for a vase. Can I loft a surface through them, and change it afterwards?"
// Pick the circles in order (click, Shift-click), Tools > Loft…: the vase is there as a preview; change the segments
// and it is remade in place; Done keeps it; Entity Info's "Edit loft…" reopens it; Escape takes a change back.
//   node tools/ui-tests/run.mjs feel-loft
import { feel } from './feel-lib.mjs';

const { p, X, scene, camera, click, key, fresh, story, check, wait, done } = await feel();

const loftGroups = async () => ((await scene()).groups ?? []).filter((g) => /loft/i.test(g.name ?? ''));
const faceCount = async () => (await scene()).faces.length;
const menu = async (title, item) => {
  await p.locator('.menubar').getByText(title, { exact: true }).click();
  await p.locator('.menu-pop, [role=menu]').getByText(item, { exact: true }).first().click();
  await wait(300);
};

await story('Loft a vase from three circles, then edit it', async () => {
  // three circles standing in the front view, side by side, so the vase is lofted along x
  await fresh(async () => {
    for (const [x, r] of [[-12, 3], [0, 5], [12, 2.5]]) await X({ cmd: 'circle', center: [x, 0, 0], radius: r, normal: [0, 1, 0], segments: 24 });
  });
  await camera([0, -42, 4], [0, 0, 0]);
  await wait(300);
  await key('Escape');
  await click([-12, 0, 0]);
  await p.keyboard.down('Shift');
  await click([0, 0, 0]);
  await click([12, 0, 0]);
  await p.keyboard.up('Shift');
  await menu('Tools', 'Loft…');
  const panel = p.locator('.loft-panel');
  check((await panel.count()) === 1, 'the Loft panel opens over the view');
  check((await panel.locator('.loft-row').count()) === 3, 'the three circles picked are the profiles, in order');
  await wait(900);
  check((await loftGroups()).length === 1, 'a loft is previewed as soon as there are two or more profiles');
  const info = (await loftGroups()).length ? await X({ cmd: 'part_info', group: (await loftGroups())[0].id }) : {};
  check(info.kind === 'loft', 'the previewed group remembers it is a loft');

  const before = await faceCount();
  await panel.getByLabel(/segments/i).first().fill('3');
  await wait(1000);
  const after = await faceCount();
  check(after < before, `fewer segments remake the loft in place (${before} faces, then ${after})`);
  check((await loftGroups()).length === 1, 'it is the same loft, not a second one');

  await panel.getByRole('button', { name: 'Done' }).click();
  await wait(400);
  check((await p.locator('.loft-panel').count()) === 0, 'Done closes the panel');
  check((await loftGroups()).length === 1, 'and keeps the loft');

  // select the loft and change it from Entity Info
  await key('Escape');
  await click([-6, -3.5, 0]);
  await wait(400);
  const edit = p.getByRole('button', { name: 'Edit loft…' });
  check((await edit.count()) === 1, 'Entity Info offers Edit loft… on the loft');
  await edit.click();
  await wait(500);
  check((await p.locator('.loft-panel .loft-row').count()) === 3, 'it opens with the loft’s three profiles');
  check((await faceCount()) === after, 'opening it leaves the loft as it was');
  await p.locator('.loft-panel').getByLabel(/segments/i).first().fill('10');
  await wait(1000);
  const more = await faceCount();
  check(more > after, `more segments remake it (${after} faces, then ${more})`);
  await p.locator('.loft-panel').getByRole('checkbox', { name: /Close the ends/ }).uncheck();
  await wait(1000);
  check((await faceCount()) < more, 'turning the caps off leaves the ends open');
  await key('Escape');
  await wait(800);
  check((await p.locator('.loft-panel').count()) === 0, 'Escape closes the panel');
  check((await faceCount()) === after, 'and takes the changes back');
});

await done();
