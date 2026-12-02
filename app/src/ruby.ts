// SketchUp Ruby scripts in SketchCraft: compile with Opal (vendored in
// public/ruby), run against the API in ruby/sketchup.rb, and hand back the
// SketchCraft commands they recorded. Both steps run in sandboxed workers (no
// network, no files); the app replays the commands, so they undo as usual.
import SKETCHUP_RB from "./ruby/sketchup.rb?raw";
import { SANDBOX_PREFACE, startWorker } from "./sandbox";
import { pluginSandboxHolds } from "./cspcheck";
import type { Plugin } from "./plugins";
import type { Scene } from "./engine";

/** What a SketchUp script sees of the model: its own entities, in inches (SketchUp's units), by SketchCraft id. */
export interface RubyModel {
  faces: { id: number; outer: number[][]; normal: number[]; group: number | null; material: string | null; hidden: boolean }[];
  edges: { id: number; a: number[]; b: number[]; va?: number; vb?: number; group: number | null; soft: boolean }[];
  groups: { id: number; name: string; parent: number | null; tag: string | null; hidden: boolean; locked: boolean }[];
  instances: { id: number; name: string; component: number; parent: number | null; tag: string | null; hidden: boolean; transform: number[] }[];
  components: { id: number; name: string }[];
  materials: { name: string; color: number[] }[];
  tags: Record<string, boolean>;
  /** the model's display units (m, cm, mm, ft, in), for Sketchup.format_length and the like */
  units: string;
}

const IN = 1 / 0.0254;
const inch = (p: readonly number[]) => [p[0] * IN, p[1] * IN, p[2] * IN];

/** The scene as a script sees it (a copy: the script changes the model only through the commands it records). */
export function rubyModel(scene: Scene): RubyModel {
  return {
    faces: scene.faces.map((f) => ({ id: f.id, outer: f.outer.map(inch), normal: [...f.normal], group: f.group, material: f.material, hidden: f.hidden })),
    edges: scene.edgeList.map((e) => ({ id: e.id, a: inch(e.a), b: inch(e.b), va: e.va, vb: e.vb, group: e.group, soft: e.soft })),
    groups: scene.groups.map((g) => ({ id: g.id, name: g.name, parent: g.parent, tag: g.tag, hidden: g.hidden, locked: g.locked })),
    instances: scene.instances.map((i) => {
      // column-major, its move in meters: SketchUp's are in inches
      const t = i.transform.length === 16 ? [...i.transform] : [];
      if (t.length) [t[12], t[13], t[14]] = [t[12] * IN, t[13] * IN, t[14] * IN];
      return { id: i.id, name: i.name, component: i.component, parent: i.parent, tag: i.tag, hidden: i.hidden, transform: t };
    }),
    components: scene.components.map((c) => ({ id: c.id, name: c.name })),
    materials: scene.materials.map((m) => ({ name: m.name, color: [...m.color] })),
    tags: { ...scene.tags },
    units: scene.units || "m",
  };
}

let runtime: Promise<string> | null = null;
let compiler: Promise<string> | null = null;
const text = (url: string) => fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`couldn't load ${url}`))));
const opal = () => (runtime ??= text("ruby/opal.js"));
const opalCompiler = () => (compiler ??= text("ruby/opal-compiler.js"));

async function worker(code: string, limitMs: number, msg: unknown): Promise<Record<string, unknown>> {
  const safe = await pluginSandboxHolds();
  if (!safe.ok) return { error: `plugins are off: ${safe.why}` };
  return new Promise((resolve) => {
    const { worker: w, stop } = startWorker([code]);
    const done = (r: Record<string, unknown>) => {
      clearTimeout(timer);
      stop();
      resolve(r);
    };
    const timer = setTimeout(() => done({ error: "it took too long, so it was stopped" }), limitMs);
    w.onmessage = (e) => done(e.data ?? {});
    w.onerror = (e) => done({ error: e.message || "it hit an error" });
    w.postMessage(msg);
  });
}

/** Ruby files to JavaScript modules (Opal.modules), by name without .rb. */
async function compile(files: Record<string, string>): Promise<{ js?: string; error?: string }> {
  const [rt, comp] = await Promise.all([opal(), opalCompiler()]);
  const r = await worker(`${SANDBOX_PREFACE}\n${rt}\n;\n${comp}\n;\n${COMPILE_DRIVER}`, 60_000, { files });
  return r as { js?: string; error?: string };
}

// Compiled JavaScript is kept between sessions, so the 2 MB compiler only
// loads the first time a script is seen. The key is a SHA-256 of the Ruby
// source (all its files and the compiler's version), and the entry stores a
// SHA-256 of the JavaScript beside it: an entry that doesn't match its own
// hash (damaged or edited) is thrown away and compiled again, never run.
// Old entries are dropped, so the cache can't grow without end or outlive
// the plugins it was made for.
const OPAL = "opal-1.7.3";
const CACHE_PREFIX = `sketchcraft.rubyjs.${OPAL}.`;
const CACHE_MAX = 40;

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function dropOldCache() {
  try {
    const keys: { k: string; t: number }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith("sketchcraft.rubyjs.")) continue;
      // other Opal versions' entries are never used again
      if (!k.startsWith(CACHE_PREFIX)) {
        keys.push({ k, t: 0 });
        continue;
      }
      let t = 0;
      try {
        t = JSON.parse(localStorage.getItem(k) ?? "{}").t ?? 0;
      } catch {
        /* unreadable: oldest */
      }
      keys.push({ k, t });
    }
    keys.sort((a, b) => a.t - b.t);
    for (const { k } of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) localStorage.removeItem(k);
  } catch {
    /* no storage */
  }
}

async function cachedCompile(files: Record<string, string>): Promise<{ js?: string; error?: string }> {
  let key = "";
  try {
    key = CACHE_PREFIX + (await sha256(JSON.stringify(files)));
    const raw = localStorage.getItem(key);
    if (raw) {
      const hit = JSON.parse(raw) as { js?: string; h?: string };
      if (typeof hit.js === "string" && typeof hit.h === "string" && (await sha256(hit.js)) === hit.h) return { js: hit.js };
      localStorage.removeItem(key); // doesn't match its own hash: not trusted
    }
  } catch {
    /* no storage or no crypto: compile every time */
  }
  const r = await compile(files);
  if (r.js && key) {
    try {
      localStorage.setItem(key, JSON.stringify({ js: r.js, h: await sha256(r.js), t: Date.now() }));
      dropOldCache();
    } catch {
      /* full: fine, it compiles again next time */
    }
  }
  return r;
}

const compiled = new Map<string, Promise<{ js?: string; error?: string }>>();
let apiJs: Promise<{ js?: string; error?: string }> | null = null;

/** The plugin's files compiled, once per version of them (keyed by a hash of every file). */
async function compiledPlugin(p: Plugin): Promise<{ js?: string; error?: string }> {
  const files = p.files ?? {};
  let key = p.id;
  try {
    key += ":" + (await sha256(JSON.stringify(files)));
  } catch {
    key += ":" + JSON.stringify(files); // no crypto: the whole text is the key
  }
  if (!compiled.has(key)) {
    const named = Object.fromEntries(Object.entries(files).map(([k, v]) => [k.replace(/\.rb$/i, ""), v]));
    compiled.set(key, cachedCompile(named));
  }
  return compiled.get(key)!;
}

export interface RubyRun {
  /** SketchCraft commands to replay, in order */
  journal: Record<string, unknown>[];
  /** the menu items it added (its commands) */
  menu: string[];
  /** what it printed */
  out: string;
  /** messages it showed (UI.messagebox) */
  toasts: string[];
  /** a form it needs filled in (UI.inputbox) before it can finish */
  need?: { prompts: string[]; defaults: string[]; lists: string[]; title: string };
  error?: string;
}

/**
 * Runs in the plugin's worker before any Ruby module: fixes Opal's unary operators, marks a few
 * SketchUp library names as loaded, and lets Kernel#require find the plugin's own files by name.
 */
export const RUBY_PRELUDE = `
// Opal 1.7.3 compiles unary minus/plus on anything but a number literal (-x,
// -(a + b), -v[0]) to $rb_minus(x, ) with no right side, which throws. A
// missing right side means the unary operator, so answer it as Ruby would.
// (Set before any module runs: each one takes its own copy of these.)
(function () {
  const minus = Opal.rb_minus, plus = Opal.rb_plus;
  Opal.rb_minus = function (l, r) { return r === undefined ? (typeof l === "number" ? -l : l["$-@"]()) : minus(l, r); };
  Opal.rb_plus = function (l, r) { return r === undefined ? (typeof l === "number" ? +l : l["$+@"]()) : plus(l, r); };
})();
for (const n of ["sketchup", "sketchup.rb", "extensions", "extensions.rb", "langhandler", "langhandler.rb", "json", "json.rb", "set", "set.rb"]) Opal.modules[n] = function () {};
(function () {
  const req = Opal.require;
  Opal.require = function (name) {
    let n = String(name).replace(/\\.(rb|rbe|rbs)$/i, "").replace(/^\\.\\//, "");
    if (Opal.modules[n]) return req.call(Opal, n);
    // relative to a plugin folder: try dropping leading parts
    const parts = n.split("/");
    for (let i = 1; i < parts.length; i++) { const m = parts.slice(i).join("/"); if (Opal.modules[m]) return req.call(Opal, m); }
    for (const m of Object.keys(Opal.modules)) if (m.endsWith("/" + n)) return req.call(Opal, m);
    // SketchUp runs on Windows and macOS, whose file names ignore case: scripts
    // written there often require "TT_CleanUp/core" for tt_cleanup/core.rb
    const lower = n.toLowerCase();
    for (const m of Object.keys(Opal.modules)) { const l = m.toLowerCase(); if (l === lower || l.endsWith("/" + lower)) return req.call(Opal, m); }
    return req.call(Opal, n);
  };
})();`;

/** Runs in the compiler's worker: Ruby files in, one JavaScript text out. */
const COMPILE_DRIVER = `
self.onmessage = (e) => {
  const out = [];
  try {
    Opal.require("corelib/string/unpack");
    Opal.require("opal/compiler");
    for (const [name, src] of Object.entries(e.data.files)) {
      try {
        const js = Opal.Opal.Compiler.$new(src, Opal.hash({ file: name, requirable: true })).$compile();
        out.push(js);
      } catch (err) {
        postMessage({ error: name + ".rb: " + String((err && (err.message || err.$message && err.$message())) || err) });
        return;
      }
    }
    postMessage({ js: out.join("\\n;\\n") });
  } catch (err) {
    postMessage({ error: "the Ruby compiler didn't start: " + String((err && err.message) || err) });
  }
};`;

/** Runs in the plugin's worker: loads it, runs one menu item, and posts back what it recorded. */
export const RUBY_DRIVER = `
self.onmessage = (e) => {
  const d = e.data;
  globalThis.__runId = d.runId;
  globalThis.__journal = []; globalThis.__menu = []; globalThis.__out = []; globalThis.__toasts = [];
  globalThis.__answers = d.answers; globalThis.__askCount = 0; globalThis.__need = null;
  globalThis.__selection = d.selection; globalThis.__model = d.model;
  const reply = (extra) => postMessage(Object.assign({ journal: globalThis.__journal, menu: globalThis.__menu, out: globalThis.__out.join(""), toasts: globalThis.__toasts }, extra));
  const msg = (err) => {
    if (!err) return "it hit an error";
    const m = err.$message ? err.$message() : err.message;
    const cls = err.$class ? err.$class().$name() : "";
    return (cls && cls !== "RuntimeError" ? cls + ": " : "") + String(m || err);
  };
  try {
    Opal.require("sketchup_api");
    for (const name of d.entries) Opal.require(name);
    Opal.UI.$finish_load();
    if (d.item != null) {
      const items = Opal.UI.$items();
      const it = items[d.item];
      if (!it) return reply({ error: "it has no menu item " + d.item });
      if (it[1] === Opal.nil || !it[1]) return reply({ error: "that menu item does nothing" });
      it[1].$call();
      Opal.SC.$finish();
      // it asked for input but caught the stop itself: ask anyway
      if (globalThis.__need) return reply({ need: globalThis.__need, journal: [] });
    }
    reply({});
  } catch (err) {
    if (globalThis.__need) return reply({ need: globalThis.__need, journal: [] });
    reply({ error: msg(err), journal: [] });
  }
};`;

/**
 * Load a Ruby plugin and (if `item` is given) run that menu item, against
 * `answers` for its input boxes so far. Nothing touches the model: the result
 * says what to do.
 */
export async function runRuby(
  p: Plugin,
  opts: { item?: number; answers?: string[][]; selection?: { id: number; name: string; kind: string }[]; model?: RubyModel | null },
): Promise<RubyRun> {
  const empty = { journal: [], menu: [], out: "", toasts: [] };
  apiJs ??= cachedCompile({ sketchup_api: SKETCHUP_RB });
  const [rt, api, mine] = await Promise.all([opal(), apiJs, compiledPlugin(p)]);
  if (api.error) return { ...empty, error: `SketchCraft's Ruby layer: ${api.error}` };
  if (mine.error) return { ...empty, error: mine.error };
  const entries = (p.entry ?? []).map((e) => e.replace(/\.rb$/i, ""));
  // loading it (no menu item chosen) gets a short leash: it runs on every launch
  const limit = opts.item == null ? 10_000 : 30_000;
  const r = await worker(`${SANDBOX_PREFACE}\n${rt}\n;\n${api.js}\n;\n${mine.js}\n;\n${RUBY_PRELUDE}\n;\n${RUBY_DRIVER}`, limit, {
    runId: Date.now().toString(36),
    entries,
    item: opts.item ?? null,
    answers: opts.answers ?? [],
    selection: opts.selection ?? [],
    model: opts.model ?? null,
  });
  return {
    journal: (r.journal as RubyRun["journal"]) ?? [],
    menu: (r.menu as string[]) ?? [],
    out: String(r.out ?? ""),
    toasts: (r.toasts as string[]) ?? [],
    need: r.need as RubyRun["need"],
    error: r.error as string | undefined,
  };
}
