// Pick a square of the real world on a map: pan and zoom the map under a square that stays in the middle, size the
// square, or paste a latitude and longitude to go there. Used by a plugin form's "region" field (Map region, #362).
// Tiles are OpenStreetMap's, fetched by the engine (`map_tile`, the person's command; the page itself can't reach the
// web) and kept for the session.

import { useEffect, useRef, useState } from "react";
import { exec } from "./engine";
import { useLocale } from "./locale";
import { formatLength, parseLength } from "./units";
import { parseLatLon } from "./latlon";

export interface Region {
  lat: number;
  lon: number;
  /** meters across */
  size: number;
}

const TILE = 256;
const tiles = new Map<string, string | null>(); // "z/x/y" → data URL, or null while loading / when it failed
/** pickers on screen, re-drawn as tiles arrive */
const listeners = new Set<() => void>();
let inFlight = 0;
const queue: { key: string; z: number; x: number; y: number }[] = [];

/** Fetch tiles a few at a time (OpenStreetMap asks apps not to hammer its servers). */
export function want(z: number, x: number, y: number) {
  const key = `${z}/${x}/${y}`;
  if (tiles.has(key)) return tiles.get(key) ?? null;
  tiles.set(key, null);
  queue.push({ key, z, x, y });
  void pump();
  return null;
}
async function pump() {
  while (inFlight < 4 && queue.length) {
    const t = queue.pop()!; // newest first: what the view shows now
    inFlight++;
    void exec({ cmd: "map_tile", z: t.z, x: t.x, y: t.y })
      .then((r) => {
        if (r.ok && typeof r.data === "string" && r.data.startsWith("data:image/")) tiles.set(t.key, r.data);
        else tiles.set(t.key, "");
      })
      .catch(() => tiles.set(t.key, ""))
      .finally(() => {
        inFlight--;
        for (const f of listeners) f();
        void pump();
      });
  }
}

/** world pixels at zoom z (Web Mercator, as the tiles are drawn) */
const toWorld = (lat: number, lon: number, z: number) => {
  const n = TILE * 2 ** z;
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
};
const fromWorld = (x: number, y: number, z: number) => {
  const n = TILE * 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lat, ((((lon + 180) % 360) + 360) % 360) - 180];
};
/** meters a screen pixel covers at a latitude and zoom */
const metersPerPx = (lat: number, z: number) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
/** the zoom where `size` meters fills about `px` pixels */
const zoomFor = (lat: number, size: number, px: number) => Math.max(3, Math.min(19, Math.round(Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180) * px) / size))));

/**
 * Does the picker load map tiles by itself? Only for SketchCraft's own plugins. The tiles come from OpenStreetMap, so a
 * plugin from elsewhere (which may open this form again and again, at places it picks) gets a grey map until the person
 * clicks "Show the map": their own click, not the plugin's, is what makes the request.
 */
export const tilesLoadByThemselves = (plugin: { builtin: boolean }) => plugin.builtin;

export function RegionPicker({ value, onChange, min = 50, max = 1000, units = "m", autoTiles = true }: { value: Region; onChange: (r: Region) => void; min?: number; max?: number; units?: string; autoTiles?: boolean }) {
  const { t } = useLocale();
  const [mapOn, setMapOn] = useState(autoTiles);
  const W = 420, H = 230;
  const [zoom, setZoom] = useState(() => zoomFor(value.lat, value.size, W * 0.55));
  const [, redraw] = useState(0);
  const [goto, setGoto] = useState("");
  // whole meters (or feet and inches) read better than "300.00 m"
  const label = (m: number) => (units === "m" || units === "cm" || units === "mm" ? `${Math.round(m)} m` : formatLength(m, units));
  const [sizeText, setSizeText] = useState(() => label(value.size));
  const wheel = useRef(0);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [cx, cy] = toWorld(value.lat, value.lon, zoom);
  const side = value.size / metersPerPx(value.lat, zoom); // the square, in pixels
  useEffect(() => setSizeText(label(value.size)), [value.size, units]);
  useEffect(() => {
    const f = () => redraw((v) => v + 1);
    listeners.add(f);
    return () => void listeners.delete(f);
  }, []);

  const n = 2 ** zoom;
  const imgs: { key: string; left: number; top: number; src: string | null }[] = [];
  for (let tx = Math.floor((cx - W / 2) / TILE); tx <= Math.floor((cx + W / 2) / TILE); tx++)
    for (let ty = Math.floor((cy - H / 2) / TILE); ty <= Math.floor((cy + H / 2) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      const x = ((tx % n) + n) % n;
      imgs.push({ key: `${zoom}/${tx}/${ty}`, left: tx * TILE - (cx - W / 2), top: ty * TILE - (cy - H / 2), src: mapOn ? want(zoom, x, ty) : null });
    }

  const move = (x: number, y: number) => {
    const [lat, lon] = fromWorld(x, y, zoom);
    onChange({ ...value, lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  };
  const zoomBy = (d: number) => setZoom((z) => Math.max(3, Math.min(19, z + d)));
  const setSize = (s: number) => {
    const size = Math.max(min, Math.min(max, s));
    onChange({ ...value, size });
    // keep the square a comfortable size in the view
    const px = size / metersPerPx(value.lat, zoom);
    if (px > W * 0.85 || px < W * 0.2) setZoom(zoomFor(value.lat, size, W * 0.55));
  };
  const jump = () => {
    const p = parseLatLon(goto);
    if (!p) return;
    onChange({ ...value, lat: p[0], lon: p[1] });
    setGoto("");
  };

  return (
    <div className="region-picker">
      <div
        className="region-map"
        style={{ width: W, height: H }}
        role="application"
        aria-label={t("region.mapAria")}
        tabIndex={0}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return; // the zoom buttons
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, cx, cy };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) move(d.cx - (e.clientX - d.x), d.cy - (e.clientY - d.y));
        }}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => {
          // a trackpad sends many small steps: a level per mouse-wheel notch's worth (100 px) of them
          wheel.current += e.deltaY;
          if (Math.abs(wheel.current) >= 100) {
            zoomBy(wheel.current < 0 ? 1 : -1);
            wheel.current = 0;
          }
        }}
        onKeyDown={(e) => {
          const step = 40;
          const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
          if (by[e.key]) (e.preventDefault(), move(cx + by[e.key][0], cy + by[e.key][1]));
          else if (e.key === "+" || e.key === "=") zoomBy(1);
          else if (e.key === "-") zoomBy(-1);
          e.stopPropagation();
        }}
      >
        {imgs.map((i) => (i.src ? <img key={i.key} src={i.src} alt="" draggable={false} style={{ left: i.left, top: i.top }} /> : <span key={i.key} className="region-tile-empty" style={{ left: i.left, top: i.top }} />))}
        {/* the map dimmed around the square */}
        <svg className="region-dim" width={W} height={H} aria-hidden="true">
          <path fillRule="evenodd" d={`M0 0H${W}V${H}H0Z M${W / 2 - side / 2} ${H / 2 - side / 2}h${side}v${side}h${-side}Z`} />
        </svg>
        <div className="region-square" style={{ width: side, height: side, left: W / 2 - side / 2, top: H / 2 - side / 2 }}>
          <span>{label(value.size)}</span>
        </div>
        <div className="region-zoom">
          <button type="button" className="btn small ghost" onClick={() => zoomBy(1)} aria-label={t("region.zoomIn")}>
            +
          </button>
          <button type="button" className="btn small ghost" onClick={() => zoomBy(-1)} aria-label={t("region.zoomOut")}>
            −
          </button>
        </div>
        {!mapOn && (
          <button type="button" className="btn small region-show-map" data-action="show-map" onClick={() => setMapOn(true)}>
            {t("region.showMap")}
          </button>
        )}
        <span className="region-credit">© OpenStreetMap</span>
      </div>
      <div className="region-row">
        <label className="region-size">
          <span>{t("region.size")}</span>
          <input type="range" min={min} max={max} step={10} value={value.size} onChange={(e) => setSize(Number(e.target.value))} />
          <input
            className="region-size-text"
            value={sizeText}
            onChange={(e) => setSizeText(e.target.value)}
            onBlur={() => {
              const v = parseLength(sizeText, units);
              if (Number.isFinite(v)) setSize(v);
              else setSizeText(label(value.size));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.preventDefault(), (e.currentTarget as HTMLInputElement).blur());
              e.stopPropagation();
            }}
          />
        </label>
      </div>
      <div className="region-row">
        <input
          className="region-goto"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("region.gotoHint")}
          value={goto}
          onChange={(e) => setGoto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.preventDefault(), jump());
            e.stopPropagation();
          }}
        />
        <button type="button" className="btn small ghost" onClick={jump} disabled={!goto.trim()}>
          {t("region.go")}
        </button>
        <span className="muted small region-at">
          {value.lat.toFixed(5)}, {value.lon.toFixed(5)}
        </span>
      </div>
    </div>
  );
}
