#!/usr/bin/env node
// The public big-model benchmark (#35): generated models, every stage measured on its own, one table and one JSON file.
//
//   node tools/bench/big-models.mjs                       the default set, 3 runs each (the best run of each number)
//   node tools/bench/big-models.mjs --models house,nested-1m --runs 1
//   node tools/bench/big-models.mjs --no-browser          engine, bridge and transfer stages only
//   node tools/bench/big-models.mjs --json bench.json     where the JSON goes (default: bench-big-models.json)
//   node tools/bench/big-models.mjs --models site-10k --no-instancing   the "before" of #33: the engine sends every copy as triangles
//   node tools/bench/big-models.mjs --models site-10k --no-lod          instanced, but every copy in view draws in full
//   node tools/bench/big-models.mjs --models scan-2m,sharp-2m --decimate 0.05   the Simplify of #32: 2 M triangles cut to 5%, time, error and scene size before and after (engine only)
//                                                  add --no-scene for the memory of the cut alone (no scene or file measured)
//   node tools/bench/big-models.mjs --scaling --models flat-150k,boolean --threads 1,2,4,8   the thread scaling of #31 (see below, and docs/dev/big-models-benchmark.md)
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
const ALL = ['nested-small', 'house', 'flat-150k', 'nested-1m', 'nested-2m', 'nested-8m', 'flat-500k', 'site-1k', 'site-10k', 'scan-20k', 'scan-2m', 'sharp-20k', 'sharp-2m'];
if (has('--list')) {
  console.log(ALL.join('\n'));
  process.exit(0);
}
// #31: --scaling times each heavy operation at 1, 2, 4 ... threads (the engine alone, core/examples/par_bench.rs), the median of
// --runs runs, and checks the result is the same at every thread count
//   node tools/bench/big-models.mjs --scaling --models flat-150k,nested-1m,site-10k,scan-2m,sharp-2m,boolean --threads 1,2,4,8 --runs 3
//   (build first:  cargo build --release -p sketchcraft-core --example par_bench)
if (has('--scaling')) {
  const dir = process.env.CARGO_TARGET_DIR ?? path.join(ROOT, 'target');
  const exe = process.env.BENCH_PAR_EXAMPLE ?? path.join(dir, 'release/examples/par_bench' + (process.platform === 'win32' ? '.exe' : ''));
  if (!fs.existsSync(exe)) {
    console.error(`missing ${exe}\nbuild it:  cargo build --release -p sketchcraft-core --example par_bench`);
    process.exit(2);
  }
  const models = opt('--models', 'flat-150k,nested-1m,nested-2m,site-10k,scan-2m,sharp-2m,boolean').split(',');
  const threads = opt('--threads', '1,2,4,8');
  const runs = opt('--runs', '3');
  const ops = has('--ops') ? ['--ops', opt('--ops', '')] : [];
  const out = [];
  for (const m of models) {
    process.stdout.write(`${m} ... `);
    const r = JSON.parse(execFileSync(exe, [m, '--threads', threads, '--runs', runs, '--seed', String(opt('--seed', 1)), ...ops], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }).trim().split('\n').pop());
    out.push(r);
    console.log('done');
  }
  const ts = threads.split(',');
  const pad = (x, n) => String(x).padStart(n);
  console.log(`\n${os.cpus()[0]?.model}, ${os.cpus().length} cores; median of ${runs} runs, ms (speed-up over 1 thread)\n`);
  console.log(`${'model'.padEnd(12)}${'operation'.padEnd(12)}${ts.map((t) => pad(t + ' thr', 16)).join('')}  same`);
  for (const r of out) {
    for (const [op, row] of Object.entries(r.ops)) {
      const base = row[ts[0]];
      console.log(`${r.model.padEnd(12)}${op.padEnd(12)}${ts.map((t) => pad(`${row[t]} (${(base / row[t]).toFixed(2)}x)`, 16)).join('')}  ${row.same ? 'yes' : 'NO'}`);
    }
  }
  const file = opt('--json', 'bench-scaling.json');
  fs.writeFileSync(file, JSON.stringify({ when: new Date().toISOString(), machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, os: `${os.type()} ${os.release()} ${os.arch()}` }, threads: ts.map(Number), runs: Number(runs), results: out }, null, 2) + '\n');
  console.log(`\n${file} written`);
  process.exit(out.every((r) => Object.values(r.ops).every((o) => o.same)) ? 0 : 1);
}
const MODELS = opt('--models', 'house,flat-150k,nested-1m,nested-2m,nested-8m').split(',');
const RUNS = Number(opt('--runs', 3));
const SEED = Number(opt('--seed', 1));
const JSON_OUT = opt('--json', 'bench-big-models.json');
const BROWSER = !has('--no-browser') && !has('--decimate');
// #32: --decimate 0.05 cuts each model's triangles to that share (the engine alone: no bridge, no page)
const DECIMATE = has('--decimate') ? Number(opt('--decimate', 0.05)) : null;
// #33: --no-instancing is the engine's own switch (children inherit it: the example, the bridge); --no-lod is the page's
if (has('--no-instancing')) process.env.SKETCHCRAFT_NO_INSTANCING = '1';
const ORBIT_STEPS = Number(opt('--orbit-steps', 24));
// --no-delta: the page asks for the whole scene after every edit (what it did before #34)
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
  // a small edit, and the scene after it as a delta (#34): the engine's own time for the command, then for the delta's
  // first byte and download (no page, so no software GL or React in these)
  const head = (b) => JSON.parse(Buffer.from(b, 8, new DataView(b).getUint32(4, true)).toString('utf8')).scene;
  let seq = head(bbuf).srev;
  const list = JSON.parse(Buffer.from(await (await fetch(BR + '/scene', { headers: HDR })).arrayBuffer()).toString('utf8'));
  for (const [name, cmd] of [
    ['move', list.instances.length ? { cmd: 'move', ids: [list.instances[0].id], by: [0.05, 0, 0] } : { cmd: 'move', ids: [list.faces[0].id], by: [0, 0, 0.05] }],
    ['rect', { cmd: 'rect', from: [5000, 5000, 0], to: [5001, 5001, 0] }],
  ]) {
    const exec = [];
    const first = [];
    const down = [];
    let bytes = 0;
    let isDelta = true;
    for (let i = 0; i < 3; i++) {
      t = performance.now();
      await post(i === 0 ? cmd : { ...cmd, ...(cmd.cmd === 'rect' ? { from: [5000 + i * 3, 5000, 0], to: [5001 + i * 3, 5001, 0] } : {}) });
      exec.push(performance.now() - t);
      t = performance.now();
      const res = await fetch(BR + `/scene.bin?since=${seq}`, { headers: HDR });
      first.push(performance.now() - t);
      const buf = await res.arrayBuffer();
      down.push(performance.now() - t - first.at(-1));
      bytes = buf.byteLength;
      const sc = head(buf);
      isDelta &&= !!sc.delta;
      seq = sc.srev;
    }
    r[`bridge_edit_${name}_exec_ms`] = Math.round(best(exec));
    r[`bridge_edit_${name}_delta_first_byte_ms`] = Math.round(best(first));
    r[`bridge_edit_${name}_delta_download_ms`] = Math.round(best(down));
    r[`bridge_edit_${name}_delta_bytes`] = bytes;
    r[`bridge_edit_${name}_is_delta`] = isDelta;
  }
  // the page then starts from the model as it was
  await post({ cmd: 'open', path: file });
  return r;
}

/** a click on the File menu after the edits: does the app still answer (#457) */
async function menuAfter(p) {
  await p.keyboard.press('Escape').catch(() => {});
  const t = performance.now();
  await p.locator('[role=menubar] > .menubar-item > button[data-menu="file"]').click();
  await p.getByRole('menu', { name: 'File', exact: true }).waitFor({ timeout: 60_000 }).catch(() => {});
  return { browser_menu_after_edit_ms: Math.round(performance.now() - t) };
}

/**
 * Orbit the camera around the model, a step at a time through the page's own frame loop (#33): the time from moving the
 * camera to the next frame drawn and finished, over a turn. Twice: from where the model was fitted (all of it in view)
 * and from close in (a tenth of that distance, so most of a big site is out of view or far). Software GL here, so this is
 * the CPU's rasteriser's time per frame, not a GPU's.
 */
async function orbitStage(p) {
  return p.evaluate(async (steps) => {
    const T = window.__sketchcraftView.current;
    const F = window.__sketchcraftFrames;
    const gl = T.renderer.getContext();
    const raf = () => new Promise((res) => requestAnimationFrame(res));
    const target = T.controls.target.clone();
    const home = T.camera.position.clone();
    const out = {};
    const stats = (xs) => {
      const v = [...xs].sort((a, b) => a - b);
      return { avg: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length), p95: Math.round(v[Math.min(v.length - 1, Math.floor(v.length * 0.95))]) };
    };
    for (const [name, scale] of [['overview', 1], ['close', 0.1]]) {
      const off = home.clone().sub(target).multiplyScalar(scale);
      const times = [];
      const t0 = performance.now();
      for (let i = 0; i < steps && performance.now() - t0 < 90000; i++) {
        const a = (i / steps) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        T.camera.position.set(target.x + off.x * c - off.y * s, target.y + off.x * s + off.y * c, target.z + off.z);
        T.controls.update();
        const d0 = F.drawn;
        const t = performance.now();
        while (F.drawn <= d0) await raf();
        gl.finish();
        times.push(performance.now() - t);
      }
      const st = stats(times.slice(1));
      out[`browser_orbit_${name}_avg_ms`] = st.avg;
      out[`browser_orbit_${name}_p95_ms`] = st.p95;
      out[`browser_orbit_${name}_steps`] = times.length;
      if (T.inst) out[`browser_orbit_${name}_lod`] = T.inst.stats;
    }
    T.camera.position.copy(home);
    T.controls.update();
    return out;
  }, ORBIT_STEPS);
}

/** The page: load it on the model, and time the first frame that draws all of it, the longest stall of the page's thread, and a menu click after. */
async function browserStage(expectTris) {
  const { launch } = await import(path.join(ROOT, 'tools/demos/lib.mjs'));
  const b = await launch();
  try {
    const ctx = await b.newContext({ locale: 'en-US', viewport: { width: 1500, height: 950 } });
    await ctx.addInitScript(([want, nd, noLod]) => {
      localStorage.setItem('sketchcraft.help', 'off');
      localStorage.setItem('sketchcraft.lessonsDone', '[]');
      if (nd) localStorage.setItem('sketchcraft.noDelta', '1');
      if (noLod) localStorage.setItem('sketchcraft.labs.noLod', '1');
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
    }, [expectTris, has('--no-delta'), has('--no-lod')]);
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
    const heap = await p.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
    const orbit = ORBIT_STEPS > 0 ? await orbitStage(p) : {};
    // (a page that stops answering after this loses only what comes next: the numbers so far are kept)
    const base = { browser_heap_mb: heap, ...orbit, browser_scene_ready_ms: Math.round(m.sceneAt), browser_first_frame_ms: Math.round(m.frameAt), browser_wall_ms: wall, browser_longest_stall_ms: Math.round(m.longest), browser_stall_total_ms: Math.round(m.sum) };
    try {
    // a click on a menu after the model is up: how long until it opens
    const t1 = performance.now();
    await p.locator('[role=menubar] > .menubar-item > button[data-menu="file"]').click();
    await p.getByRole('menu', { name: 'File', exact: true }).waitFor({ timeout: 60_000 });
    const menu = Math.round(performance.now() - t1);
    if (process.env.BENCH_DEBUG) console.log(JSON.stringify(asked));
    // one small edit, from the command to the first frame that shows it (#34): a placement (or, in a model with none, a face)
    // moved, and a new rect drawn; three of each, the best. `bytes`: what the page was sent for the scene after the edit.
    const edits = {};
    const stages = {};
    for (const [name, make] of [
      ['move', (sc, i) => (sc.instances.length ? { cmd: 'move', ids: [sc.instances[i % sc.instances.length].id], by: [0.05, 0, 0] } : { cmd: 'move', ids: [sc.faces[i].id], by: [0, 0, 0.05] })],
      ['rect', (_sc, i) => ({ cmd: 'rect', from: [5000 + i * 3, 5000, 0], to: [5001 + i * 3, 5001, 0] })],
    ]) {
      const times = [];
      let bytes = null;
      let delta = null;
      for (let i = 0; i < 3; i++) {
        const prof = process.env.BENCH_PROFILE && name === 'move' && i === 1 ? await p.context().newCDPSession(p) : null;
        if (prof) (await prof.send('Profiler.enable'), await prof.send('Profiler.setSamplingInterval', { interval: 1000 }), await prof.send('Profiler.start'));
        const r = await p.evaluate(async ([maker, n]) => {
          const raf = () => new Promise((res) => requestAnimationFrame(res));
          const L = window.__sketchcraftLive;
          const F = window.__sketchcraftFrames;
          const sc0 = L.current.scene;
          const cmd = new Function('sc', 'i', 'return (' + maker + ')(sc, i)')(sc0, n);
          const srev0 = sc0.srev;
          const t0 = performance.now();
          await window.__sketchcraftRun(cmd);
          const tCmd = performance.now() - t0;
          const limit = performance.now() + 60000;
          while (L.current.scene.srev === srev0 && performance.now() < limit) await raf();
          const tSeen = performance.now() - t0;
          const patched = !!L.current.scene.patch;
          const d0 = F.drawn;
          while (F.drawn <= d0 && performance.now() < limit) await raf();
          // (the edit's own stages, and one frame drawn by hand: software GL has no GPU, so a frame of a big model is seconds here)
          const T = window.__sketchcraftView.current;
          const g = T.renderer.getContext();
          const tf = performance.now();
          T.renderer.render(T.world, T.camera);
          g.finish();
          return { ms: performance.now() - t0, cmd: tCmd, seen: tSeen, patched, exec: window.__execMs, ...window.__sceneTimes, view: window.__viewTimes, frameMs: performance.now() - tf };
        }, [make.toString(), i]);
        if (prof) {
          const { profile } = await prof.send('Profiler.stop');
          const self = new Map();
          const dt = profile.timeDeltas;
          const byId = new Map(profile.nodes.map((n) => [n.id, n]));
          profile.samples.forEach((id, k) => {
            const f = byId.get(id).callFrame;
            const key = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber}`;
            self.set(key, (self.get(key) ?? 0) + (dt[k] ?? 0) / 1000);
          });
          console.log([...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${Math.round(v)} ms  ${k}`).join('\n'));
        }
        if (process.env.BENCH_DEBUG) console.log(name, JSON.stringify(r));
        times.push(r.ms);
        (stages[name] ??= []).push(r);
        delta = r.patched;
        await wait(300);
      }
      edits[name] = Math.round(best(times));
      edits[name + '_delta'] = delta;
    }
    // the stages without the frame: the engine's command, the scene's fetch and read, the viewport's patch or build
    const stage = (n) => {
      const r = stages[n].slice(1).sort((a, b) => a.exec + a.fetchMs + a.decodeMs + a.view.ms - (b.exec + b.fetchMs + b.decodeMs + b.view.ms))[0];
      return Math.round(r.exec + r.fetchMs + r.decodeMs + r.view.ms);
    };
    return { browser_edit_move_noframe_ms: stage('move'), browser_edit_rect_noframe_ms: stage('rect'), browser_frame_ms: Math.round(best(stages.move.map((r) => r.frameMs))), browser_edit_stages: { move: stages.move.at(-1), rect: stages.rect.at(-1) }, browser_edit_move_ms: edits.move, browser_edit_rect_ms: edits.rect, browser_edit_delta: edits.move_delta && edits.rect_delta, ...(await menuAfter(p)), browser_scene_requests: asked.scene, browser_exec_requests: asked.exec, browser_heap_mb: heap, ...orbit, browser_scene_ready_ms: Math.round(m.sceneAt), browser_first_frame_ms: Math.round(m.frameAt), browser_wall_ms: wall, browser_longest_stall_ms: Math.round(m.longest), browser_stall_total_ms: Math.round(m.sum), browser_menu_ms: menu };
    } catch (e) {
      return { ...base, browser_partial: String(e.message ?? e).split('\n')[0] };
    }
  } finally {
    await b.close();
  }
}

// ---- run
const results = [];
const machine = { cpu: os.cpus()[0]?.model, cores: os.cpus().length, memory_gb: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, load_at_start: os.loadavg()[0].toFixed(2) };
console.log(`machine: ${machine.cpu}, ${machine.cores} cores, ${machine.memory_gb} GB, load ${machine.load_at_start}\n`);
if (DECIMATE == null) await startServers();
for (const name of MODELS) {
  if (!ALL.includes(name)) {
    console.error(`no model called ${name}; try --list`);
    process.exit(2);
  }
  if (DECIMATE != null) {
    process.stdout.write(`${name} -> ${(DECIMATE * 100).toFixed(1)}%: `);
    const r = await engineStage(name, ['--decimate', String(DECIMATE), ...(has('--no-scene') ? ['--no-scene'] : [])]);
    results.push(r);
    console.log(r.error ?? 'done');
    continue;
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
if (DECIMATE != null) {
  const mb = (v) => (v == null ? '-' : (v / 1048576).toFixed(1));
  const rows = results.map((r) => [r.model, r.triangles_before, r.triangles_after, r.faces_after, r.decimate_ms == null ? '-' : (r.decimate_ms / 1000).toFixed(1) + ' s', (r.shape_error?.max_rel * 100).toFixed(3) + '%', (r.shape_error?.mean_rel * 100).toFixed(4) + '%', r.silhouette_iou_min?.toFixed(4), `${mb(r.before?.file_bytes)} -> ${mb(r.after?.file_bytes)}`, `${r.before?.load_ms ?? '-'} -> ${r.after?.load_ms ?? '-'}`, `${mb(r.before?.scene_bin_bytes)} -> ${mb(r.after?.scene_bin_bytes)}`, `${r.before?.scene_build_ms ?? '-'} -> ${r.after?.scene_build_ms ?? '-'}`, r.peak_mb].map(String));
  const head = ['model', 'tris before', 'tris after', 'faces after', 'decimate', 'max dist / diag', 'mean dist / diag', 'silhouette IoU (min of 6)', 'file MB', 'load ms', 'scene bin MB', 'scene build ms', 'peak MB'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const ln = (c) => c.map((x, i) => (i === 0 ? x.padEnd(w[i]) : x.padStart(w[i]))).join('  ');
  console.log('\n' + ln(head));
  console.log(w.map((x) => '-'.repeat(x)).join('  '));
  for (const r of rows) console.log(ln(r));
  const bad = results.filter((r) => r.error || r.decimate_ok === false || !(r.silhouette_iou_min >= 0.98) || !(r.shape_error?.max_rel <= 0.01));
  fs.writeFileSync(JSON_OUT, JSON.stringify({ when: new Date().toISOString(), seed: SEED, ratio: DECIMATE, machine, build: 'release', thresholds: { silhouette_iou_min: 0.98, max_dist_rel: 0.01 }, results }, null, 2) + '\n');
  console.log(`\nwrote ${JSON_OUT}${bad.length ? `\nBELOW THE THRESHOLDS (IoU >= 0.98, max distance <= 1% of the diagonal): ${bad.map((r) => r.model).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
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
  ['edit exec ms', 'bridge_edit_move_exec_ms', (v) => v],
  ['move delta 1st byte ms', 'bridge_edit_move_delta_first_byte_ms', (v) => v],
  ['move delta KB', 'bridge_edit_move_delta_bytes', (v) => Math.round(v / 1024)],
  ['rect exec ms', 'bridge_edit_rect_exec_ms', (v) => v],
  ['rect delta 1st byte ms', 'bridge_edit_rect_delta_first_byte_ms', (v) => v],
  ['scene ready ms', 'browser_scene_ready_ms', (v) => v],
  ['1st frame ms', 'browser_first_frame_ms', (v) => v],
  ['longest stall ms', 'browser_longest_stall_ms', (v) => v],
  ['menu ms', 'browser_menu_ms', (v) => v],
  ['edit move ms', 'browser_edit_move_ms', (v) => v],
  ['edit rect ms', 'browser_edit_rect_ms', (v) => v],
  ['move no frame ms', 'browser_edit_move_noframe_ms', (v) => v],
  ['rect no frame ms', 'browser_edit_rect_noframe_ms', (v) => v],
  ['frame ms', 'browser_frame_ms', (v) => v],
  ['orbit overview avg ms', 'browser_orbit_overview_avg_ms', (v) => v],
  ['orbit overview p95 ms', 'browser_orbit_overview_p95_ms', (v) => v],
  ['orbit close avg ms', 'browser_orbit_close_avg_ms', (v) => v],
  ['orbit close p95 ms', 'browser_orbit_close_p95_ms', (v) => v],
  ['heap MB', 'browser_heap_mb', (v) => v],
  ['edit as delta', 'browser_edit_delta', (v) => (v ? 'yes' : 'no')],
  ['menu after edit ms', 'browser_menu_after_edit_ms', (v) => v],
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
  if (r.error || r.browser_error || r.bridge_error || r.browser_partial) console.log(`${r.model}: ${r.error ?? ''} ${r.browser_error ?? ''} ${r.bridge_error ?? ''} ${r.browser_partial ? 'stopped after the load and the orbit: ' + r.browser_partial : ''}`);
}
const out = { when: new Date().toISOString(), seed: SEED, runs: RUNS, machine, build: 'release', results };
fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`\nwrote ${JSON_OUT}`);
process.exit(0);
