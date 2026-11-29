// Side panels you can make wider or narrower (#338): drag the panel's inner edge (or focus it and use the arrow
// keys); a double-click puts it back. The widths are kept between sessions and reach the layout as two CSS
// variables on the app (--left-w, --right-w); a layout without a value keeps its own width.
import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties } from "react";

export type PanelSide = "left" | "right";
const KEY = (s: PanelSide) => `sketchcraft.panelWidth.${s}`;
export const MIN_PANEL = 180;
/** never more than this share of the window, so the model always keeps most of it */
const MAX_SHARE = 0.5;

const read = (s: PanelSide): number | null => {
  try {
    const v = Number(localStorage.getItem(KEY(s)));
    return Number.isFinite(v) && v >= MIN_PANEL ? v : null;
  } catch {
    return null;
  }
};

export const clampPanel = (w: number, windowWidth: number) => Math.round(Math.max(MIN_PANEL, Math.min(w, Math.max(MIN_PANEL, windowWidth * MAX_SHARE))));

/** The widths chosen so far, the style that applies them, and a setter (null: the layout's own width). */
export function usePanelWidths() {
  const [w, setW] = useState<Record<PanelSide, number | null>>(() => ({ left: read("left"), right: read("right") }));
  const set = useCallback((s: PanelSide, v: number | null) => {
    setW((o) => ({ ...o, [s]: v }));
    try {
      if (v == null) localStorage.removeItem(KEY(s));
      else localStorage.setItem(KEY(s), String(v));
    } catch {
      /* private window: the width lasts this session */
    }
  }, []);
  const style: CSSProperties = {};
  const vw = typeof window === "undefined" ? 1600 : window.innerWidth;
  if (w.left != null) (style as Record<string, string>)["--left-w"] = `${clampPanel(w.left, vw)}px`;
  if (w.right != null) (style as Record<string, string>)["--right-w"] = `${clampPanel(w.right, vw)}px`;
  return { widths: w, style, set };
}

/**
 * The handle on a panel's inner edge. `panel` finds the panel; `edge` is the side of the panel the handle is on
 * (a panel on the right is dragged by its left edge); `side` is which width it changes.
 */
export function PanelSplitter({ panel, edge, side, set, label }: { panel: string; edge: PanelSide; side: PanelSide; set: (s: PanelSide, v: number | null) => void; label: string }) {
  const [box, setBox] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    const el = document.querySelector(panel) as HTMLElement | null;
    if (!el) return setBox(null);
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox(r.width > 0 && r.height > 0 ? r : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [panel]);
  // the panel can move without changing size (a menu bar appearing): look again now and then while shown
  useEffect(() => {
    const id = window.setInterval(() => {
      const el = document.querySelector(panel) as HTMLElement | null;
      const r = el?.getBoundingClientRect();
      setBox((b) => (!r || r.width === 0 ? null : b && b.x === r.x && b.y === r.y && b.width === r.width && b.height === r.height ? b : r));
    }, 1000);
    return () => window.clearInterval(id);
  }, [panel]);
  if (!box) return null;
  const widthAt = (x: number) => clampPanel(edge === "left" ? box.right - x : x - box.left, window.innerWidth);
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const h = e.currentTarget;
    h.setPointerCapture(e.pointerId);
    h.classList.add("dragging");
    const move = (m: PointerEvent) => set(side, widthAt(m.clientX));
    const up = () => {
      h.classList.remove("dragging");
      h.removeEventListener("pointermove", move);
      h.removeEventListener("pointerup", up);
      h.removeEventListener("pointercancel", up);
    };
    h.addEventListener("pointermove", move);
    h.addEventListener("pointerup", up);
    h.addEventListener("pointercancel", up);
  };
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16;
    const grow = edge === "left" ? "ArrowLeft" : "ArrowRight";
    const shrink = edge === "left" ? "ArrowRight" : "ArrowLeft";
    if (e.key === grow || e.key === shrink) {
      e.preventDefault();
      set(side, clampPanel(box.width + (e.key === grow ? step : -step), window.innerWidth));
    } else if (e.key === "Home" || e.key === "Escape") {
      e.preventDefault();
      set(side, null);
    }
  };
  const x = edge === "left" ? box.left : box.right;
  return (
    <div
      className="panel-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(box.width)}
      aria-valuemin={MIN_PANEL}
      tabIndex={0}
      title={label}
      data-side={side}
      style={{ left: x - 3, top: box.top, height: box.height }}
      onPointerDown={down}
      onDoubleClick={() => set(side, null)}
      onKeyDown={key}
    />
  );
}
