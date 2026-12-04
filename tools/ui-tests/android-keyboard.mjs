#!/usr/bin/env node
// User story (#489): "On my Chromebook (the Android build, with a keyboard) R starts a Rectangle, but typing 600,400 and Enter
// does nothing." On a touch device with an Android user agent the Value box takes a hardware keyboard like the desktop: digits,
// a comma, units and Enter go in, Backspace edits. Keys the Android WebView reports as "Unidentified" (keyCode 229) are read
// by their physical key.
//   node tools/ui-tests/run.mjs android-keyboard
//   (or on the browser engine: SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DOC=/tmp/x SKETCHCRAFT_DEV_PORT=8091 node tools/ui-tests/android-keyboard.mjs)
import { feel } from './feel-lib.mjs';

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 13; Chromebook) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const { p, X, until, near, click, key, fresh, story, check, wait, done } = await feel({
  userAgent: ANDROID_UA,
  hasTouch: true,
  isMobile: true,
  viewport: { width: 1500, height: 950 },
});

const box = () => p.locator('.measure input');
const extent = (s) => {
  const v = s.faces.flatMap((f) => f.outer);
  return [Math.max(...v.map((q) => q[0])) - Math.min(...v.map((q) => q[0])), Math.max(...v.map((q) => q[1])) - Math.min(...v.map((q) => q[1]))];
};
const start = async () => {
  await fresh(() => X({ cmd: 'units', units: 'mm' }));
  await key('r');
  await click([0, 0, 0]);
};
/** a key the Android WebView reports as "Unidentified" with keyCode 229, only its physical key known */
const opaque = (code, shiftKey = false) =>
  p.evaluate(
    ([code, shiftKey]) => {
      const t = document.activeElement && document.activeElement !== document.body ? document.activeElement : window;
      const e = new KeyboardEvent('keydown', { key: 'Unidentified', code, shiftKey, bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { value: 229 });
      t.dispatchEvent(e);
    },
    [code, shiftKey],
  );

check(await p.evaluate(() => /Android/.test(navigator.userAgent) && navigator.maxTouchPoints > 0), 'the page looks like Android with touch');

await story('R, a corner, then 600,400 and Enter makes a 600 by 400 mm rectangle', async () => {
  await start();
  await p.keyboard.type('600,400', { delay: 20 });
  check((await box().inputValue()) === '600,400', `the Value box holds what was typed (${await box().inputValue()})`);
  await p.keyboard.press('Enter');
  const s = await until((s) => s.faces.length === 1);
  const [w, h] = extent(s);
  check(s.faces.length === 1 && near(w, 0.6, 1e-6) && near(h, 0.4, 1e-6), `a 600 by 400 mm rectangle (${(w * 1000).toFixed(1)} by ${(h * 1000).toFixed(1)})`);
});

await story('Backspace edits the Value box', async () => {
  await start();
  await p.keyboard.type('600,450', { delay: 20 });
  await p.keyboard.press('Backspace');
  await p.keyboard.press('Backspace');
  await p.keyboard.type('00', { delay: 20 });
  check((await box().inputValue()) === '600,400', `Backspace took two off, then 00 (${await box().inputValue()})`);
  await p.keyboard.press('Enter');
  const [w, h] = extent(await until((s) => s.faces.length === 1));
  check(near(w, 0.6, 1e-6) && near(h, 0.4, 1e-6), `600 by 400 mm (${(w * 1000).toFixed(1)} by ${(h * 1000).toFixed(1)})`);
});

await story('Keys that arrive as Unidentified (keyCode 229) are read by position', async () => {
  await start();
  for (const c of ['Digit6', 'Digit0', 'Digit0', 'Comma', 'Digit4', 'Digit5', 'Digit1']) (await opaque(c), await wait(40));
  for (const c of ['Backspace', 'Backspace', 'Digit0', 'Digit0']) (await opaque(c), await wait(60));
  check((await box().inputValue()) === '600,400', `the box holds 600,400 (${await box().inputValue()})`);
  await opaque('NumpadEnter');
  await wait(300);
  const [w, h] = extent(await until((s) => s.faces.length === 1));
  check(near(w, 0.6, 1e-6) && near(h, 0.4, 1e-6), `600 by 400 mm (${(w * 1000).toFixed(1)} by ${(h * 1000).toFixed(1)})`);
});

await story('A unit typed after the number counts', async () => {
  await start();
  await p.keyboard.type('60cm,40cm', { delay: 20 });
  await p.keyboard.press('Enter');
  const [w, h] = extent(await until((s) => s.faces.length === 1));
  check(near(w, 0.6, 1e-6) && near(h, 0.4, 1e-6), `60cm by 40cm (${(w * 1000).toFixed(1)} by ${(h * 1000).toFixed(1)} mm)`);
});

await done();
