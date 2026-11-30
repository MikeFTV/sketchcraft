// Starter models, Canva-style. They are plain command scripts, the same
// format Claude and the CLI use.
import sunset from "../../examples/sunset_row_house.jsonl?raw";
import townhouse from "../../examples/townhouse_fixtures.sketchcraft?raw";
import townhouseThumb from "../../examples/townhouse_fixtures.png";
import carThumb from "../../examples/car_model.png";
import dresserThumb from "../../examples/dresser.png";

const commands = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .filter((l) => !/"cmd":"(render|export_obj|info)"/.test(l));

const all = commands(sunset);
const oneHouse = all.slice(0, all.findIndex((l) => l.includes('"cmd":"copy"')));

export const TEMPLATES = [
  {
    name: "Box",
    about: "A 6 × 8 m box, 3 m tall",
    tint: "#E9E6FF",
    lines: [
      '{"cmd":"begin_group","name":"Box"}',
      '{"cmd":"rect","from":[0,0,0],"to":[6,8,0],"as":"box_base"}',
      '{"cmd":"pushpull","face":"@box_base","distance":3}',
      '{"cmd":"end_group"}',
    ],
  },
  { name: "Row house", about: "One Sunset-style row house with stoop", tint: "#F6E7CF", lines: oneHouse },
  { name: "Sunset block", about: "Three row houses down a street", tint: "#DDEBF7", lines: all },
];

/** Finished models to open and explore (they replace the model you have open; it's kept in Backups). Each is a saved
 *  .sketchcraft file in examples/, bundled into the app and opened with `open {data}`, checked like any file. */
/** message ids for each starter/example by its English name (the names stay English: some are written into the model) */
export const STARTER_KEYS: Record<string, string> = { Box: "tpl.box", "Row house": "tpl.rowHouse", "Sunset block": "tpl.sunsetBlock", Townhouse: "tpl.townhouse", "Car model": "tpl.car", Dresser: "tpl.dresser" };

/** an example's saved model: the text itself, or (for a big one) loaded when it's opened, so it stays out of the app's first download */
export type ExampleData = string | (() => Promise<string>);
export const exampleText = (d: ExampleData): Promise<string> => (typeof d === "string" ? Promise.resolve(d) : d());

export const EXAMPLES: { name: string; about: string; thumb: string; data: ExampleData }[] = [
  { name: "Townhouse", about: "A two-storey townhouse with its fixtures: open it, walk through, take it apart", thumb: townhouseThumb, data: townhouse },
  // 3.4 MB of SubD panels: its own chunk, fetched when it's opened (built by examples/car_model_build.mjs)
  // a woodworking project: every board a named part (the cut list, diagrams and labels come from it); built by
  // examples/dresser_build.mjs
  { name: "Dresser", about: "A rustic pine chest of seven drawers, every board a part: pull a drawer out, or make its cut list", thumb: dresserThumb, data: () => import("../../examples/dresser.sketchcraft?raw").then((m) => m.default) },
  { name: "Car model", about: "A sedan made of SubD panels: hood, fenders, doors, roof, trunk, bumpers. Open a panel to reshape it", thumb: carThumb, data: () => import("../../examples/car_model.sketchcraft?raw").then((m) => m.default) },
];
