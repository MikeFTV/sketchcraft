// SketchUp Ruby scripts against ruby/sketchup.rb, run the way the app runs them:
// compiled with the vendored Opal, then RUBY_PRELUDE and RUBY_DRIVER in a fresh
// context standing in for the plugin's worker (postMessage is what it replies).
import vm, { type Context } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import runtime from "../public/ruby/opal.js?raw";
import compiler from "../public/ruby/opal-compiler.js?raw";
import SKETCHUP_RB from "../src/ruby/sketchup.rb?raw";
import { RUBY_DRIVER, RUBY_PRELUDE, type RubyModel } from "../src/ruby";

let compilerCtx: Context;
function compile(files: Record<string, string>): string {
  compilerCtx.files = JSON.stringify(files);
  const r = vm.runInContext(
    `(() => { const out = []; for (const [name, src] of Object.entries(JSON.parse(files))) out.push(Opal.Opal.Compiler.$new(src, Opal.hash({ file: name, requirable: true })).$compile()); return out.join("\\n;\\n"); })()`,
    compilerCtx,
  );
  return r as string;
}

let api = "";
beforeAll(() => {
  compilerCtx = vm.createContext({});
  vm.runInContext(`${runtime}\n;\n${compiler}\n;\nOpal.require("corelib/string/unpack"); Opal.require("opal/compiler");`, compilerCtx);
  api = compile({ sketchup_api: SKETCHUP_RB });
}, 60_000);

interface Reply {
  journal: Record<string, unknown>[];
  menu: string[];
  out: string;
  toasts: string[];
  need?: { prompts: string[] };
  error?: string;
}

/** One run of a plugin made of `files`: load it, then run menu item `item` (when given). */
function run(files: Record<string, string>, opts: { item?: number; model?: RubyModel; selection?: { id: number; name: string; kind: string }[]; answers?: string[][] } = {}): Reply {
  const mine = compile(files);
  let reply: Reply | null = null;
  const ctx = vm.createContext({ postMessage: (m: Reply) => (reply = m) });
  vm.runInContext("globalThis.self = globalThis;", ctx);
  vm.runInContext(`${runtime}\n;\n${api}\n;\n${mine}\n;\n${RUBY_PRELUDE}\n;\n${RUBY_DRIVER}`, ctx);
  // the message is made inside the context, as postMessage would
  ctx.__msg = JSON.stringify({
    runId: "t",
    entries: Object.keys(files).filter((k) => !k.includes("/")),
    item: opts.item ?? null,
    answers: opts.answers ?? [],
    selection: opts.selection ?? [],
    model: opts.model ?? null,
  });
  vm.runInContext("self.onmessage({ data: JSON.parse(__msg) })", ctx);
  // replies leave the context as plain data
  return JSON.parse(JSON.stringify(reply));
}

const item = (body: string) => ({ main: `UI.menu("Plugins").add_item("go") {\n${body}\n}` });

// a 40" cube at the origin as rubyModel() sends it: faces 1..6, edges 11.., vertices 51..
function cube(): RubyModel {
  const s = 40;
  const P = (i: number, j: number, k: number) => [i * s, j * s, k * s];
  const quads: [number[][], number[]][] = [
    [[P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0)], [0, 0, -1]],
    [[P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)], [0, 0, 1]],
    [[P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)], [0, -1, 0]],
    [[P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)], [1, 0, 0]],
    [[P(1, 1, 0), P(0, 1, 0), P(0, 1, 1), P(1, 1, 1)], [0, 1, 0]],
    [[P(0, 1, 0), P(0, 0, 0), P(0, 0, 1), P(0, 1, 1)], [-1, 0, 0]],
  ];
  const faces = quads.map(([outer, normal], i) => ({ id: i + 1, outer, normal, group: null, material: i === 1 ? "Red" : null, hidden: false }));
  const vid = new Map<string, number>();
  const v = (p: number[]) => vid.get(String(p)) ?? (vid.set(String(p), 51 + vid.size), vid.get(String(p))!);
  const seen = new Map<string, { a: number[]; b: number[] }>();
  for (const f of faces)
    for (let i = 0; i < 4; i++) {
      const a = f.outer[i], b = f.outer[(i + 1) % 4];
      const k = [String(a), String(b)].sort().join("|");
      if (!seen.has(k)) seen.set(k, { a, b });
    }
  const edges = [...seen.values()].map((e, i) => ({ id: 11 + i, a: e.a, b: e.b, va: v(e.a), vb: v(e.b), group: null, soft: false }));
  return { faces, edges, groups: [], instances: [], components: [], materials: [{ name: "Red", color: [0.8, 0.1, 0.1] }], tags: {}, units: "m" };
}

describe("SketchUp Ruby scripts", () => {
  it("build: a cube is a polygon pulled up", () => {
    const r = run(item(`
      g = Sketchup.active_model.active_entities.add_group
      f = g.entities.add_face([0, 0, 0], [1.m, 0, 0], [1.m, 1.m, 0], [0, 1.m, 0])
      f.pushpull(-1.m)`), { item: 0 });
    expect(r.error).toBeUndefined();
    const cmds = r.journal.map((c) => c.cmd);
    expect(cmds).toContain("polygon");
    expect(cmds).toContain("pushpull");
  }, 30_000);

  it("unary minus works on variables and expressions (Opal 1.7 compiles it without a right side)", () => {
    const r = run(item(`
      x = 3
      v = Geom::Vector3d.new(1, 2, 3)
      puts [-x, -(x + 1), -v.z, v.reverse.to_a].inspect`), { item: 0 });
    expect(r.error).toBeUndefined();
    expect(r.out.trim()).toBe("[-3, -4, -3, [-1, -2, -3]]");
  }, 30_000);

  it("reads the model: its faces, areas, materials and edges, and changes them by their ids", () => {
    const r = run(item(`
      ents = Sketchup.active_model.entities
      faces = ents.grep(Sketchup::Face)
      puts "#{faces.length} faces, #{ents.grep(Sketchup::Edge).length} edges, area #{faces.map(&:area).sum.round}"
      puts "red: #{faces.select { |f| f.material && f.material.name == "Red" }.map(&:entityID).inspect}"
      puts "edge 11 borders #{ents.grep(Sketchup::Edge).first.faces.length} faces"
      top = faces.find { |f| f.normal.z > 0.5 }
      top.pushpull(10)
      faces.first.material = "Red"`), { item: 0, model: cube() });
    expect(r.error).toBeUndefined();
    expect(r.out).toContain("6 faces, 12 edges, area 9600");
    expect(r.out).toContain("red: [2]");
    expect(r.out).toContain("edge 11 borders 2 faces");
    expect(r.journal).toContainEqual(expect.objectContaining({ cmd: "pushpull", face: 2 }));
    expect(r.journal).toContainEqual(expect.objectContaining({ cmd: "paint", ids: [1], material: "Red" }));
  }, 30_000);

  it("the selection is the model's own entities", () => {
    const r = run(item(`
      s = Sketchup.active_model.selection
      puts s.map { |e| "#{e.typename} #{e.entityID}" }.join(", ")`), { item: 0, model: cube(), selection: [{ id: 2, name: "", kind: "face" }, { id: 11, name: "", kind: "edge" }] });
    expect(r.out.trim()).toBe("Face 2, Edge 11");
  }, 30_000);

  it("moves the model's own vertices (transform_by_vectors)", () => {
    const r = run(item(`
      top = Sketchup.active_model.entities.grep(Sketchup::Face).find { |f| f.normal.z > 0.5 }
      vs = top.vertices
      Sketchup.active_model.entities.transform_by_vectors(vs, vs.map { Geom::Vector3d.new(0, 0, -10) })`), { item: 0, model: cube() });
    expect(r.error).toBeUndefined();
    const moves = r.journal.filter((c) => c.cmd === "move");
    expect(moves).toHaveLength(4);
    expect((moves[0].by as number[])[2]).toBeCloseTo(-0.254);
    for (const m of moves) expect((m.ids as number[])[0]).toBeGreaterThanOrEqual(51);
  }, 30_000);

  it("abort_operation drops what the operation recorded", () => {
    const r = run(item(`
      m = Sketchup.active_model
      m.active_entities.add_line([0, 0, 0], [1, 0, 0])
      m.start_operation("try", true)
      m.active_entities.add_line([0, 0, 0], [0, 1, 0])
      m.abort_operation`), { item: 0 });
    expect(r.error).toBeUndefined();
    expect(r.journal.filter((c) => c.cmd === "line")).toHaveLength(1);
  }, 30_000);

  it("an input box still asks when the script rescues errors", () => {
    const r = run(item(`
      begin
        v = UI.inputbox(["Height"], ["1"], "Ask")
        puts v.inspect
      rescue => e
        UI.messagebox("failed: #{e.message}")
      end`), { item: 0 });
    expect(r.need?.prompts).toEqual(["Height"]);
    expect(r.toasts).toEqual([]);
  }, 30_000);

  it("context menu commands are menu items", () => {
    const r = run({
      main: `
        cmd = UI::Command.new("Do it") { puts "done" }
        UI.add_context_menu_handler { |menu| menu.add_item(cmd) unless Sketchup.active_model.selection.empty? }`,
    });
    expect(r.error).toBeUndefined();
    expect(r.menu).toEqual(["Do it"]);
  }, 30_000);

  it("require ignores case, as on Windows and macOS", () => {
    const r = run({ main: `require "My_Plugin/Core"\nUI.menu("Plugins").add_item(MyPlugin::NAME) {}`, "my_plugin/core": `module MyPlugin; NAME = "loaded"; end` });
    expect(r.error).toBeUndefined();
    expect(r.menu).toEqual(["loaded"]);
  }, 30_000);

  it("follow me sweeps a face around a circle", () => {
    const r = run(item(`
      ents = Sketchup.active_model.active_entities
      face = ents.add_face(ents.add_circle([0, 10, 0], X_AXIS, 2, 12))
      face.followme(ents.add_circle(ORIGIN, Z_AXIS, 10, 24))`), { item: 0 });
    expect(r.error).toBeUndefined();
    const fm = r.journal.find((c) => c.cmd === "follow_me");
    expect(fm?.around).toMatch(/^@rb/);
  }, 30_000);

  it("a group the script gives a transformation keeps its geometry in those coordinates", () => {
    const r = run(item(`
      g = Sketchup.active_model.active_entities.add_group
      g.transformation = Geom::Transformation.new([100, 0, 0]) * Geom::Transformation.scaling(10, 10, 10)
      g.entities.add_line([0, 0, 0], [1, 0, 0])`), { item: 0 });
    expect(r.error).toBeUndefined();
    const line = r.journal.find((c) => c.cmd === "line")!;
    const [a, b] = line.points as number[][];
    expect(a[0]).toBeCloseTo(100 * 0.0254);
    expect(b[0]).toBeCloseTo(110 * 0.0254);
  }, 30_000);

  it("a face's mesh covers its area", () => {
    const r = run(item(`
      f = Sketchup.active_model.active_entities.add_face([0, 0, 0], [4, 0, 0], [4, 4, 0], [2, 2, 0], [0, 4, 0])
      mesh = f.mesh
      area = (1..mesh.count_polygons).sum do |i|
        a, b, c = mesh.polygon_points_at(i)
        (b - a).cross(c - a).length / 2
      end
      puts "#{mesh.count_polygons} #{area.round(3)} #{f.area.round(3)}"`), { item: 0 });
    expect(r.error).toBeUndefined();
    expect(r.out.trim()).toBe("3 12 12");
  }, 30_000);

  it("JSON round trips", () => {
    const r = run(item(`
      s = JSON.generate({ "a" => [1, 2, { "b" => nil }], "c" => "d" })
      puts s
      puts JSON.parse(s)["a"][2].key?("b")`), { item: 0 });
    expect(r.error).toBeUndefined();
    expect(r.out).toBe('{"a":[1,2,{"b":null}],"c":"d"}\ntrue\n');
  }, 30_000);
});
