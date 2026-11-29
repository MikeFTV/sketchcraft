// Hardening for 0.3.12 (R0312-A03): words from a file, a plugin or the person (a tag, a group, a file name) are put into
// translated sentences with .replace("{name}", ...). Given as a string, "$&", "$'" and "$`" in those words are
// replacement patterns and rewrite the sentence around them; given as a function, the words are taken as they are.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../src");
const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : /\.(ts|tsx)$/.test(d.name) ? [path.join(dir, d.name)] : []));

describe("filling a sentence's {placeholders}", () => {
  it("a function keeps $& and $' as they are; a string would not", () => {
    const sentence = 'Select all on tag "{tag}"';
    const name = "Walls$'(END) $&";
    expect(sentence.replace("{tag}", () => name)).toBe(`Select all on tag "Walls$'(END) $&"`);
    expect(sentence.replace("{tag}", name)).not.toBe(`Select all on tag "Walls$'(END) $&"`);
  });

  it('every .replace("{x}", ...) and .replace(`{${k}}`, ...) in the app gives its value as a function', () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const text = fs.readFileSync(f, "utf8");
      // the value is a plain expression (not "() =>") right after the placeholder; a few app-made values (its own
      // version number) are allowed by name
      // a literal "{x}", or one built from a variable (`{${k}}`); replace or replaceAll
      for (const m of text.matchAll(/\.replace(?:All)?\(\s*(?:["'`]\{\w+\}["'`]|`\{\$\{\w+\}\}`)\s*,(?!\s*\(\)\s*=>)\s*([^)\n]{0,60})/g)) {
        if (/^String\(await getVersion\(/.test(m[1])) continue;
        bad.push(`${path.relative(SRC, f)}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
