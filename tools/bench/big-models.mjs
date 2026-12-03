#!/usr/bin/env node
// The public big-model benchmark (#35): generated models, every stage measured on its own, one table and one JSON file.
//
//   node tools/bench/big-models.mjs                       the default set, 3 runs each (the best run of each number)
//   node tools/bench/big-models.mjs --models house,nested-1m --runs 1
//   node tools/bench/big-models.mjs --no-browser          engine, bridge and transfer stages only
//   node tools/bench/big-models.mjs --json bench.json     where the JSON goes (default: bench-big-models.json)
//   node tools/bench/big-models.mjs --list
//
// Needs a release build of the engine:   cargo build --release -p sketchcraft-core --example big_models --bin sketchcraft
// and, for the browser stage, `npm ci` in app/ and Playwright (see tools/demos/lib.mjs).
// Uses its own bridge and dev page on spare ports (BENCH_BRIDGE_PORT 5185, BENCH_PAGE_PORT 8092), never 5174/5175.
// What each number means: docs/dev/big-models-benchmark.md. The models are made from code (core/src/bigfix.rs), the
// same for the same --seed, and are written under a scratch folder that is removed at the end.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i < 0 ? dflt : (args[i + 1] ?? dflt);
};
const has = (name) => args.includes(name);
const ALL = ['nested-small', 'house', 'flat-150k', 'nested-1m', 'nested-2m', 'nested-8m', 'flat-500k'];
if (has('--list')) {
  console.log(ALL.join('\n'));
  process.exit(0);
}
const MODELS = opt('--models', 'house,flat-150k,nested-1m,nested-2m,nested-8m').split(',');
const RUNS = Number(opt('--runs', 3));
const SEED = Number(opt('--seed', 1));
const JSON_OUT = opt('--json', 'bench-big-models.json');
const BROWSER = !has('--no-browser');
const RSS_CAP_MB = Number(opt('--rss-mb', process.env.BENCH_RSS_MB ?? 5000));
const BRIDGE_PORT = Number(process.env.BENCH_BRIDGE_PORT ?? 5185);
const PAGE_PORT = Number(process.env.BENCH_PAGE_PORT ?? 8092);
if ([5174, 5175].includes(BRIDGE_PORT) || [5174, 5175].includes(PAGE_PORT)) throw new Error('5174 and 5175 are the live app; pick other ports');
const targetDir = process.env.CARGO_TARGET_DIR ?? path.join(ROOT, 'target');
const exe = process.platform === 'win32' ? '.exe' : '';
const EXAMPLE = process.env.BENCH_EXAMPLE ?? path.join(targetDir, 'release/examples/big_models' + exe);
const BIN = process.env.SKETCHCRAFT_BIN ?? path.join(targetDir, 'release/sketchcraft' + exe);
for (const f of [EXAMPLE, ...(BROWSER ? [BIN] : [])]) {
  if (!fs.existsSync(f)) {
    console.error(`missing ${f}\nbuild it:  cargo build --release -p sketchcraft-core --example big_models --bin sketchcraft`);
    process.exit(2);
  }
}
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-bench-'));
const kids = [];
const cleanup = () => {
  for (const k of kids) {
    try {
      process.kill(k.pid, 'SIGTERM');
    } catch {}
  }
  fs.rmSync(scratch, { recursive: true, force: true });
};
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const best = (xs) => xs.filter((x) => typeof x === 'number').sort((a, b) => a - b)[0] ?? null;

// ---- memory: the processes a child started, summed (and a cap, since a big model can ask for gigabytes)
const tree = (root) => {
  try {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const mine = new Set([root]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const [pid, ppid] of rows) if (mine.has(ppid) && !mine.has(pid)) (mine.add(pid), (grew = true));
    }
    return rows.filter(([pid]) => mine.has(pid)).reduce((a, [, , r]) => a + r, 0) / 1024;
  } catch {
    return 0;
  }
};

/** Run the engine example on one model: its stage timings (JSON line) and its peak memory (from /usr/bin/time). */
async function engineStage(name, extra = []) {
  const timeFlag = process.platform === 'darwin' ? '-l' : '-v';
  const haveTime = process.platform !== 'win32' && fs.existsSync('/usr/bin/time');
  const cmd = haveTime ? ['/usr/bin/time', [timeFlag, EXAMPLE, name, '--seed', String(SEED), '--dir', scratch, ...extra]] : [EXAMPLE, [name, '--seed', String(SEED), '--dir', scratch, ...extra]];
  const k = spawn(cmd[0], cmd[1], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  k.stdout.on('data', (d) => (out += d));
  k.stderr.on('data', (d) => (err += d));
  let capped = false;
  const dog = setInterval(() => {
    if (tree(k.pid) > RSS_CAP_MB) {
      capped = true;
      for (const sig of ['SIGKILL']) try { process.kill(k.pid, sig); } catch {}
      // the example itself is a child of /usr/bin/time
      try { execFileSync('pkill', ['-KILL', '-P', String(k.pid)]); } catch {}
    }
  }, 300);
  const code = await new Promise((r) => k.on('exit', (c) => r(c)));
  clearInterval(dog);
  if (capped) return { model: name, error: `stopped: over ${RSS_CAP_MB} MB of memory (see --rss-mb)` };
  const line = out.split('\n').find((l) => l.startsWith('{'));
  if (!line) return { model: name, error: `no result (exit ${code}): ${(err || out).slice(0, 300)}` };
  const r = JSON.parse(line);
  const fp = /(\d+)\s+peak memory footprint/.exec(err);
  const rss = /(\d+)\s+maximum resident set size/.exec(err);
  const kb = /Maximum resident set size \(kbytes\):\s*(\d+)/.exec(err);
  r.peak_mb = fp ? Math.round(+fp[1] / 1048576) : rss ? Math.round(+rss[1] / 1048576) : kb ? Math.round(+kb[1] / 1024) : null;
  return r;
}

// ---- the bridge and the browser: what a person's browser tab (or the app's window) goes through
const token = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
const env = { ...process.env, HOME: path.join(scratch, 'home'), XDG_CACHE_HOME: path.join(scratch, 'cache'), SKETCHCRAFT_REAL_HOME: process.env.SKETCHCRAFT_REAL_HOME ?? os.homedir(), SKETCHCRAFT_DOC: path.join(scratch, 'live.sketchcraft'), SKETCHCRAFT_DEV_PORT: String(PAGE_PORT), VITE_BRIDGE_PORT: String(BRIDGE_PORT), SKETCHCRAFT_BRIDGE_TOKEN: token };
const BR = `http://127.0.0.1:${BRIDGE_PORT}`;
const PG = `http://127.0.0.1:${PAGE_PORT}/`;
const HDR = { 'X-Sketchcraft-Token': token, 'Content-Type': 'application/json' };
const up = async (url) => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(800), headers: HDR });
    return true;
  } catch {
    return false;
  }
};
async function startServers() {
  for (const d of ['home', 'cache']) fs.mkdirSync(path.join(scratch, d), { recursive: true });
  kids.push(spawn(BIN, ['bridge', '--port', String(BRIDGE_PORT), '--origin', `http://127.0.0.1:${PAGE_PORT}`], { env, stdio: 'ignore' }));
  if (BROWSER) kids.push(spawn(path.join(ROOT, 'app/node_modules/.bin/vite'), ['--host', '127.0.0.1', '--port', String(PAGE_PORT), '--strictPort'], { cwd: path.join(ROOT, 'app'), env, stdio: 'ignore' }));
  for (let i = 0; i < 120 && !((await up(BR + '/scene')) && (!BROWSER || (await up(PG)))); i++) await wait(500);
  if (!(await up(BR + '/scene'))) throw new Error('the bridge did not start');
}
const post = (cmd) => fetch(BR + '/exec', { method: 'POST', headers: HDR, body: JSON.stringify(cmd) }).then((r) => r.json());

/** Open the model in the bridge, then fetch its scene the way the page does: time to the first byte (the engine builds and writes the whole JSON first), to the last, and to parse. */
async function bridgeStage(name, file) {
  const r = {};
  await post({ cmd: 'new' });
  let t = performance.now();
  const opened = await post({ cmd: 'open', path: file });
  r.bridge_open_ms = Math.round(performance.now() - t);
  if (!opened.ok) {
    r.refused = String(opened.error).slice(0, 160);
    return r;
  }
  t = performance.now();
  const res = await fetch(BR + '/scene', { headers: HDR });
  r.bridge_scene_first_byte_ms = Math.round(performance.now() - t);
  const buf = await res.arrayBuffer();
  r.bridge_scene_download_ms = Math.round(performance.now() - t) - r.bridge_scene_first_byte_ms;
  r.bridge_scene_bytes = buf.byteLength;
  t = performance.now();
  const scene = JSON.parse(Buffer.from(buf).toString('utf8'));
  r.node_parse_ms = Math.round(performance.now() - t);
  r.too_heavy = scene.tooHeavy ?? null;
  r.scene_triangles = (scene.positions?.length ?? 0) / 9;
  // the same scene the way the page asks for it now (#332): /scene.bin, the big arrays as binary numbers
  t = performance.now();
  const bres = await fetch(BR + '/scene.bin', { headers: HDR });
  r.bridge_bin_first_byte_ms = Math.round(performance.now() - t);
  const bbuf = await bres.arrayBuffer();
  r.bridge_bin_download_ms = Math.round(performance.now() - t) - r.bridge_bin_first_byte_ms;
  r.bridge_bin_bytes = bbuf.byteLength;
  return r;
}

/** The page: load it on the model, and time the first frame that draws all of it, the longest stall of the page's thread, and a menu click after. */
async function browserStage(expectTris) {
  const { launch } = await import(path.join(ROOT, 'tools/demos/lib.mjs'));
  const b = await launch();
  try {
    const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1500, height: 950 } });
    await ctx.addInitScript((want) => {
      localStorage.setItem('sketchcraft.help', 'off');
      localStorage.setItem('sketchcraft.lessonsDone', '[]');
      const w = window;
      w.__bench = { longest: 0, sum: 0, sceneAt: null, frameAt: null, want };
      try {
        new PerformanceObserver((l) => l.getEntries().forEach((e) => ((w.__bench.longest = Math.max(w.__bench.longest, e.duration)), (w.__bench.sum += e.duration)))).observe({ entryTypes: ['longtask'] });
      } catch {}
      let drawn0 = null;
      const tick = () => {
        const L = w.__sketchcraftRender?.current;
        const F = w.__sketchcraftFrames;
        if (L && F && L.tris === w.__bench.want && L.tris > 0) {
          if (w.__bench.sceneAt == null) ((w.__bench.sceneAt = performance.now()), (drawn0 = F.drawn));
          else if (F.drawn > drawn0 && w.__bench.frameAt == null) w.__bench.frameAt = performance.now();
        }
        if (w.__bench.frameAt == null) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, expectTris);
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text().split('\n')[0]));
    // how many times the page asks for the scene, and how many commands it sends (a busy bridge answers one thing at a time)
    const asked = { scene: 0, exec: 0, log: [] };
    p.on('request', (rq) => {
      const u = rq.url();
      if (/\/scene(\.bin)?$/.test(u)) (asked.scene++, asked.log.push(['scene', Math.round(performance.now() - t0)]));
      else if (/\/exec/.test(u)) (asked.exec++, asked.log.push(['exec', Math.round(performance.now() - t0), rq.postData()?.slice(0, 40)]));
    });
    const t0 = performance.now();
    await p.goto(PG, { waitUntil: 'commit' });
    try {
      await p.waitForFunction(() => window.__bench?.frameAt != null, null, { timeout: Number(process.env.BENCH_PAGE_TIMEOUT_MS ?? 240_000), polling: 250 });
    } catch (e) {
      // say what the page saw, not only that it timed out
      const seen = await p.evaluate(() => ({ want: window.__bench?.want, tris: window.__sketchcraftRender?.current?.tris ?? null, drawn: window.__sketchcraftFrames?.drawn ?? null, sceneAt: window.__bench?.sceneAt })).catch(() => ({}));
      throw new Error(`the page never drew the model: ${JSON.stringify(seen)}${errors.length ? `; page errors: ${errors.slice(0, 3).join(' | ')}` : ''}`);
    }
    const wall = Math.round(performance.now() - t0);
    const m = await p.evaluate(() => ({ ...window.__bench, tris: window.__sketchcraftRender.current.tris }));
    // a click on a menu after the model is up: how long until it opens
    const t1 = performance.now();
    await p.locator('[role=menubar] > .menubar-item > button[data-menu="file"]').click();
    await p.getByRole('menu', { name: 'File', exact: true }).waitFor({ timeout: 60_000 });
    const menu = Math.round(performance.now() - t1);
    if (process.env.BENCH_DEBUG) console.log(JSON.stringify(asked));
    return { browser_scene_requests: asked.scene, browser_exec_requests: asked.exec, browser_scene_ready_ms: Math.round(m.sceneAt), browser_first_frame_ms: Math.round(m.frameAt), browser_wall_ms: wall, browser_longest_stall_ms: Math.round(m.longest), browser_stall_total_ms: Math.round(m.sum), browser_menu_ms: menu };
  } finally {
    await b.close();
  }
}

// ---- run
const results = [];
const machine = { cpu: os.cpus()[0]?.model, cores: os.cpus().length, memory_gb: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, load_at_start: os.loadavg()[0].toFixed(2) };
console.log(`machine: ${machine.cpu}, ${machine.cores} cores, ${machine.memory_gb} GB, load ${machine.load_at_start}\n`);
if (BROWSER || true) await startServers();
for (const name of MODELS) {
  if (!ALL.includes(name)) {
    console.error(`no model called ${name}; try --list`);
    process.exit(2);
  }
  process.stdout.write(`${name}: `);
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    runs.push(await engineStage(name, i === 0 ? ['--keep'] : []));
    process.stdout.write('.');
    if (runs[0].error) break;
  }
  if (runs[0].error) {
    console.log(' ' + runs[0].error);
    results.push({ model: name, error: runs[0].error });
    continue;
  }
  // the best of the runs for each timing; sizes and counts are the same every run
  const r = { ...runs[0] };
  for (const k of Object.keys(r)) if (k.endsWith('_ms')) r[k] = best(runs.map((x) => x[k]));
  r.peak_mb = Math.max(...runs.map((x) => x.peak_mb ?? 0)) || null;
  const file = path.join(scratch, `${name}-${SEED}.sketchcraft`);
  Object.assign(r, await bridgeStage(name, file).catch((e) => ({ bridge_error: String(e) })));
  if (BROWSER && r.viewport_triangles > 0 && !r.refused && !r.too_heavy) Object.assign(r, await browserStage(r.viewport_triangles).catch((e) => ({ browser_error: String(e.message ?? e).split('\n')[0] })));
  fs.rmSync(file, { force: true });
  results.push(r);
  console.log(' done');
}

// ---- the table
const cols = [
  ['model', 'model', (v) => v],
  ['expanded', 'expanded', (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v)],
  ['file KB', 'file_bytes', (v) => Math.round(v / 1024)],
  ['open ms', 'open_ms', (v) => v],
  ['peak MB', 'peak_mb', (v) => v],
  ['scene build ms', 'scene_build_ms', (v) => v],
  ['json ms', 'scene_json_ms', (v) => v],
  ['tris', 'viewport_triangles', (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v)],
  ['verts', 'viewport_vertices', (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v)],
  ['scene MB', 'scene_json_bytes', (v) => (v / 1048576).toFixed(1)],
  ['bridge 1st byte ms', 'bridge_scene_first_byte_ms', (v) => v],
  ['bridge download ms', 'bridge_scene_download_ms', (v) => v],
  ['page parse ms', 'node_parse_ms', (v) => v],
  ['bin build ms', 'scene_bin_ms', (v) => v],
  ['bin MB', 'scene_bin_bytes', (v) => (v / 1048576).toFixed(1)],
  ['bridge bin 1st byte ms', 'bridge_bin_first_byte_ms', (v) => v],
  ['bridge bin download ms', 'bridge_bin_download_ms', (v) => v],
  ['scene ready ms', 'browser_scene_ready_ms', (v) => v],
  ['1st frame ms', 'browser_first_frame_ms', (v) => v],
  ['longest stall ms', 'browser_longest_stall_ms', (v) => v],
  ['menu ms', 'browser_menu_ms', (v) => v],
];
const rows = results.map((r) => cols.map(([, k, f]) => (r[k] == null ? (k === 'model' ? r.model : '-') : String(f(r[k])))));
const widths = cols.map(([h], i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
const line = (cells) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
console.log('\n' + line(cols.map(([h]) => h)));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
for (const r of rows) console.log(line(r));
for (const r of results) {
  if (r.open_ok === false) console.log(`\n${r.model}: refused at open in ${r.open_ms} ms: ${String(r.open_error).slice(0, 200)}...`);
  if (r.too_heavy) console.log(`${r.model}: scene left empty (too heavy to draw: ${r.too_heavy.triangles} triangles, limit ${r.too_heavy.limit})`);
  if (r.error || r.browser_error || r.bridge_error) console.log(`${r.model}: ${r.error ?? ''} ${r.browser_error ?? ''} ${r.bridge_error ?? ''}`);
}
const out = { when: new Date().toISOString(), seed: SEED, runs: RUNS, machine, build: 'release', results };
fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`\nwrote ${JSON_OUT}`);
process.exit(0);
