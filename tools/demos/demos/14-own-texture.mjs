import { exec } from '../lib.mjs';

export default {
  name: 'own-texture',
  title: 'Texture with your own picture',
  topic: 'Materials',
  about: 'Add a photo in the Textures panel, then paint it on with the Paint Bucket.',
  async setup() {
    await exec({ cmd: 'new' });
    const b = await exec({ cmd: 'rect', from: [0, 0, 0], to: [1.2, 0.6, 0] });
    await exec({ cmd: 'pushpull', face: b.face, distance: 0.04, toward: [0, 0, 1] });
  },
  async steps(h) {
    const { page } = h;
    await page.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(0.6, 0.3, 0);
      T.camera.position.set(1.9, -1.0, 1.1);
      T.controls.update();
    });
    await page.waitForTimeout(600);
    await h.caption('A plain table top. Textures › + takes a picture of your own');
    await h.shot(1200);
    // a wood picture, as if chosen in the file dialog
    const wood = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      const g = c.getContext('2d');
      for (let x = 0; x < 256; x++) {
        const k = Math.sin(x / 5) * 0.5 + Math.sin(x / 17) * 0.5;
        g.fillStyle = `rgb(${Math.round(150 + 45 * k)}, ${Math.round(98 + 28 * k)}, ${Math.round(58 + 12 * k)})`;
        g.fillRect(x, 0, 1, 64);
      }
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('.swatch.add + input[type=file]').first().setInputFiles({ name: 'Walnut.png', mimeType: 'image/png', buffer: Buffer.from(wood, 'base64') });
    await page.waitForTimeout(900);
    await h.caption('It becomes a material: pick it, then B and click the top');
    await h.click(page.locator('.swatch.texture').last());
    await h.key('b', 'Paint Bucket');
    await h.clickAt(...(await h.at([0.6, 0.3, 0.04])));
    await h.shot(900);
    await h.caption('…and the sides: the picture carries on round the edge');
    await h.clickAt(...(await h.at([0.6, 0, 0.02])));
    await h.clickAt(...(await h.at([1.2, 0.3, 0.02])));
    await h.shot(1600);
  },
};
