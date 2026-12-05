import { useLang, useServices } from "../AppContext";
import { routeHref } from "../hooks";
import type { Strings } from "../i18n/strings";
import { Week } from "../../domain/Week";
import { dayOf, mealOf } from "../../domain/MealPlan";

/** "today, dinner" / "tomorrow, breakfast" / "Friday, lunch". */
export function mealLabel(weekKey: string, slot: number, t: Strings, now = Date.now()): string {
  const w = Week.parse(weekKey);
  const meal = t.meals[mealOf(slot)].toLowerCase();
  if (!w) return meal;
  const d = w.day(dayOf(slot));
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 86_400_000);
  const day = diff === 0 ? t.today : diff === 1 ? t.tomorrow : t.days[dayOf(slot)];
  return `${day}, ${meal}`;
}

/** Suggestions waiting for an answer. Everywhere: the other person's. On the plan: also mine and the answers I got. */
export function ProposalsBar({ all = false }: { all?: boolean }) {
  const s = useServices();
  const { lang, t } = useLang();
  const list = s.proposals.list().filter((p) => all || (!p.mine && p.status === "open"));
  if (!list.length) return null;
  const title = (id: string) => (s.catalog.hasRecipe(id) ? s.catalog.recipe(id).title[lang] : id);
  return (
    <section className="proposals" aria-label={t.proposalsTitle}>
      {list.map((p) => {
        const when = mealLabel(p.week, p.slot, t);
        const view = <a className="btn ghost" href={routeHref({ name: "recipe", id: p.recipeId })}>{t.proposalView}</a>;
        return (
          <div key={p.key} className={`proposal ${p.status}`}>
            {!p.mine && p.status === "open" && <>
              <p>🍽 <b>{p.by}</b> {t.proposalFrom} <b>{title(p.recipeId)}</b> · {when}</p>
              <div className="row">
                <button type="button" className="btn" onClick={() => s.proposals.accept(p.key)}>✓ {t.proposalAccept}</button>
                <button type="button" className="btn ghost" onClick={() => s.proposals.decline(p.key)}>✕ {t.proposalDecline}</button>
                {view}
              </div>
            </>}
            {p.mine && p.status === "open" && <>
              <p>🍽 {t.proposalMine} <b>{title(p.recipeId)}</b> · {when} · <span className="muted">{t.proposalWaiting}</span></p>
              <div className="row"><button type="button" className="btn ghost" onClick={() => s.proposals.withdraw(p.key)}>{t.proposalWithdraw}</button></div>
            </>}
            {p.mine && p.status !== "open" && (
              <p>{p.status === "accepted" ? "✓" : "✕"} <b>{p.answeredBy}</b> {p.status === "accepted" ? t.proposalAccepted : t.proposalDeclined} <b>{title(p.recipeId)}</b> · {when}</p>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** On a recipe: suggest it for one of the next meals. */
export function ProposeMeal({ recipeId, servings, onSent }: { recipeId: string; servings: number; onSent: (msg: string) => void }) {
  const s = useServices();
  const { t } = useLang();
  if (!["idle", "syncing", "offline"].includes(s.sync.getState().status)) return null;
  return (
    <div><h4>{t.proposeTitle}</h4>
      <div className="seg wrap" role="group" aria-label={t.proposeTitle}>
        {s.proposals.nextMeals(3).map((m) => {
          const label = mealLabel(m.week.key, m.slot, t);
          return (
            <button key={`${m.week.key}.${m.slot}`} type="button" onClick={() => { s.proposals.propose(recipeId, m.week, m.slot, servings); onSent(`${t.proposeSent}: ${label}`); }}>
              🍽 {label}
            </button>
          );
        })}
      </div>
      <p className="small muted">{t.proposeHelp}</p>
    </div>
  );
}
