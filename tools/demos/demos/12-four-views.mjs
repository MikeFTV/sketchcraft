import { exec } from '../lib.mjs';

/** where a model point shows in Four Views pane `i` (0 Top, 1 Perspective, 2 Front, 3 Right), once it's the active one */
const inPane = (page, i, pt) =>
  page.evaluate(([i, [x, y, z]]) => {
    const T = window.__sketchcraftView.current;
    const v = T.camera.position.clone().set(x, y, z).project(T.camera);
    const r = document.querySelector('.viewport canvas').getBoundingClientRect();
    const w = r.width / 2, h = r.height / 2;
    return [r.left + (i % 2) * w + ((v.x + 1) / 2) * w, r.top + (i >= 2 ? h : 0) + ((1 - v.y) / 2) * h];
  }, [i, pt]);
/** a fraction of pane i's box, as a screen point */
const paneAt = (page, i, fx, fy) =>
  page.evaluate(([i, fx, fy]) => {
    const r = document.querySelector('.viewport canvas').getBoundingClientRect();
    const w = r.width / 2, h = r.height / 2;
    return [r.left + ((i % 2) + fx) * w, r.top + ((i >= 2 ? 1 : 0) + fy) * h];
  }, [i, fx, fy]);

export default {
  name: 'four-views',
  title: 'Four Views',
  topic: 'Basics',
  about: 'Top, Perspective, Front and Right side by side: draw in one pane, push in another.',
  async setup() {
    await exec({ cmd: 'new' });
    // a little ground to frame the panes on
    await exec({ cmd: 'rect', from: [-2, -1.5, 0], to: [2, 1.5, 0], as: 'pad' });
    await exec({ cmd: 'delete', ids: ['@pad'] });
  },
  async steps(h) {
    const { page } = h;
    await h.caption('View bar › 4 Views: Top, Perspective, Front and Right');
    await h.click(page.locator('.views button', { hasText: /^\s*4 Views\s*$/i }));
    await h.shot(1200);
    await h.caption('Click a pane to work in it: it gets the blue outline');
    const t0 = await paneAt(page, 0, 0.15, 0.8);
    await h.glide(...t0, { frames: 8 });
    await h.clickAt(...t0);
    await h.shot(700);
    await h.caption('R in the Top pane: a rectangle, typed 2,1.5');
    await h.key('r', 'Rectangle');
    const a = await inPane(page, 0, [-1, -0.75, 0]);
    await h.clickAt(...a);
    await h.glide(...(await inPane(page, 0, [0.6, 0.5, 0])), { frames: 8, from: a });
    await h.type('2,1.5');
    await h.shot(800);
    await h.caption('Click Perspective, then P, click the face, type 1');
    await page.keyboard.press('Space');
    const pm = await paneAt(page, 1, 0.12, 0.85);
    await h.glide(...pm, { frames: 8, from: a });
    await h.clickAt(...pm);
    await h.key('p', 'Push/Pull');
    const c = await inPane(page, 1, [0, 0, 0]);
    await h.clickAt(...c);
    await h.glide(c[0], c[1] - 40, { frames: 6, from: c });
    await h.type('1');
    await h.shot(1000);
    await h.caption('Each pane keeps its own camera; Fit works on the one you clicked');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Space');
    for (const i of [0, 2, 3]) {
      const q = await paneAt(page, i, 0.85, 0.85);
      await h.glide(...q, { frames: 4 });
      await h.clickAt(...q);
      await page.locator('.views button', { hasText: /^\s*Fit\s*$/i }).first().click();
      await page.waitForTimeout(300);
    }
    await h.shot(1400);
  },
};
