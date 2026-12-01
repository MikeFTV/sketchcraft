// Tools > Bend / Taper / Twist…: deform the selection along an axis. The engine does the work (`deform`, core/src/deform.rs);
// the form is deform.ts. With Preview on, each change is shown by doing it (one undo step) and taking it back before the
// next, so Apply keeps what is on screen and Cancel leaves the model as it was.
import { useEffect, useRef, useState } from "react";
import { deformCommand, DEFORM_DEFAULTS, withKind, type AxisChoice, type CrossChoice, type DeformForm, type DeformKind, type TowardChoice } from "./deform";
import { useLocale } from "./locale";
import type { Run } from "./panelkit";
import type { Sel } from "./selection";
import { Sheet, SheetHead } from "./sheet";

const KINDS: DeformKind[] = ["bend", "taper", "twist"];
const AXES: AxisChoice[] = ["auto", "x", "y", "z"];
const TOWARDS: TowardChoice[] = ["auto", "+x", "-x", "+y", "-y", "+z", "-z"];
const CROSSES: CrossChoice[] = ["both", "x", "y", "z"];

export function DeformDialog({ sel, run, onSay, onClose }: { sel: Sel; run: Run; onSay: (m: string) => void; onClose: () => void }) {
  const { t } = useLocale();
  const [f, setF] = useState<DeformForm>(DEFORM_DEFAULTS);
  const [preview, setPreview] = useState(true);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  /** is the preview's step on the undo stack right now */
  const shown = useRef(false);
  /** previews and takes-backs run one after another, never overlapping */
  const chain = useRef<Promise<void>>(Promise.resolve());
  const later = (job: () => Promise<void>) => (chain.current = chain.current.then(job, job));
  const set = <K extends keyof DeformForm>(k: K, v: DeformForm[K]) => setF((o) => ({ ...o, [k]: v }));

  const takeBack = async () => {
    if (!shown.current) return;
    shown.current = false;
    await run({ cmd: "undo" });
  };
  const doIt = async (form: DeformForm): Promise<boolean> => {
    const c = deformCommand(sel, form);
    if ("error" in c) {
      setMsg({ text: t(c.error), bad: true });
      return false;
    }
    const r = await run(c.cmd);
    if (!r.ok) {
      setMsg({ text: String(r.error ?? ""), bad: true });
      return false;
    }
    shown.current = true;
    const notes = Array.isArray(r.notes) ? (r.notes as string[]) : [];
    setMsg(notes.length ? { text: notes.join(" "), bad: false } : null);
    return true;
  };

  // the preview follows the form
  useEffect(() => {
    const timer = setTimeout(() => {
      void later(async () => {
        await takeBack();
        if (preview) await doIt(f);
        else {
          const c = deformCommand(sel, f);
          setMsg("error" in c ? { text: t(c.error), bad: true } : null);
        }
      });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, preview]);

  const cancel = () => {
    void later(async () => {
      await takeBack();
      onClose();
    });
  };
  const apply = () => {
    setBusy(true);
    void later(async () => {
      if (!shown.current && !(await doIt(f))) {
        setBusy(false);
        return;
      }
      shown.current = false; // kept
      onSay(t(`deform.done.${f.kind}`));
      onClose();
    });
  };

  const nothing = deformCommand(sel, { ...f, angle: "1", factor: "0.5", segments: "0" });
  const noSel = "error" in nothing && nothing.error === "deform.err.pick";
  const label = (id: string) => t(id);
  return (
    <Sheet onClose={cancel} label={t("deform.title")} width={440}>
      <SheetHead title={t("deform.title")} note={t("deform.note")} />
      <div className="row gap" role="tablist" style={{ margin: "8px 0" }}>
        {KINDS.map((k) => (
          <button key={k} role="tab" aria-selected={f.kind === k} className={`btn small${f.kind === k ? " primary" : ""}`} onClick={() => setF((o) => withKind(o, k))}>
            {label(`deform.kind.${k}`)}
          </button>
        ))}
      </div>
      <p className="muted" style={{ margin: "0 0 8px" }}>{t(`deform.help.${f.kind}`)}</p>
      <div className="row gap" style={{ flexWrap: "wrap" }}>
        <label className="field">
          <span>{t("deform.axis")}</span>
          <select value={f.axis} onChange={(e) => set("axis", e.target.value as AxisChoice)} aria-label={t("deform.axis")}>
            {AXES.map((a) => (
              <option key={a} value={a}>{a === "auto" ? t("deform.auto") : a.toUpperCase()}</option>
            ))}
          </select>
        </label>
        {f.kind !== "taper" && (
          <label className="field" style={{ width: 96 }}>
            <span>{t("deform.angle")}</span>
            <input value={f.angle} onChange={(e) => set("angle", e.target.value)} inputMode="decimal" aria-label={t("deform.angle")} />
          </label>
        )}
        {f.kind === "bend" && (
          <label className="field">
            <span>{t("deform.toward")}</span>
            <select value={f.toward} onChange={(e) => set("toward", e.target.value as TowardChoice)} aria-label={t("deform.toward")}>
              {TOWARDS.map((a) => (
                <option key={a} value={a}>{a === "auto" ? t("deform.auto") : a.toUpperCase()}</option>
              ))}
            </select>
          </label>
        )}
        {f.kind === "taper" && (
          <>
            <label className="field" style={{ width: 96 }}>
              <span>{t("deform.factor")}</span>
              <input value={f.factor} onChange={(e) => set("factor", e.target.value)} inputMode="decimal" aria-label={t("deform.factor")} />
            </label>
            <label className="field">
              <span>{t("deform.cross")}</span>
              <select value={f.cross} onChange={(e) => set("cross", e.target.value as CrossChoice)} aria-label={t("deform.cross")}>
                {CROSSES.map((a) => (
                  <option key={a} value={a}>{a === "both" ? t("deform.both") : a.toUpperCase()}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="field" style={{ width: 96 }}>
          <span>{t("deform.segments")}</span>
          <input value={f.segments} onChange={(e) => set("segments", e.target.value)} inputMode="numeric" aria-label={t("deform.segments")} />
        </label>
      </div>
      <label className="row gap" style={{ margin: "8px 0", alignItems: "center" }}>
        <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
        <span>{t("deform.preview")}</span>
      </label>
      {noSel && <p style={{ margin: "4px 0" }}>{t("deform.err.pick")}</p>}
      {msg && !noSel && (
        <p role={msg.bad ? "alert" : "status"} data-bad={msg.bad ? "1" : "0"} style={{ margin: "4px 0", color: msg.bad ? "var(--bad, #e5383b)" : undefined }}>
          {msg.text}
        </p>
      )}
      <div className="row gap" style={{ justifyContent: "flex-end", marginTop: 8 }}>
        <button className="btn small ghost" onClick={cancel}>{t("deform.cancel")}</button>
        <button className="btn small primary" autoFocus disabled={busy || noSel} onClick={apply}>{t("deform.apply")}</button>
      </div>
    </Sheet>
  );
}
