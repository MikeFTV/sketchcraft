#!/usr/bin/env node
// Generated AI stories from the facet catalog (facets.json): a home as people describe it, facet by facet (what it is,
// style, storeys, size, bedrooms, bathrooms, garage, place), then sometimes a plan option (mirror it, another elevation,
// primary suite down, a bonus room...). Nothing about homes lives here: the catalog says what each value means and what it
// implies that `check` can measure. Combinations are picked so every PAIR of facet values (not saying a facet is a value
// too) appears at least once in few stories (a greedy covering array), invalid ones (a 3-storey ranch, a 3-car garage on a
// studio) are never made. Same --seed, same stories. Writes the gen-* stories into stories.json; the hand-written ones stay.
//   node tools/minimodel/stories/gen_stories.mjs [--max 120] [--seed 1] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : (args[i + 1] ?? d);
};
const MAX = Number(flag('max', 120));
const SEED = Number(flag('seed', 1));
const CAT = JSON.parse(fs.readFileSync(path.join(here, 'facets.json'), 'utf8'));
const F = CAT.facets;
const NAMES = Object.keys(F);
const SQFT = CAT.sqft_m2;
const TOL = CAT.area_tolerance;

// a small seeded generator (mulberry32): the same seed, the same catalog run
let st = SEED >>> 0 || 1;
const rand = () => {
  st = (st + 0x6d2b79f5) >>> 0;
  let t = st;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (a) => a[Math.floor(rand() * a.length)];

/** what a chosen value is, for the rules: its own numbers, and the size in sq ft (a range for words like "small") */
const val = (f, k) => (k === '_none' ? null : F[f].values[k]);
function sizeOf(combo) {
  const v = val('size', combo.size);
  if (!v) return null;
  if (v.sqft) return [v.sqft, v.sqft];
  if (v.m2) return [v.m2 / SQFT, v.m2 / SQFT];
  return v.attrs?.sqft_range ?? null;
}
const storeysOf = (combo) => val('storeys', combo.storeys)?.attrs?.storeys ?? null;

/** does this combination make sense? every value's `only` (storeys in common, the size range they allow, joined with the
 * stated size), the garage's not_for, bedrooms and bathrooms against that size and each other (rules from the catalog) */
function valid(combo) {
  const sto = storeysOf(combo);
  let can = [1, 2, 3];
  let [lo, hi] = sizeOf(combo) ?? [0, Infinity];
  for (const f of NAMES) {
    const o = val(f, combo[f])?.only;
    if (!o) continue;
    if (o.storeys) can = can.filter((x) => o.storeys.includes(x));
    if (o.max_sqft) hi = Math.min(hi, o.max_sqft);
    if (o.min_sqft) lo = Math.max(lo, o.min_sqft);
  }
  if (!can.length || (sto != null && !can.includes(sto)) || lo > hi) return false;
  if (combo.garage !== '_none' && combo.garage !== 'none' && F.garage.not_for?.includes(combo.type)) return false;
  const beds = val('beds', combo.beds)?.n, baths = val('baths', combo.baths)?.n;
  const B = F.beds, W = F.baths;
  if (beds && beds * B.min_sqft_per > hi) return false;
  if (beds && lo > 0 && B.max_sqft_per && beds * B.max_sqft_per < lo) return false;
  if (baths && W.min_sqft_per && Math.ceil(baths) * W.min_sqft_per > hi) return false;
  if (beds && baths && (baths < beds * W.per_bed[0] || baths > beds * W.per_bed[1] + W.over_beds_max)) return false;
  return true;
}

// ---- the covering array: every pair of values of two facets, in as few combinations as greedy search finds
const keys = (f) => Object.keys(F[f].values);
const pairsOf = (c) => {
  const out = [];
  for (let i = 0; i < NAMES.length; i++) for (let j = i + 1; j < NAMES.length; j++) out.push(`${NAMES[i]}=${c[NAMES[i]]}|${NAMES[j]}=${c[NAMES[j]]}`);
  return out;
};
const randomCombo = () => Object.fromEntries(NAMES.map((f) => [f, pick(keys(f))]));
const uncovered = new Set();
for (let i = 0; i < NAMES.length; i++) for (let j = i + 1; j < NAMES.length; j++) for (const a of keys(NAMES[i])) for (const b of keys(NAMES[j])) uncovered.add(`${NAMES[i]}=${a}|${NAMES[j]}=${b}`);
const allPairs = uncovered.size;
const combos = [];
while (combos.length < MAX && uncovered.size) {
  let best = null, gain = 0;
  for (let t = 0; t < 400; t++) {
    const c = randomCombo();
    if (!valid(c)) continue;
    const g = pairsOf(c).filter((p) => uncovered.has(p)).length;
    if (g > gain) ((best = c), (gain = g));
  }
  if (!best) break; // what is left can't be made (a pair no valid home has)
  pairsOf(best).forEach((p) => uncovered.delete(p));
  combos.push(best);
}

// ---- words
const fmtN = (n, tpl) => tpl.replace('{s}', n === 1 ? '' : 's').replace('{n:,}', Math.round(n).toLocaleString('en-US')).replace('{n}', String(Math.round(n * 10) / 10));
const articles = (s) => s.replace(/\b(a)\s+(?=(?!one\b|uni)[aeiouAEIOU])/gi, (m, a) => (a === 'A' ? 'An ' : 'an ')).replace(/\ban\s+(?=(one|uni))/gi, 'a ');
function render(combo) {
  const w = {};
  for (const f of ['type', 'style', 'storeys', 'place', 'garage']) {
    const v = val(f, combo[f]);
    w[f] = v?.say ? pick(v.say) : '';
  }
  const sz = val('size', combo.size);
  w.size_before = sz?.words_before ? pick(sz.say) : '';
  const sizeWords = sz?.sqft ? fmtN(sz.sqft, pick(F.size.sqft_say)) : sz?.m2 ? fmtN(sz.m2, pick(F.size.m2_say)) : '';
  w.size_after = sizeWords ? `, ${sizeWords}` : '';
  w.size_comma = w.size_after;
  const beds = val('beds', combo.beds), baths = val('baths', combo.baths);
  const bb = [beds && fmtN(beds.n, pick(F.beds.say)), baths && fmtN(baths.n, pick(F.baths.say))].filter(Boolean).join(', ');
  w.beds_baths = bb;
  w.beds_baths_with = bb ? ` with ${bb}` : '';
  w.beds_baths_comma = bb ? `, ${bb}` : '';
  w.garage_with = w.garage ? ` and ${w.garage}` : '';
  w.garage_comma = w.garage ? `, ${w.garage}` : '';
  let s = pick(CAT.templates).replace(/\{(\w+)\}/g, (_, k) => (k === 'Style' ? (w.style ? w.style[0].toUpperCase() + w.style.slice(1) : '') : (w[k] ?? '')));
  s = s.replace(/\s+/g, ' ').replace(/\s+([,.:?])/g, '$1').replace(/,\s*,/g, ',').replace(/:\s*,/g, ':').replace(/,\s*([.?])/g, '$1').replace(/\ba\s+an?\s+/gi, 'a ').trim();
  s = articles(s).replace(/\.\.+/g, '.').replace(/\.\s*([?.])$/, '$1');
  return s[0].toUpperCase() + s.slice(1);
}

// ---- checks: the values' own, plus bedrooms, bathrooms and size, plus what every home needs
function scoreOf(combo) {
  const sc = CAT.always.map((x) => ({ ...x }));
  const soft = [];
  for (const f of NAMES) {
    const v = val(f, combo[f]);
    if (!v) continue;
    sc.push(...(v.score ?? []));
    soft.push(...(v.soft ?? []).map((x) => ({ ...x, soft: true })));
  }
  const sz = val('size', combo.size);
  const m2 = sz?.sqft ? sz.sqft * SQFT : sz?.m2 ?? null;
  if (m2) sc.push({ name: `about ${Math.round(m2)} m2${sz.sqft ? ` (${sz.sqft} sq ft)` : ''}`, kind: 'total_area', range: [Math.round(m2 * (1 - TOL)), Math.round(m2 * (1 + TOL))] });
  const units = val('type', combo.type)?.attrs?.units ?? 1;
  const beds = val('beds', combo.beds);
  if (beds) sc.push({ name: `${beds.n} bedroom${beds.n > 1 ? 's' : ''}${units > 1 ? ' a unit' : ''}`, kind: 'rooms_matching', match: F.beds.match, min: beds.n * units, max: beds.n * units });
  const baths = val('baths', combo.baths);
  if (baths) sc.push({ name: `${baths.n} bath${units > 1 ? ' a unit' : ''}`, kind: 'rooms_matching', match: F.baths.match, min: Math.ceil(baths.n) * units, max: (Math.ceil(baths.n) + 1) * units });
  // the same check from two values (two "stairs") is asked once: the stricter one
  const seen = new Map();
  for (const x of sc) {
    const k = `${x.kind}|${x.match ?? ''}`;
    if (!seen.has(k) || (x.min ?? 0) > (seen.get(k).min ?? 0)) seen.set(k, x);
  }
  return { score: [...seen.values(), ...soft], m2 };
}

// ---- plan options: about half the stories get one, the applicable ones in turn so all are used
const OPT = CAT.options;
let rr = 0;
function optionFor(combo) {
  if (rand() >= OPT.share) return null;
  const sto = storeysOf(combo);
  const ok = Object.entries(OPT.values).filter(([, o]) => !o.when?.storeys || (sto != null && o.when.storeys.includes(sto)));
  const [name, o] = ok[rr++ % ok.length];
  const styles = keys('style').filter((k) => k !== '_none' && k !== combo.style);
  const other = pick(F.style.values[pick(styles)].say);
  return { name, turn: { say: articles(pick(o.say).replace('{other_style}', other)), score: o.score } };
}

const scorer = fs.readFileSync(path.join(here, '../lib/project_score.mjs'), 'utf8');
const known = new Set([...scorer.matchAll(/case "(\w+)":/g)].map((m) => m[1]));
const usedKinds = new Set(JSON.stringify(CAT).match(/"kind":\s*"(\w+)"/g).map((x) => x.match(/"(\w+)"$/)[1]));
const unknownKinds = [...usedKinds].filter((k) => !known.has(k));
if (unknownKinds.length) throw new Error(`facets.json uses check kinds the scorer doesn't know: ${unknownKinds.join(', ')}`);

const stories = combos.map((combo, i) => {
  const { score, m2 } = scoreOf(combo);
  const turns = [{ say: render(combo), score }];
  const opt = optionFor(combo);
  if (opt) turns.push(opt.turn);
  const said = NAMES.filter((f) => combo[f] !== '_none').map((f) => `${f}=${combo[f]}`);
  return { id: `gen-${String(i + 1).padStart(3, '0')}`, facets: combo, option: opt?.name ?? null, ...(m2 ? { family: 'gen-size', ask_m2: +m2.toFixed(1) } : {}), persona: said.join(', '), turns };
});

const covered = allPairs - uncovered.size;
console.log(`${stories.length} stories, ${stories.reduce((a, s) => a + s.turns.length, 0)} turns; value pairs covered ${covered} of ${allPairs} (${uncovered.size} left: none of those can be a valid home, or --max was reached)`);
for (const s of stories.slice(0, 12)) console.log(`  ${s.id}  ${s.turns.map((t) => t.say).join('  |  ')}`);
if (!args.includes('--dry')) {
  const file = path.join(here, 'stories.json');
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  d.stories = [...d.stories.filter((s) => !/^(gen|tract|style|place)-/.test(s.id)), ...stories];
  d.generated = { by: 'gen_stories.mjs', seed: SEED, max: MAX, pairs: allPairs, covered };
  fs.writeFileSync(file, JSON.stringify(d, null, 1) + '\n');
  console.log(`-> stories.json: ${d.stories.length} stories, ${d.stories.reduce((a, s) => a + s.turns.length, 0)} turns`);
}
