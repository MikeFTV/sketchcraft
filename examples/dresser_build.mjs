// The Dresser example (examples/dresser.sketchcraft): a rustic pine chest of seven drawers with picture-frame drawer
// fronts and ring pulls, modeled from photos of a real piece. Every size is in inches here: change D and rebuild.
// `build(exec, engine, { pine })` takes the wood picture as a data URL (the shipped model has it embedded).
// Front toward -Y, X across, Z up. Each part is its own group, named as a shop would, so `parts` / `cut_plan` list it.
import fs from 'node:fs';

export const D = {
  topW: 23.5, topD: 18, topT: 1, // the slab top, overhanging the case at the front and sides
  caseW: 20.5, caseD: 17, height: 46, // overall height to the top of the slab
  footH: 3.5, foot: 2.5, // block feet
  stock: 0.75, // 3/4" pine for sides, face frame, drawer fronts
  stileW: 1.5, railH: 1, topRailH: 1.25, bottomRailH: 2,
  drawers: 7, overlay: 0.25, // fronts overlap their opening by this much all round
  moldW: 0.75, moldT: 0.5, // the raised picture frame round each front
  box: 0.5, bottomT: 0.25, slide: 0.25, // drawer boxes: 1/2" sides, 1/4" ply bottom, clearance each side for the runners
  runner: 0.75, backT: 0.25,
};
const IN = 0.0254;

export async function build(ex, e, out) {
  const m = (v) => v * IN;
  await ex({ cmd: 'units', units: 'in' });
  await ex({ cmd: 'material', name: 'Stained pine', color: [0.58, 0.37, 0.2] });
  await ex({ cmd: 'material', name: 'Plywood', color: [0.78, 0.66, 0.48] });
  await ex({ cmd: 'material', name: 'Wrought iron', color: [0.12, 0.11, 0.1] });
  if (out?.pine) await ex({ cmd: 'texture', name: 'Stained pine', data: out.pine, width: m(20), color: [0.58, 0.37, 0.2] });

  const parts = []; // [group id, kind]
  /** a board: a named group, a box from (x0,y0,z0) to (x1,y1,z1) inches, painted */
  const board = async (name, a, b, mat = 'Stained pine', kind = 'wood') => {
    const g = (await ex({ cmd: 'begin_group', name })).group;
    const r = await ex({ cmd: 'rect', from: [m(a[0]), m(a[1]), m(a[2])], to: [m(b[0]), m(b[1]), m(a[2])] });
    await ex({ cmd: 'pushpull', face: r.face, distance: m(b[2] - a[2]), toward: [0, 0, 1] });
    await ex({ cmd: 'end_group' });
    await ex({ cmd: 'paint', ids: [g], material: mat });
    parts.push([g, kind, name]);
    return g;
  };

  const hw = D.caseW / 2, t = D.stock;
  const caseTop = D.height - D.topT; // the case stops under the slab
  const sideH = caseTop - D.footH;
  // carcass: sides sit on the feet, behind the face frame
  await board('Side left', [-hw, t, D.footH], [-hw + t, D.caseD, caseTop]);
  await board('Side right', [hw - t, t, D.footH], [hw, D.caseD, caseTop]);
  await board('Back', [-hw + t - 0.25, D.caseD - D.backT, D.footH], [hw - t + 0.25, D.caseD, caseTop], 'Plywood');
  await board('Bottom', [-hw + t, t, D.footH], [hw - t, D.caseD - D.backT, D.footH + t]);
  // face frame: two stiles, a top rail, a bottom rail, and a rail between each pair of drawers
  await board('Face frame stile left', [-hw, 0, D.footH], [-hw + D.stileW, t, caseTop]);
  await board('Face frame stile right', [hw - D.stileW, 0, D.footH], [hw, t, caseTop]);
  const inW = D.caseW - 2 * D.stileW;
  await board('Face frame top rail', [-hw + D.stileW, 0, caseTop - D.topRailH], [hw - D.stileW, t, caseTop]);
  await board('Face frame bottom rail', [-hw + D.stileW, 0, D.footH], [hw - D.stileW, t, D.footH + D.bottomRailH]);
  const open = (sideH - D.topRailH - D.bottomRailH - (D.drawers - 1) * D.railH) / D.drawers; // each drawer opening's height
  const openings = [];
  for (let i = 0; i < D.drawers; i++) {
    const z0 = D.footH + D.bottomRailH + i * (open + D.railH);
    openings.push(z0);
    if (i > 0) await board(`Face frame rail ${i}`, [-hw + D.stileW, 0, z0 - D.railH], [hw - D.stileW, t, z0]);
  }
  // the slab top and the feet
  await board('Top', [-D.topW / 2, -(D.topD - D.caseD), caseTop], [D.topW / 2, D.caseD, D.height]);
  for (const [x, y, n] of [[-hw, 0, 'front left'], [hw - D.foot, 0, 'front right'], [-hw, D.caseD - D.foot, 'back left'], [hw - D.foot, D.caseD - D.foot, 'back right']])
    await board(`Foot ${n}`, [x, y, 0], [x + D.foot, y + D.foot, D.footH]);

  // drawers: bottom one first (number 1 at the bottom, as a shop counts)
  const fw = inW + 2 * D.overlay, fh = open + 2 * D.overlay;
  const bw = inW - 2 * D.slide, bh = open - 0.75, bd = D.caseD - t - D.backT - 0.75; // box outside: width, height, depth
  for (let i = 0; i < D.drawers; i++) {
    const n = i + 1, z0 = openings[i];
    await board(`Drawer ${n} front`, [-fw / 2, -t, z0 - D.overlay], [fw / 2, 0, z0 - D.overlay + fh]);
    // the raised picture frame: four strips, mitred at the corners
    const y0 = -t - D.moldT, fz = z0 - D.overlay;
    await board(`Drawer ${n} molding top`, [-fw / 2, y0, fz + fh - D.moldW], [fw / 2, -t, fz + fh], 'Stained pine', 'molding');
    await board(`Drawer ${n} molding bottom`, [-fw / 2, y0, fz], [fw / 2, -t, fz + D.moldW], 'Stained pine', 'molding');
    await board(`Drawer ${n} molding left`, [-fw / 2, y0, fz + D.moldW], [-fw / 2 + D.moldW, -t, fz + fh - D.moldW], 'Stained pine', 'molding');
    await board(`Drawer ${n} molding right`, [fw / 2 - D.moldW, y0, fz + D.moldW], [fw / 2, -t, fz + fh - D.moldW], 'Stained pine', 'molding');
    // the box behind it: sides, back, sub-front, a ply bottom; runners on the case sides
    const bz = z0 + 0.25;
    await board(`Drawer ${n} side left`, [-bw / 2, t, bz], [-bw / 2 + D.box, t + bd, bz + bh]);
    await board(`Drawer ${n} side right`, [bw / 2 - D.box, t, bz], [bw / 2, t + bd, bz + bh]);
    await board(`Drawer ${n} back`, [-bw / 2 + D.box, t + bd - D.box, bz], [bw / 2 - D.box, t + bd, bz + bh]);
    await board(`Drawer ${n} sub-front`, [-bw / 2 + D.box, t, bz], [bw / 2 - D.box, t + D.box, bz + bh]);
    await board(`Drawer ${n} bottom`, [-bw / 2 + D.box, t + D.box, bz + 0.25], [bw / 2 - D.box, t + bd - D.box, bz + 0.25 + D.bottomT], 'Plywood');
    await board(`Drawer ${n} runner left`, [-hw + t, t + 1, bz - D.runner], [-hw + t + D.runner, t + 1 + bd - 1, bz]);
    await board(`Drawer ${n} runner right`, [hw - t - D.runner, t + 1, bz - D.runner], [hw - t, t + 1 + bd - 1, bz]);
    // the pull: a cross backplate and a ring hanging from it (hardware, not cut)
    const pz = fz + fh / 2 + 0.6, py = y0;
    const g = (await ex({ cmd: 'begin_group', name: `Drawer ${n} ring pull` })).group;
    const s = 0.55;
    const plate = await ex({ cmd: 'polygon', points: [[0, -s, 0.9], [0.22, -s, 0.22], [0.9, -s, 0], [0.22, -s, -0.22], [0, -s, -0.9], [-0.22, -s, -0.22], [-0.9, -s, 0], [-0.22, -s, 0.22]].map(([x, , z]) => [m(x), m(py), m(pz + z)]) });
    await ex({ cmd: 'pushpull', face: plate.face, distance: m(0.08), toward: [0, -1, 0] });
    // the ring: a disc with a smaller disc drawn inside it (which cuts the hole), the middle taken away, the ring pulled
    const rc = [m(0), m(py - 0.3), m(pz - 0.95)];
    const ring = await ex({ cmd: 'circle', center: rc, radius: m(0.85), normal: [0, -1, 0], segments: 28 });
    const hole = await ex({ cmd: 'circle', center: rc, radius: m(0.66), normal: [0, -1, 0], segments: 28 });
    await ex({ cmd: 'delete', ids: [hole.face] });
    await ex({ cmd: 'pushpull', face: ring.face, distance: m(0.2), toward: [0, -1, 0] });
    await ex({ cmd: 'end_group' });
    await ex({ cmd: 'paint', ids: [g], material: 'Wrought iron' });
    parts.push([g, 'hardware', `Drawer ${n} ring pull`]);
  }

  // the hierarchy: Dresser › Case (everything fixed: carcass, face frame, top, feet, the runners on the sides) and
  // Drawer 1..7 (front, moldings, box, bottom, pull), so a drawer picks and moves as one
  const drawerOf = (name) => /^Drawer (\d+) (?!runner)/.exec(name)?.[1];
  const drawers = [];
  for (let n = 1; n <= D.drawers; n++) {
    const ids = parts.filter(([, , name]) => drawerOf(name) === String(n)).map(([g]) => g);
    drawers.push((await ex({ cmd: 'group', ids, name: `Drawer ${n}` })).group);
  }
  const caseIds = parts.filter(([, , name]) => !drawerOf(name)).map(([g]) => g);
  const body = (await ex({ cmd: 'group', ids: caseIds, name: 'Case' })).group;
  await ex({ cmd: 'group', ids: [body, ...drawers], name: 'Dresser' });

  // stock the shop buys: pine boards by the board foot, 1/4" plywood in 4x8 sheets (prices are placeholders to edit)
  await ex({ cmd: 'cut_stock', kerf: m(0.125), trim: m(0.25), currency: 'USD', sheet: [m(96), m(48)], board_lengths: [m(72), m(96)], materials: { 'Stained pine': { board_foot_price: 4.5, grain: true, board_lengths: [m(72), m(96)] }, Plywood: { sheet_price: 42, sheet: [m(96), m(48)] } } });
  return parts;
}
