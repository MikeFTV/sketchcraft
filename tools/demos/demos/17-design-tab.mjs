import { exec } from '../lib.mjs';

export default {
  name: 'design-tab',
  title: 'The Design tab: materials and assets',
  topic: 'Materials',
  about: 'Design is a materials studio: the Library on the left, Fill, Finish, Textures and UVs on the right.',
  async setup() {
    await exec({ cmd: 'new' });
    const b = await exec({ cmd: 'rect', from: [0, 0, 0], to: [0.5, 0.5, 0] });
    await exec({ cmd: 'pushpull', face: b.face, distance: 0.5, toward: [0, 0, 1] });
  },
  async steps(h) {
    const { page } = h;
    await page.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(0.25, 0.25, 0.25);
      T.camera.position.set(1.6, -1.4, 1.4);
      T.controls.update();
    });
    await page.waitForTimeout(500);
    await h.caption('A plain crate. The Design tab is for finishing it');
    await h.click(page.getByRole('tab', { name: 'Design' }));
    await h.shot(1400);
    await h.caption('Textures › + takes a picture: it joins the Library on the left');
    const wood = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      const g = c.getContext('2d');
      for (let x = 0; x < 256; x++) {
        const k = Math.sin(x / 5) * 0.5 + Math.sin(x / 17) * 0.5;
        g.fillStyle = `rgb(${Math.round(170 + 40 * k)}, ${Math.round(125 + 25 * k)}, ${Math.round(75 + 12 * k)})`;
        g.fillRect(x, 0, 1, 64);
      }
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('.design-panel .swatch.add + input[type=file]').setInputFiles({ name: 'Pine.png', mimeType: 'image/png', buffer: Buffer.from(wood, 'base64') });
    await page.waitForTimeout(900);
    await h.shot(1000);
    await h.caption('Pick a side, click Pine in the Library');
    await h.key(' ', 'Select');
    await h.clickAt(...(await h.at([0.25, 0, 0.25])));
    await h.click(page.locator('.panel.left .tile', { hasText: 'Pine' }).locator('.tile-hit'));
    await h.clickAt(...(await h.at([0.5, 0.25, 0.25])));
    await h.click(page.locator('.panel.left .tile', { hasText: 'Pine' }).locator('.tile-hit'));
    await h.shot(1000);
    await h.caption('The lid: a red from Fill, then Finish › Gloss');
    await h.clickAt(...(await h.at([0.25, 0.25, 0.5])));
    await h.click(page.locator('.design-fill .swatch').nth(8));
    await h.click(page.locator('.design-panel .finishes button', { hasText: 'Gloss' }));
    await h.shot(1200);
    await h.caption('Placing the texture and UVs sit right below');
    await h.clickAt(...(await h.at([0.25, 0, 0.25])));
    await h.click(page.locator('.design-panel button', { hasText: 'Position texture' }));
    await h.shot(1600);
    await h.key('Escape', 'Done');
    await h.click(page.getByRole('tab', { name: 'Model' }));
  },
};
