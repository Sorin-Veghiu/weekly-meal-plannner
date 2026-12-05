import { useEffect, useRef, useState } from "react";
import { useLang, useRevision, useServices } from "../AppContext";
import { StepDetails } from "../components/common";
import { notifyTimerDone, prepareAlarm, startRinging, stopRinging } from "../alarm";
import { formatMs, useWakeLock, type Route } from "../hooks";

/** Re-renders every `ms` while `active`, so countdowns move. */
function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return now;
}

/**
 * Cooking mode: one step per screen, but you can run several things at once. Every step can have its own
 * timer, steps can be ticked off in any order, and the strip at the top shows what is done and what is running.
 */
export function CookScreen({ id, slot, go }: { id: string; slot?: number; go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  useRevision();
  const [i, setI] = useState(0);
  const touch = useRef<number | null>(null);
  const rung = useRef(new Set<number>()); // finished timers whose sound already played since this screen opened
  useWakeLock(true);

  const session = s.cook.session(id);
  const me = s.cook.me();
  const together = s.cook.isTogether(id);
  const signedIn = s.sync.hasAccount();
  /** only the person who started a timer hears it */
  const isMine = (x: { by?: string }) => !x.by || x.by === me;
  const hasTimers = session.timers.length > 0;
  const now = useNow(hasTimers);
  const live = useRef({ i: 0, total: 0 });

  // A timer whose time is up: ring once, notify, and move on if you were still on that step.
  const finishedKey = session.finished(now).filter(isMine).map((x) => x.step).join(",");
  useEffect(() => {
    const fresh = session.finished(Date.now()).filter(isMine).filter((x) => !rung.current.has(x.step));
    if (!fresh.length) return;
    for (const f of fresh) {
      rung.current.add(f.step);
      void notifyTimerDone(t.timerDone, t.timerFinishedStep(f.step + 1));
      if (live.current.i === f.step) {
        const next = session.nextOpen(f.step, live.current.total);
        if (next !== null) setI(next);
      }
    }
    startRinging();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishedKey]);
  useEffect(() => () => stopRinging(), []);

  // cooking together: say which step this phone shows, and fetch the other person's progress every few seconds
  useEffect(() => { if (together) s.cook.present(id, Math.min(i, Math.max(0, live.current.total - 1))); }, [s, id, i, together]);
  useEffect(() => {
    if (!together) return;
    const tick = setInterval(() => { if (document.visibilityState === "visible") void s.sync.syncNow(); }, 4000);
    return () => clearInterval(tick);
  }, [s, together]);

  if (!s.catalog.hasRecipe(id)) return null;

  const entry = slot !== undefined ? s.plan.get().entry(slot) : null;
  const r = s.recipes.resolve(id, entry?.recipeId === id ? entry.servings : undefined);
  const steps = s.recipes.steps(r, lang);
  const idx = Math.min(i, steps.length - 1);
  const step = steps[idx];
  const last = idx === steps.length - 1;
  live.current = { i: idx, total: steps.length };
  const exit = () => go({ name: "recipe", id, slot });

  const finished = session.finished(now).filter(isMine);
  const others = s.cook.others(id);
  const act = (fn: Parameters<typeof s.cook.update>[1]) => s.cook.update(id, fn);
  const dismiss = (n: number, thenGo = false) => {
    rung.current.delete(n);
    act((c) => c.acknowledge(n));
    stopRinging();
    // others may still be ringing
    if (s.cook.session(id).finished(Date.now()).filter(isMine).length) startRinging();
    if (thenGo) { const nx = s.cook.session(id).nextOpen(n, steps.length); if (nx !== null) setI(nx); }
  };

  const timer = session.timer(idx);
  const timerState = timer ? session.state(timer, now) : null;
  const running = session.active(now);
  const elsewhere = running.filter((x) => x.step !== idx);

  const timerHere = step.timerMin ? (
    timer && timerState !== "finished" ? (
      <div className="timer-box big" role="timer" aria-live="polite">
        <strong>{t.timerRunning} {formatMs(session.leftMs(timer, now))}</strong>
        {!isMine(timer) && <p className="small">{t.cookTimerBy(timer.by!)}</p>}
        <div className="row">
          {timerState === "running"
            ? <button type="button" className="btn ghost" onClick={() => act((c, n) => c.pause(idx, n))}>{t.pause}</button>
            : <button type="button" className="btn ghost" onClick={() => act((c, n) => c.resume(idx, n))}>{t.resume}</button>}
          <button type="button" className="btn ghost" onClick={() => act((c) => c.cancel(idx))}>{t.reset}</button>
        </div>
      </div>
    ) : timerState === "finished" ? (isMine(timer!) ? null : <p className="cue">⏱ {t.cookTimerDoneBy(timer!.by!)}</p>) : (
      <button type="button" className="btn timer big" onClick={() => { prepareAlarm(); act((c, n, who) => c.start(idx, step.timerMin!, n, who)); }}>
        ⏱ {t.timer}: {step.timerMin} {t.min}
      </button>
    )
  ) : null;

  const done = session.isDone(idx);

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
        <button type="button" className="btn ghost" onClick={exit} aria-label={t.close}>✕</button>
        <span className="cook-title">{r.recipe.title[lang]} · {r.servings}</span>
        {signedIn && !together && (
          <button type="button" className="btn ghost together" onClick={() => s.cook.startTogether(id)} aria-label={t.cookTogether}>👥</button>
        )}
      </div>
      {together && (
        <div className="together-bar" role="status">
          <span>👥 <b>{t.cookTogetherOn}</b>{others.map((o) => <span key={o.who}> · {t.cookOtherOn(o.who, o.step + 1)}</span>)}</span>
          <button type="button" className="link" onClick={() => s.cook.stopTogether(id)}>{t.cookTogetherStop}</button>
        </div>
      )}

      <nav className="step-strip" aria-label={t.cookSteps}>
        {steps.map((st, n) => {
          const tm = session.timer(n);
          const stt = tm ? session.state(tm, now) : null;
          const cls = ["chip-step", n === idx ? "here" : "", session.isDone(n) ? "ok" : "", stt === "running" || stt === "paused" ? "busy" : "", stt === "finished" ? "ring" : ""].join(" ");
          return (
            <button key={st.key} type="button" className={cls} aria-current={n === idx ? "step" : undefined}
              aria-label={`${t.stepOf(n + 1, steps.length)}${session.isDone(n) ? ` · ${t.cookDone}` : ""}${tm && stt !== "finished" ? ` · ⏱ ${formatMs(session.leftMs(tm, now))}` : ""}`}
              onClick={() => setI(n)}>
              <span>{session.isDone(n) ? "✓" : n + 1}</span>
              {tm && stt !== "finished" && <small>{formatMs(session.leftMs(tm, now))}</small>}
              {stt === "finished" && <small>⏱</small>}
            </button>
          );
        })}
      </nav>
      <p className="small muted">
        {t.stepOf(idx + 1, steps.length)} · {t.cookDoneCount(session.doneCount, steps.length)}
        {!session.isUntouched && <> · <button type="button" className="link" onClick={() => { rung.current.clear(); stopRinging(); s.cook.restart(id); }}>{t.cookRestart}</button></>}
      </p>

      {finished.map((f) => (
        <div key={f.step} className="timer-alert" role="alert">
          <b>⏱ {t.timerFinishedStep(f.step + 1)}</b>
          <div className="row">
            <button type="button" className="btn" onClick={() => dismiss(f.step)}>🔕 {t.timerStopDone}</button>
            {f.step !== idx && <button type="button" className="btn ghost" onClick={() => setI(f.step)}>{t.timerGoStep(f.step + 1)}</button>}
            {f.step === idx && !last && <button type="button" className="btn ghost" onClick={() => dismiss(f.step, true)}>{t.timerGoNext}</button>}
          </div>
        </div>
      ))}
      {elsewhere.length > 0 && (
        <div className="timer-dock">
          {elsewhere.map((x) => (
            <button key={x.step} type="button" className="timer-pill" onClick={() => setI(x.step)}>
              ⏱ {formatMs(session.leftMs(x, now))} · {t.timerPill(x.step + 1)}{!isMine(x) ? ` (${x.by})` : ""}{x.endsAt === null ? ` · ${t.pause.toLowerCase()}` : ""}
            </button>
          ))}
        </div>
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
      <button type="button" className={`btn done-toggle${done ? " on" : ""}`} aria-pressed={done} onClick={() => act((c) => c.toggleDone(idx))}>
        <span className="cbox" aria-hidden>
          {done && <svg viewBox="0 0 24 24" width="20" height="20"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        </span>
        <span>{done ? t.cookDone : t.cookMarkDone}</span>
      </button>
      <div className="cook-nav">
        <button type="button" className="btn ghost" disabled={idx === 0} onClick={() => setI(idx - 1)}>← {t.prev}</button>
        {last
          ? <button type="button" className="btn" onClick={() => { rung.current.clear(); stopRinging(); s.cook.finish(id); exit(); }}>✓ {t.finish}</button>
          : <button type="button" className="btn" onClick={() => setI(idx + 1)}>{t.next} →</button>}
      </div>
    </div>
  );
}
