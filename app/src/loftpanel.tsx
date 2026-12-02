// Tools > Loft…: a panel over the view (not a dialog, so profiles can still be picked in the drawing). Pick the
// profiles in order (click, Shift-click for more), then "Add picked"; add rails if the shape should follow some;
// the loft is made and remade as the settings change (a preview), Enter keeps it, Escape takes it back. The same
// panel changes a loft that exists ("Edit loft…" in Entity Info). The engine does the work (core/src/loft.rs).
import { useEffect, useRef, useState } from "react";
import { exec } from "./engine";
import { useLocale } from "./locale";
import {
  LOFT_MAX_PROFILES,
  LOFT_MAX_RAILS,
  loftCommand,
  loftSummary,
  moved,
  parseSegments,
  parseStart,
  pickLabel,
  pickProfiles,
  pickRail,
  picksOfLoft,
  samePick,
  type LoftPick,
} from "./loft";
import type { Run } from "./panelkit";
import type { Sel } from "./selection";
import { useEscapeToClose } from "./sheet";

export function LoftPanel({ sel, run, group, onSay, onClose }: { sel: Sel; run: Run; group?: number; onSay: (text: string, bad?: boolean) => void; onClose: () => void }) {
  const { t } = useLocale();
  const [profiles, setProfiles] = useState<LoftPick[]>(() => (group == null && sel.faces.length + sel.groups.length > 1 ? pickProfiles({ ...sel, edges: [] }) : []));
  const [rails, setRails] = useState<LoftPick[]>([]);
  const [segments, setSegments] = useState("8");
  const [smooth, setSmooth] = useState(true);
  const [caps, setCaps] = useState(true);
  // the loft this panel made (or is editing), and how many undo steps it has taken since it opened
  const made = useRef<number | undefined>(group);
  const steps = useRef(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const loaded = useRef(group == null);
  // editing: what the panel showed when the loft was read, so opening it doesn't remake it
  const baseline = useRef<string | null>(null);
  // editing: start from the loft's own profiles and rails, kept as they are until one is replaced
  useEffect(() => {
    if (group == null) return;
    let live = true;
    exec({ cmd: "part_info", group }).then((r) => {
      if (!live || !r.ok || r.kind !== "loft") return;
      const p = picksOfLoft((r.settings ?? {}) as Record<string, unknown>);
      setProfiles(p.profiles);
      setRails(p.rails);
      setSegments(String(p.options.segments));
      setSmooth(p.options.smooth);
      setCaps(p.options.caps);
      loaded.current = true;
    });
    return () => {
      live = false;
    };
  }, [group]);

  const n = parseSegments(segments);
  const ready = profiles.length >= 2 && n != null && loaded.current;
  // the preview: made once there are two profiles, remade when anything changes (after a short pause for typing)
  useEffect(() => {
    if (!ready || n == null) return;
    // an edit of a loft that is just opened, with nothing changed yet, is left alone
    const key = JSON.stringify([profiles, rails, n, smooth, caps]);
    if (group != null && baseline.current == null) baseline.current = key;
    if (key === baseline.current) return;
    const timer = setTimeout(async () => {
      setBusy(true);
      const r = await run(loftCommand(profiles, rails, { segments: n, smooth, caps }, made.current));
      setBusy(false);
      if (r.ok) {
        baseline.current = key;
        steps.current += 1;
        if (made.current == null && typeof r.group === "number") made.current = r.group;
        setNote(loftSummary(r, t));
      } else setNote("");
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles, rails, n, smooth, caps, ready]);

  // Escape takes back what the panel did; Enter (or Done) keeps it
  const cancel = async () => {
    for (let i = 0; i < steps.current; i++) await run({ cmd: "undo" });
    steps.current = 0;
    onClose();
  };
  useEscapeToClose(() => void cancel());
  const keep = () => {
    if (steps.current > 0 && note) onSay(note, false);
    onClose();
  };

  const add = (list: LoftPick[], more: LoftPick[], max: number) => {
    const fresh = more.filter((m) => !list.some((x) => samePick(x, m)));
    return [...list, ...fresh].slice(0, max);
  };
  const addProfiles = () => {
    const more = pickProfiles(sel);
    if (!more.length) return onSay(t("loft.pickFirst"), true);
    setProfiles((p) => add(p, more, LOFT_MAX_PROFILES));
  };
  const addRail = () => {
    const r = pickRail(sel);
    if (!r) return onSay(t("loft.pickFirst"), true);
    setRails((p) => add(p, [r], LOFT_MAX_RAILS));
  };
  const row = (list: LoftPick[], set: (l: LoftPick[]) => void, i: number, starts: boolean) => {
    const p = list[i];
    return (
      <li key={`${p.kind}-${p.ids.join(",")}-${p.index ?? ""}-${i}`} className="loft-row">
        <span className="loft-name">
          {i + 1}. {pickLabel(p, t)}
        </span>
        {starts && (
          <input
            className="loft-start"
            inputMode="numeric"
            aria-label={t("loft.start")}
            title={t("loft.start.tip")}
            placeholder={t("loft.start")}
            defaultValue={p.start ?? ""}
            onBlur={(e) => {
              const text = e.target.value;
              const v = text.trim() === "" ? undefined : (parseStart(text) ?? undefined);
              if (v !== p.start) set(list.map((x, j) => (j === i ? { ...x, start: v } : x)));
              if (text.trim() !== "" && v == null) e.target.value = String(p.start ?? "");
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.stopPropagation(), (e.target as HTMLInputElement).blur())}
          />
        )}
        <button className="btn small" aria-label={t("loft.up")} title={t("loft.up")} disabled={i === 0} onClick={() => set(moved(list, i, -1))}>
          ↑
        </button>
        <button className="btn small" aria-label={t("loft.down")} title={t("loft.down")} disabled={i === list.length - 1} onClick={() => set(moved(list, i, 1))}>
          ↓
        </button>
        <button className="btn small" aria-label={t("loft.remove")} title={t("loft.remove")} onClick={() => set(list.filter((_, j) => j !== i))}>
          ×
        </button>
      </li>
    );
  };

  return (
    <div className="loft-panel" role="dialog" aria-label={t("loft.title")} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON" && keep()}>
      <div className="loft-title">{group == null ? t("loft.title") : t("loft.editTitle")}</div>
      <p className="hint">{t("loft.how")}</p>
      <div className="loft-head">
        <b>{t("loft.profiles")}</b>
        <button className="btn small" onClick={addProfiles}>
          {t("loft.addProfiles")}
        </button>
      </div>
      <ul className="loft-list" aria-label={t("loft.profiles")}>
        {profiles.map((_, i) => row(profiles, setProfiles, i, true))}
        {!profiles.length && <li className="muted">{t("loft.none")}</li>}
      </ul>
      <div className="loft-head">
        <b>{t("loft.rails")}</b>
        <button className="btn small" onClick={addRail}>
          {t("loft.addRail")}
        </button>
      </div>
      <ul className="loft-list" aria-label={t("loft.rails")}>
        {rails.map((_, i) => row(rails, setRails, i, false))}
        {!rails.length && <li className="muted">{t("loft.railsNone")}</li>}
      </ul>
      <label className="field">
        <span>{t("loft.segments")}</span>
        <input
          inputMode="numeric"
          value={segments}
          aria-invalid={n == null}
          title={t("loft.segments.tip")}
          onChange={(e) => setSegments(e.target.value)}
        />
      </label>
      <label className="field check">
        <input type="checkbox" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} />
        <span>{t("loft.smooth")}</span>
      </label>
      <label className="field check">
        <input type="checkbox" checked={caps} onChange={(e) => setCaps(e.target.checked)} />
        <span>{t("loft.caps")}</span>
      </label>
      <p className="hint" role="status">
        {profiles.length < 2 ? t("loft.need") : n == null ? t("loft.badSegments") : busy ? t("loft.working") : note}
      </p>
      <div className="loft-buttons">
        <button className="btn small" onClick={() => void cancel()}>
          {t("loft.cancel")}
        </button>
        <button className="btn small primary" disabled={!ready || busy || steps.current === 0} onClick={keep}>
          {t("loft.done")}
        </button>
      </div>
    </div>
  );
}
