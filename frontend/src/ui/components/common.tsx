import { SENSITIVITIES } from "../../domain/Sensitivity";
import { useEffect, useState, type ReactNode } from "react";
import type { Localized } from "../../domain/Localized";
import type { ResolvedRecipe } from "../../domain/RecipeResolver";
import { HEAT_SETTINGS, type RenderedStep } from "../../domain/Step";
import { useLang, useServices } from "../AppContext";
import { formatMs, useCountdown } from "../hooks";
import { notifyTimerDone, prepareAlarm, startRinging, stopRinging } from "../alarm";

export function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label="−" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label="+" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value}
          className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Text with cooking terms underlined; tapping one explains it. */
export function GlossaryText({ text }: { text: string }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [open, setOpen] = useState<string | null>(null);
  const term = open ? s.catalog.glossary.find((g) => g.id === open) : undefined;
  return (
    <>
      {s.glossary.link(text, lang).map((seg, i) =>
        seg.termId
          ? <button key={i} type="button" className="term" onClick={() => setOpen(seg.termId!)}>{seg.text}</button>
          : <span key={i}>{seg.text}</span>
      )}
      {term && (
        <Modal onClose={() => setOpen(null)} title={`${t.glossary}: ${term.term[lang]}`}>
          <p>{term.def[lang]}</p>
        </Modal>
      )}
    </>
  );
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = useLang();
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
        <button type="button" className="btn ghost" onClick={onClose}>{t.dismiss}</button>
      </div>
    </div>
  );
}

/** A small pencil in the corner of a part you can edit. `inline` sits in a heading row instead of a corner. */
export function Pencil({ label, onClick, on = false, inline = false, disabled = false }: {
  label: string; onClick: () => void; on?: boolean; inline?: boolean; disabled?: boolean;
}) {
  return (
    <button type="button" className={`pencil ${inline ? "inline" : ""} ${on ? "on" : ""}`} aria-label={label} title={label} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <span aria-hidden>{on ? "✓" : "✎"}</span>
    </button>
  );
}

/** The running / paused / finished timer box (shared by the recipe page and cook mode). */
export function TimerBox({ c, rang, big = false, onReset, onStopSound }: {
  c: ReturnType<typeof useCountdown>; rang: boolean; big?: boolean; onReset: () => void; onStopSound: () => void;
}) {
  const { t } = useLang();
  if (c.leftMs === null) return null;
  return (
    <div className={`timer-box ${rang ? "rang" : ""} ${big ? "big" : ""}`} role="timer" aria-live="polite">
      <strong>{rang && c.leftMs === 0 ? t.timerDone : `${t.timerRunning} ${formatMs(c.leftMs)}`}</strong>
      <div className="row">
        {rang && <button type="button" className="btn" onClick={onStopSound}>🔕 {t.timerStopSound}</button>}
        {c.running ? <button type="button" className="btn ghost" onClick={c.pause}>{t.pause}</button>
          : c.leftMs > 0 && <button type="button" className="btn ghost" onClick={c.resume}>{t.resume}</button>}
        <button type="button" className="btn ghost" onClick={onReset}>{t.reset}</button>
      </div>
    </div>
  );
}

/** Start the timer for `minutes`; sound and a notification when it ends. Used on the recipe page. */
export function Timer({ minutes, big = false }: { minutes: number; big?: boolean }) {
  const { t } = useLang();
  const [rang, setRang] = useState(false);
  const c = useCountdown(() => { setRang(true); startRinging(); void notifyTimerDone(t.timerDone, t.timerNotifyBody); });
  const clear = () => { setRang(false); stopRinging(); };
  if (c.leftMs === null) {
    return <button type="button" className={`btn timer ${big ? "big" : ""}`} onClick={() => { clear(); prepareAlarm(); c.start(minutes); }}>⏱ {t.timer}: {minutes} {t.min}</button>;
  }
  return <TimerBox c={c} rang={rang} big={big} onReset={() => { clear(); c.reset(); }} onStopSound={clear} />;
}

/** `timer` replaces the built-in timer button (cook mode keeps one timer alive across steps). */
export function StepDetails({ step, big = false, timer }: { step: RenderedStep; big?: boolean; timer?: ReactNode }) {
  const { lang, t } = useLang();
  const heat = step.heat ? HEAT_SETTINGS[step.heat] : undefined;
  return (
    <div className={`step-details ${big ? "big" : ""}`}>
      {(heat || step.ovenC) && (
        <div className="badges">
          {heat && <span className="badge heat">🔥 {heat.label[lang]} · {t.hob} {heat.hob}</span>}
          {step.ovenC && <span className="badge oven">♨ {t.oven} {step.ovenC}°C</span>}
        </div>
      )}
      <p className="step-text"><GlossaryText text={step.text} /></p>
      {step.edited && <p className="small muted">✎ {t.editedBadge}</p>}
      {step.tools.length > 0 && <p className="small"><b>{t.tools}:</b> {step.tools.join(", ")}</p>}
      {step.done && <p className="cue done"><b>✓ {t.doneWhen}:</b> <GlossaryText text={step.done} /></p>}
      {step.why && <p className="cue why"><b>💡 {t.why}:</b> {step.why}</p>}
      {step.safety && <p className="cue safety"><b>⚠ {t.safety}:</b> {step.safety}</p>}
      {step.timerMin && (timer ?? <Timer minutes={step.timerMin} big={big} />)}
    </div>
  );
}

export function Toast({ message }: { message: string }) {
  return <div className={`toast ${message ? "on" : ""}`} role="status" aria-live="polite">{message}</div>;
}

export const pick = (l: Localized, lang: "ro" | "en") => l[lang];

/** "‹  Week 49 · 1–7 Dec  ›" with a shortcut back to the current week. */
export function WeekBar() {
  const s = useServices();
  const { lang, t } = useLang();
  const w = s.plan.week();
  const fmt = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" });
  const range = `${fmt.format(w.day(0))} – ${fmt.format(w.day(6))}`;
  return (
    <div className="weekbar" role="group" aria-label={t.week}>
      <button type="button" className="btn ghost" aria-label={t.prevWeek} onClick={() => s.plan.shift(-1)}>‹</button>
      <div className="weeklabel">
        <strong>{t.week} {w.number}{s.plan.isThisWeek() ? ` · ${t.thisWeekTag}` : ""}</strong>
        <span className="small muted">{range}</span>
      </div>
      <button type="button" className="btn ghost" aria-label={t.nextWeek} onClick={() => s.plan.shift(1)}>›</button>
      {!s.plan.isThisWeek() && <button type="button" className="btn" onClick={() => s.plan.goToThisWeek()}>{t.thisWeekBtn}</button>}
    </div>
  );
}

/** "≈ 420 kcal/serving", or "≥ 420" while some ingredient has no calories yet. Nothing when no calories are known at all. */
export function KcalBadge({ r }: { r: ResolvedRecipe }) {
  const s = useServices();
  const { t } = useLang();
  const k = s.recipes.kcal(r);
  if (k.perServing === null) return null;
  return <span title={k.partial ? t.kcalPartial : undefined}>{k.partial ? "≥" : "≈"} {k.perServing} {t.kcal}</span>;
}

/** The little icons that mark reflux triggers and intolerances on an ingredient. */
export function SensitivityIcons({ itemId }: { itemId: string | null | undefined }) {
  const s = useServices();
  const { lang } = useLang();
  if (!itemId) return null;
  const tags = s.sensitivity.of(itemId);
  if (!tags.length) return null;
  return (
    <span className="sens">
      {tags.map((tag) => <span key={tag} role="img" title={SENSITIVITIES[tag].name[lang]} aria-label={SENSITIVITIES[tag].name[lang]}>{SENSITIVITIES[tag].icon}</span>)}
    </span>
  );
}
