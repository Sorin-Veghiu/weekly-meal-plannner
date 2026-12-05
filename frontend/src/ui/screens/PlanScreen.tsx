import { MEALS, slotOf } from "../../domain/MealPlan";
import { MAX_SERVINGS, MIN_SERVINGS } from "../../domain/RecipeResolver";
import { useLang, useServices } from "../AppContext";
import { Stepper, Toast, WeekBar } from "../components/common";
import { useToast, type Route } from "../hooks";

export function PlanScreen({ go }: { go: (r: Route) => void }) {
  const s = useServices();
  const favs = s.favourites.mine();
  const { lang, t } = useLang();
  const [toast, showToast] = useToast();
  const plan = s.plan.get();
  const defaultServings = s.prefs.get().defaultServings;

  const copy = async () => {
    const text = plan.entries.map((e, i) => (e ? `${t.days[Math.floor(i / MEALS.length)]} ${s.plan.week().day(Math.floor(i / MEALS.length)).getDate()} · ${t.meals[i % MEALS.length]}: ${s.catalog.recipe(e.recipeId).title[lang]} (${e.servings})` : null))
      .filter(Boolean).join("\n");
    try { await navigator.clipboard.writeText(text); showToast(t.copied); } catch { showToast("✕"); }
  };

  return (
    <>
      <WeekBar />
      {plan.filledCount === 0 && <p className="note">{t.planEmpty}</p>}
      <div className="plan">
        {t.days.map((d, di) => (
          <section className="pday" key={di} aria-label={d}>
            <h3 className="day">{d} <span className="muted small">{s.plan.week().day(di).getDate()}</span></h3>
            {t.meals.map((mealName, mi) => {
              const i = slotOf(di, mi);
              const e = plan.entry(i);
              const valid = e && s.catalog.hasRecipe(e.recipeId);
              const r = valid ? s.recipes.resolve(e.recipeId, e.servings) : null;
              return (
                <div className="prow" key={mi}>
                  <label className="meal" htmlFor={`slot-${i}`}>{mealName}</label>
                  <select id={`slot-${i}`} aria-label={`${d}, ${mealName}`} value={valid ? e.recipeId : ""} onChange={(ev) => {
                    if (ev.target.value) s.plan.assign(i, ev.target.value, e?.servings ?? defaultServings);
                    else s.plan.clearSlot(i);
                  }}>
                    <option value="">{t.pick}</option>
                    {s.catalog.recipes.filter((x) => !x.isBread).map((x) => <option key={x.id} value={x.id}>{favs.has(x.id) ? "♥ " : ""}{x.title[lang]}</option>)}
                  </select>
                  {r && (
                    <div className="prow-extra">
                      <Stepper value={e!.servings} min={MIN_SERVINGS} max={MAX_SERVINGS} label={t.servings} onChange={(n) => s.plan.setServings(i, n)} />
                      <span className="small muted">⏱ {r.minutes} {t.min}</span>
                      <button type="button" className="btn ghost" onClick={() => go({ name: "recipe", id: e!.recipeId, slot: i })}>{t.open}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={copy} disabled={!plan.filledCount}>{t.copyPlan}</button>
        <button type="button" className="btn" disabled={!plan.filledCount} onClick={() => { if (!s.plan.nextWeekHasMeals() || confirm(t.copyNextConfirm)) s.plan.copyToNextWeek(); }}>{t.copyToNext}</button>
        <button type="button" className="btn ghost" disabled={!plan.filledCount} onClick={() => { if (confirm(t.clearPlanConfirm)) s.plan.clear(); }}>{t.clearPlan}</button>
      </div>
      <Toast message={toast} />
    </>
  );
}
