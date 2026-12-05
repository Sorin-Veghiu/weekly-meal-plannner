import { useEffect, useRef, useState } from "react";
import { useLang, useServices } from "../AppContext";
import { StepDetails, TimerBox } from "../components/common";
import { notifyTimerDone, prepareAlarm, startRinging, stopRinging } from "../alarm";
import { useCountdown, useWakeLock, type Route } from "../hooks";

const formatPill = (ms: number) => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, "0")}`;

/** One step per screen, big text, swipe or tap to move, screen kept awake. */
export function CookScreen({ id, slot, go }: { id: string; slot?: number; go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [i, setI] = useState(0);
  const touch = useRef<number | null>(null);
  useWakeLock(true);

  // One timer for the whole cook: it keeps running when you move to another step, and moves you on when it ends.
  const [owner, setOwner] = useState<number | null>(null);
  const [rang, setRang] = useState(false);
  const [finishedStep, setFinishedStep] = useState<number | null>(null);
  const live = useRef({ i: 0, owner: null as number | null, last: 0 });
  const cd = useCountdown(() => {
    const k = live.current.owner;
    setRang(true); setFinishedStep(k);
    startRinging(); void notifyTimerDone(t.timerDone, t.timerNotifyBody);
    // you were still on that step: go to the next one
    if (k !== null && live.current.i === k && k < live.current.last) setI(k + 1);
  });
  useEffect(() => () => stopRinging(), []);
  const silence = () => { stopRinging(); setRang(false); setFinishedStep(null); };
  const resetTimer = () => { silence(); cd.reset(); setOwner(null); };

  if (!s.catalog.hasRecipe(id)) return null;

  const entry = slot !== undefined ? s.plan.get().entry(slot) : null;
  const r = s.recipes.resolve(id, entry?.recipeId === id ? entry.servings : undefined);
  const steps = s.recipes.steps(r, lang);
  const idx = Math.min(i, steps.length - 1);
  const step = steps[idx];
  const last = idx === steps.length - 1;
  const exit = () => go({ name: "recipe", id, slot });
  live.current = { i: idx, owner, last: steps.length - 1 };
  const timerAway = owner !== null && owner !== idx && cd.leftMs !== null && cd.leftMs > 0;
  const goTo = (n: number) => { setI(n); };
  const timerHere = step.timerMin ? (
    owner === idx && cd.leftMs !== null
      ? <TimerBox c={cd} rang={rang} big onReset={resetTimer} onStopSound={silence} />
      : <button type="button" className="btn timer big" onClick={() => { silence(); prepareAlarm(); setOwner(idx); cd.start(step.timerMin!); }}>
          ⏱ {t.timer}: {step.timerMin} {t.min}
        </button>
  ) : null;

  return (
    <div className="cook"
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (dx < -70 && !last) setI(idx + 1);
        if (dx > 70 && idx > 0) setI(idx - 1);
      }}>
      <div className="cook-bar">
        <button type="button" className="btn ghost" onClick={exit}>✕</button>
        <span className="cook-title">{r.recipe.title[lang]} · {r.servings}</span>
      </div>
      <div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={idx + 1}>
        <div style={{ width: `${((idx + 1) / steps.length) * 100}%` }} />
      </div>
      <p className="small muted">{t.stepOf(idx + 1, steps.length)}</p>
      {finishedStep !== null && (
        <div className="timer-alert" role="alert">
          <b>⏱ {t.timerFinishedStep(finishedStep + 1)}</b>
          <div className="row">
            <button type="button" className="btn" onClick={silence}>🔕 {t.timerStopSound}</button>
            {idx <= finishedStep && finishedStep < steps.length - 1 && <button type="button" className="btn ghost" onClick={() => { silence(); goTo(finishedStep + 1); }}>{t.timerGoNext}</button>}
          </div>
        </div>
      )}
      {timerAway && (
        <button type="button" className="timer-pill" onClick={() => goTo(owner)}>⏱ {formatPill(cd.leftMs!)} · {t.timerPill(owner + 1)}</button>
      )}
      <h2 key={step.key}>{step.title}</h2>
      {step.key === "intro" && (
        <ul className="ing compact">
          {r.ingredients.filter((x) => !x.omitted).map((x) => (
            <li key={x.slot}><span className="q">{x.quantity.format(lang)}</span><span>{x.customName ?? s.catalog.itemName(x.itemId!, lang)}</span></li>
          ))}
        </ul>
      )}
      <StepDetails key={`d-${step.key}`} step={step} big timer={timerHere} />
      <div className="cook-nav">
        <button type="button" className="btn ghost" disabled={idx === 0} onClick={() => setI(idx - 1)}>← {t.prev}</button>
        {last
          ? <button type="button" className="btn" onClick={exit}>✓ {t.finish}</button>
          : <button type="button" className="btn" onClick={() => setI(idx + 1)}>{t.next} →</button>}
      </div>
    </div>
  );
}
