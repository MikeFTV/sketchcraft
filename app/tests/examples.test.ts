import { expect, it } from "vitest";
import { EXAMPLES, exampleText } from "../src/templates";

it("bundles each example as a model in the current format, with a picture", async () => {
  expect(EXAMPLES.map((x) => x.name)).toEqual(expect.arrayContaining(["Townhouse", "Car model"]));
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
