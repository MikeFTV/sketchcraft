#!/usr/bin/env node
// User story: "I'm a woodworker drawing a table before I cut anything."
// The SketchUp way: a leg from a circle with typed sides ("12s"), a top with Push/Pull, Option/Ctrl+Push/Pull to
// stack a new piece on a face, Move to a typed point ("[x,y,z]") or by a typed vector ("<x,y,z>"), Scale by a typed
// factor, Rotate a copy and "x5" for spokes round a centre, Follow Me for an edge profile.
//   node tools/ui-tests/run.mjs feel-woodworker
import { feel } from './feel-lib.mjs';

const { p, X, scene, until, near, iso, plan, camera, move, click, key, type, activeTool, busy, fresh, story, check, wait, done } = await feel();
const zMax = (s) => Math.max(...s.faces.flatMap((f) => f.outer.map((v) => v[2])));
const box = async (x0, y0, x1, y1, h) => {
  const r = await X({ cmd: 'rect', from: [x0, y0, 0], to: [x1, y1, 0] });
  await X({ cmd: 'pushpull', face: r.face, distance: h });
};
const sel3 = async (pt) => {
  await key('Space');
  await click(pt, 3);
};

await story('a round leg', async () => {
  await fresh();
  await camera([0, -0.0005, 3], [0, 0, 0]); // close in: a leg is small
  await key('c');
  await type('12s'); // the sides first, before a click (SketchUp)
  await click([0, 0, 0]);
  await move([0.3, 0, 0]);
  await type('0.05');
  const s = await until((s) => s.faces.length === 1);
  const o = s.faces[0]?.outer ?? [];
  check(o.length === 12, `C, "12s", click, "0.05": a 12-sided circle (${o.length} sides)`);
  check(o.length && o.every((v) => near(Math.hypot(v[0], v[1]), 0.05, 0.005)), 'of radius 0.05');
  await key('p');
  await click([0, 0, 0]);
  await move([0, 0.03, 0]);
  await type('0.7');
  const s2 = await until((s) => zMax(s) > 0.5);
  check(near(zMax(s2), 0.7), `P, "0.7": a 0.7 m leg (${zMax(s2).toFixed(2)})`);
});

await story('Option/Ctrl + Push/Pull keeps the starting face', async () => {
  await fresh(async () => box(0, 0, 1, 1, 1));
  await iso([0.5, 0.5, 0.5]);
  await key('p');
  await click([0.5, 0.5, 1]);
  await key('Alt'); // a tap during the push, as SketchUp has it
  await move([0.5, 0.5, 1.3]);
  await type('0.5');
  let s = await until((s) => zMax(s) > 1.2 && s.faces.filter((f) => Math.abs(f.normal?.[2] ?? 0) < 0.1).length >= 8);
  const sides = s.faces.filter((f) => Math.abs(f.normal?.[2] ?? 0) < 0.1);
  check(near(zMax(s), 1.5) && sides.length === 8, `a tap of Option/Ctrl: the new piece sits on a ring round the old top (${sides.length} side faces, top ${zMax(s).toFixed(2)})`);
  await key('ControlOrMeta+z');
  s = await scene();
  check(near(zMax(s), 1) && s.faces.length === 6, `one undo takes it all back (${s.faces.length} faces, top ${zMax(s).toFixed(2)})`);
});

await story('Move to a typed point', async () => {
  await fresh(async () => box(0, 0, 1, 1, 1));
  await iso([1, 1, 0.5]);
  await sel3([0.5, 0, 0.5]);
  await key('m');
  await click([0, 0, 0]);
  await move([0.5, 0, 0]);
  await type('[3,0,0]');
  let s = await scene();
  const x0 = Math.min(...s.faces.flatMap((f) => f.outer.map((v) => v[0])));
  check(near(x0, 3), `M from the corner, "[3,0,0]": the corner goes to (3, 0, 0) (min x ${x0.toFixed(2)})`);
  await click([3, 0, 0]);
  await move([3.5, 0, 0]);
  await type('<0,2,0>');
  s = await scene();
  const y0 = Math.min(...s.faces.flatMap((f) => f.outer.map((v) => v[1])));
  check(near(y0, 2), `"<0,2,0>": moved by that much (min y ${y0.toFixed(2)})`);
});

await story('Line to a typed point', async () => {
  await fresh();
  await key('l');
  await click([0, 0, 0]);
  await move([1, 0.3, 0]);
  await type('[2,1,0]');
  const s = await until((s) => s.edges.length >= 6);
  const e = s.edges.slice(0, 6);
  check(s.edges.length >= 6 && [e.slice(0, 3), e.slice(3)].some((q) => near(q[0], 2) && near(q[1], 1)), `L, click, "[2,1,0]": a line to (2, 1, 0) (${JSON.stringify(e.map((v) => +v.toFixed(2)))})`);
  await type('<0,0,1>');
  const s2 = await until((s) => s.edges.length >= 12);
  check(s2.edges.slice(6, 12).some((v, i) => i % 3 === 2 && near(v, 1)), 'then "<0,0,1>": the next line goes 1 m straight up from there');
});

await story('Scale by a typed factor', async () => {
  await fresh(async () => box(0, 0, 1, 1, 1));
  await iso([0.5, 0.5, 0.5]);
  await sel3([0.5, 0, 0.5]);
  await key('s');
  check(/Scale/.test((await activeTool()) ?? ''), 'S: Scale');
  // grab the top corner opposite the origin, drag a little, then type the factor
  await click([1, 1, 1]);
  await move([1.2, 1.2, 1.2]);
  check(await busy(), 'clicking a corner of the selection starts scaling');
  await type('2');
  const s = await until((s) => zMax(s) > 1.5);
  check(near(zMax(s), 2), `"2": twice the size (top ${zMax(s).toFixed(2)})`);
});

await story('spokes: Rotate a copy, then x5', async () => {
  await fresh(async () => box(1, -0.25, 3, 0.25, 0.3));
  await plan(0, 0);
  await sel3([2, 0, 0.3]);
  await key('q');
  await p.keyboard.down('Alt');
  await click([0, 0, 0]);
  await p.keyboard.up('Alt');
  await click([2, 0, 0]);
  await move([1.4, 1.4, 0]);
  await type('60');
  let s = await until((s) => s.faces.length >= 12);
  check(s.faces.length === 12, `Option-Q, centre, reference, "60": a turned copy (${s.faces.length} faces)`);
  await type('x5');
  s = await until((s) => s.faces.length >= 36);
  check(s.faces.length === 36, `"x5" right after: six spokes all the way round (${s.faces.length / 6} boxes)`);
  await key('ControlOrMeta+z');
  s = await scene();
  check(s.faces.length === 6, `one undo takes the whole ring of copies back (${s.faces.length / 6} boxes)`);
  // hardening (R0312-A01): a slip like "x2000" is refused with a word, not minutes of copying with Undo off
  await key('q');
  await p.keyboard.down('Alt');
  await click([0, 0, 0]);
  await p.keyboard.up('Alt');
  await click([2, 0, 0]);
  await move([1.4, 1.4, 0]);
  await type('60');
  await until((s) => s.faces.length >= 12);
  await type('x2000');
  s = await scene();
  check(s.faces.length === 12, `"x2000" is refused: still one copy (${s.faces.length / 6} boxes)`);
  check((await p.locator('.toast', { hasText: '360' }).count()) > 0, 'and a note says how many an array can make');
  // hardening (R0312-A02): draw something else, then "x3": the rectangle is not undone, no copies are made
  await key('r');
  await click([5, 5, 0]);
  await click([6, 6, 0]);
  s = await until((s) => s.faces.length === 13);
  await type('x3');
  s = await scene();
  check(s.faces.length === 13, `"x3" after drawing something else does nothing: the rectangle stays (${s.faces.length} faces)`);
  // and when someone else (an agent, another window) draws after the copy: "x3" leaves their work alone too
  await key('q');
  await p.keyboard.down('Alt');
  await click([0, 0, 0]);
  await p.keyboard.up('Alt');
  await click([2, 0, 0]);
  await move([1.4, 1.4, 0]);
  await type('60');
  s = await until((s) => s.faces.length >= 19);
  const before = s.faces.length;
  await X({ cmd: 'rect', from: [-6, -6, 0], to: [-5, -5, 0] }); // straight to the engine, as another client would
  await type('x3');
  s = await scene();
  check(s.faces.length === before + 1, `"x3" after someone else drew: their rectangle stays and no copies are made (${before} -> ${s.faces.length} faces)`);
});

await story('an edge profile with Follow Me', async () => {
  await fresh(async () => {
    await X({ cmd: 'rect', from: [0, 0, 0], to: [2, 1, 0] });
    // a small square profile standing at a corner of the path
    await X({ cmd: 'line', points: [[0, 0, 0], [0, 0, 0.1], [0, -0.1, 0.1], [0, -0.1, 0], [0, 0, 0]] });
  });
  await iso([1, 0.5, 0]);
  let s = await scene();
  const before = s.faces.length;
  // the SketchUp way: select the path (the rectangle's face picks its edges too), Follow Me, click the profile
  await key('Space');
  await click([1, 0.5, 0]);
  await key('j');
  check(/Follow/.test((await activeTool()) ?? ''), 'J: Follow Me');
  await click([0, -0.05, 0.05]);
  s = await until((s) => s.faces.length > before + 2);
  check(s.faces.length > before + 2, `click the profile: it runs round the rectangle (${before} -> ${s.faces.length} faces)`);
});

await done();
