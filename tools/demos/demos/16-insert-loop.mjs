import { exec } from '../lib.mjs';

export default {
  name: 'insert-loop',
  title: 'Insert Loop',
  topic: 'Modeling',
  about: 'Hover an edge to see the loop round its strip of faces; click to cut it, or type a count first.',
  async setup() {
    await exec({ cmd: 'new' });
    const c = await exec({ cmd: 'circle', center: [0, 0, 0], radius: 0.5, segments: 24 });
    await exec({ cmd: 'pushpull', face: c.face, distance: 1.2, toward: [0, 0, 1] });
  },
  async steps(h) {
    const { page } = h;
    await page.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(0, 0, 0.6);
      T.camera.position.set(2.6, -2.9, 1.9);
      T.controls.update();
    });
    await page.waitForTimeout(600);
    await h.caption('Tools › Insert Loop');
    await page.locator('.menubar').getByText('Tools', { exact: true }).click();
    await h.click(page.locator('.menu-pop, [role=menu]').getByText('Insert Loop', { exact: true }).first(), { after: 300 });
    // the side edge facing the camera
    const edge = [0.5 * Math.cos(-Math.PI / 4), 0.5 * Math.sin(-Math.PI / 4), 0.6];
    await h.caption('Hover a side edge: the loop it would cut shows all the way round');
    await h.glide(...(await h.at(edge)), { frames: 8 });
    await h.shot(900);
    await h.caption('Click: cut');
    await h.clickAt(...(await h.at(edge)));
    await h.shot(700);
    await h.caption('Type 3 first, then click: three loops, evenly spaced');
    const low = await h.at([edge[0], edge[1], 0.3]);
    await h.glide(...low, { frames: 4 });
    await h.type('3');
    await h.clickAt(...low);
    await h.shot(1600);
  },
};
