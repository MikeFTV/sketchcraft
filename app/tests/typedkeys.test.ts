import { describe, expect, it } from "vitest";
import { editTyped, isAndroidUA, isOpaqueKey, typedToken } from "../src/typedkeys";

const ev = (o: { key: string; code?: string; shiftKey?: boolean; keyCode?: number }) => ({ code: "", shiftKey: false, ...o });

describe("typedToken (#489)", () => {
  it("takes a normal key's own character", () => {
    expect(typedToken(ev({ key: "6", code: "Digit6" }))).toBe("6");
    expect(typedToken(ev({ key: ",", code: "Comma" }))).toBe(",");
    expect(typedToken(ev({ key: "Backspace", code: "Backspace" }))).toBe("Backspace");
    expect(typedToken(ev({ key: "Enter", code: "Enter" }))).toBe("Enter");
  });
  it("reads an Android hardware key that says Unidentified by its physical key", () => {
    const u = (code: string, shiftKey = false) => typedToken(ev({ key: "Unidentified", keyCode: 229, code, shiftKey }));
    expect(u("Digit6")).toBe("6");
    expect(u("Numpad4")).toBe("4");
    expect(u("Comma")).toBe(",");
    expect(u("Period")).toBe(".");
    expect(u("NumpadDecimal")).toBe(".");
    expect(u("Minus")).toBe("-");
    expect(u("Quote")).toBe("'");
    expect(u("Quote", true)).toBe('"');
    expect(u("KeyM")).toBe("m");
    expect(u("Backspace")).toBe("Backspace");
    expect(u("NumpadEnter")).toBe("Enter");
  });
  it("gives nothing for a key with no meaning here", () => {
    expect(typedToken(ev({ key: "Unidentified", keyCode: 229, code: "" }))).toBeNull(); // a soft keyboard's key: left to the input
    expect(typedToken(ev({ key: "ArrowLeft", code: "ArrowLeft" }))).toBeNull();
    expect(typedToken(ev({ key: "Shift", code: "ShiftLeft" }))).toBeNull();
  });
  it("tells the IME's keys apart and the Android user agent", () => {
    expect(isOpaqueKey({ key: "Process" })).toBe(true);
    expect(isOpaqueKey({ key: "a", keyCode: 229 })).toBe(true);
    expect(isOpaqueKey({ key: "a", keyCode: 65 })).toBe(false);
    expect(isAndroidUA("Mozilla/5.0 (Linux; Android 13; Pixel) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36")).toBe(true);
    expect(isAndroidUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120")).toBe(false);
  });
});

describe("editTyped", () => {
  it("adds characters and Backspace takes one off", () => {
    expect(editTyped("60", "0")).toBe("600");
    expect(editTyped("600,4", "Backspace")).toBe("600,");
    expect(editTyped("", "Backspace")).toBe("");
  });
});
