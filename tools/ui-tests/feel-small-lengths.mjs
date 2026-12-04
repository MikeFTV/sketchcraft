#!/usr/bin/env node
// User story (#476): "I typed 0.8mm into the Offset tool and nothing happened. And 5mm went inside where SketchUp goes out."
// A small typed length (under a millimeter) counts, and the typed distance goes the side the mouse is on, a minus turns it
// round; with no mouse side yet a plain value goes out and a minus goes in.
//   node tools/ui-tests/run.mjs feel-small-lengths
//   (or on the browser engine: SKETCHCRAFT_ENGINE=wasm SKETCHCRAFT_DOC=/tmp/x SKETCHCRAFT_DEV_PORT=8091 node tools/ui-tests/feel-small-lengths.mjs)
import { feel } from './feel-lib.mjs';

const { X, until, near, click, move, key, type, fresh, story, check, done } = await feel();

const SQUARE = () => X({ cmd: 'polygon', points: [[0, 0, 0], [8, 0, 0], [8, 8, 0], [0, 8, 0]] });
const xs = (s) => s.faces.flatMap((f) => f.outer.map((v) => v[0]));
const area = (f) => {
  let a = 0;
  for (let i = 0; i < f.outer.length; i++) {
    const [p0, p1] = [f.outer[i], f.outer[(i + 1) % f.outer.length]];
    a += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return Math.abs(a) / 2;
};
/** the smallest and largest x over every face: how far the shape reaches */
const reach = (s) => [Math.min(...xs(s)), Math.max(...xs(s))];
const offset = async (path, text) => {
  await fresh(SQUARE);
  await key('f');
  await click([4, 7.5, 0]);
  for (const pt of path) await move(pt);
  await type(text);
  return until((s) => s.faces.length === 2);
};

await story('A typed 0.8mm offset is made', async () => {
  const s = await offset([[4, 5, 0]], '0.8mm');
  check(s.faces.length === 2, `an offset of 0.8mm makes a second face (${s.faces.length} faces)`);
  const inner = s.faces.map(area).sort((a, b) => a - b)[0];
  check(near(inner, (8 - 0.0016) ** 2, 1e-3) && inner < 63.9999, `the inner face is 7.9984 by 7.9984 (area ${inner.toFixed(5)})`);
  const [lo, hi] = reach(s);
  check(near(lo, 0, 1e-9) && near(hi, 8, 1e-9), 'the outline did not move');
});

await story('A typed distance goes the side the mouse is on', async () => {
  let s = await offset([[4, 5, 0]], '5mm');
  const innerOf = (s) => s.faces.map(area).sort((a, b) => a - b)[0];
  check(near(innerOf(s), 7.99 ** 2, 1e-3), `mouse inside, 5mm: goes inside (inner area ${innerOf(s).toFixed(4)})`);
  s = await offset([[4, 5, 0]], '-5mm');
  const [lo, hi] = reach(s);
  check(near(lo, -0.005, 1e-6) && near(hi, 8.005, 1e-6), `mouse inside, -5mm: goes outside (reach ${lo} to ${hi})`);
  s = await offset([[4, 9, 0]], '5mm');
  check(near(reach(s)[0], -0.005, 1e-6) && near(reach(s)[1], 8.005, 1e-6), `mouse outside, 5mm: goes outside (reach ${reach(s)})`);
  s = await offset([[4, 9, 0]], '-5mm');
  check(near(innerOf(s), 7.99 ** 2, 1e-3), `mouse outside, -5mm: goes inside (inner area ${innerOf(s).toFixed(4)})`);
});

await story('Typed before moving: a plain value goes out, a minus goes in', async () => {
  let s = await offset([], '0.8mm');
  check(near(reach(s)[0], -0.0008, 1e-6) && near(reach(s)[1], 8.0008, 1e-6), `no mouse side, 0.8mm: goes outside (reach ${reach(s)})`);
  s = await offset([], '-0.8mm');
  check(s.faces.length === 2 && near(reach(s)[1], 8, 1e-9) && s.faces.map(area).sort((a, b) => a - b)[0] < 63.999, `no mouse side, -0.8mm: goes inside`);
  await key('Escape');
});

await story('A decimal comma works in the Value box', async () => {
  const s = await offset([[4, 5, 0]], '0,8mm');
  check(s.faces.length === 2 && s.faces.map(area).sort((a, b) => a - b)[0] < 63.999, '0,8mm offsets by 0.8mm');
});

await done();
