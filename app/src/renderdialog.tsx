// The Render dialog: quality, size, sun and light settings, and the progressive render.
import { useEffect, useRef, useState } from "react";
import { exec } from "./engine";
import { savedSettings } from "./skins";
import { pickSave, pickBlender } from "./files";
import { blenderArg, blenderProblem, blenderState, locateBlender, type BlenderState } from "./blenderpath";
import type { Cam } from "./Viewport";
import { SheetHead, useEscapeToClose } from "./sheet";
import { useLocale } from "./locale";

/** Render settings past quality and sun (the dialog's "More settings"). */
interface RenderSettings {
  size: string;
  width: number;
  height: number;
  ev: number;
  sun: number;
  sky: number;
  warmth: number;
  bounces: number;
  backdrop: "sky" | "color";
  backdropColor: string;
  ground: boolean;
  groundColor: string;
  denoise: boolean;
}
const RENDER_DEFAULTS: RenderSettings = { size: "quality", width: 1920, height: 1080, ev: 0, sun: 2.4, sky: 1, warmth: 0, bounces: 6, backdrop: "sky", backdropColor: "#ffffff", ground: true, groundColor: "#94948c", denoise: true };
const RENDER_SIZES: { id: string; label: string; w?: number; h?: number }[] = [
  { id: "quality", label: "render.size.quality" },
  { id: "hd", label: "render.size.hd", w: 1920, h: 1080 },
  { id: "4k", label: "render.size.4k", w: 3840, h: 2160 },
  { id: "square", label: "render.size.square", w: 2048, h: 2048 },
  { id: "portrait", label: "render.size.portrait", w: 1080, h: 1350 },
  { id: "custom", label: "render.size.custom" },
];
const clampSize = (n: number) => Math.max(16, Math.min(4096, Math.round(Number.isFinite(n) ? n : 1024)));

/** Photoreal render of the current view: quality, sun, then save. */
/** More settings: remembered between renders on this computer. */
function useRenderSettings() {
  const [adv, setAdvRaw] = useState<RenderSettings>(() => {
    return savedSettings("sketchcraft.render", RENDER_DEFAULTS, { size: RENDER_SIZES.map((s) => s.id), backdrop: ["sky", "color"] });
  });
  const setAdv = (patch: Partial<RenderSettings>) =>
    setAdvRaw((a) => {
      const n = { ...a, ...patch };
      try {
        localStorage.setItem("sketchcraft.render", JSON.stringify(n));
      } catch {}
      return n;
    });
  return { adv, setAdv };
}

/** The sun for a render: placed for this view, set by hand, or the real sun at a date and time. */
function useSun() {
  const [sunMode, setSunMode] = useState<"view" | "manual" | "real">("view");
  const [az, setAz] = useState(200);
  const [alt, setAlt] = useState(35);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [minutes, setMinutes] = useState(15 * 60);
  const [real, setReal] = useState<{ azimuth: number; altitude: number; located: boolean; lon: number } | null>(null);
  // this Mac's clock offset on that date (daylight saving included); used when
  // the site is in roughly the same timezone, else the engine guesses from longitude
  const localOffset = -new Date(`${date}T12:00:00`).getTimezoneOffset() / 60;
  const offsetFor = (lon: number | undefined) => (lon != null && Math.abs(lon / 15 - localOffset) < 1.6 ? { utc_offset: localOffset } : {});
  const clock = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const clock12 = `${((Math.floor(minutes / 60) + 11) % 12) + 1}:${String(minutes % 60).padStart(2, "0")} ${minutes < 720 ? "am" : "pm"}`;
  useEffect(() => {
    if (sunMode !== "real") return;
    let live = true;
    (async () => {
      // first ask where the site is, then where the sun is on its clock
      const probe = await exec({ cmd: "sun", date, time: clock });
      if (!probe.ok) return;
      const r = await exec({ cmd: "sun", date, time: clock, ...offsetFor(probe.lon as number) });
      if (live && r.ok) setReal(r as unknown as { azimuth: number; altitude: number; located: boolean; lon: number });
    })();
    return () => {
      live = false;
    };
  }, [sunMode, date, clock]);
  const sunDown = sunMode === "real" && real != null && real.altitude < 1;
  return { sunMode, setSunMode, az, setAz, alt, setAlt, date, setDate, minutes, setMinutes, real, clock, clock12, sunDown, offsetFor };
}

const compassOf = (a: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((a % 360) + 360) % 360 / 45) % 8];

/** The Sun choices: which sun, and its direction, height, date or time. */
function SunControls({ sun, busy }: { sun: ReturnType<typeof useSun>; busy: boolean }) {
  const { t } = useLocale();
  const { sunMode, setSunMode, az, setAz, alt, setAlt, date, setDate, minutes, setMinutes, real, clock12, sunDown } = sun;
  const compass = compassOf(az);
  return (
    <>
        <div className="seg" role="radiogroup" aria-label={t("render.sun")}>
          {([["view", "render.sun.view", "render.sun.view.tip"], ["manual", "render.sun.manual", "render.sun.manual.tip"], ["real", "render.sun.real", "render.sun.real.tip"]] as const).map(([id, label, tip]) => (
            <button key={id} className={sunMode === id ? "on" : ""} onClick={() => setSunMode(id)} title={t(tip)} disabled={busy}>
              {t(label)}
            </button>
          ))}
        </div>
        {sunMode === "manual" && (
          <label className="field">
            <span>{t("render.sun.from").replace("{compass}", () => String(compass))}</span>
            <input type="range" min={0} max={359} value={az} onChange={(e) => setAz(Number(e.target.value))} />
          </label>
        )}
        {sunMode !== "real" && (
          <label className="field">
            <span>{t("render.sun.height").replace("{alt}", () => String(String(alt)))}</span>
            <input type="range" min={5} max={85} value={alt} onChange={(e) => setAlt(Number(e.target.value))} />
          </label>
        )}
        {sunMode === "real" && (
          <>
            <label className="field">
              <span>{t("render.date")}</span>
              <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <label className="field">
              <span>{t("render.time").replace("{clock}", () => String(clock12))}</span>
              <input type="range" min={5 * 60} max={21 * 60} step={15} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
            </label>
            <span className={`muted small${sunDown ? " warn" : ""}`}>
              {real == null
                ? t("render.sun.finding")
                : sunDown
                  ? t("render.sun.down")
                  : t("render.sun.at").replace("{compass}", () => String(compassOf(real.azimuth))).replace("{alt}", () => String(String(Math.round(real.altitude))))}
              {real && !real.located && t("render.sun.noLoc")}
            </span>
          </>
        )}
    </>
  );
}

/** The "More settings" fieldset: size, light, background and ground. */
function MoreSettings({ adv, setAdv, busy }: { adv: RenderSettings; setAdv: (patch: Partial<RenderSettings>) => void; busy: boolean }) {
  const { t } = useLocale();
  return (
      <fieldset className="render-more" disabled={busy}>
        <label className="field">
          <span>{t("render.size")}</span>
          <select value={adv.size} onChange={(e) => setAdv({ size: e.target.value })}>
            {RENDER_SIZES.map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.label)}
              </option>
            ))}
          </select>
        </label>
        {adv.size === "custom" && (
          <div className="row gap">
            <label className="field">
              <span>{t("render.width")}</span>
              <input type="number" min={16} max={4096} value={adv.width} onChange={(e) => setAdv({ width: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>{t("render.height")}</span>
              <input type="number" min={16} max={4096} value={adv.height} onChange={(e) => setAdv({ height: Number(e.target.value) })} />
            </label>
          </div>
        )}
        <label className="field" title={t("render.ev.tip")}>
          <span>{t("render.ev").replace("{ev}", () => String(`${adv.ev > 0 ? "+" : ""}${adv.ev.toFixed(1)}`))}</span>
          <input type="range" min={-3} max={3} step={0.1} value={adv.ev} onChange={(e) => setAdv({ ev: Number(e.target.value) })} />
        </label>
        <label className="field" title={t("render.sunlight.tip")}>
          <span>{t("render.sunlight").replace("{v}", () => String(adv.sun.toFixed(1)))}</span>
          <input type="range" min={0} max={8} step={0.1} value={adv.sun} onChange={(e) => setAdv({ sun: Number(e.target.value) })} />
        </label>
        <label className="field" title={t("render.sky.tip")}>
          <span>{t("render.sky").replace("{v}", () => String(adv.sky.toFixed(1)))}</span>
          <input type="range" min={0} max={4} step={0.1} value={adv.sky} onChange={(e) => setAdv({ sky: Number(e.target.value) })} />
        </label>
        <label className="field" title={t("render.warmth.tip")}>
          <span>{t("render.warmth").replace("{w}", () => String(t(adv.warmth < -0.15 ? "render.warmth.cool" : adv.warmth > 0.15 ? "render.warmth.warm" : "render.warmth.daylight")))}</span>
          <input type="range" min={-1} max={1} step={0.05} value={adv.warmth} onChange={(e) => setAdv({ warmth: Number(e.target.value) })} />
        </label>
        <label className="field" title={t("render.bounces.tip")}>
          <span>{t("render.bounces").replace("{n}", () => String(String(adv.bounces)))}</span>
          <input type="range" min={1} max={12} step={1} value={adv.bounces} onChange={(e) => setAdv({ bounces: Number(e.target.value) })} />
        </label>
        <div className="field">
          <span>{t("render.background")}</span>
          <div className="row gap">
            <div className="seg">
              <button className={adv.backdrop === "sky" ? "on" : ""} onClick={() => setAdv({ backdrop: "sky" })}>
                {t("render.bg.sky")}
              </button>
              <button className={adv.backdrop === "color" ? "on" : ""} onClick={() => setAdv({ backdrop: "color" })} title={t("render.bg.color.tip")}>
                {t("render.bg.color")}
              </button>
            </div>
            {adv.backdrop === "color" && <input type="color" aria-label={t("render.bg.colorAria")} value={adv.backdropColor} onChange={(e) => setAdv({ backdropColor: e.target.value })} />}
          </div>
        </div>
        <div className="field">
          <span>{t("render.ground")}</span>
          <div className="row gap">
            <label className="field check">
              <input type="checkbox" checked={adv.ground} onChange={(e) => setAdv({ ground: e.target.checked })} /> {t("render.ground.show")}
            </label>
            {adv.ground && <input type="color" aria-label={t("render.ground.colorAria")} value={adv.groundColor} onChange={(e) => setAdv({ groundColor: e.target.value })} />}
          </div>
        </div>
        <label className="field check" title={t("render.denoise.tip")}>
          <input type="checkbox" checked={adv.denoise} onChange={(e) => setAdv({ denoise: e.target.checked })} /> {t("render.denoise")}
        </label>
        <button className="btn small ghost" onClick={() => setAdv(RENDER_DEFAULTS)}>
          {t("render.reset")}
        </button>
      </fieldset>
  );
}

export function RenderDialog({ camera, aspect, name, onClose, onToast, startBlender }: { camera: () => Cam; aspect: number; name: string; onClose: () => void; onToast: (t: string, bad?: boolean) => void; /** File › Render with Blender…: start Blender as the window opens */ startBlender?: boolean }) {
  const { t } = useLocale();
  const QUALITY = [
    { id: "preview", label: t("render.q.preview"), samples: 16, long: 960, about: t("render.q.preview.about") },
    { id: "good", label: t("render.q.good"), samples: 64, long: 1600, about: t("render.q.good.about") },
    { id: "final", label: t("render.q.final"), samples: 256, long: 2400, about: t("render.q.final.about") },
  ];
  const [q, setQ] = useState("preview");
  const { adv, setAdv } = useRenderSettings();
  const [more, setMore] = useState(false);
  const sun = useSun();
  const { sunMode, offsetFor, real, date, clock, az, alt, sunDown } = sun;
  const [busy, setBusy] = useState(false);
  const [img, setImg] = useState<string | null>(null);
  const [secs, setSecs] = useState<number | null>(null);
  const cam = useRef(camera());
  // renders sharpen in passes: a rough picture in a moment, finer each pass
  const stopRef = useRef(false);
  const [progress, setProgress] = useState<{ done: number; goal: number } | null>(null);
  const go = async (more = false) => {
    const preset = QUALITY.find((x) => x.id === q)!;
    const size = RENDER_SIZES.find((x) => x.id === adv.size);
    const [w, h] =
      adv.size === "custom"
        ? [clampSize(adv.width), clampSize(adv.height)]
        : size?.w
          ? [size.w, size.h]
          : aspect >= 1
            ? [preset.long, Math.round(preset.long / aspect)]
            : [Math.round(preset.long * aspect), preset.long];
    const look = {
      bounces: adv.bounces,
      exposure: Math.pow(2, adv.ev),
      sun_strength: adv.sun,
      sky_strength: adv.sky,
      warmth: adv.warmth,
      denoise: adv.denoise,
      ground: adv.ground,
      ground_color: adv.groundColor,
      ...(adv.backdrop === "color" ? { background: adv.backdropColor } : {}),
    };
    stopRef.current = false;
    setViaBlender(false);
    setBusy(true);
    const sun = sunMode === "real" ? { date, time: clock, ...offsetFor(real?.lon) } : sunMode === "manual" ? { sun_azimuth: az, sun_altitude: alt } : { sun_altitude: alt };
    const t0 = performance.now();
    // the goal: this quality's samples (on top of what's there, for "more")
    const goal = (more && progress ? progress.done : 0) + preset.samples;
    let per = 1;
    let base = -1;
    while (!stopRef.current) {
      const r = await exec({ cmd: "photoreal", width: w, height: h, samples: per, progressive: true, camera: cam.current, ...sun, ...look });
      if (!r.ok) {
        onToast(r.error ?? t("render.failed"), true);
        break;
      }
      const spp = r.spp as number;
      // a fresh start or carrying on from an earlier render of the same view
      if (base < 0) base = more ? 0 : spp - per;
      const done = spp - base;
      setImg(r.data as string);
      setSecs((performance.now() - t0) / 1000);
      setProgress({ done, goal });
      if (done >= goal) break;
      // bigger passes as it goes (fewer round trips), never past the goal
      per = Math.max(1, Math.min(16, goal - done, Math.max(2, done)));
    }
    setBusy(false);
  };
  // Blender (#318): the same view, size, quality and sun, rendered by Blender's Cycles in the background
  const [blender, setBlender] = useState<BlenderState | null>(null);
  // what went wrong with Blender, shown here beside Locate Blender… (not only in a toast)
  const [blenderErr, setBlenderErr] = useState<string | null>(null);
  // `candidate`: a path just picked, tried before it is remembered
  const loadBlender = async (candidate?: string) => {
    const st = blenderState(await exec({ cmd: "blender_info", ...(candidate ? { blender: candidate } : blenderArg()) }));
    setBlender(st);
    setBlenderErr(st.found ? null : blenderProblem(st, t("render.blender.missing")));
    return st;
  };
  useEffect(() => {
    void loadBlender();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const locate = async (kind: "file" | "folder") => {
    const st = await locateBlender(() => pickBlender(kind), (p) => loadBlender(p));
    if (st?.found)onToast(t("render.blender.located").replace("{version}", () => String(st.version ?? "Blender")));
  };
  // File › Render with Blender…: once we know whether Blender is there, start it (or say it's missing)
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!startBlender || blender == null || autoStarted.current) return;
    autoStarted.current = true;
    void goBlender();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startBlender, blender]);
  const [viaBlender, setViaBlender] = useState(false);
  const goBlender = async () => {
    if (!blender?.found) {
      const why = blenderProblem(blender ?? { found: false }, t("render.blender.missing"));
      setBlenderErr(why);
      return onToast(why, true);
    }
    setBlenderErr(null);
    const preset = QUALITY.find((x) => x.id === q)!;
    const size = RENDER_SIZES.find((x) => x.id === adv.size);
    const [w, h] =
      adv.size === "custom"
        ? [clampSize(adv.width), clampSize(adv.height)]
        : size?.w
          ? [size.w, size.h]
          : aspect >= 1
            ? [preset.long, Math.round(preset.long / aspect)]
            : [Math.round(preset.long * aspect), preset.long];
    const samples = { preview: 32, good: 128, final: 512 }[preset.id as "preview" | "good" | "final"] ?? 64;
    const sunArgs = sunMode === "real" ? { date, time: clock, ...offsetFor(real?.lon) } : sunMode === "manual" ? { sun_azimuth: az, sun_altitude: alt } : { sun_altitude: alt };
    const started = await exec({ cmd: "render_blender", width: w, height: h, samples, camera: cam.current, exposure: Math.pow(2, adv.ev), denoise: adv.denoise, ground: adv.ground, ground_color: adv.groundColor, ...(adv.backdrop === "color" ? { background: adv.backdropColor } : {}), ...sunArgs, ...blenderArg() });
    if (!started.ok) {
      const why = started.error ?? t("render.failed");
      setBlenderErr(why);
      return onToast(why, true);
    }
    stopRef.current = false;
    setViaBlender(true);
    setBusy(true);
    setProgress({ done: 0, goal: samples });
    const t0 = performance.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 500));
      if (stopRef.current) {
        await exec({ cmd: "blender_stop" });
        break;
      }
      const s = await exec({ cmd: "blender_status" });
      if (!s.ok) break;
      setSecs((performance.now() - t0) / 1000);
      if (typeof s.sample === "number" && typeof s.samples === "number" && s.samples > 0) setProgress({ done: s.sample as number, goal: s.samples as number });
      if (s.running) continue;
      if (typeof s.image === "string") {
        setImg(s.image);
        setProgress({ done: samples, goal: samples });
      } else {
        const why = String(s.error ?? t("render.failed"));
        setBlenderErr(why);
        onToast(why, true);
      }
      break;
    }
    setBusy(false);
  };
  const save = async () => {
    if (!img) return;
    const path = await pickSave(`${name} render.png`, "png", t("render.savePng"));
    if (!path) return;
    const r = await exec({ cmd: "save_image", path, data: img });
    if (r.ok) onToast(t("render.saved").replace("{file}", () => String(String(path.split("/").pop()))));
  };
  const dismiss = () => {
    stopRef.current = true;
    onClose();
  };
  useEscapeToClose(dismiss);
  return (
    <div className="sheet-backdrop" onClick={dismiss}>
      <div className={`sheet render-dlg${more ? " more" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t("render.title")}>
        <SheetHead title={t("render.title")} note={t("render.note")} />
        <div className="render-view">
          {img ? <img src={img} alt={t("render.alt")} /> : <div className="render-empty">{busy ? t("render.starting") : t("render.empty")}</div>}
          {progress && (
            <div className="render-progress" aria-live="polite">
              <i style={{ width: `${Math.min(100, (progress.done / progress.goal) * 100)}%` }} />
              <span>
                {t("render.progress").replace("{state}", () => String(busy ? t("render.sharpening") : progress.done >= progress.goal ? t("render.done") : t("render.stopped"))).replace("{done}", () => String(String(progress.done))).replace("{goal}", () => String(String(progress.goal)))}{secs != null ? ` · ${secs.toFixed(1)} s` : ""}
              </span>
            </div>
          )}
        </div>
        <div className="render-controls">
          <div className="seg">
            {QUALITY.map((x) => (
              <button key={x.id} className={q === x.id ? "on" : ""} onClick={() => setQ(x.id)} title={x.about} disabled={busy}>
                {x.label}
              </button>
            ))}
          </div>
          <SunControls sun={sun} busy={busy} />
          <button className="btn small ghost render-more-toggle" onClick={() => setMore((m) => !m)} aria-expanded={more}>
            {more ? "▾" : "▸"} {t("render.more")}
          </button>
          {more && <MoreSettings adv={adv} setAdv={setAdv} busy={busy} />}
          {blender && (blenderErr || blender.path) && (
            <div className={`render-blender${blenderErr ? " bad" : ""}`}>
              {blenderErr ? (
                <span role="alert" className="render-blender-error">
                  {blenderErr}
                </span>
              ) : (
                <span className="muted small render-blender-at" title={blender.version}>
                  {t("render.blender.at").replace("{path}", () => String(blender.path))}
                </span>
              )}
              <span className="row gap render-blender-pick">
                <button className="btn small ghost" onClick={() => void locate("file")} disabled={busy}>
                  {blenderErr ? t("render.blender.locate") : t("render.blender.change")}
                </button>
                <button className="btn small ghost" onClick={() => void locate("folder")} disabled={busy} title={t("render.blender.folder.tip")}>
                  {t("render.blender.folder")}
                </button>
              </span>
            </div>
          )}
          <div className="row gap">
            {busy ? (
              <button className="btn small" onClick={() => (stopRef.current = true)} title={t("render.stop.tip")}>
                {t("render.stop")}
              </button>
            ) : (
              <>
                <button className="btn small" onClick={() => go(false)} disabled={sunDown}>
                  {img ? t("render.again") : t("render.go")}
                </button>
                <button className="btn small ghost" onClick={() => void goBlender()} disabled={sunDown || blender == null} title={blender?.found ? t("render.blender.tip").replace("{version}", () => String(blender.version ?? "Blender")) : blenderProblem(blender ?? { found: false }, t("render.blender.missing"))}>
                  {t("render.blender")}
                </button>
                {img && progress && !viaBlender && (
                  <button className="btn small ghost" onClick={() => go(true)} disabled={sunDown} title={t("render.sharpen.tip")}>
                    {t("render.sharpen")}
                  </button>
                )}
              </>
            )}
            <button className="btn small ghost" onClick={save} disabled={!img || busy}>
              {t("render.savePngBtn")}
            </button>
            <button
              className="btn small ghost"
              onClick={() => {
                stopRef.current = true;
                onClose();
              }}
            >
              {t("cut.close")}
            </button>

          </div>
        </div>
      </div>
    </div>
  );
}
