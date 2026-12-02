import fs from 'node:fs';
import path from 'node:path';
import { exec, installDownload, pageScene, ROOT } from '../lib.mjs';

// The sample the plugin ships (core/plugins/giftracer/dancing-bird.gif) and its outlines, frame by frame, in GIF
// pixels (tools/demos/data/dancing-bird.json): what this demo traces by hand.
const BIRD = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/demos/data/dancing-bird.json'), 'utf8'));
const N = BIRD.frames.length;

export default {
  name: 'gif-tracer',
  title: 'Trace a GIF, frame by frame',
  topic: 'Plugins',
  about: 'Trace the dancing bird: every frame becomes a see-through board; trace it with Freehand, step with onion skin, play it back, export your own GIF.',
  async setup() {
    // Trace a GIF is a download: it is installed first, sample file and all (core/plugins/giftracer)
    installDownload('giftracer', 'trace-a-gif');
    await exec({ cmd: 'new' });
  },
  async steps(h) {
    const { page } = h;
    await h.caption('File › Plugins › Trace a GIF…');
    await h.click(page.locator('[role=menubar] > .menubar-item > button[data-menu="file"]'), { after: 400 });
    await h.click(page.getByRole('menuitem', { name: /^Plugins/ }), { after: 400 });
    await h.click(page.getByRole('menuitem', { name: /Trace a GIF/ }));
    await h.caption('Pick any GIF, or the sample: a dancing bird');
    await h.click(page.getByTestId('plugin-sample'), { after: 600 });
    await h.click(page.locator('form.plugin-form button[type=submit], form.plugin-form .btn.primary').first());
    await page.waitForSelector('form.plugin-form input[type=text]', { timeout: 15000 });
    await h.caption('How big the boards are, and which plane they stand on');
    await h.shot(1000);
    await h.click(page.locator('form.plugin-form button[type=submit], form.plugin-form .btn.primary').first(), { after: 300 });
    await page.locator('[data-testid=flip-count]').filter({ hasText: `of ${N}` }).waitFor({ timeout: 30000 });
    await page.locator('.sheet-backdrop').getByRole('button', { name: 'Close' }).click();

    // the board, and the camera square on to the bird
    const box = await page.evaluate(() => {
      const g = window.__sketchcraftView.current.pickMesh.geometry;
      g.computeBoundingBox();
      return [g.boundingBox.min.toArray(), g.boundingBox.max.toArray()];
    });
    const [x0, , z0] = box[0];
    const [x1, , z1] = box[1];
    const px = ([x, y]) => [x0 + (x / BIRD.w) * (x1 - x0), 0, z1 - (y / BIRD.h) * (z1 - z0)];
    const m = (l) => (l / BIRD.w) * (x1 - x0);
    const all = BIRD.frames.flatMap((f) => f.body);
    const top = px([0, Math.min(...all.map((q) => q[1]))])[2];
    const bot = px([0, Math.max(...all.map((q) => q[1]))])[2];
    await page.evaluate(([cz, hgt]) => {
      const T = window.__sketchcraftView.current;
      // pulled back so the bird sits above the flipbook bar, clear of the panels
      const d = (hgt / 2 / Math.tan(((T.camera.fov ?? 50) * Math.PI) / 360)) * 2.1;
      T.controls.target.set(0, 0, cz);
      T.camera.position.set(0, -d, cz);
      T.controls.update();
    }, [(top + bot) / 2 - 0.42 * (top - bot), top - bot]);
    await page.waitForTimeout(600);
    await h.caption('Each frame is a see-through, locked board. The bar steps through them');
    await h.shot(1200);
    await h.click(page.getByTestId('flip-next'), { after: 500 });
    await h.click(page.getByTestId('flip-next'), { after: 500 });
    await h.click(page.getByTestId('flip-prev'), { after: 400 });
    await h.click(page.getByTestId('flip-prev'), { after: 700 });

    const freehand = page.getByRole('button', { name: /^Freehand/ }).first();
    /** Drag Freehand along an outline; a frame of the demo every `every` points (0: none). */
    const drag = async (pts, closed, every) => {
      await freehand.click();
      const route = closed ? [...pts, pts[0]] : pts;
      const s = await h.at(px(route[0]));
      await page.mouse.move(...s);
      await page.mouse.down();
      for (let i = 1; i < route.length; i++) {
        await page.mouse.move(...(await h.at(px(route[i]))), { steps: 6 });
        if (every && i % every === 0) await h.shot(90);
      }
      await page.mouse.up();
      await page.waitForTimeout(300);
    };
    const eye = async ([x, y, r], show) => {
      const c = await h.at(px([x, y]));
      const e = await h.at(px([x + r, y]));
      await page.mouse.move(...c);
      await page.keyboard.press('c');
      await page.mouse.click(...c);
      for (let i = 1; i <= 4; i++) await page.mouse.move(c[0] + ((e[0] - c[0]) * i) / 4, c[1]);
      await page.keyboard.type(m(r).toFixed(3));
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      await page.keyboard.press('Space');
      if (show) await h.shot(300);
    };
    const trace = async (f, every) => {
      await drag(f.body, true, every);
      await drag(f.beak, true, every && Math.max(2, every >> 1));
      if (f.wing.length) await drag(f.wing, false, every && 2);
      for (const e of f.eyes) await eye(e, !!every);
    };

    await h.caption('Freehand round the bird, Circle for the eyes: it all stays on the board');
    await trace(BIRD.frames[0], 4);
    await h.shot(700);

    await h.caption('Onion skin: the frame before shows faintly. Trace the next one');
    await h.click(page.getByTestId('flip-next'), { after: 900 });
    await trace(BIRD.frames[1], 8);
    await h.caption('…and the rest');
    for (let n = 3; n <= N; n++) {
      await page.getByTestId('flip-next').click();
      await page.locator('[data-testid=flip-count]').filter({ hasText: `Frame ${n} of ${N}` }).waitFor();
      await page.waitForTimeout(400);
      await trace(BIRD.frames[n - 1], 0);
      await h.shot(350);
    }

    // a dab of paint: each frame's body in the GIF's own colour, a grey beak, dark eyes
    await h.caption('Paint it');
    await exec({ cmd: 'close' });
    const s = await pageScene(page);
    for (let n = 1; n <= N; n++) {
      const f = BIRD.frames[n - 1];
      const g = s.groups.find((x) => x.name === `Frame ${n}`);
      const faces = s.faces.filter((x) => x.group === g?.id).sort((a, b) => b.area - a.area);
      const mid = (fc) => fc.outer.reduce((a, v) => [a[0] + v[0] / fc.outer.length, a[1] + v[2] / fc.outer.length], [0, 0]);
      const isEye = (fc) => f.eyes.some((e) => { const q = px([e[0], e[1]]); const [x, z] = mid(fc); return Math.hypot(x - q[0], z - q[2]) < m(e[2]) * 1.05; });
      const eyes = faces.filter(isEye);
      const rest = faces.filter((fc) => !eyes.includes(fc));
      if (rest[0]) await exec({ cmd: 'paint', ids: [rest[0].id], color: BIRD.colors[n - 1] });
      if (rest.length > 1) await exec({ cmd: 'paint', ids: rest.slice(1).map((x) => x.id), color: [0.45, 0.47, 0.45] });
      if (eyes.length) await exec({ cmd: 'paint', ids: eyes.map((x) => x.id), color: [0.08, 0.08, 0.09] });
    }
    await page.waitForTimeout(500);
    await h.shot(600);

    await h.caption('Boards off, and Play: the GIF’s own timing');
    await h.click(page.getByTestId('flip-onion'), { after: 200 });
    await h.click(page.getByTestId('flip-boards'), { after: 300 });
    await h.click(page.getByTestId('flip-play'), { hold: 300, after: 100 });
    for (let i = 0; i < 12; i++) await h.shot(110);
    await page.getByTestId('flip-play').click();
    await h.caption('File › Export › Flipbook… makes your tracing a GIF of your own');
    await h.shot(1800);
  },
};
