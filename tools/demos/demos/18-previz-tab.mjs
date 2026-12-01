import { exec } from '../lib.mjs';

export default {
  name: 'previz-tab',
  title: 'The Previz tab: scenes, sun and renders',
  topic: 'Rendering',
  about: 'Previz is for presenting: cameras and scenes on the left; sun and shadows, the renders and the timeline on the right.',
  async setup() {
    await exec({ cmd: 'new' });
    await exec({ cmd: 'room_rect', from: [0, 0, 0], to: [6, 5, 0] });
    await exec({ cmd: 'room_rect', from: [0, 0, 3], to: [6, 5, 3] });
  },
  async steps(h) {
    const { page } = h;
    const look = (eye) =>
      page.evaluate((eye) => {
        const T = window.__sketchcraftView.current;
        T.controls.target.set(3, 2.5, 2);
        T.camera.position.set(...eye);
        T.controls.update();
      }, eye);
    await look([13, -11, 8]);
    await page.waitForTimeout(500);
    await h.caption('A house to show. The Previz tab is for presenting it');
    await h.click(page.getByRole('tab', { name: 'Previz' }));
    await h.shot(1400);
    await h.caption('Left: stand somewhere, then save the view as a scene');
    await look([12, -3, 2.5]);
    await page.locator('.panel.left input.wide-input').fill('Front door');
    await h.click(page.locator('.panel.left .row button', { hasText: 'Save' }));
    await look([13, -11, 8]);
    await h.caption('Right: shadows, then a place around the house');
    await h.click(page.locator('.previz-sun label.check', { hasText: 'Shadows' }).locator('input'));
    await h.click(page.locator('.previz-panel .env-tile', { hasText: 'Park' }));
    await h.shot(1400);
    await h.caption('Render, Render with Blender and the Timeline are one click each');
    await h.click(page.locator('.previz-anim button', { hasText: 'Timeline' }));
    await h.shot(1400);
    await page.locator('.timeline button', { hasText: /close|×|✕/i }).first().click().catch(() => {});
    await h.click(page.getByRole('tab', { name: 'Model' }));
  },
};
