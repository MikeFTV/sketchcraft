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

await story('A hexagon at off-grid corners closes into a face with the Line tool', async () => {
  await fresh();
  await key('l');
  // corners that are not on any 0.1 mm grid; the last click lands on the first corner's inference
  const pts = [0, 1, 2, 3, 4, 5].map((i) => [4 * Math.cos((i * Math.PI) / 3) + 0.01234567, 4 * Math.sin((i * Math.PI) / 3) + 0.02345678, 0]);
  for (const q of [...pts, pts[0]]) await click(q);
  const s = await until((s) => s.faces.length === 1);
  check(s.faces.length === 1, `six lines around a hexagon make one face (${s.faces.length})`);
  const v = new Set(s.faces[0]?.outer.map((q) => q.map((x) => x.toFixed(5)).join(',')));
  check(v.size === 6, `with six corners, no near-duplicate point (${v.size})`);
});

await story('A line drawn onto a corner a hair off closes it', async () => {
  await fresh();
  // the way an older file left it: a corner 0.04 mm from where the first side began
  const h = [[0, 0, 0], [6, 0, 0], [6, 6, 0], [0, 6, 0]];
  for (let i = 0; i < 3; i++) await X({ cmd: 'line', points: [h[i], h[i + 1]] });
  await X({ cmd: 'line', points: [h[3], [0.00004, 0, 0]] });
  const s = await until((s) => s.faces.length === 1);
  check(s.faces.length === 1, `the loop closes onto the near-miss end (${s.faces.length} face)`);
});

await done();
