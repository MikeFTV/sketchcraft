#!/usr/bin/env node
// Tract-home stories: a builder's catalog is type (the elevation style) x storeys x size, and the same floor plan is sold
// with different elevations. Writes the tract-* stories into stories.json (replacing the old ones), one story per
// catalog entry, each with a plan option as its second turn (mirrored, another elevation, primary suite down or a bonus
// room), rotated across the catalog: the same house, slightly different.
//   node tools/minimodel/stories/gen_tract.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, 'stories.json');
const SQFT = 0.09290304;
const TYPES = {
  modern: { porch: false, words: ['modern', 'contemporary modern', 'modern'] },
  craftsman: { porch: true, words: ['craftsman', 'craftsman style', 'craftsman bungalow-style'] },
  farmhouse: { porch: true, words: ['modern farmhouse', 'farmhouse style', 'farmhouse'] },
};
const STOREYS = { 1: ['single-storey', 'one-story', 'one level'], 2: ['two-storey', '2-story', 'two story'] };
const SIZES = [1600, 2000, 3000];
// the same request, worded the way different buyers write it
const PHRASE = [
  (t, s, ft) => `Design a ${t} ${s} house, about ${ft} square feet.`,
  (t, s, ft) => `I'd like a ${s} ${t} home of roughly ${ft.toLocaleString('en-US')} sq ft.`,
  (t, s, ft) => `${t[0].toUpperCase() + t.slice(1)} ${s} house, ${ft} sqft please.`,
];
const lvl = (storeys) => ({ name: storeys === 2 ? 'two levels' : 'one level', kind: 'levels', n: storeys });
// plan options (arrangements): the same house, slightly different
const OPTIONS = [
  // the mirrored version of the plan (garage and entry on the other side)
  (type, storeys) => ({ say: 'Flip the plan left to right, like the mirrored version of this model.', score: [{ name: 'flipped', kind: 'mirrored' }, { name: 'same plan', kind: 'plan_kept', tol: 0.03 }, lvl(storeys)] }),
  // another elevation on the same plan
  (type, storeys) => ({ say: `Same floor plan, but with a ${type === 'modern' ? 'craftsman' : 'modern'} elevation.`, score: [{ name: 'same plan', kind: 'plan_kept', tol: 0.05 }, lvl(storeys), { name: 'roof', kind: 'has', match: 'roof', soft: true }] }),
  // two storeys: the primary suite downstairs; one storey: a bonus room
  (type, storeys) => storeys === 2
    ? { say: 'Move the primary bedroom to the ground floor.', score: [{ name: 'primary downstairs', kind: 'room_on', match: 'primary|master|owner|main bed', level: 0 }, { name: 'same rooms', kind: 'plan_kept', tol: 0.15 }, lvl(storeys), { name: 'reachable', kind: 'reachable' }] }
    : { say: 'Add a bonus room of about 300 square feet.', score: [{ name: 'one room added', kind: 'rooms_added', n: 1 }, { name: 'bonus room', kind: 'has', match: 'bonus|flex|den|office|family' , soft: true }, lvl(storeys), { name: 'reachable', kind: 'reachable' }] },
];
const roomsMin = (ft) => (ft < 1800 ? 5 : ft < 2500 ? 6 : 7);

const stories = [];
let k = 0;
for (const [type, T] of Object.entries(TYPES)) {
  for (const storeys of [1, 2]) {
    for (const ft of SIZES) {
      const m2 = ft * SQFT;
      const say = PHRASE[k % PHRASE.length](T.words[k % T.words.length], STOREYS[storeys][k % 3], ft);
      k++;
      const score = [
        { name: storeys === 2 ? 'two levels' : 'one level', kind: 'levels', n: storeys },
        ...(storeys === 2 ? [{ name: 'stairs', kind: 'stairs', min: 1 }] : []),
        { name: `about ${ft} sq ft (${Math.round(m2)} m2)`, kind: 'total_area', range: [Math.round(m2 * 0.88), Math.round(m2 * 1.12)] },
        { name: 'rooms', kind: 'rooms', min: roomsMin(ft) },
        { name: 'reachable', kind: 'reachable' },
        { name: 'front door', kind: 'exterior_door' },
        { name: 'enclosed', kind: 'enclosed' },
        // type is not measured yet (check has no roof report): shown, not scored
        { name: 'roof', kind: 'has', match: 'roof', soft: true },
        ...(T.porch ? [{ name: `front porch (${type})`, kind: 'has', match: 'porch|veranda', soft: true }] : []),
      ];
      // a plan option, as a builder sells them: rotated so the catalog's entries get different ones
      const opt = OPTIONS[k % OPTIONS.length](type, storeys);
      const turns = [{ say, score }, opt];
      stories.push({ id: `tract-${type}-${storeys}s-${ft}`, family: `tract-${type}-${storeys}s`, ask_m2: +m2.toFixed(1), persona: `A tract-home buyer: ${type}, ${storeys} storey${storeys > 1 ? 's' : ''}, ${ft} sq ft.`, turns });
    }
  }
}
// location: the same type, storeys and size in different places. Only the place changes, so the differences are the
// place's: a Florida beach house stands on pilings above the flood level with a hurricane hip roof; a California one sits
// at grade, open to the view with decks. Roof shapes are shown, not scored, until `check` reports roofs.
const LOCATIONS = {
  'california-beach': { say: ['Design a California beach house, two storeys, about 2400 sq ft.', 'Make me a two-story beach home in Malibu, roughly 2,400 square feet.'],
    score: [{ name: 'at grade', kind: 'raised', max: 1.2 }, { name: 'windows to the view', kind: 'windows', min: 8 }, { name: 'deck or terrace', kind: 'has', match: 'deck|terrace|patio|balcony', soft: true }] },
  'florida-beach': { say: ['Design a Florida beach house, two storeys, about 2400 sq ft.', 'Make me a two-story beach home on the Gulf coast of Florida, roughly 2,400 square feet.'],
    score: [{ name: 'raised above flood level', kind: 'raised', min: 2.4 }, { name: 'on pilings, not floating', kind: 'no_floating' }, { name: 'lanai or porch', kind: 'has', match: 'lanai|porch|veranda|deck', soft: true }, { name: 'hip roof (hurricane)', kind: 'has', match: 'roof', soft: true }] },
  'colorado-mountain': { say: ['Design a Colorado mountain house, two storeys, about 2400 sq ft.', 'Make me a two-story mountain home near Breckenridge, roughly 2,400 square feet.'],
    score: [{ name: 'at grade', kind: 'raised', max: 1.2 }, { name: 'steep roof for snow', kind: 'has', match: 'roof', soft: true }, { name: 'mudroom', kind: 'has', match: 'mud|entry|boot', soft: true }] },
};
const LOC_FT = 2400, LOC_M2 = LOC_FT * SQFT;
for (const [place, L] of Object.entries(LOCATIONS)) {
  L.say.forEach((say, v) => {
    const base = [lvl(2), { name: 'stairs', kind: 'stairs', min: 1 }, { name: `about ${LOC_FT} sq ft (${Math.round(LOC_M2)} m2)`, kind: 'total_area', range: [Math.round(LOC_M2 * 0.88), Math.round(LOC_M2 * 1.12)] }, { name: 'reachable', kind: 'reachable' }, { name: 'front door', kind: 'exterior_door' }];
    stories.push({ id: `place-${place}-${v + 1}`, family: 'place-beach-and-mountain', ask_m2: +LOC_M2.toFixed(1), persona: `The same size and storeys in another place: ${place.replace('-', ' ')}.`, turns: [{ say, score: [...base, ...L.score] }] });
  });
}

const d = JSON.parse(fs.readFileSync(file, 'utf8'));
const keep = d.stories.filter((s) => !s.id.startsWith('tract-') && !s.id.startsWith('style-') && !s.id.startsWith('place-'));
d.stories = [...keep, ...stories];
fs.writeFileSync(file, JSON.stringify(d, null, 1) + '\n');
console.log(`${stories.length} tract and place stories (${stories.reduce((a, s) => a + s.turns.length, 0)} turns); ${d.stories.length} stories in all, ${d.stories.reduce((a, s) => a + s.turns.length, 0)} turns`);
