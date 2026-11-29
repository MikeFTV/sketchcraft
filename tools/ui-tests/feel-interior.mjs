#!/usr/bin/env node
// User story: "I'm an interior designer arranging a room."
// The SketchUp way: a click on a piece of furniture takes the whole piece; Move it with ↑ to lift it straight up
// ("0.75" onto a table); Rotate a piece in place without selecting it first (it's under the cursor); Redo with
// Shift+Cmd+Z or Ctrl+Y; the Zoom tool takes a field of view ("35") or a lens ("50mm"); Walk with the arrow keys;
// Select All, Delete, Undo.
//   node tools/ui-tests/run.mjs feel-interior
import { feel } from './feel-lib.mjs';

const { p, X, scene, until, near, iso, move, click, key, type, activeTool, busy, fresh, story, check, wait, done } = await feel();
/** a 1 x 0.5 x 0.5 "chair" component at x 0..1, y 0..0.5 */
const chair = async () => {
  const r = await X({ cmd: 'rect', from: [0, 0, 0], to: [1, 0.5, 0] });
  await X({ cmd: 'pushpull', face: r.face, distance: 0.5 });
  const s = await X({ cmd: 'info' }).catch(() => null);
  void s;
};
const makeChair = async () => {
  await chair();
  // the page's own scene: every face is the chair's
  const res = await fetch('about:blank').catch(() => null);
  void res;
};
const inst = async () => (await scene()).instances?.[0];
const instAt = (i) => (i?.transform ? [i.transform[12], i.transform[13], i.transform[14]] : null);
const sel = () => p.evaluate(() => document.querySelector('.inspector, .entity-info, aside')?.innerText?.slice(0, 200) ?? '');

await story('a piece of furniture moves as one', async () => {
  await fresh(async () => {
    await chair();
  });
  let s = await scene();
  await X({ cmd: 'make_component', ids: s.faces.map((f) => f.id), name: 'Chair' });
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(900);
  await iso([0.5, 0.25, 0.25]);
  await key('Space');
  await click([0.5, 0, 0.25]);
  const info = await sel();
  check(/Chair|Component/.test(info), `one click on the chair takes the whole chair, not one face (${info.replace(/\n/g, ' | ').slice(0, 80)})`);
  // M, ↑ for the blue axis, "0.75": onto the table
  const t0 = instAt(await inst());
  await key('m');
  await click([0, 0, 0]);
  await key('ArrowUp');
  await move([0.2, 0.3, 0.4]);
  await type('0.75');
  s = await scene();
  const t1 = instAt(s.instances[0]);
  check(t0 && t1 && near(t1[2] - t0[2], 0.75) && near(t1[0], t0[0]) && near(t1[1], t0[1]), `M, ↑, "0.75": straight up 0.75 m, nowhere else (${JSON.stringify(t1?.map((v) => +v.toFixed(2)))})`);
});

await story('turn a chair without selecting it first', async () => {
  await fresh(async () => chair());
  let s = await scene();
  await X({ cmd: 'make_component', ids: s.faces.map((f) => f.id), name: 'Chair' });
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(900);
  await iso([0.5, 0.25, 0.25]);
  await key('Escape');
  await key('q');
  await click([0.5, 0.25, 0.5]); // the centre of its seat: on the chair, nothing selected
  await click([1, 0.25, 0.5]);
  await move([0.5, 0.9, 0.5]);
  await type('90');
  s = await scene();
  const m = s.instances[0]?.transform ?? [];
  check(near(Math.abs(m[1] ?? 0), 1, 0.01), `Q on the chair, centre, reference, "90": the chair turns a quarter (m ${JSON.stringify(m.slice(0, 2).map((v) => +v.toFixed(2)))})`);
});

await story('undo and redo the usual ways', async () => {
  await fresh(async () => X({ cmd: 'rect', from: [0, 0, 0], to: [1, 1, 0] }));
  await X({ cmd: 'rect', from: [2, 0, 0], to: [3, 1, 0] });
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(900);
  const n = async () => (await scene()).faces.length;
  await key('ControlOrMeta+z');
  check((await n()) === 1, 'Cmd/Ctrl+Z undoes');
  await key('ControlOrMeta+Shift+z');
  check((await n()) === 2, 'Shift+Cmd/Ctrl+Z redoes');
  await key('ControlOrMeta+z');
  await key('Control+y');
  check((await n()) === 2, 'Ctrl+Y redoes too (Windows)');
  // Select All, Delete, Undo
  await key('Space');
  await key('ControlOrMeta+a');
  await key('Delete');
  check((await n()) === 0, 'Cmd/Ctrl+A, Delete: the room is empty');
  await key('ControlOrMeta+z');
  check((await n()) === 2, 'and one Undo brings it all back');
});

await story('lenses and walking', async () => {
  await fresh(async () => {
    const r = await X({ cmd: 'rect', from: [0, 0, 0], to: [6, 4, 0] });
    await X({ cmd: 'pushpull', face: r.face, distance: 3 });
  });
  await iso([3, 2, 1.5]);
  await key('z');
  check(/Zoom/.test((await activeTool()) ?? ''), `Z: the Zoom tool (on: ${await activeTool()})`);
  await type('35');
  const fov = () => p.evaluate(() => window.__sketchcraftView.current.persp.fov);
  check(near(await fov(), 35, 0.5), `"35": a 35° field of view (${(await fov()).toFixed(1)})`);
  await type('50mm');
  check(near(await fov(), 27, 1.5), `"50mm": a 50 mm lens (${(await fov()).toFixed(1)}°)`);
  // Walk: the arrow keys walk forward
  await key('Shift+s');
  await p.keyboard.type('Walk', { delay: 10 });
  await p.keyboard.press('Enter');
  await wait(300);
  const eye = () => p.evaluate(() => window.__sketchcraftView.current.camera.position.toArray());
  // the first step puts you at eye height; then walking keeps it
  await p.keyboard.down('ArrowUp');
  await wait(300);
  await p.keyboard.up('ArrowUp');
  // the eye glides down to eye height: let it settle (a slower machine takes longer)
  let a = await eye();
  for (let i = 0; i < 20; i++) {
    await wait(150);
    const now = await eye();
    if (Math.abs(now[2] - a[2]) < 1e-3) break;
    a = now;
  }
  await p.keyboard.down('ArrowUp');
  await wait(700);
  await p.keyboard.up('ArrowUp');
  await wait(200);
  const b = await eye();
  // you walk at eye height (the default 1.68 m): where the walk started from (the view's height) doesn't matter
  check(Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.2 && near(b[2], 1.68, 0.05), `Walk, hold ↑: you walk forward, at eye height (moved ${Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2)} m, height ${a[2].toFixed(2)} -> ${b[2].toFixed(2)})`);
  void busy;
  void makeChair;
});

await done();
