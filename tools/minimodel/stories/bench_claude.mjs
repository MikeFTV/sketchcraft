#!/usr/bin/env node
// The same user stories, built by Claude through SketchCraft's MCP server instead of SketchCraft AI: what it costs (tokens,
// dollars, seconds, tool calls) and how well it builds, scored by the same read-only `check` (lib/project_score.mjs).
//
//   node tools/minimodel/stories/bench_claude.mjs --model sonnet --only said-001,gen-001 --out claude-bench.json
//   options: --budget 5 (dollars for the whole run: stops before going over)  --turn-budget 1.5 (dollars a turn)
//            --max-turns 60 (agent steps a turn)  --hint (tell Claude the plan should be made of SketchCraft rooms)  --bin path/to/sketchcraft (else SKETCHCRAFT_BIN or the usual places)
//
// Each story gets its own document in a scratch folder: never the live one. Claude runs headless (`claude -p`) with no
// built-in tools, no settings, skills or other MCP servers: only `sketchcraft mcp --doc <that file>`. A story's later turns
// resume the same Claude session, as a person would carry on. Between turns the document is closed and scored with a
// separate engine on the same file. Every turn's usage comes from Claude Code's own JSON result.
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreProject } from '../lib/project_score.mjs';
import { findBinary } from '../lib/engine.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : (args[i + 1] ?? d);
};
const MODEL = flag('model', 'sonnet');
const OUT = flag('out', `claude-bench-${MODEL}.json`);
const BUDGET = Number(flag('budget', 5));
const TURN_BUDGET = Number(flag('turn-budget', 1.5));
const MAX_TURNS = Number(flag('max-turns', 60));
const BIN = path.resolve(flag('bin', '') || process.env.SKETCHCRAFT_BIN || findBinary());
const only = flag('only', '') ? new Set(flag('only').split(',')) : null;
const stories = JSON.parse(fs.readFileSync(flag('stories', path.join(here, 'stories.json')), 'utf8')).stories.filter((s) => !only || only.has(s.id));
// said in the system prompt, as the AI box's own prompt says it: build it, don't ask (there is no one to answer)
// --hint: also say what the checker reads, so the plan is made of SketchCraft's rooms (floorplan_build / room commands) and
// not only of boxes shaped like walls: the AI box's model is taught that; without the hint Claude is on its own
const HINT = args.includes('--hint') ? ' Lay out buildings with SketchCraft\'s floor plan and room commands (look for floorplan_build, room and wall commands in its command list) so each room, level, door and stair is a real room the app knows, not only shaped geometry.' : '';
const SYSTEM0 = 'You are working in SketchCraft, a 3D modelling app, through its MCP tools. The person is not watching the chat: build what they ask in the open model, then say in one or two sentences what you built. Do not ask questions; where something is not said, choose sensibly.';
const SYSTEM = SYSTEM0 + HINT;

const built = (C) => ({ area_m2: C.rooms?.total_area_m2 ?? 0, levels: C.rooms?.levels ?? 0, rooms: C.rooms?.count ?? 0, floor_m: C.rooms?.list?.length ? +Math.min(...C.rooms.list.map((r) => r.z)).toFixed(2) : null });

/** `check` on the saved document, with an engine of our own (Claude's has exited by now) */
async function measure(doc, home) {
  const p = spawn(BIN, ['mcp', '--doc', doc], { env: { ...process.env, HOME: home }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const waiting = new Map();
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const m = JSON.parse(line);
        waiting.get(m.id)?.(m);
      } catch {}
    }
  });
  let n = 1;
  const rpc = (method, params) => new Promise((res) => {
    const id = n++;
    waiting.set(id, res);
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18' });
    const r = await rpc('tools/call', { name: 'sketchcraft_run', arguments: { commands: [{ cmd: 'check' }] } });
    const line = (r.result?.content?.[0]?.text ?? '').split('\n').find((l) => l.startsWith('{'));
    const { ok, rev, ...c } = JSON.parse(line ?? '{}');
    if (ok !== true) throw new Error(`check failed: ${String(line).slice(0, 200)}`);
    return c;
  } finally {
    p.stdin.end();
    p.kill();
  }
}

/** one turn: `claude -p`, its JSON result */
function claude(say, { cfg, cwd, home, session }) {
  const a = ['-p', say, '--output-format', 'json', '--model', MODEL, '--mcp-config', cfg, '--strict-mcp-config', '--tools', '', '--allowedTools', 'mcp__sketchcraft',
    '--setting-sources', 'project', '--disable-slash-commands', '--append-system-prompt', SYSTEM, '--max-turns', String(MAX_TURNS), '--max-budget-usd', String(TURN_BUDGET)];
  if (session) a.push('--resume', session);
  const t0 = Date.now();
  const r = spawnSync('claude', a, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 20 * 60_000, env: { ...process.env, SKETCHCRAFT_BENCH_HOME: home } });
  const ms = Date.now() - t0;
  let j = null;
  try {
    j = JSON.parse(r.stdout);
  } catch {}
  if (!j) return { ms, error: `no result (exit ${r.status}): ${(r.stderr || r.stdout || '').slice(0, 300)}` };
  const u = j.usage ?? {};
  return {
    ms,
    session: j.session_id,
    cost_usd: j.total_cost_usd ?? 0,
    steps: j.num_turns ?? null,
    tokens: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cache_write: u.cache_creation_input_tokens ?? 0, cache_read: u.cache_read_input_tokens ?? 0 },
    stop: j.subtype,
    reply: String(j.result ?? '').slice(0, 600),
    ...(j.is_error ? { error: String(j.result ?? j.subtype).slice(0, 300) } : {}),
  };
}

const scratch = fs.mkdtempSync(path.join(process.env.MINIMODEL_SCRATCH || os.tmpdir(), 'claude-bench-'));
const results = [];
let spent = 0;
for (const st of stories) {
  if (spent >= BUDGET) {
    console.log(`\nbudget reached ($${spent.toFixed(2)} of $${BUDGET}): stopping before ${st.id}`);
    break;
  }
  const dir = path.join(scratch, st.id);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  // the document in a folder of its own: the server won't hand an agent a folder that holds HOME
  fs.mkdirSync(path.join(dir, 'work'), { recursive: true });
  const doc = path.join(dir, 'work', 'model.sketchcraft');
  const cfg = path.join(dir, 'mcp.json');
  fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { sketchcraft: { command: BIN, args: ['mcp', '--doc', doc], env: { HOME: home } } } }));
  console.log(`\n== ${st.id}: ${st.persona}`);
  // an empty document to start from (setup steps, if a story has them, go through the same engine)
  if (st.setup?.length) throw new Error(`${st.id}: stories with setup steps aren't supported here yet`);
  const turns = [];
  let session = null;
  for (const [i, turn] of st.turns.entries()) {
    const B = fs.existsSync(doc) ? await measure(doc, home) : { empty: true };
    const r = claude(turn.say, { cfg, cwd: dir, home, session });
    session = r.session ?? session;
    spent += r.cost_usd ?? 0;
    const C = fs.existsSync(doc) ? await measure(doc, home) : null;
    const g = C ? scoreProject({ score: turn.score }, C, B.empty ? C : B, { sigBefore: JSON.stringify(B), sigAfter: JSON.stringify(C), replies: [], reply: null }) : { pass: false, score: 0, errs: ['no document: nothing was built'] };
    turns.push({ say: turn.say, ...r, built: C ? built(C) : null, pass: g.pass, score: g.score, errs: g.errs });
    const t = r.tokens ?? {};
    console.log(`  ${g.pass ? 'ok  ' : 'FAIL'} ${i + 1}. "${turn.say}"\n       ${(r.ms / 1000).toFixed(0)} s, ${r.steps ?? '?'} steps, $${(r.cost_usd ?? 0).toFixed(3)}, in ${t.input ?? 0} + cache ${t.cache_read ?? 0}/${t.cache_write ?? 0}, out ${t.output ?? 0}${r.error ? `\n       error: ${r.error}` : ''}${g.errs.map((x) => `\n       ${x}`).join('')}`);
  }
  results.push({ id: st.id, persona: st.persona, family: st.family, ask_m2: st.ask_m2, pass: turns.every((t) => t.pass), turns });
}

const T = results.flatMap((s) => s.turns);
const sum = (f) => T.reduce((a, t) => a + (f(t) ?? 0), 0);
const summary = {
  model: MODEL,
  hint: !!HINT,
  stories: `${results.filter((s) => s.pass).length}/${results.length}`,
  turns: `${T.filter((t) => t.pass).length}/${T.length}`,
  mean_score: +(T.reduce((a, t) => a + t.score, 0) / Math.max(1, T.length)).toFixed(3),
  cost_usd: +spent.toFixed(4),
  cost_per_turn_usd: +(spent / Math.max(1, T.length)).toFixed(4),
  seconds_per_turn: +(sum((t) => t.ms) / 1000 / Math.max(1, T.length)).toFixed(1),
  steps_per_turn: +(sum((t) => t.steps) / Math.max(1, T.length)).toFixed(1),
  tokens: { input: sum((t) => t.tokens?.input), output: sum((t) => t.tokens?.output), cache_read: sum((t) => t.tokens?.cache_read), cache_write: sum((t) => t.tokens?.cache_write) },
};
fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), summary, stories: results }, null, 1));
console.log(`\n${summary.stories} stories, ${summary.turns} turns, mean score ${(summary.mean_score * 100).toFixed(1)}%; $${summary.cost_usd} ($${summary.cost_per_turn_usd} a turn), ${summary.seconds_per_turn} s and ${summary.steps_per_turn} steps a turn -> ${OUT}`);
console.log(`kept: ${scratch} (each story's document)`);
