import { exec } from '../lib.mjs';

export default {
  name: 'roulette-wheel',
  title: 'A roulette wheel',
  topic: 'Modeling',
  about: 'Inset with a depth sinks the bowl; Rotate a copy and type x36 for 37 pockets.',
  async setup() {
    await exec({ cmd: 'new' });
    const c = await exec({ cmd: 'circle', center: [0, 0, 0], radius: 0.4, segments: 48 });
    await exec({ cmd: 'pushpull', face: c.face, distance: 0.08, toward: [0, 0, 1] });
  },
  async steps(h) {
    const { page } = h;
    await page.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(0, 0, 0.04);
      T.camera.position.set(0.7, -0.75, 0.75);
      T.controls.update();
    });
    await page.waitForTimeout(600);
    await h.caption('A 48-sided base. Tools › Inset, click the top');
    await h.shot(900);
    await page.locator('.menubar').getByText('Tools', { exact: true }).click();
    await h.click(page.locator('.menu-pop, [role=menu]').getByText('Inset', { exact: true }).first(), { after: 300 });
    await h.clickAt(...(await h.at([0, 0, 0.08])));
    await h.caption('Type 0.06,-0.03: in 6 cm and down 3 cm, a bowl in one step');
    await h.type('0.06,-0.03');
    await h.shot(800);
    // a pocket divider, made a component off to the side, then set on the bowl
    const g = (await exec({ cmd: 'begin_group', name: 'Pocket divider' })).group;
    const r = await exec({ cmd: 'rect', from: [0.08, -0.004, 0.05], to: [0.32, 0.004, 0.05] });
    await exec({ cmd: 'pushpull', face: r.face, distance: 0.014, toward: [0, 0, 1] });
    await exec({ cmd: 'end_group' });
    await exec({ cmd: 'make_component', ids: [g], name: 'Pocket divider' });
    await h.caption('One pocket divider (a component). Select it, Option-Q, the centre');
    await h.key(' ', 'Select');
    await h.clickAt(...(await h.at([0.2, 0, 0.064])));
    await h.key('q', 'Rotate');
    await page.keyboard.down('Alt');
    await h.clickAt(...(await h.at([0, 0, 0.05])));
    await page.keyboard.up('Alt');
    const e = await h.at([0.32, 0, 0.05]);
    await h.clickAt(...e);
    await h.glide(...(await h.at([0.31, 0.06, 0.05])), { frames: 6, from: e });
    await h.caption('Type 9.73 (360 ÷ 37), then x36: the pockets all the way round');
    await h.type(String(360 / 37));
    await h.type('x36');
    await page.keyboard.press('Escape');
    await h.shot(1600);
  },
};
