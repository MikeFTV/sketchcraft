#!/usr/bin/env node
// User story: "I'm a hobbyist modeling parts for my 3D printer."
// The SketchUp way: Intersect Faces where two shapes cross; Solid Tools from the Tools menu (Subtract a peg from a
// block); Entity Info says a group is solid and gives its volume; edit one copy of a component and every copy
// changes; double-click down into a component inside a group and Esc back out, one level at a time.
//   node tools/ui-tests/run.mjs feel-print
import { feel } from './feel-lib.mjs';

const { p, X, scene, until, near, iso, move, click, key, type, fresh, story, check, wait, done } = await feel();
const boxCmds = async (x0, y0, x1, y1, h, z = 0) => {
  const r = await X({ cmd: 'rect', from: [x0, y0, z], to: [x1, y1, z] });
  await X({ cmd: 'pushpull', face: r.face, distance: h });
};
const reload = async () => {
  await p.reload();
  await p.waitForSelector('.viewport canvas');
  await wait(900);
};
const rightClick = async (pt) => {
  await move(pt);
  const [x, y] = await p.evaluate(([x, y, z]) => {
    const T = window.__sketchcraftView.current;
    const v = T.camera.position.clone().set(x, y, z).project(T.camera);
    const r = document.querySelector('.viewport canvas').getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  }, pt);
  await p.mouse.click(x, y, { button: 'right' });
  await wait(300);
};
const menuItem = (re) => p.locator('.menu-scrim .menu button', { hasText: re }).first();
const menuText = () => p.locator('.menu-scrim .menu').innerText().catch(() => '(no menu)');

await story('Intersect Faces', async () => {
  await fresh(async () => {
    await boxCmds(0, 0, 2, 2, 2);
  });
  // a second box poking into the first, drawn as its own group so the two don't merge on drawing
  let s = await scene();
  await boxCmds(1, 1, 3, 3, 1, 0.5);
  s = await scene();
  await reload();
  await iso([1.5, 1.5, 1]);
  const e0 = (await scene()).edges.length / 6;
  await key('Space');
  await key('ControlOrMeta+a');
  await rightClick([1, 0, 1]);
  const it = menuItem(/Intersect Faces: with model/);
  check((await it.count()) > 0, `right-click, Intersect Faces › With Model is there (${(await menuText()).replace(/\n/g, ' | ').slice(0, 200)})`);
  if (await it.count()) await it.click();
  await wait(600);
  const e1 = (await scene()).edges.length / 6;
  check(e1 > e0, `the crossing lines are drawn (${e0} -> ${e1} edges)`);
  void s;
});

await story('Solid Tools: subtract a hole', async () => {
  await fresh(async () => {
    await boxCmds(0, 0, 2, 2, 1);
    let s = await (await import('../demos/lib.mjs')).exec?.({ cmd: 'info' }).catch(() => null);
    void s;
  });
  let s = await scene();
  await X({ cmd: 'group', ids: s.faces.map((f) => f.id) });
  await boxCmds(0.75, 0.75, 1.25, 1.25, 1.6, -0.3);
  s = await scene();
  await X({ cmd: 'group', ids: s.faces.filter((f) => f.group == null).map((f) => f.id) });
  await reload();
  await iso([1, 1, 0.5]);
  s = await scene();
  check(s.groups.length === 2, `a block and a peg, both solid groups (${s.groups.length})`);
  // the SketchUp way: Tools › Solid Tools › Subtract, click the peg, click the block
  await p.getByRole('menuitem', { name: 'Tools', exact: true }).click().catch(() => {});
  await wait(200);
  const sub = p.getByRole('menuitem', { name: /Solid Tools/ });
  check((await sub.count()) > 0, 'Tools has Solid Tools');
  if (await sub.count()) {
    await sub.first().hover();
    await wait(200);
    await p.getByRole('menuitem', { name: /^Subtract/ }).first().click();
    await wait(200);
    await click([1, 1, 1.3]); // the peg, sticking out of the top
    await click([0.2, 0, 0.5]); // the block
    s = await until((s) => s.groups.length === 1);
    check(s.groups.length === 1, `click the peg, click the block: a block with a hole (${s.groups.length} group)`);
  } else await key('Escape');
});

await story('Entity Info: solid and its volume', async () => {
  await fresh(async () => boxCmds(0, 0, 2, 1, 0.5));
  const s = await scene();
  await X({ cmd: 'group', ids: s.faces.map((f) => f.id) });
  await reload();
  await iso([1, 0.5, 0.25]);
  await key('Space');
  await click([1, 0, 0.25]);
  await wait(300);
  const text = await p.locator('body').innerText();
  check(/Solid/i.test(text) && /1(\.0+)?\s*m³|1(\.0+)?\s*m3/.test(text), `selecting a closed group says it is a solid of 1 m³ (${(/Volume[^\n]*/.exec(text) ?? /Solid[^\n]*/.exec(text) ?? [''])[0]})`);
});

await story('edit one copy, every copy changes', async () => {
  await fresh(async () => boxCmds(0, 0, 1, 1, 1));
  let s = await scene();
  await X({ cmd: 'make_component', ids: s.faces.map((f) => f.id), name: 'Peg' });
  s = await scene();
  await X({ cmd: 'duplicate', ids: [s.instances[0].id], by: [3, 0, 0] });
  await reload();
  await iso([2, 0.5, 0.5]);
  await key('Space');
  await click([0.5, 0, 0.5], 2);
  s = await scene();
  check(s.editing != null || s.activeGroup != null, 'double-click a copy: open for editing');
  await key('p');
  await click([0.5, 0.5, 1]);
  await move([0.5, 0.5, 1.3]);
  await type('0.5');
  await key('Escape');
  await key('Escape');
  await wait(400);
  const drawnTop = (side) =>
    p.evaluate((side) => {
      const T = window.__sketchcraftView.current;
      const b = new T.camera.position.constructor();
      let top = 0;
      T.model?.traverse?.((o) => {
        if (o.isMesh && o.geometry?.attributes?.position) {
          o.updateMatrixWorld();
          const a = o.geometry.attributes.position;
          for (let i = 0; i < a.count; i++) {
            b.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
            if (side > 0 ? b.x > 2.5 : b.x < 1.5) top = Math.max(top, b.z);
          }
        }
      });
      return top;
    }, side);
  const mine = await drawnTop(-1);
  check(near(mine, 1.5, 0.02), `push its top up 0.5, Esc out: the copy you edited is 1.5 m tall (${mine.toFixed(2)})`);
  const shown = await drawnTop(1);
  check(near(shown, 1.5, 0.02), `and so is the other copy (${shown.toFixed(2)})`);
});

await story('down and up through nesting', async () => {
  await fresh(async () => boxCmds(0, 0, 1, 1, 1));
  let s = await scene();
  await X({ cmd: 'make_component', ids: s.faces.map((f) => f.id), name: 'Inner' });
  s = await scene();
  await boxCmds(2, 0, 3, 1, 1);
  s = await scene();
  await X({ cmd: 'group', ids: [...s.faces.filter((f) => f.group == null).map((f) => f.id), s.instances[0].id] });
  await reload();
  await iso([1.5, 0.5, 0.5]);
  await key('Space');
  await click([0.5, 0, 0.5], 2);
  s = await scene();
  const outer = s.activeGroup;
  check(outer != null && s.editing == null, 'double-click: into the group');
  await click([0.5, 0, 0.5], 2);
  s = await scene();
  check(s.editing != null, 'double-click again: into the component inside it');
  await key('Escape');
  s = await scene();
  check(s.editing == null && s.activeGroup === outer, `Esc: back up to the group, still open (editing ${s.editing}, group ${s.activeGroup})`);
  await key('Escape');
  s = await scene();
  check(s.editing == null && s.activeGroup == null, 'Esc again: out to the model');
});

await done();
