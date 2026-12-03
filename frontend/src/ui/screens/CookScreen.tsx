import { useRef, useState } from "react";
import { useLang, useServices } from "../AppContext";
import { StepDetails } from "../components/common";
import { useWakeLock, type Route } from "../hooks";

/** One step per screen, big text, swipe or tap to move, screen kept awake. */
export function CookScreen({ id, slot, go }: { id: string; slot?: number; go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [i, setI] = useState(0);
  const touch = useRef<number | null>(null);
  useWakeLock(true);
  if (!s.catalog.hasRecipe(id)) return null;

  const entry = slot !== undefined ? s.plan.get().entry(slot) : null;
  const r = s.recipes.resolve(id, entry?.recipeId === id ? entry.servings : undefined);
  const steps = s.recipes.steps(r, lang);
  const idx = Math.min(i, steps.length - 1);
  const step = steps[idx];
  const last = idx === steps.length - 1;
  const exit = () => go({ name: "recipe", id, slot });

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
      <h2 key={step.key}>{step.title}</h2>
      {step.key === "intro" && (
        <ul className="ing compact">
          {r.ingredients.filter((x) => !x.omitted).map((x) => (
            <li key={x.slot}><span className="q">{x.quantity.format(lang)}</span><span>{x.customName ?? s.catalog.itemName(x.itemId!, lang)}</span></li>
          ))}
        </ul>
      )}
      <StepDetails key={`d-${step.key}`} step={step} big />
      <div className="cook-nav">
        <button type="button" className="btn ghost" disabled={idx === 0} onClick={() => setI(idx - 1)}>← {t.prev}</button>
        {last
          ? <button type="button" className="btn" onClick={exit}>✓ {t.finish}</button>
          : <button type="button" className="btn" onClick={() => setI(idx + 1)}>{t.next} →</button>}
      </div>
    </div>
  );
}
