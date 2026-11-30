#!/usr/bin/env node
// Side panels can be made wider and narrower (#338): in each layout with a side panel, dragging the panel's inner
// edge changes its width, the 3D view gives way, the width is kept after a reload, it never goes under 180 px or past
// half the window, the arrow keys move it, and a double-click puts it back.
// In a real browser against the dev page and bridge (docs/dev/building.md), on a scratch model.
import { launch, PAGE } from '../demos/lib.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? ` (${more})` : ''}`);
  if (!ok) failed++;
};

const b = await launch();
const problems = [];
// layout -> the panel each handle sizes, and which way is wider
const CASES = [
  { layout: 'classic', panel: '.app > .panel.left', side: 'left', wider: +1 },
  { layout: 'classic', panel: '.app > .panel.right', side: 'right', wider: -1 },
  { layout: 'side', panel: '.app > .panel.left', side: 'right', wider: -1 },
  { layout: 'desktop', panel: '.app > .panel.right', side: 'right', wider: -1 },
];

for (const c of CASES) {
  const tag = `${c.layout}, ${c.side === 'left' ? 'left' : 'right'} panel`;
  const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1400, height: 850 } });
  await ctx.addInitScript((l) => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.clear();
        localStorage.setItem('sketchcraft.layout', l);
        localStorage.setItem('sketchcraft.help', 'off');
        // the Model workspace opens without a left panel now; View > Left panel remembers it in these edits
        localStorage.setItem('sketchcraft.workspaceEdits', JSON.stringify({ model: { showLeft: true } }));
        sessionStorage.setItem('seeded', '1');
      }
    } catch {}
  }, c.layout);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(String(e)));
  await p.goto(PAGE);
  await p.waitForSelector('.viewport canvas');
  await wait(600);
  const width = () => p.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().width ?? 0, c.panel);
  const stage = () => p.evaluate(() => document.querySelector('.app > .stage')?.getBoundingClientRect().width ?? 0);
  const handle = p.locator(`.panel-splitter[data-side="${c.side}"]`);
  check((await handle.count()) === 1, `${tag}: the panel has a handle on its inner edge`);
  if ((await handle.count()) !== 1) {
    await ctx.close();
    continue;
  }
  const w0 = await width();
  const s0 = await stage();
  const hb = await handle.boundingBox();
  const x = hb.x + hb.width / 2, y = hb.y + hb.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + c.wider * 60, y, { steps: 5 });
  await p.mouse.move(x + c.wider * 120, y, { steps: 5 });
  await p.mouse.up();
  await wait(200);
  const w1 = await width();
  check(Math.abs(w1 - (w0 + 120)) <= 4, `${tag}: dragging the edge 120 px makes it 120 px wider`, `${Math.round(w0)} -> ${Math.round(w1)}`);
  check(Math.abs((await stage()) - (s0 - (w1 - w0))) <= 4, `${tag}: the 3D view gives way`);

  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(600);
  check(Math.abs((await width()) - w1) <= 4, `${tag}: the width is kept after a reload`, `${Math.round(await width())}`);

  // too far either way
  const hb2 = await p.locator(`.panel-splitter[data-side="${c.side}"]`).boundingBox();
  await p.mouse.move(hb2.x + 3, hb2.y + 100);
  await p.mouse.down();
  await p.mouse.move(hb2.x + 3 + c.wider * 2000, hb2.y + 100, { steps: 4 });
  await p.mouse.up();
  await wait(150);
  check((await width()) <= 1400 * 0.5 + 2, `${tag}: never more than half the window`, `${Math.round(await width())}`);
  const hb3 = await p.locator(`.panel-splitter[data-side="${c.side}"]`).boundingBox();
  await p.mouse.move(hb3.x + 3, hb3.y + 100);
  await p.mouse.down();
  await p.mouse.move(hb3.x + 3 - c.wider * 2000, hb3.y + 100, { steps: 4 });
  await p.mouse.up();
  await wait(150);
  check(Math.abs((await width()) - 180) <= 2, `${tag}: never narrower than 180 px`, `${Math.round(await width())}`);

  // keyboard
  await p.locator(`.panel-splitter[data-side="${c.side}"]`).focus();
  await p.keyboard.press(c.wider > 0 ? 'ArrowRight' : 'ArrowLeft');
  await wait(100);
  check(Math.abs((await width()) - 196) <= 2, `${tag}: an arrow key makes it 16 px wider`, `${Math.round(await width())}`);

  await p.locator(`.panel-splitter[data-side="${c.side}"]`).dblclick();
  await wait(200);
  check(Math.abs((await width()) - w0) <= 2, `${tag}: a double-click puts the width back`, `${Math.round(await width())} vs ${Math.round(w0)}`);
  await ctx.close();
}

check(problems.length === 0, 'no page errors', problems.join('; '));
await b.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
