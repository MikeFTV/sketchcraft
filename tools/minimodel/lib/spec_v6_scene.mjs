// v6 command table: scene (tags, tag styles, saved views, display units, finish and opacity, environment, sun).
// Same shape as lib/spec.mjs COMMANDS; READONLY lists this area's read-only commands. Left out on purpose:
// `hatch_pattern` (keeps an AutoCAD .pat file's text the model cannot write; tag_style hatches use the built-in names instead).
export const COMMANDS = [
  ["tag_visible", { tag: "s", visible: "b" }, "show (visible:true) or hide (false) everything on a tag; a tag that is not in the model yet is created empty, so only use tags the state or the request names"],
  ["tag_color", { tag: "s", color: "col?" }, "a tag's colour for Color by tag ([r,g,b] each 0..1); leave color out to clear it"],
  ["rename_tag", { tag: "s", to: "s" }, "rename a tag everywhere it is used"],
  ["tag_style", { tag: "s", weight_mm: "n?", line: "s?", color: "s?", hatch: "o?", cut: "o?", clear: "b?" }, "a tag's drawing style: weight_mm paper line weight 0.05..2 (0 clears), line solid|dashed|hidden|center (\"\" clears), color \"#rrggbb\" (\"\" clears), hatch {pattern: diagonal|cross|steel|grid|dots|brick|concrete|earth|insulation|wood|sand, color?, weight_mm?, scale?, angle?} for its cut surfaces in plans and sections, cut {fill: auto|solid|hatch|none, color?, outline_mm?}; only what is given changes; clear:true removes the whole style"],
  ["edge_style", { ids: "ids", weight_mm: "n?", line: "s?", color: "s?", clear: "b?" }, "own line weight / style / colour for single edges (or all edges of faces); beats its tag's style; clear:true removes it"],
  ["set_parent", { ids: "ids", parent: "id?" }, "put groups or components inside the group `parent` (nest them); leave parent out to move them back to the top level"],
  ["save_view", { name: "s", eye: "v3", target: "v3", fov: "n?", camera_only: "b?", only: "ids?" }, "save a camera as a named view (eye position looking at target, metres; fov degrees, default 45). It also remembers which tags are shown/hidden and what is hidden. camera_only:true remembers the camera alone; only:[ids] shows just those when the view is shown. Same name replaces the view"],
  ["show_view", { name: "s" }, "go to a saved view: its tags shown/hidden and hidden things come back as saved"],
  ["delete_view", { name: "s" }, "delete a saved view"],
  ["units", { units: "e:m|cm|mm|ft|in" }, "display units (geometry stays in metres): m, cm, mm, ft (feet-inches) or in"],
  ["finish", { ids: "ids", label: "s", roughness: "n?", metalness: "n?", glass: "b?", emission: "n?" }, "a finish on faces or groups: each keeps its colour or picture as a new material named \"<its material> (<label>)\" with this roughness / metalness (0..1), glass or emission"],
  ["opacity", { material: "s", value: "n" }, "how see-through a named material is: value 0..1, 1 = solid, 0 = invisible (70% transparent = 0.3)"],
  ["environment", { kind: "e:suburban|city|park|desert|waterfront|studio|none" }, "put the model in a ready-made setting around it; none takes it away"],
  ["sun", { date: "s?", time: "s?", utc_offset: "n?" }, "READ-ONLY: where the sun is: altitude and azimuth in degrees (azimuth clockwise from north) for date \"YYYY-MM-DD\" and local time \"HH:MM\" (24 h)"],
  ["hatch_patterns", {}, "READ-ONLY: the hatch patterns a tag can use"],
  ["options", { id: "id" }, "READ-ONLY: the options a component offers its user"],
];
export const READONLY = ["sun", "hatch_patterns", "options"];
