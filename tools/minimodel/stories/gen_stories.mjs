#!/usr/bin/env node
// Generated AI stories from the facet catalog (facets.json): a home as people describe it, facet by facet (what it is,
// style, storeys, size, bedrooms, bathrooms, garage, place), then sometimes a plan option (mirror it, another elevation,
// primary suite down, a bonus room...). Nothing about homes lives here: the catalog says what each value means and what it
// implies that `check` can measure. Combinations are picked so every PAIR of facet values (not saying a facet is a value
// too) appears at least once in few stories (a greedy covering array), invalid ones (a 3-storey ranch, a 3-car garage on a
// studio) are never made. Same --seed, same stories. Writes the gen-* stories into stories.json; the hand-written ones stay.
//   node tools/minimodel/stories/gen_stories.mjs [--max 120] [--seed 1] [--dry]
//   node tools/minimodel/stories/gen_stories.mjs --dry --say "2000s house with 5 bedrooms that 5000square feet"   what a sentence is heard as
// Sentences people actually said go in said.txt (one a line): they become said-* stories with checks derived the same way.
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
  for (const f of ['era', 'type', 'style', 'storeys', 'place', 'garage']) {
    const v = val(f, combo[f]);
    w[f] = v?.say ? pick(v.say) : '';
  }
  const sz = val('size', combo.size);
  w.size_before = sz?.words_before ? pick(sz.say) : '';
  const sizeWords = sz?.sqft ? fmtN(sz.sqft, pick(F.size.sqft_say)) : sz?.m2 ? fmtN(sz.m2, pick(F.size.m2_say)) : '';
  w.size_after = sizeWords ? `, ${sizeWords}` : '';
  w.size_raw = sizeWords;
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
  if (storeysOf(combo) == null) {
    let can = [1, 2, 3];
    for (const f of NAMES) { const o = val(f, combo[f])?.only; if (o?.storeys) can = can.filter((x) => o.storeys.includes(x)); }
    if (can.length === 1) sc.push(...F.storeys.values[String(can[0])].score.map((x) => ({ ...x, name: `${x.name} (implied)` })));
  }
  if (!sz) {
    // not said, but implied: a studio or an ADU is small whatever the words (the values' own size limits)
    const lims = NAMES.map((f) => val(f, combo[f])?.only).filter(Boolean);
    const hi = Math.min(...lims.map((o) => o.max_sqft ?? Infinity)), lo = Math.max(0, ...lims.map((o) => o.min_sqft ?? 0));
    if (hi < Infinity || lo > 0) sc.push({ name: `size fits (${Math.round(lo * SQFT)}-${hi < Infinity ? Math.round(hi * SQFT) : '...'} m2)`, kind: 'total_area', range: [Math.round(lo * SQFT * (1 - TOL)), hi < Infinity ? Math.round(hi * SQFT * (1 + TOL)) : 100000] });
  }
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

// ---- what people actually type: a free sentence read with the same catalog (--say "...", and every line of said.txt)
const WORDNUM = { one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const num = (x) => WORDNUM[x] ?? Number(String(x).replace(/,/g, ''));
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** edit distance, for typos ("craftman", "mediteranean"): words of 5+ letters may be one edit off, 9+ two */
function edits(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const near = (word, tokens) => word.length >= 5 && !word.includes(' ') && tokens.some((x) => Math.abs(x.length - word.length) <= 2 && edits(x, word) <= (word.length >= 9 ? 2 : 1));
/** a sentence -> the facet values it names (the longest wording wins: "modern farmhouse" over "modern"), numbers from each facet's `parse` */
export function parseSaid(text) {
  const t = ` ${text.toLowerCase()} `;
  const combo = Object.fromEntries(NAMES.map((f) => [f, F[f].values._none !== undefined ? '_none' : keys(f)[0]]));
  const heard = [];
  const tokens = t.split(/[^a-z0-9']+/).filter(Boolean);
  for (const f of NAMES) {
    let best = null, len = 0, fuzzy = false;
    for (const [k, v] of Object.entries(F[f].values)) for (const w of v?.say ?? []) {
      const lw = w.toLowerCase();
      if (w.length > len && new RegExp(`(^|[^a-z0-9])${esc(lw)}($|[^a-z0-9])`).test(t)) ((best = k), (len = w.length), (fuzzy = false));
      else if (!best && near(lw, tokens)) ((best = k), (fuzzy = true));
    }
    if (best) ((combo[f] = best), heard.push(`${f}=${best}${fuzzy ? ' (typo)' : ''}`));
  }
  // numbers: a value the catalog doesn't list is added for this sentence only (any size, any bedroom count)
  const add = (f, key, v) => ((F[f].values[key] ??= v), (combo[f] = key), heard.push(`${f}=${key}`));
  for (const [unit, re] of Object.entries(F.size.parse ?? {})) {
    const m = t.match(new RegExp(re, 'i'));
    if (m) add('size', `said_${unit}_${num(m[1])}`, { [unit]: num(m[1]) });
  }
  for (const f of ['beds', 'baths']) {
    const m = F[f].parse && t.match(new RegExp(F[f].parse, 'i'));
    if (m) add(f, `said_${num(m[1])}`, { n: num(m[1]) });
  }
  const m = F.storeys.parse && t.match(new RegExp(F.storeys.parse, 'i'));
  if (m && F.storeys.values[String(num(m[1]))]) combo.storeys = String(num(m[1]));
  // a facet whose numbers name a listed value ("2 car garage" -> 2car)
  for (const f of NAMES) {
    const P = F[f].parse;
    if (!P?.key) continue;
    const g = t.match(new RegExp(P.re, 'i'));
    const key = g && P.key.replace('{n}', num(g[1]));
    if (key && F[f].values[key]) combo[f] = key;
  }
  const era = t.match(/\b((?:18|19|20)\d0)'?s\b|'(\d0)s\b/);
  if (era && combo.era === '_none') add('era', `said_${era[1] ?? era[2]}s`, { say: [`${era[1] ?? era[2]}s`] });
  if (!heard.some((h) => h.startsWith('type='))) heard.push('type=house (not said)');
  // say each facet once, as finally read
  const typeSaid = heard.some((h) => h.startsWith('type='));
  const final = NAMES.filter((f) => combo[f] !== '_none' && (f !== 'type' || typeSaid)).map((f) => `${f}=${combo[f]}${heard.some((h) => h.startsWith(`${f}=`) && h.endsWith('(typo)')) ? ' (typo)' : ''}`);
  return { combo, heard: [...final, ...heard.filter((h) => h.includes('not said'))], valid: valid(combo) };
}
const said = [];
const sayArgs = args.flatMap((a, i) => (a === '--say' ? [args[i + 1]] : []));
const saidFile = path.join(here, 'said.txt');
const lines = fs.existsSync(saidFile) ? fs.readFileSync(saidFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
for (const [i, text] of [...lines, ...sayArgs].entries()) {
  const { combo, heard, valid: ok } = parseSaid(text);
  const { score, m2 } = scoreOf(combo);
  said.push({ id: `said-${String(i + 1).padStart(3, '0')}`, facets: combo, heard, ...(ok ? {} : { note: 'breaks a catalog rule: scored anyway, as said' }), ...(m2 ? { family: 'gen-size', ask_m2: +m2.toFixed(1) } : {}), persona: `said: ${text}`, turns: [{ say: text, score }] });
  console.log(`said: "${text}"\n  heard ${heard.join(', ')}${ok ? '' : '  (breaks a catalog rule)'}\n  checks: ${score.map((x) => `${x.name}${x.soft ? ' (soft)' : ''}`).join('; ')}`);
}

const covered = allPairs - uncovered.size;
console.log(`${stories.length} stories, ${stories.reduce((a, s) => a + s.turns.length, 0)} turns; value pairs covered ${covered} of ${allPairs} (${uncovered.size} left: none of those can be a valid home, or --max was reached)`);
for (const s of stories.slice(0, 12)) console.log(`  ${s.id}  ${s.turns.map((t) => t.say).join('  |  ')}`);
if (!args.includes('--dry')) {
  const file = path.join(here, 'stories.json');
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  d.stories = [...d.stories.filter((s) => !/^(gen|tract|style|place|said)-/.test(s.id)), ...stories, ...said.filter((x) => lines.includes(x.turns[0].say))];
  d.generated = { by: 'gen_stories.mjs', seed: SEED, max: MAX, pairs: allPairs, covered };
  fs.writeFileSync(file, JSON.stringify(d, null, 1) + '\n');
  console.log(`-> stories.json: ${d.stories.length} stories, ${d.stories.reduce((a, s) => a + s.turns.length, 0)} turns`);
}
