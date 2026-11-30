import { describe, expect, it } from "vitest";
import updater from "../src/updater.tsx?raw";
import lib from "../src-tauri/src/lib.rs?raw";

describe("the updater relaunch and the open-file hand-off", () => {
  it("closes the hand-off listener before it relaunches", () => {
    const close = updater.indexOf('invoke("handoff_close")');
    const relaunch = updater.indexOf("await relaunch()");
    expect(close).toBeGreaterThan(0);
    expect(relaunch).toBeGreaterThan(close);
  });
  it("the Rust side has the command, and closes the listener on exit", () => {
    expect(lib).toMatch(/fn handoff_close\(/);
    expect(lib).toMatch(/generate_handler!\[[^\]]*handoff_close/);
    expect(lib).toMatch(/RunEvent::Exit[\s\S]{0,300}g\.0\.close\(\)/);
  });
  it("the endpoint follows the document (default_doc, which honours SKETCHCRAFT_DOC), with no skip", () => {
    expect(lib).toMatch(/endpoint_for\(handoff::endpoint_dir\(\), &sketchcraft::live::default_doc\(\)\)/);
  });
});
