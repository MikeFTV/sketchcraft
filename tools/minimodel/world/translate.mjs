#!/usr/bin/env node
// The app's languages for the AI: a share of the world's verified examples with the request said in another language.
// Only the person's words change; the checks and the teacher's answer are the same, so a translated example is as
// verified as the English one. Translation by headless Claude Code (Haiku), in batches; numbers and units kept.
//   node world/translate.mjs IN.train.chat.jsonl OUT.jsonl --share 0.25 [--langs de,es,fr,it,ja,pt,zh] [--batch 60]
//   node world/translate.mjs --stories IN.eval_stories.json OUT.json --per 6   (eval: a few stories in each language)
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : (args[i + 1] ?? d);
};
const LANGS = flag('langs', 'de,es,fr,it,ja,pt,zh').split(',');
const NAMES = { de: 'German', es: 'Spanish', fr: 'French', it: 'Italian', ja: 'Japanese', pt: 'Portuguese (Brazil)', zh: 'Simplified Chinese' };
const BATCH = Number(flag('batch', 60));
let spent = 0;

/** sentences -> the same sentences in `lang`, as a person would type them (not stiff), numbers and units unchanged */
function translate(lang, sentences) {
  const prompt = `Translate each request below into ${NAMES[lang]}, the way a person would type it into a 3D modelling app's assistant (natural, casual is fine). Keep every number and unit exactly as written (sq ft, m², cm, ", ft, in stay as they are), keep names in quotes unchanged, keep one line per request. Reply with ONLY a JSON array of ${sentences.length} strings, in order.\n\n${JSON.stringify(sentences)}`;
  const r = spawnSync('claude', ['-p', prompt, '--model', 'haiku', '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--max-turns', '1'], { encoding: 'utf8', maxBuffer: 32 << 20, timeout: 300_000, cwd: fs.mkdtempSync('/tmp/tr-') });
  const j = JSON.parse(r.stdout || '{}');
  spent += j.total_cost_usd ?? 0;
  const text = String(j.result ?? '');
  const a = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  if (!Array.isArray(a) || a.length !== sentences.length) throw new Error(`${lang}: got ${a?.length} of ${sentences.length}`);
  return a.map(String);
}

const REQ = /\nRequest: ([\s\S]*)$/;
if (args[0] === '--stories') {
  const [, inp, out] = args;
  const per = Number(flag('per', 6));
  const d = JSON.parse(fs.readFileSync(inp, 'utf8'));
  const base = d.stories.filter((s) => s.turns.length === 1);
  const add = [];
  for (const [li, lang] of LANGS.entries()) {
    const pick = base.filter((_, i) => i % LANGS.length === li).slice(0, per);
    const tr = translate(lang, pick.map((s) => s.turns[0].say));
    pick.forEach((s, i) => add.push({ ...s, id: `${s.id}-${lang}`, split: `lang-${lang}`, persona: `${lang}: ${s.persona}`, turns: [{ ...s.turns[0], say: tr[i] }] }));
  }
  d.stories.push(...add);
  fs.writeFileSync(out, JSON.stringify(d, null, 1));
  console.log(`${add.length} translated stories added -> ${out} ($${spent.toFixed(3)})`);
} else {
  const [inp, out] = args;
  const share = Number(flag('share', 0.25));
  const rows = fs.readFileSync(inp, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  // first turns on an empty model only: their request is the whole sentence
  const cand = rows.filter((r) => /^Model state: empty model/.test(r.messages[1].content));
  const n = Math.round(rows.length * share);
  const pick = cand.filter((_, i) => i % Math.max(1, Math.floor(cand.length / n)) === 0).slice(0, n);
  const outRows = [];
  for (let i = 0; i < pick.length; i += BATCH) {
    const chunk = pick.slice(i, i + BATCH);
    const lang = LANGS[(i / BATCH) % LANGS.length];
    try {
      const tr = translate(lang, chunk.map((r) => r.messages[1].content.match(REQ)[1]));
      chunk.forEach((r, k) => outRows.push({ ...r, id: `${r.id}-${lang}`, lang, messages: [r.messages[0], { ...r.messages[1], content: r.messages[1].content.replace(REQ, () => `\nRequest: ${tr[k]}`) }, r.messages[2]] }));
      console.log(`  ${lang}: ${outRows.length}/${pick.length} ($${spent.toFixed(3)})`);
    } catch (e) {
      console.log(`  ${lang}: batch skipped (${String(e.message).slice(0, 100)})`);
    }
  }
  fs.writeFileSync(out, outRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`${outRows.length} translated examples -> ${out} ($${spent.toFixed(3)})`);
}
