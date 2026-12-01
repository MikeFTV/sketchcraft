#!/usr/bin/env node
// Mouse & trackpad settings (#402): a SketchUp user wants two-finger scroll to zoom. Wheel events are dispatched over
// the 3D view (deltaMode, Shift, Ctrl for a pinch) and the camera is checked: zoom, orbit or pan, as the preset says.
// Runs on the browser engine, no bridge (docs/dev/building.md):
//   SKETCHCRAFT_DEV_PORT=8271 SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DOC=/tmp/x node tools/ui-tests/mouse-settings.mjs
// SHOTS=/some/dir saves screenshots of the settings panel and the hint there.
import { launch, PAGE } from '../demos/lib.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};
const SHOTS = process.env.SHOTS;

const b = await launch();
const problems = [];
const open = async (storage = {}) => {
  const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((s) => {
    try {
      if (sessionStorage.getItem('seeded')) return; // seed once: a reload keeps what the page saved
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('sketchcraft.help', 'off');
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    } catch {}
  }, storage);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(String(e)));
  await p.goto(PAGE);
  await p.waitForSelector('.viewport canvas');
  await wait(800);
  await p.evaluate(() => {
    const T = window.__sketchcraftView.current;
    T.controls.target.set(0, 0, 0);
    T.persp.position.set(20, -24, 16);
    T.persp.up.set(0, 0, 1);
    T.persp.lookAt(0, 0, 0);
    T.controls.update();
  });
  const look = () =>
    p.evaluate(() => {
      const T = window.__sketchcraftView.current;
      const c = T.camera.position;
      const t = T.controls.target;
      return { dist: c.distanceTo(t), az: Math.atan2(c.y - t.y, c.x - t.x), target: [t.x, t.y, t.z] };
    });
  /** one wheel event over the middle of the 3D view */
  const wheel = async (o) => {
    await p.evaluate((o) => {
      const el = document.querySelector('.viewport canvas');
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, deltaX: 0, deltaY: 0, deltaMode: 0, ...o }));
    }, o);
    await wait(90); // past the 60 ms that join events into one swipe
  };
  return { p, ctx, look, wheel };
};
const moved = (a, c) => Math.hypot(...a.target.map((v, i) => v - c.target[i]));
const turned = (a, c) => Math.abs(c.az - a.az);

// ---- the old setting still works: saved Trackpad = swipe orbits, Shift pans, pinch zooms; Mouse = all zoom ----
{
  const { p, ctx, look, wheel } = await open({ 'sketchcraft.wheel': 'trackpad' });
  let a = await look();
  await wheel({ deltaY: 6, deltaX: 14 });
  let c = await look();
  check(turned(a, c) > 0.02 && Math.abs(c.dist - a.dist) < 1e-6, `saved Trackpad: a swipe orbits (turned ${turned(a, c).toFixed(3)} rad)`);
  a = c;
  await wheel({ deltaY: 30, deltaX: 20, shiftKey: true });
  c = await look();
  check(moved(a, c) > 0.05 && turned(a, c) < 1e-6, `Shift+swipe pans (moved ${moved(a, c).toFixed(2)})`);
  a = c;
  await wheel({ deltaY: 8, ctrlKey: true });
  c = await look();
  check(c.dist > a.dist * 1.05, `a pinch (ctrl+wheel) zooms (${a.dist.toFixed(1)} -> ${c.dist.toFixed(1)})`);
  await ctx.close();
}
{
  const { p, ctx, look, wheel } = await open({ 'sketchcraft.wheel': 'mouse' });
  const a = await look();
  await wheel({ deltaY: 4, deltaX: 3 });
  const c = await look();
  check(turned(a, c) < 1e-6 && c.dist > a.dist * 1.05, `saved Mouse: any scroll zooms (${a.dist.toFixed(1)} -> ${c.dist.toFixed(1)})`);
  const d = await look();
  await wheel({ deltaY: 3, deltaMode: 1 });
  const e = await look();
  check(e.dist > d.dist * 1.05, 'a wheel stepping in lines zooms');
  await ctx.close();
}

// ---- the panel: View › Scroll wheel › Customize…, then the SketchUp preset -----------------------
{
  const { p, ctx, look, wheel } = await open({ 'sketchcraft.mouseHint': '1' });
  await p.getByRole('menuitem', { name: 'View', exact: true }).click();
  await p.getByRole('menuitem', { name: 'Scroll wheel' }).hover();
  await p.getByRole('menuitem', { name: 'Customize…' }).click();
  await p.getByRole('dialog', { name: 'Mouse & trackpad' }).waitFor();
  check(true, 'View › Scroll wheel › Customize… opens Mouse & trackpad');
  const dlg = p.getByRole('dialog', { name: 'Mouse & trackpad' });
  check((await dlg.getByRole('radio', { name: 'SketchCraft', exact: true }).getAttribute('aria-checked')) === 'true', 'the default settings read as the SketchCraft preset');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/mouse-settings-default.png` });

  // default (Auto): a two-finger scroll with sideways movement is a trackpad: it orbits
  await dlg.getByRole('button', { name: 'Close' }).click();
  let a = await look();
  await wheel({ deltaY: 6, deltaX: 14 });
  let c = await look();
  check(turned(a, c) > 0.02 && Math.abs(c.dist - a.dist) < 1e-6, 'default preset: two-finger scroll orbits');

  // SketchUp preset
  await p.getByRole('menuitem', { name: 'View', exact: true }).click();
  await p.getByRole('menuitem', { name: 'Scroll wheel' }).hover();
  await p.getByRole('menuitem', { name: 'Customize…' }).click();
  await dlg.getByRole('radio', { name: 'SketchUp', exact: true }).click();
  check((await dlg.getByRole('radio', { name: 'SketchUp', exact: true }).getAttribute('aria-checked')) === 'true', 'SketchUp preset picked');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/mouse-settings-sketchup.png` });
  await dlg.getByRole('button', { name: 'Close' }).click();
  a = await look();
  await wheel({ deltaY: 40, deltaX: 14 });
  c = await look();
  check(turned(a, c) < 1e-6 && c.dist > a.dist * 1.05, `SketchUp: two-finger scroll zooms (${a.dist.toFixed(1)} -> ${c.dist.toFixed(1)})`);
  a = c;
  await wheel({ deltaY: -40 });
  c = await look();
  check(c.dist < a.dist * 0.95, 'and the other way zooms in');
  a = c;
  await wheel({ deltaY: 30, deltaX: 20, shiftKey: true });
  c = await look();
  check(moved(a, c) > 0.05 && turned(a, c) < 1e-6 && Math.abs(c.dist - a.dist) < 1e-6, `SketchUp: Shift+scroll pans (moved ${moved(a, c).toFixed(2)})`);
  a = c;
  await wheel({ deltaY: 100, deltaMode: 0, shiftKey: false });
  c = await look();
  check(c.dist > a.dist, 'a mouse wheel notch still zooms');

  // the choice is kept across a reload
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(800);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('sketchcraft.mouse') ?? 'null'));
  check(saved?.swipe?.plain === 'zoom' && saved?.swipe?.shift === 'pan', 'the settings are saved');

  // invert zoom flips the direction
  await p.evaluate(() => {
    const T = window.__sketchcraftView.current;
    T.persp.position.set(20, -24, 16);
    T.persp.lookAt(0, 0, 0);
    T.controls.target.set(0, 0, 0);
    T.controls.update();
  });
  await p.getByRole('menuitem', { name: 'View', exact: true }).click();
  await p.getByRole('menuitem', { name: 'Scroll wheel' }).hover();
  await p.getByRole('menuitem', { name: 'Customize…' }).click();
  await dlg.getByLabel('Invert zoom direction').check();
  await dlg.getByRole('button', { name: 'Close' }).click();
  a = await look();
  await wheel({ deltaY: 100 });
  c = await look();
  check(c.dist < a.dist * 0.95, 'Invert zoom direction: scrolling down now zooms in');
  await ctx.close();
}

// ---- mouse buttons: middle orbits, Shift+middle pans, right-drag per setting ---------------------------
{
  const { p, ctx, look } = await open({ 'sketchcraft.mouseHint': '1', 'sketchcraft.mouse': JSON.stringify({ middle: 'orbit', shiftMiddle: 'pan', right: 'pan' }) });
  const box = await p.locator('.viewport canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const drag = async (button, shift) => {
    await p.mouse.move(cx, cy);
    if (shift) await p.keyboard.down('Shift');
    await p.mouse.down({ button });
    await p.mouse.move(cx + 80, cy + 30, { steps: 6 });
    await p.mouse.up({ button });
    if (shift) await p.keyboard.up('Shift');
    await wait(900); // the glide after a drag eases out
  };
  const reset = () =>
    p.evaluate(() => {
      const T = window.__sketchcraftView.current;
      T.controls.target.set(0, 0, 0);
      T.persp.position.set(20, -24, 16);
      T.persp.lookAt(0, 0, 0);
      T.controls.update();
    });
  let a = await look();
  await drag('middle', false);
  let c = await look();
  check(turned(a, c) > 0.05, `middle-drag orbits (turned ${turned(a, c).toFixed(2)} rad)`);
  await reset();
  a = await look();
  await drag('middle', true);
  c = await look();
  check(moved(a, c) > 0.1 && turned(a, c) < 0.1, 'Shift+middle-drag pans');
  await reset();
  a = await look();
  await drag('right', false);
  c = await look();
  check(moved(a, c) > 0.1, 'right-drag pans (SketchCraft and CreaBIM settings)');

  // custom: middle pans, Shift+middle orbits, right does nothing
  await p.getByRole('menuitem', { name: 'View', exact: true }).click();
  await p.getByRole('menuitem', { name: 'Scroll wheel' }).hover();
  await p.getByRole('menuitem', { name: 'Customize…' }).click();
  const dlg = p.getByRole('dialog', { name: 'Mouse & trackpad' });
  await dlg.getByLabel(/^Middle-drag/).selectOption('pan');
  await dlg.getByLabel(/^Shift \+ middle-drag/).selectOption('orbit');
  await dlg.getByLabel(/^Right-drag/).selectOption('none');
  await dlg.getByRole('button', { name: 'Close' }).click();
  await reset();
  a = await look();
  await drag('middle', false);
  c = await look();
  check(moved(a, c) > 0.1 && turned(a, c) < 0.1, 'custom: middle-drag pans');
  await reset();
  a = await look();
  await drag('middle', true);
  c = await look();
  check(turned(a, c) > 0.05, 'custom: Shift+middle-drag orbits');
  await reset();
  a = await look();
  await drag('right', false);
  c = await look();
  check(moved(a, c) < 1e-3 && turned(a, c) < 1e-3, `custom: right-drag does nothing (moved ${moved(a, c).toExponential(1)}, turned ${turned(a, c).toExponential(1)})`);
  await ctx.close();
}

// ---- the one-time hint -------------------------------------------------------------------------
{
  const { p, ctx, wheel } = await open();
  const hint = p.locator('.mouse-hint');
  await wheel({ deltaY: 100 }); // a notch: a mouse, no hint
  check((await hint.count()) === 0, 'a mouse wheel shows no hint');
  await wheel({ deltaY: 6, deltaX: 14 });
  await hint.waitFor({ timeout: 2000 });
  check(/Two-finger scroll orbits/.test(await hint.innerText()), 'the first two-finger orbit shows the hint');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/mouse-hint.png` });
  await hint.getByRole('button', { name: 'Dismiss' }).click();
  await wheel({ deltaY: 6, deltaX: 14 });
  check((await hint.count()) === 0, 'dismissed, and not shown again');
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(800);
  await wheel({ deltaY: 6, deltaX: 14 });
  check((await hint.count()) === 0, 'not shown again after a restart');
  await ctx.close();
}
{
  const { p, ctx, wheel } = await open();
  await wheel({ deltaY: 6, deltaX: 14 });
  await p.locator('.mouse-hint').getByRole('button', { name: 'Mouse & trackpad settings…' }).click();
  check((await p.getByRole('dialog', { name: 'Mouse & trackpad' }).count()) === 1, 'the hint opens the settings');
  await ctx.close();
}

check(problems.length === 0, `no page errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall ok');
process.exit(failed ? 1 : 0);
