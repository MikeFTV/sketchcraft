import { installDownload, pageScene } from '../lib.mjs';
import { blank } from '../setups.mjs';

// Copy along a path (a download: core/plugins/pathcopy, which needs SketchCraft 0.3.16 or later). Its sample command
// draws a post and a curve; this selects both, spaces the copies, shows the preview and builds them.
export default {
  name: 'copy-along-path',
  title: 'Plugins: copy along a path',
  topic: 'Plugins',
  about: 'Copy along a path places a component along a line, arc or loop, by spacing or by count, turned to follow the path: a curved fence in one go, one Undo.',
  async setup() {
    installDownload('pathcopy', 'copy-along-a-path');
    await blank();
  },
  async steps(h) {
    const { page } = h;
    const fit = async () => {
      await page.locator('button', { hasText: /^\s*Fit\s*$/i }).first().click();
      await page.waitForTimeout(700);
    };
    const menu = async (label) => {
      await h.click(page.getByRole('menuitem', { name: 'File', exact: true }), { hold: 300, after: 300 });
      await h.click(page.getByRole('menuitem', { name: /^Plugins/ }), { hold: 300, after: 500 });
      await h.click(page.getByRole('menuitem', { name: label }));
    };

    await h.caption('Copy along a path: File › Plugins. The sample draws a post and a curve');
    await menu(/Copy along a path: sample fence/);
    await page.waitForTimeout(1200);
    await page.locator('button', { hasText: /^\s*Iso\s*$/i }).first().click();
    await fit();
    await h.shot(1200);

    await h.caption('Select the post, then add the curve with Shift');
    await page.keyboard.press('Space');
    const s = await pageScene(page);
    const t = s.instances.find((i) => i.name === 'Fence post').transform;
    const arc = s.edgeList.filter((e) => e.a[2] === 0 && e.b[2] === 0 && Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1]) > 0.25).sort((a, b) => b.a[1] - a.a[1]);
    const m = arc[0]; // a piece near the far side of the curve
    const [px, py] = await h.at([t[12] + 0.1, t[13] + 0.1, t[14] + 1.2]);
    await h.clickAt(px, py, { hold: 500, after: 700 });
    const [ex, ey] = await h.at([(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, 0]);
    await page.keyboard.down('Shift');
    await h.clickAt(ex, ey, { hold: 500, after: 800 });
    await page.keyboard.up('Shift');

    await h.caption('File › Plugins › Copy along a path…');
    await menu(/Copy along a path…/);
    const form = page.locator('.plugin-form');
    await form.waitFor();
    const field = (label) => form.locator('label.plugin-field').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) });
    await h.caption('Every distance, or a number of copies');
    await field('Spacing').locator('input').fill('0.5 m');
    await h.shot(1500);
    await h.click(form.getByRole('button', { name: 'Next' }), { hold: 400, after: 300 });
    await form.locator('.plugin-text', { hasText: /cop(y|ies)/ }).waitFor();
    await h.caption('The count and spacing, before anything is built');
    await h.shot(2000);
    await h.click(form.getByRole('button', { name: 'Build' }), { hold: 400, after: 300 });
    await page.waitForTimeout(1500);
    await h.caption('Each copy turns to follow the curve; they are one component, grouped');
    await page.locator('button', { hasText: /^\s*Iso\s*$/i }).first().click();
    await fit();
    await h.shot(2600);

    await h.caption('One Undo takes them all away');
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(700);
    await h.shot(1500);
  },
};
