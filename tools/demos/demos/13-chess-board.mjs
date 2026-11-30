import { exec } from '../lib.mjs';

export default {
  name: 'chess-board',
  title: 'A chess board in a minute',
  topic: 'Modeling',
  about: 'One dark square made a component, then Move copies with x3: 32 squares in a chequer.',
  async setup() {
    await exec({ cmd: 'new' });
    const b = await exec({ cmd: 'rect', from: [0, 0, 0], to: [0.4, 0.4, 0] });
    await exec({ cmd: 'pushpull', face: b.face, distance: 0.03, toward: [0, 0, 1] });
    const g = (await exec({ cmd: 'begin_group', name: 'Dark square' })).group;
    const t = await exec({ cmd: 'rect', from: [0, 0, 0.03], to: [0.05, 0.05, 0.03] });
    await exec({ cmd: 'pushpull', face: t.face, distance: 0.003, toward: [0, 0, 1] });
    const ids = (await exec({ cmd: 'faces' })).faces.filter((f) => f.group === g).map((f) => f.id);
    await exec({ cmd: 'paint', ids, color: [0.16, 0.17, 0.2] });
    await exec({ cmd: 'end_group' });
    await exec({ cmd: 'make_component', ids: [g], name: 'Dark square' });
  },
  async steps(h) {
    const { page } = h;
    await page.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(0.2, 0.2, 0);
      T.camera.position.set(0.75, -0.45, 0.6);
      T.controls.update();
    });
    await page.waitForTimeout(600);
    await h.caption('A board, and one dark square made a component');
    await h.shot(1400);
    await h.caption('Select it, M, hold Option (Ctrl) and pick it up by its corner: a copy');
    await h.key(' ', 'Select');
    await h.clickAt(...(await h.at([0.025, 0.025, 0.033])));
    await h.key('m', 'Move');
    await page.keyboard.down('Alt');
    const a = await h.at([0, 0, 0.03]);
    await h.clickAt(...a);
    await page.keyboard.up('Alt');
    const b = await h.at([0.1, 0, 0.03]);
    await h.glide(...b, { frames: 8, from: a });
    await h.clickAt(...b);
    await h.caption('Type x3: three more, the same step apart');
    await h.type('x3');
    await h.caption('Window the row, copy it one square over and up');
    await h.key(' ', 'Select');
    const w0 = await h.at([-0.02, 0.07, 0.033]);
    const w1 = await h.at([0.42, -0.02, 0.033]);
    await page.mouse.move(...w0);
    await page.mouse.down();
    await h.glide(...w1, { frames: 6, from: w0 });
    await page.mouse.up();
    await h.key('m', 'Move');
    await page.keyboard.down('Alt');
    await h.clickAt(...a);
    await page.keyboard.up('Alt');
    const d = await h.at([0.05, 0.05, 0.03]);
    await h.glide(...d, { frames: 6, from: a });
    await h.clickAt(...d);
    await h.caption('Both rows, copied up the board, x3: all 32 squares');
    await h.key(' ', 'Select');
    const v0 = await h.at([-0.02, 0.12, 0.033]);
    await page.mouse.move(...v0);
    await page.mouse.down();
    await h.glide(...w1, { frames: 6, from: v0 });
    await page.mouse.up();
    await h.key('m', 'Move');
    await page.keyboard.down('Alt');
    await h.clickAt(...a);
    await page.keyboard.up('Alt');
    const u = await h.at([0, 0.1, 0.03]);
    await h.glide(...u, { frames: 6, from: a });
    await h.clickAt(...u);
    await h.type('x3');
    await page.keyboard.press('Escape');
    await h.shot(1600);
  },
};
