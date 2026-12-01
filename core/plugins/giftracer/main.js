// Trace a GIF (#361). Pick an animated GIF; the engine reads its frames (gif_frames), and each becomes a see-through,
// locked board on the drawing plane. The flipbook bar (in the app) finds the frames by these names, so a saved model
// brings it all back:
//
//   board group   "Frame N board (D ms)"  on tag "Board N"   (D: how long the frame shows, in milliseconds)
//   tracing group "Frame N"               on tag "Frame N"   (made by the flipbook bar when you start tracing it)
//
// Only the first frame's board shows when the import is done.

const MAX_FRAMES = 120;
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Bytes (a Uint8Array) as base64: the worker has no Buffer, and btoa on a big string is slow. */
function toBase64(bytes) {
  const parts = [];
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const a = bytes[i], b = i + 1 < n ? bytes[i + 1] : 0, c = i + 2 < n ? bytes[i + 2] : 0;
    parts.push(B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + (i + 1 < n ? B64[((b & 15) << 2) | (c >> 6)] : "=") + (i + 2 < n ? B64[c & 63] : "="));
  }
  return parts.join("");
}

const boardName = (n, ms) => "Frame " + n + " board (" + ms + " ms)";
const boardTag = (n) => "Board " + n;

/** The four corners of a board `w` wide and `h` tall, centered on the origin, on the front (the X-Z plane) or the side (Y-Z). */
function corners(plane, w, h) {
  return plane === "side"
    ? { pts: [[0, -w / 2, 0], [0, w / 2, 0], [0, w / 2, h], [0, -w / 2, h]], project: [-1, 0, 0] }
    : { pts: [[-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, 0, h], [-w / 2, 0, h]], project: [0, 1, 0] };
}

sketchcraft.command("trace-gif", async (ctx) => {
  const f = await ctx.pickFile({ title: "Trace a GIF", accept: ["gif"], sample: "dancing-bird.gif", text: "Pick an animated GIF. Each of its frames becomes a see-through, locked board for you to trace over." });
  if (!f) return;
  ctx.progress("Reading " + f.name + "…");
  const r = await ctx.run({ cmd: "gif_frames", data: toBase64(f.bytes) });
  if (!r || !r.ok) return ctx.toast((r && r.error) || "Couldn't read that GIF.");
  const frames = r.frames;
  const a = await ctx.ask({
    title: "Trace a GIF",
    text: f.name + ": " + frames.length + " frame" + (frames.length === 1 ? "" : "s") + ", " + r.width + " × " + r.height + " pixels.",
    ok: "Make the boards",
    fields: [
      { id: "width", label: "Board width", type: "length", value: 2, min: 0.05, max: 100 },
      { id: "plane", label: "Plane", type: "choice", options: ["Front", "Side"], value: "Front" },
    ],
  });
  if (!a) return;
  const plane = a.plane === "Side" ? "side" : "front";
  const w = a.width;
  const h = (w * r.height) / r.width;
  const base = String(f.name || "gif").replace(/\.[^.]+$/, "").slice(0, 40);
  const info = await ctx.run({ cmd: "info" });
  if (info && info.ok && JSON.stringify(info.groups || []).indexOf("Frame 1 board (") >= 0) return ctx.toast("This model already has a flipbook. Delete its Frame boards first, or start a new model.");
  const c = corners(plane, w, h);
  const n = Math.min(frames.length, MAX_FRAMES);
  for (let i = 0; i < n; i++) {
    ctx.progress("Frame " + (i + 1) + " of " + n, i / n);
    const fr = frames[i];
    const num = i + 1;
    const mat = "Flipbook " + base + " " + num;
    const g = await ctx.run({ cmd: "begin_group", name: boardName(num, fr.delay_ms) });
    await ctx.run({ cmd: "polygon", points: c.pts });
    await ctx.run({ cmd: "end_group" });
    const gid = g && g.group;
    if (gid === undefined || gid === null) return ctx.toast("Couldn't make frame " + num + ".");
    await ctx.run({ cmd: "texture", name: mat, data: fr.data, width: w, height: h, project: c.project, origin: c.pts[0] });
    await ctx.run({ cmd: "paint", ids: [gid], material: mat });
    await ctx.run({ cmd: "opacity", material: mat, value: 0.5 });
    await ctx.run({ cmd: "tag", ids: [gid], tag: boardTag(num) });
    await ctx.run({ cmd: "lock", ids: [gid] });
    // one board shows at a time
    if (num > 1) await ctx.run({ cmd: "tag_visible", tag: boardTag(num), visible: false });
  }
  ctx.show({
    title: "Trace a GIF",
    text:
      n + " frame" + (n === 1 ? "" : "s") + " from " + f.name + " are on boards, and the flipbook bar is at the bottom of the model: step with ◀ ▶, Play, and turn on onion skin to see the frame before. " +
      "Trace each one with Line, Arc, Freehand or Curve; Copy frame → next starts the next frame from this one. File › Export › Flipbook… writes a GIF or an MP4." +
      (frames.length > n ? " The first " + MAX_FRAMES + " frames were used." : ""),
  });
});

if (typeof module !== "undefined" && module.exports) module.exports = { toBase64, boardName, boardTag, corners };
