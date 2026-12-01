import { exec } from '../lib.mjs';

export default {
  name: 'arch-tab',
  title: 'The Arch tab: drafting',
  topic: 'Architecture',
  about: 'Arch is for drafting: floors on the left; wall, door and window settings, dimensions, line weights and hatches on the right.',
  async setup() {
    await exec({ cmd: 'new' });
    await exec({ cmd: 'room_rect', from: [0, 0, 0], to: [6, 5, 0] });
    await exec({ cmd: 'room_rect', from: [0, 0, 3], to: [6, 5, 3] });
    const g = (await exec({ cmd: 'begin_group', name: 'Walls' })).group;
    const f = (await exec({ cmd: 'rect', from: [8, 0, 0], to: [10, 2, 0] })).face;
    await exec({ cmd: 'pushpull', face: f, distance: 2 });
    await exec({ cmd: 'end_group' });
    await exec({ cmd: 'tag', ids: [g], tag: 'Walls' });
  },
  async steps(h) {
    const { page } = h;
    await page.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(4, 2.5, 2);
      T.camera.position.set(14, -12, 9);
      T.controls.update();
    });
    await page.waitForTimeout(500);
    await h.caption('The Arch tab is the drafting table: floors on the left');
    await h.click(page.getByRole('tab', { name: 'Arch' }));
    await h.shot(1400);
    await h.caption('One click on a floor shows its plan; 3D goes back');
    await h.click(page.locator('.floors-list li').first(), { after: 1400 });
    await h.click(page.locator('.floors-list li', { hasText: '3D' }));
    await h.caption('Right: sizes for the next wall, door and window');
    await h.shot(1400);
    await h.caption('Dimensions and notes, then each tag\'s line weight and hatch');
    await page.locator('.arch-lines').scrollIntoViewIfNeeded();
    await h.click(page.getByLabel('Line weight of tag Walls'));
    await page.getByLabel('Line weight of tag Walls').selectOption('0.5');
    await h.shot(1400);
    await h.click(page.getByRole('tab', { name: 'Model' }));
  },
};
