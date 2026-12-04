#!/usr/bin/env node
// The Copy along a path plugin (#484), as a person uses it: select a post and a path, File > Plugins > Copy along a
// path…, fill in the form, see the count and spacing, Build. A straight line, an arc and a closed loop; spacing and
// count; turning to follow the path or not; sloping; one Undo; going back from the preview; the sample fence.
//   node tools/ui-tests/run.mjs copy-along-path
// It is a download, so it needs the bridge (the plugin is read from the Plugins folder): run it through run.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { launch, PAGE, pageExec, pageScene, ROOT } from '../demos/lib.mjs';

if (!process.env.SKETCHCRAFT_DOC) {
  console.error('Set SKETCHCRAFT_DOC to a scratch model path (and run the bridge with the same); tools/ui-tests/run.mjs does.');
  process.exit(2);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let passed = 0;
const check = (ok, what, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && more ? ` (${more})` : ''}`);
  if (ok) passed++;
  else failed++;
};
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

// the plugin, installed the way a download leaves it, before the page looks for plugins
const plugins = path.join(path.dirname(process.env.SKETCHCRAFT_DOC), 'Plugins');
fs.mkdirSync(plugins, { recursive: true });
fs.cpSync(path.join(ROOT, 'core/plugins/pathcopy'), path.join(plugins, 'copy-along-a-path'), { recursive: true });

const b = await launch();
const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1500, height: 950 } });
await ctx.addInitScript(() => localStorage.setItem('sketchcraft.help', 'off'));
const p = await ctx.newPage();
const problems = [];
p.on('pageerror', (e) => problems.push(String(e)));
p.on('console', (m) => m.type() === 'error' && console.log('console.error:', m.text().slice(0, 400)));
const X = (c) => pageExec(p, c);
const sel = () => p.evaluate(() => window.__sketchcraftLive.current.sel);
const screen = (pt) =>
  p.evaluate(([x, y, z]) => {
    const T = window.__sketchcraftView.current;
    const v = T.camera.position.clone().set(x, y, z).project(T.camera);
    const r = T.renderer.domElement.getBoundingClientRect();
    return [r.left + (v.x * 0.5 + 0.5) * r.width, r.top + (-v.y * 0.5 + 0.5) * r.height];
  }, pt);
const until = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 150) {
    if (await fn()) return true;
    await wait(150);
  }
  return false;
};

/** a post, 0.3 x 0.3 x 1, as a placed component (its origin is its low corner) */
const makePost = async () => {
  const g = (await X({ cmd: 'begin_group', name: 'Post' })).group;
  const f = (await X({ cmd: 'rect', from: [-0.15, -0.15, 0], to: [0.15, 0.15, 0] })).face;
  await X({ cmd: 'pushpull', face: f, distance: 1, toward: [0, 0, 1] });
  await X({ cmd: 'end_group' });
  const c = await X({ cmd: 'make_component', ids: [g], name: 'Post' });
  return c.instance;
};
const reload = async () => {
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await p.waitForSelector('[role=menubar]');
  await wait(600);
  await p.locator('.views button', { hasText: 'fit' }).first().click();
  await wait(500);
  await p.locator('.views button', { hasText: 'fit' }).first().click();
  await wait(400);
  await p.keyboard.press('Space'); // Select
};
const mid = (e) => [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2, (e.a[2] + e.b[2]) / 2];
/** select the post (click it), then add the path (shift+click an edge of it; a curve comes whole) */
const select = async (instId, pathEdgeNear) => {
  const s = await pageScene(p);
  const inst = s.instances.find((i) => i.id === instId);
  const t = inst.transform;
  const [x, y] = await screen([t[12] + 0.15, t[13] + 0.15, t[14] + 1]);
  await p.mouse.click(x, y);
  await until(async () => (await sel()).instances.length === 1);
  const eye = await p.evaluate(() => window.__sketchcraftView.current.camera.position.toArray());
  const d = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
  const e = s.edgeList.filter((e) => e.group == null && d(mid(e), pathEdgeNear) < 0.6).sort((a, c) => d(mid(a), pathEdgeNear) - d(mid(c), pathEdgeNear))[0];
  const [ex, ey] = await screen(mid(e));
  await p.keyboard.down('Shift');
  await p.mouse.click(ex, ey);
  await p.keyboard.up('Shift');
  await until(async () => (await sel()).edges.length >= 1);
  return await sel();
};

const openPlugin = async (label) => {
  await p.locator('[role=menubar] > .menubar-item > button[data-menu="file"]').click();
  await p.getByRole('menuitem', { name: /^Plugins/ }).click();
  const item = p.getByRole('menuitem', { name: label });
  if (!(await item.count())) console.log('menu has:', JSON.stringify(await p.getByRole('menuitem').allInnerTexts()));
  await item.click();
};
const form = () => p.locator('form.plugin-form');
const field = (name) => form().locator('label.plugin-field').filter({ has: p.locator('span', { hasText: new RegExp(`^${name}$`) }) });
const box = (name) => form().locator('label.plugin-check').filter({ hasText: name }).locator('input');
const setText = async (name, v) => field(name).locator('input[type=text]').fill(v);
const pick = async (name, v) => field(name).locator('select').selectOption(v);
const setCheck = async (name, on) => (on ? box(name).check() : box(name).uncheck());
const submit = () => form().locator('button[type=submit]').click();
const formText = () => form().locator('.plugin-text').innerText();

/** run the plugin with these settings; resolves with the preview text it showed before Build */
const copyAlong = async (o = {}) => {
  await openPlugin(/Copy along a path…/);
  await form().waitFor({ timeout: 15000 });
  await pick('Place copies', o.mode ?? 'Every distance');
  if (o.spacing != null) await setText('Spacing', o.spacing);
  if (o.count != null) await setText('Number of copies', String(o.count));
  if (o.start != null) await setText('Start offset', o.start);
  if (o.end != null) await setText('End offset', o.end);
  await setCheck('A copy at the start', o.first ?? true);
  await setCheck('A copy at the end', o.last ?? true);
  await setCheck('Turn each copy to follow the path', o.follow ?? true);
  await setCheck('Tip copies up and down', o.slope ?? false);
  if (o.turn != null) await setText('Extra turn \\(degrees\\)', String(o.turn));
  await submit();
  await p.locator('form.plugin-form .plugin-text', { hasText: /cop(y|ies)|too|offsets|No copies/ }).waitFor();
  const preview = await formText();
  if (o.cancelAtPreview) {
    await form().getByRole('button', { name: 'Cancel' }).click();
    return preview;
  }
  await submit();
  return preview;
};

/** the placed copies (all but the original post): their footprint centres and red axes */
const copies = async (origId) => {
  const s = await pageScene(p);
  return s.instances
    .filter((i) => i.id !== origId)
    .map((i) => {
      const t = i.transform;
      // the post is 0.3 wide and its origin is its low corner: its footprint centre is 0.15 along each of its own axes
      return { id: i.id, parent: i.parent, at: [t[12] + 0.15 * (t[0] + t[4]), t[13] + 0.15 * (t[1] + t[5]), t[14] + 0.15 * (t[2] + t[6])], red: [t[0], t[1], t[2]], up: [t[8], t[9], t[10]] };
    });
};
const built = async (origId, n) => {
  await until(async () => (await copies(origId)).length === n, 12000);
  return copies(origId);
};

await p.goto(PAGE);
await p.waitForSelector('.viewport canvas');
await wait(900);

try {
  // ---- a straight line, by spacing ------------------------------------------------------------------------------
  console.log('\n## a straight line');
  await X({ cmd: 'new' });
  let post = await makePost();
  await X({ cmd: 'line', points: [[0, 3, 0], [6, 3, 0]] });
  await reload();
  let s0 = await select(post, [3, 3, 0]);
  check(s0.instances.length === 1 && s0.edges.length === 1, `the post and the line are selected (${JSON.stringify(s0)})`);
  let preview = await copyAlong({ spacing: '1m', first: true, last: true });
  check(/7 copies/.test(preview) && /1 m apart/.test(preview) && /6 m of path/.test(preview), 'the preview says 7 copies, 1 m apart, along 6 m', preview);
  let cs = await built(post, 7);
  check(cs.length === 7, `Build places 7 copies (${cs.length})`);
  const xs = cs.map((c) => c.at[0]).sort((a, c) => a - c);
  check(xs.every((x, i) => near(x, i, 0.01)) && cs.every((c) => near(c.at[1], 3, 0.01)), `at every metre along the line (${xs.map((x) => x.toFixed(2)).join(' ')})`);
  check(cs.every((c) => near(c.red[0], 1, 0.01) && near(c.red[1], 0, 0.01)), 'turned along the line');
  let sc = await pageScene(p);
  const grp = sc.groups.find((g) => g.name === 'Copies along path');
  check(!!grp && cs.every((c) => c.parent === grp.id), 'the copies are grouped together, named for what they are');
  check(sc.instances.filter((i) => i.component === sc.instances.find((x) => x.id === post).component).length === 8, 'every copy is an instance of the same component');

  console.log('\n## one Undo takes them all away');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);
  check((await copies(post)).length === 0 && !(await pageScene(p)).groups.some((g) => g.name === 'Copies along path'), 'Undo once: no copies and no group left');
  await p.keyboard.press('ControlOrMeta+Shift+z');
  await until(async () => (await copies(post)).length === 7);
  check((await copies(post)).length === 7, 'and Redo brings the 7 back');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  // ---- by count, ends skipped ----------------------------------------------------------------------------------
  console.log('\n## by count, with offsets and ends');
  s0 = await select(post, [3, 3, 0]);
  preview = await copyAlong({ mode: 'A number of copies', count: 4 });
  check(/4 copies/.test(preview) && /2 m apart/.test(preview), '4 copies evenly: 2 m apart', preview);
  cs = await built(post, 4);
  check([0, 2, 4, 6].every((x) => cs.some((c) => near(c.at[0], x, 0.01))), 'at 0, 2, 4 and 6');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  s0 = await select(post, [3, 3, 0]);
  preview = await copyAlong({ mode: 'A number of copies', count: 4, last: false });
  check(/4 copies/.test(preview) && /1.5 m apart/.test(preview), 'skipping the end: still 4 copies, now 1.5 m apart', preview);
  cs = await built(post, 4);
  check([0, 1.5, 3, 4.5].every((x) => cs.some((c) => near(c.at[0], x, 0.01))), 'at 0, 1.5, 3 and 4.5');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  s0 = await select(post, [3, 3, 0]);
  preview = await copyAlong({ spacing: '1m', start: '1m', end: '1m', first: false, last: false });
  check(/3 copies/.test(preview), 'offsets of 1 m with both ends skipped: 3 copies', preview);
  cs = await built(post, 3);
  check([2, 3, 4].every((x) => cs.some((c) => near(c.at[0], x, 0.01))), 'at 2, 3 and 4 (the offset copy and the end copy are not placed)');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  console.log('\n## the preview can be backed out of');
  s0 = await select(post, [3, 3, 0]);
  preview = await copyAlong({ spacing: '1m', cancelAtPreview: true });
  check(/7 copies/.test(preview) && (await copies(post)).length === 0, 'cancelling at the preview places nothing');
  s0 = await select(post, [3, 3, 0]);
  await openPlugin(/Copy along a path…/);
  await form().waitFor();
  await setText('Spacing', '2m');
  await submit();
  await p.locator('form.plugin-form .plugin-text', { hasText: /4 copies/ }).waitFor();
  await form().locator('label.plugin-check', { hasText: 'Go back' }).locator('input').check();
  await submit();
  await p.locator('form.plugin-form label.plugin-field').first().waitFor();
  check((await field('Spacing').locator('input').inputValue()).replace(/\s/g, '') === '2m', 'Go back returns to the settings, with what was typed kept');
  await setText('Spacing', '2mm');
  await submit();
  const big = await p.locator('form.plugin-form .plugin-text', { hasText: /the most in one go/ }).waitFor().then(() => true, () => false);
  check(big, 'too many copies is refused at the preview, with what to do');
  await form().getByRole('button', { name: 'Back' }).click();
  await form().getByRole('button', { name: 'Cancel' }).click();
  check((await copies(post)).length === 0, 'and nothing was placed');

  // ---- sloping, and keeping orientation ---------------------------------------------------------------------------
  console.log('\n## follow the path, keep orientation, and slope');
  await X({ cmd: 'new' });
  post = await makePost();
  await X({ cmd: 'line', points: [[0, 3, 0], [4, 7, 2]] });
  await reload();
  await select(post, [2, 5, 1]);
  await copyAlong({ mode: 'A number of copies', count: 3, slope: true });
  cs = await built(post, 3);
  const len = Math.hypot(4, 4, 2);
  check(cs.every((c) => near(c.red[0], 4 / len, 0.01) && near(c.red[1], 4 / len, 0.01) && near(c.red[2], 2 / len, 0.01)), 'with Tip copies up and down, the red axis runs up the slope', JSON.stringify(cs[0]?.red));
  check(cs.every((c) => near(c.up[0] * c.red[0] + c.up[1] * c.red[1] + c.up[2] * c.red[2], 0, 1e-6)), 'and each copy stays square');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);
  await select(post, [2, 5, 1]);
  await copyAlong({ mode: 'A number of copies', count: 3 });
  cs = await built(post, 3);
  check(cs.every((c) => near(c.red[2], 0, 1e-6) && near(c.red[0], Math.SQRT1_2, 0.01)), 'without it they turn to the path but stay upright');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);
  await select(post, [2, 5, 1]);
  await copyAlong({ mode: 'A number of copies', count: 3, follow: false });
  cs = await built(post, 3);
  check(cs.every((c) => near(c.red[0], 1, 1e-6) && near(c.red[1], 0, 1e-6) && near(c.red[2], 0, 1e-6)), 'with Turn each copy off they keep the way the original faces');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);
  await select(post, [2, 5, 1]);
  await copyAlong({ mode: 'A number of copies', count: 3, follow: false, turn: 90 });
  cs = await built(post, 3);
  check(cs.every((c) => near(c.red[0], 0, 1e-6) && near(c.red[1], 1, 1e-6)), 'an extra turn of 90 degrees adds to it');

  // ---- an arc ---------------------------------------------------------------------------------------------------
  console.log('\n## an arc');
  await X({ cmd: 'new' });
  post = await makePost();
  await X({ cmd: 'arc', start: [0, 3, 0], end: [6, 3, 0], bulge: 1.5, segments: 24 });
  await reload();
  s0 = await select(post, [3, 4.5, 0]);
  check(s0.edges.length === 24, `a click on the curve selects all of it (${s0.edges.length} edges)`);
  preview = await copyAlong({ mode: 'A number of copies', count: 9 });
  check(/9 copies/.test(preview), 'the preview counts the copies', preview);
  cs = await built(post, 9);
  const C = [3, 3 - 2.25];
  const R = 3.75;
  check(cs.every((c) => near(Math.hypot(c.at[0] - C[0], c.at[1] - C[1]), R, 0.01)), 'all on the arc');
  check(cs.every((c) => near((c.at[0] - C[0]) * c.red[0] + (c.at[1] - C[1]) * c.red[1], 0, 0.04)), 'each turned to follow it (the red axis is square to the radius)');
  const gaps = cs.slice().sort((a, c) => Math.atan2(a.at[1] - C[1], a.at[0] - C[0]) - Math.atan2(c.at[1] - C[1], c.at[0] - C[0])).map((c, i, a) => (i ? Math.hypot(c.at[0] - a[i - 1].at[0], c.at[1] - a[i - 1].at[1]) : 0)).slice(1);
  check(Math.max(...gaps) - Math.min(...gaps) < 0.02, `evenly spaced along its length (${Math.min(...gaps).toFixed(3)} to ${Math.max(...gaps).toFixed(3)})`);
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  // ---- a closed loop --------------------------------------------------------------------------------------------
  console.log('\n## a closed loop');
  await X({ cmd: 'new' });
  post = await makePost();
  await X({ cmd: 'circle', center: [0, 5, 0], radius: 2, segments: 32 });
  await reload();
  s0 = await select(post, [2, 5, 0]);
  check(s0.edges.length === 32, `the circle's edges are selected (${s0.edges.length})`);
  preview = await copyAlong({ mode: 'A number of copies', count: 12 });
  check(/12 copies/.test(preview), 'the preview says 12 copies on the loop', preview);
  cs = await built(post, 12);
  check(cs.every((c) => near(Math.hypot(c.at[0], c.at[1] - 5), 2, 0.02)), 'all on the circle');
  const ang = cs.map((c) => Math.atan2(c.at[1] - 5, c.at[0])).sort((a, c) => a - c);
  const step = (2 * Math.PI) / 12;
  check(ang.every((a, i) => i === 0 || near(a - ang[i - 1], step, 0.03)) && near(ang[0] + 2 * Math.PI - ang[11], step, 0.03), 'evenly round it, with none doubled where the loop closes');
  check(cs.every((c) => near(c.at[0] * c.red[0] + (c.at[1] - 5) * c.red[1], 0, 0.06)), 'each facing along the loop');
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  // ---- chairs round a table: every distance on the loop ------------------------------------------------------------
  console.log('\n## spacing on a loop');
  await select(post, [2, 5, 0]);
  preview = await copyAlong({ spacing: '1m' });
  const per = 2 * Math.PI * 2;
  const want = Math.floor(per + 1e-9);
  check(new RegExp(`${want} copies`).test(preview), `every 1 m round a ${per.toFixed(2)} m loop is ${want} copies`, preview);
  await built(post, want);
  await p.keyboard.press('ControlOrMeta+z');
  await until(async () => (await copies(post)).length === 0);

  // ---- a group, and removing the original ---------------------------------------------------------------------------
  console.log('\n## a group is made into a component; the original can go');
  await X({ cmd: 'new' });
  const g = (await X({ cmd: 'begin_group', name: 'Lamp' })).group;
  const f = (await X({ cmd: 'rect', from: [-0.1, -0.1, 0], to: [0.1, 0.1, 0] })).face;
  await X({ cmd: 'pushpull', face: f, distance: 0.8, toward: [0, 0, 1] });
  await X({ cmd: 'end_group' });
  await X({ cmd: 'line', points: [[0, 3, 0], [6, 3, 0]] });
  await reload();
  {
    const s = await pageScene(p);
    const grp0 = s.groups.find((x) => x.id === g);
    const [x, y] = await screen([0, 0, 0.8]);
    await p.mouse.click(x, y);
    await until(async () => (await sel()).groups.length === 1);
    const e = s.edgeList.filter((e) => e.group == null)[0];
    const [ex, ey] = await screen(mid(e));
    await p.keyboard.down('Shift');
    await p.mouse.click(ex, ey);
    await p.keyboard.up('Shift');
    await until(async () => (await sel()).edges.length === 1);
    check(!!grp0 && (await sel()).groups.length === 1, 'the Lamp group and the line are selected');
  }
  await openPlugin(/Copy along a path…/);
  await form().waitFor();
  await setText('Spacing', '2m');
  await setCheck('Remove the original', true);
  await submit();
  await p.locator('form.plugin-form .plugin-text', { hasText: /4 copies/ }).waitFor();
  await submit();
  await until(async () => (await pageScene(p)).instances.length === 4, 12000);
  {
    const s = await pageScene(p);
    const defs = new Set(s.instances.map((i) => i.component));
    check(s.instances.length === 4 && defs.size === 1, `4 placements of one component (${s.instances.length}), the original removed`);
    check(s.components.some((c) => c.name === 'Lamp'), 'named for the group it came from');
  }

  // ---- the sample --------------------------------------------------------------------------------------------------
  console.log('\n## the sample fence');
  await X({ cmd: 'new' });
  await reload();
  await openPlugin(/Copy along a path: sample fence/);
  await until(async () => (await pageScene(p)).instances.length === 1);
  {
    const s = await pageScene(p);
    check(s.instances.length === 1 && s.edgeList.filter((e) => e.a[2] === 0 && e.b[2] === 0 && Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1]) > 0.25).length === 24, `a post and an arc of 24 edges (${s.instances.length} post, ${s.edgeList.length} edges)`);
  }
} catch (err) {
  failed++;
  console.log('FAIL the story stopped:', err && err.stack ? err.stack.split('\n').slice(0, 6).join('\n') : err);
  if (process.env.SHOT_DIR) await p.screenshot({ path: path.join(process.env.SHOT_DIR, 'copy-along-path-fail.png') }).catch(() => {});
}
check(problems.length === 0, 'no uncaught errors in the page', problems.join(' | ').slice(0, 300));
console.log(`\n${passed} passed, ${failed} failed`);
await b.close();
process.exit(failed ? 1 : 0);
