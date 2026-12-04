// Typing a size with a hardware keyboard on Android and ChromeOS (#489).
// The Value box normally takes keys natively. In the Android WebView a hardware key can arrive as key "Unidentified"
// (keyCode 229, the IME's), or the box can fail to take focus, so the digit never lands. These helpers read such a
// key by its physical position (`code`) so the box can be edited directly.

type KeyLike = Pick<KeyboardEvent, "key" | "code" | "shiftKey"> & { keyCode?: number };

/** the keyboard events that carry no character of their own (an IME has them) */
export function isOpaqueKey(e: { key: string; keyCode?: number }): boolean {
  return e.key === "Unidentified" || e.key === "Process" || e.keyCode === 229;
}

/** an Android WebView (also the Chromebook's Android layer), by its user agent */
export const isAndroidUA = (ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent) => /Android/i.test(ua);

const SHIFTED_DIGIT = ")!@#$%^&*(";
const PUNCT: Record<string, [string, string?]> = {
  Comma: [","], Period: ["."], NumpadDecimal: ["."], Minus: ["-"], NumpadSubtract: ["-"], Slash: ["/"], NumpadDivide: ["/"],
  Quote: ["'", '"'], BracketLeft: ["["], BracketRight: ["]"], Space: [" "], Equal: ["="], NumpadAdd: ["+"], Backslash: ["\\"],
};

/** What a key means for the Value box: a character to add, "Backspace", "Enter", or null for anything else. */
export function typedToken(e: KeyLike): string | null {
  if (e.key === "Backspace" || e.code === "Backspace") return "Backspace";
  if (e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter") return "Enter";
  if (!isOpaqueKey(e) && e.key.length === 1) return e.key;
  // by the physical key
  let m = /^(Digit|Numpad)([0-9])$/.exec(e.code);
  if (m) return e.shiftKey && m[1] === "Digit" ? SHIFTED_DIGIT[Number(m[2])] : m[2];
  m = /^Key([A-Z])$/.exec(e.code);
  if (m) return e.shiftKey ? m[1] : m[1].toLowerCase();
  const p = PUNCT[e.code];
  if (p) return e.shiftKey && p[1] ? p[1] : p[0];
  return null;
}

/** The Value box's text after a key: a character is added, Backspace takes the last one off. */
export function editTyped(prev: string, token: string): string {
  return token === "Backspace" ? prev.slice(0, -1) : token === "Enter" ? prev : prev + token;
}
