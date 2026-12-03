#!/usr/bin/env node
// The world: requests for anything SketchCraft can build (homes, offices, towers, furniture), each with the checks it
// implies and the teacher's answer (teach.mjs), kept only when the engine's `check` passes that answer. Writes
//   --train N   chat training data (the AI box's own prompt and model description), N verified examples
//   --eval N    stories for run_stories.mjs, split three ways: seen (like training), merged (two asks in one request,
//               or a follow-up turn), heldout (values never in training: domains/*.json `heldout`)
// Catalogs: world/domains/*.json, and homes from stories/facets.json. Teachers: world/teach.mjs.
//   MINIMODEL_ENGINE=wasm MINIMODEL_WASM=... node world/gen_world.mjs --train 6000 --eval 160 --seed 7 --out DIR
// --weights home=3,office=1,...: how often each domain is drawn (round 2+ raises the ones that failed).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rng, homeProgram, officeProgram, towerProgram, layout, planCommands, pilings, parts, box, resetNames, r2 } from './teach.mjs';
import { scoreProject } from '../lib/project_score.mjs';
import { Session } from '../lib/engine.mjs';
import { state } from '../stories/engine_box.mjs';
import { chatMessages, repairRequest } from '../../../app/src/ai.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : (args[i + 1] ?? d);
};
const SEED = Number(flag('seed', 7));
const OUT = flag('out', path.join(here, 'out'));
const NTRAIN = Number(flag('train', 0));
const NEVAL = Number(flag('eval', 0));
const MAX_CMDS = 58, MAX_TOKENS = 2800;
const WEIGHTS = Object.fromEntries((flag('weights', 'home=4,office=2,tower=1,furniture=3,merged=3')).split(',').map((x) => x.split('=')).map(([k, v]) => [k, Number(v)]));
const SQFT = 0.09290304;
const BED = '^(?!.*bath).*(bed|suite|primary|master)', BATH = 'bath|wc|powder|shower|toilet|lav';
const R = rng(SEED);
const tokensOf = (s) => Math.ceil(s.length / 3.2);

// ---------------------------------------------------------------- catalogs
const D = Object.fromEntries(fs.readdirSync(path.join(here, 'domains')).map((f) => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(here, 'domains', f), 'utf8'))]));
const HOME = JSON.parse(fs.readFileSync(path.join(here, '../stories/facets.json'), 'utf8'));
// homes never seen in training: one style, one place, one type, one era (the never-seen test)
D.home = { family: 'plan', heldout: ['style=capecod', 'place=lake', 'type=bungalow', 'era=1970s'], facets: HOME.facets, templates: HOME.templates, always: HOME.always };
const isHeld = (dom, f, k) => D[dom].heldout?.includes(`${f}=${k}`);
const valsOf = (dom, f) => Object.keys(D[dom].facets[f].values);
const V = (dom, f, k) => (k === '_none' || k == null ? null : D[dom].facets[f].values[k]);

/** a random combination: split 'train' never draws a held-out value, 'heldout' draws at least one */
function draw(dom, split) {
  for (let tries = 0; tries < 200; tries++) {
    const c = {};
    for (const f of Object.keys(D[dom].facets)) {
      const opts = valsOf(dom, f).filter((k) => split === 'heldout' || !isHeld(dom, f, k));
      c[f] = R.pick(opts);
    }
    const held = Object.entries(c).some(([f, k]) => isHeld(dom, f, k));
    if (split === 'heldout' && !held) continue;
    if (ok(dom, c)) return c;
  }
  return null;
}

/** what a home's values imply together (the catalog's `only` and realism rules) */
function ok(dom, c) {
  if (dom === 'home') {
    let st = [1, 2, 3], lo = 0, hi = Infinity;
    for (const [f, k] of Object.entries(c)) {
      const o = V(dom, f, k)?.only;
      if (o?.storeys) st = st.filter((x) => o.storeys.includes(x));
      if (o?.max_sqft) hi = Math.min(hi, o.max_sqft);
      if (o?.min_sqft) lo = Math.max(lo, o.min_sqft);
    }
    const s = V(dom, 'storeys', c.storeys)?.attrs?.storeys;
    if (!st.length || (s && !st.includes(s))) return false;
    const sz = V(dom, 'size', c.size);
    const sq = sz?.sqft ?? (sz?.m2 ? sz.m2 / SQFT : null);
    if (sq && (sq < lo || sq > hi)) return false;
    if (sz?.sqft_range && (sz.sqft_range[1] < lo || sz.sqft_range[0] > hi)) return false;
    const beds = V(dom, 'beds', c.beds)?.n, baths = V(dom, 'baths', c.baths)?.n;
    const area = sq ?? (sz?.sqft_range ? (sz.sqft_range[0] + Math.min(sz.sqft_range[1], 4000)) / 2 : null);
    if (beds && area && (area / beds < 350 || (beds === 1 && area > 1300))) return false;
    if (baths && area && area / baths < 350) return false;
    if (beds && baths && (baths > beds + 1 || baths < beds * 0.4)) return false;
    if (c.type === 'studio' && (beds > 1 || baths > 1 || c.garage !== '_none' && c.garage !== 'none')) return false;
    if (c.type === 'adu' && c.garage !== '_none' && c.garage !== 'none') return false;
    if (/car/.test(c.garage) && area && area < { '1car': 700, '2car': 1000, '3car': 2000 }[c.garage]) return false;
    if ((c.place === 'narrow_lot' || c.type === 'townhouse') && /[23]car/.test(c.garage)) return false;
    return true;
  }
  if (dom === 'furniture') {
    for (const f of ['shelves', 'doors', 'drawers']) if (c[f] !== '_none' && !D.furniture.facets[f].only_kinds.includes(c.kind)) c[f] = '_none';
    return true;
  }
  if (dom === 'office') return !(c.storeys === '3' && c.size !== '_none' && (V(dom, 'size', c.size).sqft ?? V(dom, 'size', c.size).m2 / SQFT) < 4000);
  return true;
}

// ---------------------------------------------------------------- wording
const article = (s) => s.replace(/\b(a)\s+(?=(?!one\b|uni)[aeiou])/gi, (m, a) => (a === 'A' ? 'An ' : 'an ')).replace(/\ban\s+(?=(one|uni))/gi, 'a ');
const tidy = (s) => article(s.replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/\s{2,}/g, ' ').replace(/\ba\s+(?=[,.]|$)/g, '').replace(/\s+([,.])/g, '$1').replace(/,\s*$/, '').replace(/\s+(with|and|plus|of)\s*(,|$)/gi, '$2').replace(/,\s*$/, '').trim());
const fmtSq = (n) => R.pick([`${n.toLocaleString('en-US')} sq ft`, `${n} square feet`, `${n.toLocaleString('en-US')} sqft`, `about ${n.toLocaleString('en-US')} square feet`]);
const plural = (n, w, ws) => `${n} ${n === 1 ? w : ws ?? `${w}s`}`;
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
const nword = (n) => (n <= 6 && R.chance(0.3) ? NUMW[n] : String(n));

/** a combination -> the sentence, the facets it actually says, and the teacher's numbers (furniture sizes) */
function render(dom, c) {
  const F = D[dom].facets;
  const w = {};
  const said = new Set();
  const nums = {};
  for (const [f, k] of Object.entries(c)) {
    const v = V(dom, f, k);
    if (!v) { w[f] = ''; continue; }
    if (F[f].count) w[f] = plural(nword(v.n), F[f].count.word, F[f].count.words);
    else if (v.say) w[f] = R.pick(v.say);
    else w[f] = '';
  }
  // sizes
  if (dom === 'home' || dom === 'office') {
    const sz = V(dom, 'size', c.size);
    if (sz?.sqft) w.size_raw = fmtSq(sz.sqft);
    else if (sz?.m2) w.size_raw = R.pick([`${sz.m2} m²`, `${sz.m2} square metres`, `${sz.m2} m2`]);
    else w.size_raw = w.size ?? '';
  }
  if (dom === 'furniture') {
    const k = V(dom, 'kind', c.kind).attrs;
    const cm = ['w', 'd', 'h'].map((x) => Math.round(R.range(k[x][0], k[x][1])));
    const unit = V(dom, 'size', c.size)?.unit;
    nums.cm = cm;
    if (unit === 'cm') w.size_raw = R.pick([`${cm[0]} x ${cm[1]} cm, ${cm[2]} cm tall`, `${cm[0]} by ${cm[1]} by ${cm[2]} cm high`]);
    else if (unit === 'm') w.size_raw = `${(cm[0] / 100).toFixed(2)} m long, ${(cm[1] / 100).toFixed(2)} m deep, ${(cm[2] / 100).toFixed(2)} m high`;
    else if (unit === 'in' || unit === 'ft') {
      const inch = cm.map((x) => Math.round(x / 2.54));
      nums.cm = inch.map((x) => x * 2.54);
      w.size_raw = unit === 'in' ? R.pick([`${inch[0]}" x ${inch[1]}" x ${inch[2]}" tall`, `${inch[0]} by ${inch[1]} inches, ${inch[2]} inches high`]) : `${Math.floor(inch[0] / 12)} ft ${inch[0] % 12} in long, ${inch[1]} in deep, ${inch[2]} in tall`;
    } else w.size_raw = '';
    const counts = ['shelves', 'doors', 'drawers'].filter((f) => c[f] !== '_none').map((f) => w[f]);
    w.counts_with = counts.length ? ` with ${counts.join(' and ')}` : '';
  }
  for (const f of Object.keys(w)) {
    w[`${f}_comma`] = w[f] ? `, ${w[f]}` : '';
    w[`${f}_after`] = w[f] ? `, ${w[f]}` : '';
  }
  w.size_comma = w.size_raw ? `, ${w.size_raw}` : '';
  w.a = 'a';
  // home templates speak of beds and baths together
  if (dom === 'home') {
    const bb = [w.beds && V(dom, 'beds', c.beds) ? plural(nword(V(dom, 'beds', c.beds).n), R.pick(['bedroom', 'bed']), undefined) : '', w.baths && V(dom, 'baths', c.baths) ? plural(V(dom, 'baths', c.baths).n, R.pick(['bath', 'bathroom'])) : ''].filter(Boolean).join(R.pick([', ', ' and ', ' / ']));
    w.beds_baths = bb;
    w.beds_baths_comma = bb ? `, ${bb}` : '';
    w.garage_comma = w.garage ? `, ${w.garage}` : '';
    w.size_after = w.size_raw ? `, ${w.size_raw}` : '';
  }
  const tpl = R.pick(D[dom].templates);
  const text = tidy(tpl.replace(/\{(\w+)\}/g, (_, k) => w[k] ?? ''));
  // a facet counts as said only if its words are in the sentence
  for (const [f, k] of Object.entries(c)) {
    if (k === '_none' || !V(dom, f, k)) continue;
    const words = f === 'size' ? w.size_raw : f === 'beds' || f === 'baths' ? w.beds_baths : w[f];
    if (words && (f === 'beds' || f === 'baths' ? words.includes(String(V(dom, f, k).n)) || words.includes(NUMW[V(dom, f, k).n] ?? '#') : true) && text.toLowerCase().includes(String(words).toLowerCase().slice(0, 12))) said.add(f);
  }
  return { text, said, nums };
}

// ---------------------------------------------------------------- checks and the teacher's answer
function plan(dom, c, said, nums, extra = {}) {
  const S = [...(D[dom].always ?? [])].map((x) => ({ ...x }));
  const add = (...x) => S.push(...x.filter(Boolean));
  const val = (f) => (said.has(f) ? V(dom, f, c[f]) : null);
  for (const f of said) {
    const v = V(dom, f, c[f]);
    if (v?.score) add(...v.score);
    const cnt = D[dom].facets[f].count;
    if (cnt && v?.n != null) add({ name: plural(v.n, cnt.word, cnt.words), kind: dom === 'furniture' ? 'count' : 'rooms_matching', ...(dom === 'furniture' ? { of: 'named' } : {}), match: cnt.match, min: v.n, max: v.n });
  }
  resetNames();
  let cmds = [];
  let L = null, z0 = 0;
  if (dom === 'home') {
    const sz = val('size');
    const type = c.type;
    const units = V(dom, 'type', type)?.attrs?.units ?? 1;
    const storeys = val('storeys')?.attrs?.storeys ?? (V(dom, 'style', c.style)?.only?.storeys?.length === 1 ? V(dom, 'style', c.style).only.storeys[0] : type === 'townhouse' ? 2 : type === 'studio' || type === 'adu' ? 1 : R.pick([1, 1, 2]));
    const beds = val('beds')?.n ?? (type === 'studio' ? 0 : type === 'adu' ? 1 : R.pick([2, 3, 3, 4]));
    const baths = val('baths')?.n ?? Math.max(1, Math.min(beds, R.pick([1, 2, 2.5])));
    const garage = { '1car': 1, '2car': 2, '3car': 3 }[val('garage') ? c.garage : 'x'] ?? 0;
    let m2 = sz?.sqft ? sz.sqft * SQFT : sz?.m2 ?? (sz?.sqft_range ? (c.size === 'small' ? 85 : 320) : null);
    if (!m2) m2 = type === 'studio' ? 38 : type === 'adu' ? 55 : (55 + 30 * beds + 20 * garage) * (units > 1 ? 2 : 1);
    if (sz) add({ name: `about ${Math.round(m2)} m2`, kind: 'total_area', range: [Math.round(m2 * 0.88), Math.round(m2 * 1.12)] });
    if (val('beds')) add({ name: `${beds} bedrooms${units > 1 ? ' a unit' : ''}`, kind: 'rooms_matching', match: BED, min: beds * units, max: beds * units });
    if (val('baths')) add({ name: `${baths} baths${units > 1 ? ' a unit' : ''}`, kind: 'rooms_matching', match: BATH, min: Math.ceil(baths) * units, max: (Math.ceil(baths) + 1) * units });
    const place = val('place') ? c.place : null;
    const narrow = type === 'townhouse' || place === 'narrow_lot';
    const raised = place === 'florida_coast' || place === 'outer_banks';
    const prog = homeProgram({ storeys, beds, baths, garage, studio: type === 'studio', suiteDown: extra.suiteDown }, R);
    const per = m2 / units;
    L = layout(prog, { area: per, narrow }, R);
    z0 = raised ? 2.7 : 0;
    const opts = { elevation: z0, glass: place === 'california_beach' || place === 'lake' };
    cmds.push(...planCommands(L, opts, R).cmds);
    if (units > 1) {
      // the second unit beside the first, the same plan mirrored
      const L2 = { ...L, floors: L.floors.map((f) => f.map((x) => ({ ...x, rect: [r2(2 * L.W - x.rect[0] - x.rect[2] + 0.4), x.rect[1], x.rect[2], x.rect[3]] }))) };
      cmds.push(...planCommands(L2, opts, R).cmds);
    }
    if (raised) cmds.push(...pilings(L.W * units + (units > 1 ? 0.4 : 0), L.D, z0));
  } else if (dom === 'office') {
    const sz = val('size');
    const storeys = val('storeys')?.attrs?.storeys ?? 1;
    const k = V(dom, 'kind', c.kind).attrs;
    const offices = (val('offices')?.n ?? R.pick([3, 4, 6])) ;
    const meeting = val('meeting')?.n ?? k.meeting ?? 1;
    const m2 = sz?.sqft ? sz.sqft * SQFT : sz?.m2 ?? 90 + offices * 14 + meeting * 22;
    if (sz) add({ name: `about ${Math.round(m2)} m2`, kind: 'total_area', range: [Math.round(m2 * 0.88), Math.round(m2 * 1.12)] });
    const prog = officeProgram({ storeys, offices, meeting, open: k.open }, R);
    if (k.rooms_word) for (const f of prog) for (const x of f) if (/^office/i.test(x.name)) x.name = x.name.replace(/^Office/, k.rooms_word);
    L = layout(prog, { area: m2 }, R);
    cmds.push(...planCommands(L, {}, R).cmds);
  } else if (dom === 'tower') {
    const a = { ...V(dom, 'use', c.use).attrs, ...(V(dom, 'storeys', c.storeys)?.attrs ?? {}), ...(val('per_floor')?.attrs ?? {}) };
    const prog = towerProgram(a, R);
    for (const f of prog) for (const x of f) delete x.front;
    prog[0][0].front = true;
    L = layout(prog, { area: null }, R);
    const { cmds: pc } = planCommands(L, { noWindows: true }, R);
    // windows off: a tower's answer is long enough already
    for (const p of pc) for (const fl of p.floors) fl.openings = fl.openings.filter((o) => o.kind !== 'window');
    cmds.push(...pc);
  } else if (dom === 'furniture') {
    const k = V(dom, 'kind', c.kind).attrs;
    const [w, d, h] = nums.cm.map((x) => x / 100);
    const a = { w, d, h, name: k.name, shelves: val('shelves')?.n ?? k.shelves, doors: val('doors')?.n ?? k.doors, drawers: val('drawers')?.n ?? k.drawers };
    cmds.push(...parts(k.builder, a, [0, 0, 0], R));
    if (said.has('size')) add({ name: 'the size asked', kind: 'bounds', long: [Math.max(w, d) * 0.97, Math.max(w, d) * 1.03], short: [Math.min(w, d) * 0.97, Math.min(w, d) * 1.03], height: [h * 0.97, h * 1.03] });
    else add({ name: 'a sensible size', kind: 'bounds', long: [Math.max(k.w[1], k.d[1]) / 100 * 0.6, Math.max(k.w[1], k.d[1]) / 100 * 1.3], height: [k.h[0] / 100 * 0.8, k.h[1] / 100 * 1.2] });
  }
  return { cmds, score: S, L, z0 };
}

// merged: two asks in one request, built by one answer
const MERGES = [
  { name: 'furnished', doms: ['home', 'office'], say: [', furnished', ' with furniture in it', ', and furnish it', ' with a bed, sofa and dining table in place'] },
  { name: 'shed', doms: ['home', 'office'], say: [', and a 10 by 12 ft shed behind it', ' plus a small shed out back', ', with a storage shed behind'] },
  { name: 'chairs', doms: ['furniture'], kinds: ['dining_table'], say: [' with 4 chairs', ' and four chairs around it', ' with two chairs'] },
];
const FURN = { bed: [1.5, 2.0, 0.5], sofa: [2.0, 0.9, 0.8], dining: [1.6, 0.9, 0.75], counter: [2.2, 0.6, 0.9], desk: [1.4, 0.7, 0.75], conference: [2.4, 1.1, 0.75] };
function furnishBlocks(L, z0) {
  const out = [];
  const used = new Set();
  for (const x of L.floors.flat()) {
    const n = x.name.toLowerCase();
    const k = /bed/.test(n) && !/bath/.test(n) ? 'bed' : /living|family|studio/.test(n) ? 'sofa' : /dining/.test(n) ? 'dining' : /kitchen/.test(n) ? 'counter' : /^office|^suite/.test(n) ? 'desk' : /conference/.test(n) ? 'conference' : null;
    if (!k) continue;
    const [w, d, h] = FURN[k];
    const [rx, ry, rw, rd] = x.rect;
    if (w > rw - 0.6 || d > rd - 0.6) continue;
    const fl = L.floors.findIndex((f) => f.includes(x));
    const name = { bed: 'Bed', sofa: 'Sofa', dining: 'Dining Table', counter: 'Kitchen Counter', desk: 'Desk', conference: 'Conference Table' }[k];
    out.push(...box(name, r2(rx + (rw - w) / 2), r2(ry + (rd - d) / 2), r2(z0 + fl * 2.7 + 0.001), w, d, h));
    used.add(k);
  }
  return { cmds: out, used };
}

/** one verified example: run the answer on a fresh engine, `check`, keep it only if every hard check passes */
async function verify(turns) {
  const s = await new Session().init();
  const out = [];
  try {
    for (const t of turns) {
      const desc = await state(s);
      const B = await measure(s);
      const r = t.commands.length ? await s.run(t.commands) : { ok: true };
      if (!r.ok) return { ok: false, why: `refused: ${String(r.error).slice(0, 160)}` };
      const C = await measure(s);
      const g = scoreProject({ score: t.score }, C, B, { sigBefore: JSON.stringify(B), sigAfter: JSON.stringify(C), replies: [], reply: null });
      if (!g.pass) return { ok: false, why: g.errs.join('; ').slice(0, 200) };
      out.push({ state: desc.text, ...t });
    }
    return { ok: true, turns: out };
  } finally {
    s.close();
  }
}
async function measure(s) {
  const r = await s.run([{ cmd: 'check' }]);
  const { ok, rev, ...c } = r.replies[0] ?? {};
  return c;
}

/** one example of the given split: {domain, split, turns: [{say, score, commands}]} */
function example(split) {
  const pool = Object.entries(WEIGHTS).filter(([k]) => (split === 'merged' ? k === 'merged' : k !== 'merged') && (k === 'merged' || D[k]));
  const total = pool.reduce((a, [, w]) => a + w, 0);
  let x = R.next() * total, dom = pool[0][0];
  for (const [k, w] of pool) if ((x -= w) <= 0) { dom = k; break; }
  if (split === 'merged' || dom === 'merged') {
    const m = R.pick(MERGES);
    dom = R.pick(m.doms);
    const c = draw(dom, 'train');
    if (!c) return null;
    if (m.kinds) {
      c.kind = R.pick(m.kinds);
      ok(dom, c);
    }
    const { text, said, nums } = render(dom, c);
    const p = plan(dom, c, said, nums);
    const add = R.pick(m.say);
    // a question keeps its question mark at the end: "...mountains?" + ", furnished" -> "...mountains, furnished?"
    const q = /\?\s*$/.test(text);
    const say = tidy(text.replace(/\?\s*$/, '') + add) + (q ? '?' : '');
    if (m.name === 'furnished') {
      const f = furnishBlocks(p.L, p.z0);
      p.cmds.push(...f.cmds);
      for (const k of f.used) p.score.push({ name: `furnished: ${k}`, kind: 'has', match: { bed: 'bed', sofa: 'sofa', dining: 'dining', counter: 'counter', desk: 'desk', conference: 'conference' }[k], min: 1 });
      if (!f.used.size) return null;
    } else if (m.name === 'shed') {
      const L2 = layout([[{ name: 'Shed', area: 11, row: 'A', front: true }]], { depthA: 3.6 }, R);
      p.cmds.push(...planCommands(L2, { origin: [0, r2(p.L.D + 3)] }, R).cmds.map((x) => ({ ...x, origin: [0, r2(p.L.D + 3), 0] })));
      p.score.push({ name: 'a shed', kind: 'rooms_matching', match: 'shed', min: 1, max: 1 });
      // the shed's floor counts in the total: the house's own area check allows for it
      for (const x of p.score) if (x.kind === 'total_area') x.range = [x.range[0] + 8, x.range[1] + 12];
    } else if (m.name === 'chairs') {
      const n = /two/.test(add) ? 2 : 4;
      const [w, d] = nums.cm.map((v) => v / 100);
      const spots = [[w / 2 - 0.22, -0.55], [w / 2 - 0.22, d + 0.1], [-0.55, d / 2 - 0.22], [w + 0.1, d / 2 - 0.22]].slice(0, n === 2 ? 2 : 4);
      spots.forEach(([cx, cy], i) => p.cmds.push(...box('Chair', r2(cx), r2(cy), 0, 0.45, 0.45, 0.9)));
      p.score = p.score.filter((x) => x.kind !== 'bounds');
      p.score.push({ name: `${n} chairs`, kind: 'count', of: 'groups', match: '^chair', min: n, max: n });
    }
    return { domain: `${dom}+${m.name}`, split: 'merged', facets: c, turns: [{ say, score: p.score, commands: p.cmds }] };
  }
  const c = draw(dom, split === 'heldout' ? 'heldout' : 'train');
  if (!c) return null;
  const { text, said, nums } = render(dom, c);
  const p = plan(dom, c, said, nums);
  const turns = [{ say: text, score: p.score, commands: p.cmds }];
  // a follow-up question now and then: the answer reads, changes nothing
  if (split !== 'heldout' && R.chance(0.12) && dom !== 'furniture') turns.push({ say: R.pick(['How many rooms does it have?', 'How big is it?', 'What did you build?', 'How many floors is it?']), score: [{ name: 'nothing changed', kind: 'unchanged' }], commands: [{ cmd: 'info' }] });
  return { domain: dom, split, facets: c, turns };
}

// Repair examples: the request, then the engine's refusal of a wrong answer, then the right one. The wrong answer is
// the teacher's own plan with one mistake people's models make (round 1: a duplicate room name, overlapping rooms, a
// door to "outside" on an inside room, a stair in too small a room, an opening to a room that isn't there); only a
// mistake the engine really refuses is used, with the engine's own words. The AI box sends the same text on a retry.
const REPAIR = Number(flag('repair', 0));
function breakPlan(cmds) {
  const cs = JSON.parse(JSON.stringify(cmds));
  const fp = cs.find((c) => c.cmd === 'floorplan_build');
  if (!fp) return null;
  const fl = R.pick(fp.floors);
  const rooms = fl.rooms ?? [];
  if (rooms.length < 3) return null;
  const kind = R.pick(['dup', 'overlap', 'door', 'stairs', 'ghost']);
  const [a, b] = [R.pick(rooms), R.pick(rooms)];
  if (kind === 'dup') {
    if (a === b) return null;
    b.name = a.name;
  } else if (kind === 'overlap') {
    if (a === b) return null;
    const [x, y, w, d] = a.rect;
    b.rect = [r2(x + w * 0.4), r2(y + d * 0.3), b.rect[2], b.rect[3]];
  } else if (kind === 'door') {
    const o = (fl.openings ?? []).find((o) => o.between?.includes('outside'));
    const inside = rooms.find((r) => /hall|corridor|bath|closet|wc|lobby/i.test(r.name));
    if (!o || !inside) return null;
    o.between = [inside.name, 'outside'];
    delete o.at;
  } else if (kind === 'stairs') {
    const small = rooms.filter((r) => r.rect[2] * r.rect[3] < 6);
    if (!small.length) return null;
    fl.stairs = [{ room: R.pick(small).name }];
  } else {
    const o = R.pick(fl.openings ?? [null]);
    if (!o?.between) return null;
    o.between = [R.pick(['Den 2', 'Office 9', 'Bedroom 7', 'Storage Room']), o.between[1]];
    delete o.at;
  }
  return cs;
}
async function repairOf(t) {
  const bad = breakPlan(t.commands);
  if (!bad) return null;
  const s = await new Session().init();
  try {
    const r = await s.run(bad);
    if (r.ok) return null;
    return { ...t, say: repairRequest(t.say, String(r.error)) };
  } finally {
    s.close();
  }
}

const fits = (ex) => ex.turns.every((t) => t.commands.length <= MAX_CMDS && tokensOf(JSON.stringify({ commands: t.commands })) <= MAX_TOKENS);

async function make(n, splitOf) {
  const kept = [], why = {};
  let tried = 0;
  while (kept.length < n && tried < n * 4) {
    tried++;
    const split = splitOf(kept.length);
    const ex = example(split);
    if (!ex) { why['no combination'] = (why['no combination'] ?? 0) + 1; continue; }
    if (!fits(ex)) { why['too long for the box'] = (why['too long for the box'] ?? 0) + 1; continue; }
    const v = await verify(ex.turns);
    if (!v.ok) { const k = `${ex.domain}: ${v.why.slice(0, 70)}`; why[k] = (why[k] ?? 0) + 1; continue; }
    kept.push({ ...ex, turns: v.turns });
    // a repair twin of the first turn (an empty model: the box's first answer), counted in n
    if (REPAIR && splitOf === trainSplit && v.turns[0].state === 'empty model' && R.chance(REPAIR)) {
      const t = await repairOf(v.turns[0]);
      if (t) kept.push({ ...ex, domain: `${ex.domain}+repair`, turns: [t] });
    }
    if (kept.length % 100 === 0) console.log(`  ${kept.length}/${n} kept (${tried} tried)`);
  }
  return { kept, tried, why };
}

function trainSplit() {
  return R.chance(WEIGHTS.merged / Object.values(WEIGHTS).reduce((a, b) => a + b, 0)) ? 'merged' : 'seen';
}
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
if (NTRAIN) {
  const { kept, tried, why } = await make(NTRAIN, trainSplit);
  const lines = kept.flatMap((ex, i) => ex.turns.map((t, j) => JSON.stringify({ id: `w${SEED}-${i}-${j}`, domain: ex.domain, messages: [...chatMessages(t.state, t.say), { role: 'assistant', content: JSON.stringify({ commands: t.commands }) }] })));
  fs.writeFileSync(path.join(OUT, 'train.chat.jsonl'), lines.join('\n') + '\n');
  const byDom = {};
  for (const ex of kept) byDom[ex.domain] = (byDom[ex.domain] ?? 0) + 1;
  console.log(`train: ${kept.length} examples (${lines.length} turns) from ${tried} tried, ${((Date.now() - t0) / 1000).toFixed(0)} s; by domain ${JSON.stringify(byDom)}`);
  console.log('dropped:', JSON.stringify(Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 12)));
}
if (NEVAL) {
  const third = Math.ceil(NEVAL / 3);
  const { kept, why } = await make(NEVAL, (i) => (i < third ? 'seen' : i < 2 * third ? 'merged' : 'heldout'));
  const stories = kept.map((ex, i) => ({ id: `w-${ex.split}-${String(i + 1).padStart(3, '0')}`, split: ex.split, domain: ex.domain, persona: `${ex.split} ${ex.domain}: ${JSON.stringify(ex.facets)}`, turns: ex.turns.map((t) => ({ say: t.say, score: t.score })) }));
  fs.writeFileSync(path.join(OUT, 'eval_stories.json'), JSON.stringify({ about: 'gen_world.mjs eval: seen / merged / heldout', stories }, null, 1));
  console.log(`eval: ${stories.length} stories (${stories.filter((s) => s.split === 'seen').length} seen, ${stories.filter((s) => s.split === 'merged').length} merged, ${stories.filter((s) => s.split === 'heldout').length} heldout); dropped ${JSON.stringify(Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8))}`);
}
