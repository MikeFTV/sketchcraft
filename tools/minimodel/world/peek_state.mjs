// What the AI box tells the model about a model the teacher built (engine_box.state): for writing follow-up teachers.
import { rng, homeProgram, layout, planCommands } from './teach.mjs';
import { Session } from '../lib/engine.mjs';
import { state } from '../stories/engine_box.mjs';
const R = rng(1);
const L = layout(homeProgram({ storeys: 2, beds: 3, baths: 2, garage: 1 }, R), { area: 180 }, R);
const s = await new Session().init();
await s.run(planCommands(L, {}, R).cmds);
const d = await state(s);
console.log(d.text);
console.log('names:', JSON.stringify(d.names).slice(0, 400));
s.close();
