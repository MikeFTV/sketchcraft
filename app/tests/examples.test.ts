import { expect, it } from "vitest";
import { EXAMPLES, exampleText } from "../src/templates";

it("bundles each example as a model in the current format, with a picture", async () => {
  expect(EXAMPLES.map((x) => x.name)).toEqual(expect.arrayContaining(["Townhouse", "Car model", "Dresser"]));
  for (const x of EXAMPLES) {
    const m = JSON.parse(await exampleText(x.data));
    expect(m.format, x.name).toBeTruthy();
    expect(Object.keys(m.faces).length, x.name).toBeGreaterThan(0);
    expect(x.thumb, x.name).toBeTruthy();
  }
});

it("ships the car without any make's name in it", async () => {
  const car = EXAMPLES.find((x) => x.name === "Car model")!;
  expect(typeof car.data).toBe("function"); // fetched when opened, not in the first download
  expect(await exampleText(car.data)).not.toMatch(/lexus|is ?300|toyota|altezza/i);
});

it("ships the dresser as a woodworking project: a case and seven drawers, each a group of named boards", async () => {
  const d = EXAMPLES.find((x) => x.name === "Dresser")!;
  const m = JSON.parse(await exampleText(d.data));
  const groups = Object.values(m.groups) as { name: string; parent?: number }[];
  const named = (n: string) => groups.filter((g) => g.name === n);
  expect(named("Dresser")).toHaveLength(1);
  expect(named("Case")).toHaveLength(1);
  for (let i = 1; i <= 7; i++) expect(named(`Drawer ${i}`), `Drawer ${i}`).toHaveLength(1);
  expect(groups.filter((g) => / front$/.test(g.name))).toHaveLength(7);
});
