// An effect may return nothing or a cleanup function. One written `useEffect(() => el.current?.scrollIntoView(...))`
// returns whatever the call gives: newer Chromium (WebView2 158) gives scrollIntoView a Promise, React called it as a
// cleanup, and the AI box crashed the window on its first answer. Calls other than state setters need braces.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "..", "src");

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [p] : [];
  });

describe("effects return nothing or a cleanup", () => {
  it("no expression-bodied effect returns a call's value", () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const s = fs.readFileSync(f, "utf8");
      for (const m of s.matchAll(/use(?:Layout)?Effect\(\s*\(\)\s*=>\s*(?![{(\s]|void\b)([^,\n]*)/g)) {
        // setX(...) from useState returns undefined; anything else might not
        if (/^set[A-Z]\w*\(/.test(m[1])) continue;
        // subscribe(...) hands back its unsubscribe: a cleanup, as it should
        if (/(^|\.)subscribe\w*\(/i.test(m[1])) continue;
        bad.push(`${f.slice(SRC.length + 1)}: ${m[0].slice(0, 90)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
