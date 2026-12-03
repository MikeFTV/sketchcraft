#!/usr/bin/env node
// Try the teacher on a few seeds: build its answer in the engine and run the checks. For working on teach.mjs.
//   MINIMODEL_ENGINE=wasm MINIMODEL_WASM=.../sketchcraft_web_projects.wasm node world/try_teach.mjs home 1 6
import { rng, homeProgram, officeProgram, towerProgram, layout, planCommands, pilings, parts, resetNames } from './teach.mjs';
import { Session } from '../lib/engine.mjs';
import { scoreProject } from '../lib/project_score.mjs';

const [what = 'home', from = '1', to = from] = process.argv.slice(2);
const BED = '^(?!.*bath).*(bed|suite|primary|master)';
const BATH = 'bath|wc|powder|shower|toilet|lav';
const base = [{ name: 'reachable', kind: 'reachable' }, { name: 'front door', kind: 'exterior_door' }, { name: 'enclosed', kind: 'enclosed' }];
const CASES = {
  home: (R) => {
    const L = layout(homeProgram({ storeys: 2, beds: 3, baths: 2.5, garage: 2 }, R), { area: 223 }, R);
    return { cmds: planCommands(L, {}, R).cmds, score: [...base, { name: '2 levels', kind: 'levels', n: 2 }, { name: 'stairs', kind: 'stairs', min: 1 }, { name: 'area', kind: 'total_area', range: [196, 250] }, { name: '3 beds', kind: 'rooms_matching', match: BED, min: 3, max: 3 }, { name: 'baths', kind: 'rooms_matching', match: BATH, min: 3, max: 4 }, { name: 'garage door', kind: 'door_width', min: 2.4 }] };
  },
  narrow: (R) => {
    const L = layout(homeProgram({ storeys: 3, beds: 3, baths: 2, garage: 1 }, R), { area: 170, narrow: true }, R);
    return { cmds: planCommands(L, {}, R).cmds, score: [...base, { name: '3 levels', kind: 'levels', n: 3 }, { name: 'stairs', kind: 'stairs', min: 2 }, { name: 'narrow', kind: 'bounds', short: [3, 7.6] }, { name: 'area', kind: 'total_area', range: [150, 190] }] };
  },
  raised: (R) => {
    const L = layout(homeProgram({ storeys: 1, beds: 2, baths: 1 }, R), { area: 110 }, R);
    return { cmds: [...planCommands(L, { elevation: 2.7, glass: true }, R).cmds, ...pilings(L.W, L.D, 2.7)], score: [...base, { name: 'raised', kind: 'raised', min: 2.4 }, { name: 'not floating', kind: 'no_floating' }] };
  },
  office: (R) => {
    const L = layout(officeProgram({ storeys: 2, offices: 6, meeting: 2, open: true }, R), { area: 600 }, R);
    return { cmds: planCommands(L, {}, R).cmds, score: [...base, { name: '2 levels', kind: 'levels', n: 2 }, { name: 'offices', kind: 'rooms_matching', match: '^office', min: 6, max: 6 }, { name: 'conference', kind: 'rooms_matching', match: 'conference', min: 2, max: 2 }] };
  },
  tower: (R) => {
    const L = layout(towerProgram({ storeys: 12, use: 'apartments', per_floor: 4 }, R), {}, R);
    return { cmds: planCommands(L, {}, R).cmds, score: [...base, { name: '12 levels', kind: 'levels', n: 12 }, { name: 'apartments', kind: 'rooms_matching', match: 'apartment', min: 47, max: 47 }] };
  },
  table: (R) => ({ cmds: parts('table', { w: 1.8, d: 0.9, h: 0.75, name: 'Dining Table' }, [0, 0, 0], R), score: [{ name: 'size', kind: 'bounds', long: [1.75, 1.85], short: [0.85, 0.95], height: [0.73, 0.77] }, { name: '4 legs', kind: 'count', of: 'named', match: '^leg', min: 4, max: 4 }, { name: 'closed', kind: 'closed', min_checked: 5 }, { name: 'standing', kind: 'no_floating' }] }),
  cabinet: (R) => ({ cmds: parts('cabinet', { w: 0.8, d: 0.45, h: 1.8, shelves: 3, doors: 2, drawers: 1 }, [0, 0, 0], R), score: [{ name: 'size', kind: 'bounds', long: [0.78, 0.82], short: [0.44, 0.5], height: [1.78, 1.82] }, { name: '3 shelves', kind: 'count', of: 'named', match: '^shelf', min: 3, max: 3 }, { name: '2 doors', kind: 'count', of: 'named', match: '^door', min: 2, max: 2 }, { name: 'closed', kind: 'closed', min_checked: 5 }, { name: 'standing', kind: 'no_floating' }] }),
};

for (let seed = Number(from); seed <= Number(to); seed++) {
  resetNames();
  const R = rng(seed);
  const { cmds, score } = CASES[what](R);
  const s = await new Session().init();
  try {
    const r = await s.run(cmds);
    const c = await s.run([{ cmd: 'check' }]);
    const { ok, rev, ...C } = c.replies[0] ?? {};
    const g = scoreProject({ score }, C, C, { sigBefore: '', sigAfter: '', replies: [], reply: null });
    console.log(`${what} seed ${seed}: ${r.ok ? 'built' : `REFUSED ${r.error}`} | ${g.pass ? 'PASS' : 'fail'} ${(g.score * 100).toFixed(0)}% ${g.errs.join('; ')} | area ${C.rooms?.total_area_m2?.toFixed?.(1)} levels ${C.rooms?.levels}`);
  } finally {
    s.close();
  }
}
