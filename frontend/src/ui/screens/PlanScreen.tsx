import { MAX_SERVINGS, MIN_SERVINGS } from "../../domain/RecipeResolver";
import { useLang, useServices } from "../AppContext";
import { Stepper, Toast } from "../components/common";
import { useToast, type Route } from "../hooks";

export function PlanScreen({ go }: { go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [toast, showToast] = useToast();
  const plan = s.plan.get();
  const defaultServings = s.prefs.get().defaultServings;

  const copy = async () => {
    const text = plan.entries.map((e, i) => (e ? `${t.days[i]}: ${s.catalog.recipe(e.recipeId).title[lang]} (${e.servings})` : null))
      .filter(Boolean).join("\n");
    try { await navigator.clipboard.writeText(text); showToast(t.copied); } catch { showToast("✕"); }
  };

  return (
    <>
      {plan.filledCount === 0 && <p className="note">{t.planEmpty}</p>}
      <div className="plan">
        {t.days.map((d, i) => {
          const e = plan.entry(i);
          const valid = e && s.catalog.hasRecipe(e.recipeId);
          const r = valid ? s.recipes.resolve(e.recipeId, e.servings) : null;
          return (
            <div className="prow" key={i}>
              <b className="day">{d}</b>
              <select aria-label={d} value={valid ? e.recipeId : ""} onChange={(ev) => {
                if (ev.target.value) s.plan.assign(i, ev.target.value, e?.servings ?? defaultServings);
                else s.plan.clearDay(i);
              }}>
                <option value="">{t.pick}</option>
                {s.catalog.recipes.filter((x) => !x.isBread).map((x) => <option key={x.id} value={x.id}>{x.isFavourite ? "★ " : ""}{x.title[lang]}</option>)}
              </select>
              {r && (
                <div className="prow-extra">
                  <Stepper value={e!.servings} min={MIN_SERVINGS} max={MAX_SERVINGS} label={t.servings} onChange={(n) => s.plan.setServings(i, n)} />
                  <span className="small muted">⏱ {r.minutes} {t.min}</span>
                  <button type="button" className="btn ghost" onClick={() => go({ name: "recipe", id: e!.recipeId, day: i })}>{t.open}</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={copy} disabled={!plan.filledCount}>{t.copyPlan}</button>
        <button type="button" className="btn ghost" disabled={!plan.filledCount} onClick={() => { if (confirm(t.clearPlanConfirm)) s.plan.clear(); }}>{t.clearPlan}</button>
      </div>
      <Toast message={toast} />
    </>
  );
}
