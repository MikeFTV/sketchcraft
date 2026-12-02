import { exec } from '../lib.mjs';

export default {
  name: 'layout-tab',
  title: 'The Layout tab: sheets',
  topic: 'Architecture',
  about: 'Layout is for sheets: pages on the left; the title block, blueprint look and line styles on the right.',
  async setup() {
    await exec({ cmd: 'new' });
    const g = (await exec({ cmd: 'begin_group', name: 'Walls' })).group;
    const f = (await exec({ cmd: 'rect', from: [0, 0, 0], to: [4, 3, 0] })).face;
    await exec({ cmd: 'pushpull', face: f, distance: 2.5 });
    await exec({ cmd: 'end_group' });
    await exec({ cmd: 'tag', ids: [g], tag: 'Walls' });
    const sid = (await exec({ cmd: 'sheet_add', name: 'Plans', number: 'A-101', paper: 'a3', fields: { project: 'Garden room' } })).sheet;
    await exec({ cmd: 'viewport_add', sheet: sid, view: { type: 'plan', cut_z: 1.2, floor_z: 0 }, scale: 100, rect_mm: [20, 20, 180, 150], label: 'Plan' });
  },
  async steps(h) {
    const { page } = h;
    await h.caption('The Layout tab: your pages on the left');
    await h.click(page.getByRole('tab', { name: 'Layout' }));
    await page.waitForSelector('.paper-view');
    await page.locator('.page-row').first().locator('.page-main').click({ position: { x: 24, y: 12 } });
    await page.waitForTimeout(800);
    await h.shot(1600);
    await h.caption('On the right: the page, its title block and the blueprint look');
    await h.click(page.locator('.layout-inspector label.check input[type=checkbox]'));
    await h.shot(1600);
    await h.caption('Line styles for each tag sit below');
    await h.click(page.locator('.layout-lines summary'));
    await page.getByLabel('Line weight of tag Walls').selectOption('0.7');
    await h.shot(1600);
    await h.click(page.getByRole('tab', { name: 'Model' }));
  },
};
