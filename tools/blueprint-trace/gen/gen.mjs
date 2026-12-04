// Generates ground-truth plans: 20 from teach.mjs (fixed seeds) + 4 hand-written. Output: plans/NN.json (floorplan_build, floor 0 only)
import { rng, homeProgram, officeProgram, layout, planCommands } from './teach.mjs';
import fs from 'node:fs';
const out = process.argv[2] || 'plans';
fs.mkdirSync(out, { recursive: true });
const plans = [];
for (let i = 0; i < 23; i++) {
  const R = rng(1000 + i);
  const narrow = i % 2 === 1;
  let program;
  if (i % 5 === 4) program = officeProgram({ storeys: R.pick([1, 2]), offices: R.int(2, 5), meeting: R.int(1, 2), open: R.chance(0.3) }, R);
  else if (i % 7 === 3) program = homeProgram({ storeys: 1, studio: true }, R);
  else program = homeProgram({ storeys: R.pick([1, 2, 2]), beds: R.int(1, 4), baths: R.pick([1, 1.5, 2]), garage: R.chance(0.35) ? 1 : 0 }, R);
  const L = layout(program, { narrow, area: R.int(55, 190), glass: R.chance(0.5) }, R);
  const { cmds } = planCommands(L, { glass: R.chance(0.5) }, R);
  const cmd = cmds[0];
  cmd.floors = cmd.floors.slice(0, 1);
  const stairs = [];
  const f0 = L.floors[0].find((r) => r.stairs && cmd.floors[0].stairs);
  if (f0) {
    // the engine's rule (floorplan.rs stair()): width 1.0 at most, against the east/north wall, from the south/west end
    const [x, y, w, d] = f0.rect, m = 0.11;
    stairs.push(d >= w ? { rect: [x + w - m - Math.min(1, w - 2 * m), y + m, Math.min(1, w - 2 * m), d - 2 * m], dir: 'y' } : { rect: [x + m, y + m, w - 2 * m, Math.min(1, d - 2 * m)], dir: 'x' });
  }
  plans.push({ id: String(i).padStart(2, '0'), layout: narrow ? 'narrow' : 'wide', source: 'teach.mjs seed ' + (1000 + i), cmd, stairs });
}
// hand-written: L-shape great room, a cottage, an offset hall, a stepped plan with a stair
const hand = [
  { name: 'L-shape', floors: [{ rooms: [{ name: 'Great Room', polygon: [[0, 0], [8, 0], [8, 3.5], [4.5, 3.5], [4.5, 7], [0, 7]] }, { name: 'Bed', rect: [4.5, 3.5, 3.5, 3.5] }, { name: 'Bath', rect: [0, 7, 4.5, 2.5] }], openings: [{ kind: 'door', between: ['Great Room', 'outside'], side: 'south', at: [2, 0] }, { kind: 'window', between: ['Great Room', 'outside'], side: 'south', width: 1.5, at: [6, 0] }, { kind: 'door', between: ['Great Room', 'Bed'], at: [6, 3.5], width: 0.9 }, { kind: 'door', between: ['Great Room', 'Bath'], at: [2, 7] }, { kind: 'window', between: ['Bed', 'outside'], side: 'east', width: 1.2, at: [8, 5.2] }, { kind: 'window', between: ['Bath', 'outside'], side: 'west', width: 0.6, at: [0, 8.5] }] }] },
  { name: 'Cottage', floors: [{ rooms: [{ name: 'Living', rect: [0, 0, 5, 4] }, { name: 'Kitchen', rect: [5, 0, 3, 4] }, { name: 'Bedroom', rect: [0, 4, 4, 3.5] }, { name: 'Bath', rect: [4, 4, 2, 3.5] }, { name: 'Pantry', rect: [6, 4, 2, 3.5] }], openings: [{ kind: 'door', between: ['Living', 'outside'], side: 'south', at: [2.5, 0] }, { kind: 'opening', between: ['Living', 'Kitchen'], width: 1.2 }, { kind: 'door', between: ['Living', 'Bedroom'], at: [2, 4] }, { kind: 'door', between: ['Bedroom', 'Bath'], width: 0.8 }, { kind: 'door', between: ['Kitchen', 'Pantry'], width: 0.8 }, { kind: 'window', between: ['Living', 'outside'], side: 'west', at: [0, 2], width: 1.5 }, { kind: 'window', between: ['Kitchen', 'outside'], side: 'east', at: [8, 2], width: 1.2 }, { kind: 'window', between: ['Bedroom', 'outside'], side: 'north', at: [2, 7.5], width: 1.2 }, { kind: 'window', between: ['Bath', 'outside'], side: 'north', at: [5, 7.5], width: 0.6 }] }] },
  { name: 'Offset hall', floors: [{ rooms: [{ name: 'Hall', rect: [0, 3, 10, 1.5] }, { name: 'Office A', rect: [0, 0, 4, 3] }, { name: 'Office B', rect: [4, 0, 6, 3] }, { name: 'Lab', rect: [2, 4.5, 8, 4.5] }, { name: 'Store', rect: [0, 4.5, 2, 4.5] }], openings: [{ kind: 'door', between: ['Office A', 'Hall'] }, { kind: 'door', between: ['Office B', 'Hall'], at: [7, 3] }, { kind: 'door', between: ['Lab', 'Hall'], at: [6, 4.5], width: 1.2 }, { kind: 'door', between: ['Store', 'Hall'] }, { kind: 'door', between: ['Hall', 'outside'], side: 'west', at: [0, 3.75], width: 1.0 }, { kind: 'window', between: ['Office A', 'outside'], side: 'south', at: [2, 0] }, { kind: 'window', between: ['Office B', 'outside'], side: 'south', at: [7, 0], width: 2.0 }, { kind: 'window', between: ['Lab', 'outside'], side: 'east', at: [10, 6.7], width: 1.5 }] }] },
  { name: 'Stepped', floors: [{ rooms: [{ name: 'Main', rect: [0, 0, 7, 5] }, { name: 'Wing', rect: [7, 2, 4, 5] }, { name: 'Porch', rect: [0, 5, 7, 2] }, { name: 'Stairs', rect: [7, 0, 4, 2] }], openings: [{ kind: 'door', between: ['Porch', 'outside'], side: 'north', at: [3.5, 7] }, { kind: 'door', between: ['Main', 'Porch'], at: [3, 5] }, { kind: 'door', between: ['Main', 'Wing'], at: [7, 3.5] }, { kind: 'opening', between: ['Main', 'Stairs'], at: [7, 1], width: 0.9 }, { kind: 'window', between: ['Main', 'outside'], side: 'west', at: [0, 2.5], width: 1.5 }, { kind: 'window', between: ['Main', 'outside'], side: 'south', at: [5.5, 0], width: 1.2 }, { kind: 'window', between: ['Wing', 'outside'], side: 'east', at: [11, 4.5], width: 1.5 }, { kind: 'window', between: ['Wing', 'outside'], side: 'north', at: [9, 7], width: 1.2 }], stairs: [{ room: 'Stairs' }] }] },
];
hand.forEach((h, k) => {
  const id = String(30 + k).padStart(2, '0');
  const stairs = [];
  if (h.name === 'Stepped') stairs.push({ rect: [7 + 0.11, 0.11, 4 - 0.22, 1], dir: 'x' });
  plans.push({ id, layout: 'hand:' + h.name, source: 'hand-written', cmd: { cmd: 'floorplan_build', units: 'm', floors: h.floors }, stairs });
});
for (const p of plans) fs.writeFileSync(`${out}/${p.id}.json`, JSON.stringify(p));
console.log(plans.map((p) => `${p.id} ${p.layout} rooms=${p.cmd.floors[0].rooms.length} ops=${p.cmd.floors[0].openings.length} stairs=${p.stairs.length}`).join('\n'));
