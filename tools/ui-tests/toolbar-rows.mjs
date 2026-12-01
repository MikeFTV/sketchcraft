#!/usr/bin/env node
// The tool bar along the bottom or top can be made taller to show every tool (#338): on a window too narrow for one
// row, dragging the bar's edge adds a row (fewer tools under "more"), a double-click shows them all, the rows are
// kept after a reload, and a double-click again goes back to one row. And the paint color sits beside the Paint tool
// (#338), in the Floating, Classic and Vertical layouts.
// In a real browser against the dev page and bridge (docs/dev/building.md), on a scratch model.
// SHOT_DIR keeps a picture of each for looking at.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, PAGE } from '../demos/lib.mjs';

const shots = process.env.SHOT_DIR ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sc-rows-'));
fs.mkdirSync(shots, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? ` (${more})` : ''}`);
  if (!ok) failed++;
};

const b = await launch();
const problems = [];
const open = async (layout, w, h, left = true) => {
  const ctx = await b.newContext({ locale: 'en-US', viewport: { width: w, height: h } });
  await ctx.addInitScript(([l, left]) => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.clear();
        localStorage.setItem('sketchcraft.layout', l);
        localStorage.setItem('sketchcraft.help', 'off');
        // the Model workspace opens without a left panel now; View > Left panel remembers it in these edits
        if (left) localStorage.setItem('sketchcraft.workspaceEdits', JSON.stringify({ model: { showLeft: true } }));
        sessionStorage.setItem('seeded', '1');
      }
    } catch {}
  }, [layout, left]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(String(e)));
  await p.goto(PAGE);
  await p.waitForSelector('.viewport canvas');
  await wait(600);
  return { ctx, p };
};
const state = (p) =>
  p.evaluate(() => {
    const bar = document.querySelector('.toolbar');
    const more = bar.querySelector('.tool.more') ? bar.querySelector('.tool.more').title || 'more' : '';
    const r = bar.getBoundingClientRect();
    return { rows: Number(bar.dataset.rows ?? 1), tools: bar.querySelectorAll('.tool:not(.more)').length, more, h: r.height, top: r.top, bottom: r.bottom, w: r.width };
  });
const chipBesidePaint = (p) =>
  p.evaluate(() => {
    const chip = document.querySelector('.toolbar .chip');
    const prev = chip?.previousElementSibling;
    return !!chip && (prev?.getAttribute('aria-label') ?? '').startsWith('Paint Bucket');
  });

for (const [layout, grow] of [['floating', 'up'], ['classic', 'down']]) {
  const { ctx, p } = await open(layout, 1180, 800);
  const s0 = await state(p);
  check(s0.more !== '', `${layout}, 1180 px wide: some tools are under "more" in one row`, s0.more);
  const grip = p.locator('.toolbar-grip');
  check((await grip.count()) === 1, `${layout}: the bar has an edge to drag`);
  const g = await grip.boundingBox();
  const x = g.x + g.width / 2, y = g.y + g.height / 2;
  const dir = grow === 'up' ? -1 : 1;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x, y + dir * 25, { steps: 4 });
  await p.mouse.move(x, y + dir * 45, { steps: 4 });
  await p.mouse.up();
  await wait(250);
  const s1 = await state(p);
  check(s1.rows === 2 && s1.tools > s0.tools, `${layout}: dragging the edge one row's height gives two rows and more tools`, `${s0.rows}/${s0.tools} -> ${s1.rows}/${s1.tools}`);
  check(grow === 'up' ? Math.abs(s1.bottom - s0.bottom) < 2 : Math.abs(s1.top - s0.top) < 2, `${layout}: the bar grows ${grow}, its other edge stays`);
  // the edge must be reachable with the pointer once the bar has grown (the Shape strip docks just above the bar)
  const gripFree = await p.evaluate(() => {
    const r = document.querySelector('.toolbar-grip').getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit?.closest('.toolbar-grip');
  });
  check(gripFree, `${layout}: after growing, the bar's edge is not covered by another panel (the Shape strip)`);
  // dispatched, so the rest of the checks still run when something sits over the edge
  await p.locator('.toolbar-grip').dispatchEvent('dblclick');
  await wait(250);
  const s2 = await state(p);
  check(s2.more === '' && s2.rows >= 2, `${layout}: a double-click shows every tool`, `${s2.rows} rows, ${s2.tools} tools`);
  check(s2.w <= 1180, `${layout}: the rows fit the window`, `${Math.round(s2.w)}`);
  check(await chipBesidePaint(p), `${layout}: the paint color is beside the Paint tool`);
  const clear = await p.evaluate(() => {
    const bar = document.querySelector('.toolbar').getBoundingClientRect();
    const v = document.querySelector('.measure')?.getBoundingClientRect();
    const grip = document.querySelector('.toolbar-grip').getBoundingClientRect();
    const cross = !!v && v.left < bar.right && bar.left < v.right && v.top < bar.bottom && bar.top < v.bottom;
    return { cross, gripOnBar: grip.top >= bar.top - 4 && grip.bottom <= bar.bottom + 4 };
  });
  check(!clear.cross, `${layout}: the Value box stays clear of the taller bar`);
  check(clear.gripOnBar, `${layout}: the edge to drag is on the bar`);
  await p.screenshot({ path: path.join(shots, `${layout}-rows.png`) });
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(600);
  const s3 = await state(p);
  check(s3.rows === s2.rows && s3.more === '', `${layout}: the rows are kept after a reload`, `${s3.rows}`);
  await p.locator('.toolbar-grip').dblclick();
  await wait(250);
  const s4 = await state(p);
  check(s4.rows === 1 && s4.more !== '', `${layout}: a double-click again goes back to one row`, `${s4.rows}, ${s4.more}`);
  await ctx.close();
}

// a wide window: one row holds everything, nothing to drag
{
  const { ctx, p } = await open('floating', 1900, 1000, false); // no left panel (the Model default): the whole window is the tool bar's
  check((await p.locator('.toolbar-grip').count()) === 0, 'floating, 1900 px wide: every tool fits, no edge to drag');
  check(await chipBesidePaint(p), 'floating, wide: the paint color is beside the Paint tool');
  await ctx.close();
}
// the Vertical layout: the color beside Paint, in its column(s)
{
  const { ctx, p } = await open('side', 1600, 1000);
  check(await chipBesidePaint(p), 'Vertical: the paint color is beside the Paint tool');
  const inside = await p.evaluate(() => {
    const bar = document.querySelector('.toolbar').getBoundingClientRect();
    const c = document.querySelector('.toolbar .chip').getBoundingClientRect();
    return c.left >= bar.left && c.right <= bar.right && c.top >= bar.top && c.bottom <= bar.bottom;
  });
  check(inside, 'Vertical: the color sits inside the tool bar');
  await p.screenshot({ path: path.join(shots, 'side.png') });
  await ctx.close();
}
// the Vertical layout uses the height (#338): a tall strip of one or two columns holding every tool, the view bar at
// the bottom of the model beside the Value box, nothing overlapping, the gizmo free at the top
for (const [w, h] of [[1440, 900], [1280, 800]]) {
  const { ctx, p } = await open('side', w, h);
  const r = await p.evaluate(() => {
    const box = (s) => document.querySelector(s)?.getBoundingClientRect();
    const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const bar = box('.toolbar'), views = box('.views'), val = box('.measure'), stage = box('.stage');
    return {
      cols: Number(document.querySelector('.toolbar').dataset.cols),
      more: !!document.querySelector('.toolbar .tool.more'),
      barInside: bar.top >= stage.top && bar.bottom <= stage.bottom,
      viewsAtBottom: views.top > stage.top + stage.height / 2,
      overlap: hit(bar, views) || hit(views, val) || hit(bar, val),
    };
  });
  check(r.cols <= 2, `Vertical ${w}x${h}: one or two tool columns`, `${r.cols}`);
  check(!r.more, `Vertical ${w}x${h}: every tool is in the strip`);
  check(r.barInside, `Vertical ${w}x${h}: the strip stays inside the model view`);
  check(r.viewsAtBottom, `Vertical ${w}x${h}: the view bar is along the bottom`);
  check(!r.overlap, `Vertical ${w}x${h}: strip, view bar and Value box do not overlap`);
  await ctx.close();
}

check(problems.length === 0, 'no page errors', problems.join('; '));
await b.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
