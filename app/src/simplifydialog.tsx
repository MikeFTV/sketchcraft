// Tools > Simplify… (and the right-click one): how many triangles the selection has now, a share to keep (slider, field or
// a quick button), what that comes to, then apply. The engine does the cut and the one undo step (decimate); the numbers
// and words are simplify.ts.
import { useEffect, useState } from "react";
import { useLocale } from "./locale";
import type { Run } from "./panelkit";
import type { Sel } from "./selection";
import { Sheet, SheetHead } from "./sheet";
import { aimFor, count, countCommand, countedTriangles, HEAVY_TRIANGLES, parsePercent, SIMPLIFY_PRESETS, simplifyCommand, simplifySummary } from "./simplify";

export function SimplifyDialog({ sel: opened, run, onClose, onSay, onDone, start = 10 }: { sel: Sel; run: Run; onClose: () => void; onSay: (text: string, bad?: boolean) => void; onDone: () => void; start?: number }) {
  const { t, language } = useLocale();
  // what was picked when it opened (an import that opens it clears the selection afterwards)
  const [sel] = useState(opened);
  const [triangles, setTriangles] = useState<number | null>(null);
  const [text, setText] = useState(String(start));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void run(countCommand(sel)).then((r) => {
      if (!live) return;
      const n = countedTriangles(r);
      if (n == null) setError(r.error ?? t("simplify.err.generic"));
      else setTriangles(n);
    });
    return () => {
      live = false;
    };
    // counted once, for the selection the dialog was opened on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const percent = parsePercent(text);
  const after = triangles != null && percent != null ? aimFor(triangles, percent) : null;
  const apply = async () => {
    if (percent == null) {
      setError(t("simplify.err.percent"));
      return;
    }
    const made = simplifyCommand(sel, percent);
    if ("error" in made) {
      setError(t(`simplify.err.${made.error}`));
      return;
    }
    setError(null);
    setBusy(true);
    const r = await run(made.cmd);
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? t("simplify.err.generic"));
      return;
    }
    const said = simplifySummary(r, t, language);
    onSay(said.text, said.bad);
    onDone();
    onClose();
  };
  return (
    <Sheet onClose={busy ? () => {} : onClose} label={t("simplify.title")} width={460} className="simplify">
      <SheetHead title={t("simplify.title")} note={t("simplify.note")} />
      <p data-field="simplify-now" style={{ margin: "8px 0 2px" }}>
        {triangles == null ? t("simplify.counting") : t("simplify.now").replace("{n}", () => count(triangles, language))}
        {triangles != null && triangles >= HEAVY_TRIANGLES && <span style={{ opacity: 0.7 }}> {t("simplify.heavy")}</span>}
      </p>
      <div className="row gap" style={{ alignItems: "center", margin: "8px 0" }}>
        <input type="range" min={1} max={100} step={1} value={percent ?? 10} onChange={(e) => setText(e.target.value)} aria-label={t("simplify.keep")} data-field="simplify-slider" style={{ flex: 1 }} disabled={busy} />
        <label className="field" style={{ width: 90 }}>
          <span>{t("simplify.keep")}</span>
          <input value={text} inputMode="decimal" onChange={(e) => setText(e.target.value)} aria-label={t("simplify.percent")} data-field="simplify-percent" disabled={busy} />
        </label>
        <span>%</span>
      </div>
      <div className="row gap" style={{ flexWrap: "wrap", margin: "4px 0" }}>
        {SIMPLIFY_PRESETS.map((p) => (
          <button key={p} className="btn small ghost" data-action={`simplify-preset-${p}`} onClick={() => setText(String(p))} disabled={busy}>
            {p}%
          </button>
        ))}
      </div>
      <p data-field="simplify-after" style={{ margin: "8px 0" }}>
        {after == null ? " " : t("simplify.after").replace("{n}", () => count(after, language))}
      </p>
      {error && (
        <p role="alert" style={{ color: "var(--bad, #e5383b)" }}>
          {error}
        </p>
      )}
      <div className="row gap" style={{ marginTop: 10 }}>
        <button className="btn small primary" data-action="simplify-apply" onClick={() => void apply()} disabled={busy || triangles == null}>
          {busy ? t("simplify.working") : t("simplify.apply")}
        </button>
        <button className="btn small ghost" onClick={onClose} disabled={busy}>
          {t("cut.close")}
        </button>
      </div>
    </Sheet>
  );
}
