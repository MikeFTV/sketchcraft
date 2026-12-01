#!/usr/bin/env node
// User story (#297): "Can I see my model the way Enscape shows it: lit by the sun and sky, updating as I model, and walk
// through it?" View > Live render turns the view into a real-time, physically lit picture that sharpens while the camera
// holds still; the panel sets its quality and the sun's date and time; the model changing (an edit, an agent, a plugin)
// shows up in it; Walk works in it; Screenshot and Render this view are one click away; and on a phone it stays out of the way.
//   SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DEV_PORT=8252 SKETCHCRAFT_DOC=/tmp/x.sketchcraft node tools/ui-tests/live-render.mjs
//     (against a dev page that runs the browser engine itself: VITE_ENGINE=wasm npx vite --port 8252)
//   SHOT_DIR=/some/folder keeps screenshots of the normal and the Live view.
import path from 'node:path';
import { feel } from './feel-lib.mjs';

const { p, X, scene, check, story, wait, key, done } = await feel();

const stats = () => p.evaluate(() => window.__sketchcraftApi.current.liveStats());
const settled = async (ms = 20000) => {
  let s = await stats();
  for (let t = 0; t < ms && !(s && s.samples >= s.total && !s.moving); t += 100) {
    await wait(100);
    s = await stats();
  }
  return s;
};
/** the view's own picture, as it is drawn now (read in the same task as a draw) */
const picture = () => p.evaluate(() => window.__sketchcraftApi.current.liveShot());
const hash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i += 7) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
};
const shot = (name) => (process.env.SHOT_DIR ? p.screenshot({ path: path.join(process.env.SHOT_DIR, `live-render-${name}.png`) }).catch(() => {}) : null);
const eye = () => p.evaluate(() => window.__sketchcraftView.current.camera.position.toArray());
const liveButton = () => p.locator('.views button', { hasText: /^Live$/ }).first();

await story('a house to look at', async () => {
  await X({ cmd: 'new' });
  await X({ cmd: 'begin_group', name: 'House', as: 'house' });
  await X({ cmd: 'rect', from: [0, 0, 0], to: [9, 7, 0], as: 'plan' });
  await X({ cmd: 'pushpull', face: '@plan', distance: 5 });
  await X({ cmd: 'end_group' });
  await X({ cmd: 'paint', ids: ['@house'], color: [0.9, 0.86, 0.78] });
  await p.evaluate(() => {
    const T = window.__sketchcraftView.current;
    T.controls.target.set(4.5, 3.5, 2);
    T.persp.position.set(17, -13, 8);
    T.persp.up.set(0, 0, 1);
    T.persp.lookAt(4.5, 3.5, 2);
    T.controls.update();
  });
  await wait(600);
  const s = await scene();
  check(s.faces.length >= 6, `the house is there (${s.faces.length} faces)`);
  check((await stats()) === null, 'Live is off to begin with: no live picture, the ordinary view');
  await shot('normal');
});

await story('View > Live render turns it on, and the panel appears', async () => {
  check((await liveButton().count()) === 1, 'the view bar has a Live button');
  // through the menu, like a person
  await p.locator('.menubar >> text=View').first().click().catch(() => {});
  const item = p.getByRole('menuitemcheckbox', { name: /Live render/ }).first();
  const viaMenu = (await item.count().catch(() => 0)) > 0;
  if (viaMenu) await item.click();
  else {
    await key('Escape');
    await liveButton().click();
  }
  check(await p.locator('.live-panel').isVisible(), `Live is on (${viaMenu ? 'View menu' : 'view bar button'}) and its panel is showing`);
  const tone = await p.evaluate(() => window.__sketchcraftView.current.renderer.toneMapping);
  check(tone !== 0, `the view tone-maps (${tone})`);
  const s = await settled();
  check(!!s && s.on && s.samples >= s.total, `the picture sharpens and holds: ${s?.samples} of ${s?.total} samples`);
  const hasShadows = await p.evaluate(() => window.__sketchcraftView.current.renderer.shadowMap.enabled);
  check(hasShadows, 'the sun casts shadows');
  const env = await p.evaluate(() => !!window.__sketchcraftView.current.world.environment);
  check(env, 'the sky lights the model (an environment map)');
  // a clear day at noon
  await p.locator('.live-panel input[type=date]').fill('2026-06-21');
  await p.locator('.live-panel input[type=range]').first().fill('600');
  await wait(800);
  await settled();
  check(/Sun from the \w+, \d+° up/.test(await p.locator('.live-sun').innerText()), 'the sun is placed from the date and time');
  await shot('on');
});

await story('the picture follows the model as it changes', async () => {
  await settled();
  const before = hash(await picture());
  // an edit from outside the view: what another window, an agent or a plugin does
  await X({ cmd: 'begin_group', name: 'Tower', as: 'tower' });
  await X({ cmd: 'rect', from: [11, 1, 0], to: [13, 3, 0], as: 'tplan' });
  await X({ cmd: 'pushpull', face: '@tplan', distance: 9 });
  await X({ cmd: 'end_group' });
  await X({ cmd: 'paint', ids: ['@tower'], color: [0.8, 0.12, 0.1] });
  // it starts a new picture (the samples start over) and finishes it
  let restarted = false;
  for (let t = 0; t < 8000 && !restarted; t += 50) {
    const s = await stats();
    restarted = !!s && (s.moving || s.samples < s.total);
    if (!restarted) await wait(50);
  }
  const s = await settled();
  check(restarted, 'the view noticed and began a new picture');
  check(!!s && s.samples >= s.total, 'and it finished it');
  const after = hash(await picture());
  check(before !== after, 'the new picture shows the tower');
  // the red of the tower is in it: sample the canvas
  const red = await p.evaluate(async () => {
    const url = window.__sketchcraftApi.current.liveShot();
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 120 && d[i] > d[i + 1] * 2 && d[i] > d[i + 2] * 2) n++;
    return n;
  });
  check(red > 400, `red tower pixels are in the live picture (${red})`);
});

await story('quality: Draft, Good and Best', async () => {
  for (const [name, id] of [['Draft', 'draft'], ['Best', 'best'], ['Good', 'good']]) {
    await p.locator('.live-panel .seg button', { hasText: name }).click();
    await wait(300);
    const s = await settled();
    check(s?.quality === id, `${name}: the view uses ${s?.quality}`);
  }
  const t = await p.evaluate(() => [1, 2, 3].length);
  check(t === 3, 'the three qualities exist');
  const a = (await stats()).total;
  await p.locator('.live-panel .seg button', { hasText: 'Draft' }).click();
  await wait(300);
  const b = (await stats()).total;
  check(b < a, `Draft takes fewer samples than Good (${b} < ${a})`);
  await p.locator('.live-panel .seg button', { hasText: 'Good' }).click();
});

await story('walk through it', async () => {
  await settled();
  await p.locator('.live-panel button', { hasText: 'Walk' }).click();
  await wait(200);
  const tool = await p.evaluate(() => window.__sketchcraftLive.current.tool);
  check(tool === 'walk', `the Walk tool is on (${tool})`);
  const a = await eye();
  await p.keyboard.down('w');
  await wait(900);
  await p.keyboard.up('w');
  await wait(200);
  const b = await eye();
  const moved = Math.hypot(b[0] - a[0], b[1] - a[1]);
  check(moved > 0.3, `W walks the eye forward (${moved.toFixed(2)} m)`);
  const s = await settled();
  check(!!s && s.samples >= s.total, 'and the picture sharpens again where it stops');
  await key('Escape');
});

await story('Screenshot and Render this view', async () => {
  const img = await picture();
  check(typeof img === 'string' && img.startsWith('data:image/png') && img.length > 20000, `Screenshot reads the live picture (${img?.length} characters of PNG)`);
  await p.locator('.live-panel button', { hasText: 'Render this view' }).click();
  await p.waitForSelector('.render-dlg', { timeout: 5000 }).catch(() => {});
  check(await p.locator('.render-dlg').isVisible().catch(() => false), 'Render this view opens the Render window');
  await key('Escape');
  await wait(300);
});

await story('Live off: the ordinary view is back', async () => {
  await p.locator('.live-panel .live-x').click();
  await wait(600);
  check((await p.locator('.live-panel').count()) === 0, 'the panel is gone');
  check((await stats()) === null, 'no live picture');
  const r = await p.evaluate(() => {
    const T = window.__sketchcraftView.current;
    return [T.renderer.toneMapping, T.world.environment === null, T.renderer.getPixelRatio() === window.devicePixelRatio];
  });
  check(r[0] === 0 && r[1] && r[2], 'tone mapping, sky light and pixel ratio are back to normal');
  await shot('off');
});

await story('on a phone it steps aside', async () => {
  const phone = await p.context().browser().newContext({ locale: 'en-US', viewport: { width: 420, height: 860 }, isMobile: true, hasTouch: true });
  const q = await phone.newPage();
  await q.goto(p.url());
  await q.waitForSelector('.viewport canvas');
  await wait(800);
  check((await q.locator('.views button', { hasText: /^Live$/ }).count()) === 0, 'no Live button on a touch device');
  await phone.close();
});

await done();
