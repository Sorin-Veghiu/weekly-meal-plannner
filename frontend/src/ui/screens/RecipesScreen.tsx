import { useState } from "react";
import { dayOf, mealOf } from "../../domain/MealPlan";
import type { RecipeFilter } from "../../domain/RecipeQuery";
import { useLang, useServices } from "../AppContext";
import { KcalBadge } from "../components/common";
import { SENSITIVITIES, type Sensitivity } from "../../domain/Sensitivity";
import type { ResolvedRecipe } from "../../domain/RecipeResolver";

const FILTERS: RecipeFilter[] = ["all", "fav", "common", "chicken", "beef", "pork", "veg", "bread", "mine"];

export function RecipesScreen() {
  const s = useServices();
  const { lang, t } = useLang();
  const [q, setQ] = useState(() => sessionGet("q"));
  const [f, setF] = useState<RecipeFilter>(() => (sessionGet("f") as RecipeFilter) || "all");
  const label: Record<RecipeFilter, string> = { all: t.fAll, fav: t.fFav, common: t.fCommon, chicken: t.fChicken, beef: t.fBeef, pork: t.fPork, veg: t.fVeg, bread: t.fBread, mine: t.fMine };
  const hasMine = s.catalog.recipes.some((r) => r.isUser);
  // the "mine" chip only exists while you have own recipes; don't strand the list on a filter that cannot be left
  const active: RecipeFilter = f === "mine" && !hasMine ? "all" : f;
  const favs = s.favourites.sets();
  const liked = s.favourites.likedBy();
  const shared = s.sync.hasAccount();
  const matches = s.recipes.search(q, active, lang, favs);
  const plan = s.plan.get();

  return (
    <>
      <div className="search">
        <input type="search" enterKeyHint="search" placeholder={t.search} aria-label={t.search} value={q}
          onChange={(e) => { setQ(e.target.value); sessionSet("q", e.target.value); }} />
      </div>
      <div className="chips" role="tablist">
        {FILTERS.filter((k) => (k !== "mine" || hasMine) && (k !== "common" || shared)).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={active === k} className={`chip ${active === k ? "on" : ""}`}
            onClick={() => { setF(k); sessionSet("f", k); }}>{label[k]}</button>
        ))}
      </div>
      {matches.length === 0 && <p className="empty">{t.noResults}</p>}
      <div className="grid">
        {matches.map(({ resolved: r, viaOption }) => {
          const slots = plan.slotsWith(r.recipe.id);
          const names = r.ingredients.filter((i) => !i.omitted && i.kind !== "custom" && i.itemId && s.catalog.item(i.itemId).aisle !== "pantry")
            .slice(0, 4).map((i) => s.catalog.itemName(i.itemId!, lang));
          return (
            <a key={r.recipe.id} className="card" href={`#/recipe/${r.recipe.id}`}>
              {favs.mine.has(r.recipe.id) && <span className="fav" aria-label={t.fFav}>♥</span>}
              <h3>{r.recipe.title[lang]}</h3>
              <p className="sub">{names.join(" · ")}</p>
              <div className="meta">
                <span>⏱ {r.minutes} {t.min}</span>
                <KcalBadge r={r} />
                {slots.length > 0 && <span>{t.inPlan}: {slots.map((x) => `${t.daysShort[dayOf(x)]} ${t.meals[mealOf(x)].toLowerCase()}`).join(", ")}</span>}
                {!r.variant.isPristine && <span className="mine">✎ {t.customized}</span>}
                <CardIcons r={r} />
              </div>
              {active === "common" && liked.get(r.recipe.id) && <span className="liked">♥ {liked.get(r.recipe.id)!.join(", ")}</span>}
              {viaOption && <span className="hit">{viaOption} — {t.asOption}</span>}
            </a>
          );
        })}
      </div>
      <a className="btn wide" href="#/import">+ {t.importTitle}</a>
      <p className="small muted footnote">{t.storedLocal}</p>
    </>
  );
}

function sessionGet(k: string): string {
  try { return sessionStorage.getItem(`wmp.${k}`) ?? ""; } catch { return ""; }
}
function sessionSet(k: string, v: string) {
  try { sessionStorage.setItem(`wmp.${k}`, v); } catch { /* private mode */ }
}

/** All the marks of a recipe's current version, once each. */
function CardIcons({ r }: { r: ResolvedRecipe }) {
  const s = useServices();
  const { lang } = useLang();
  const tags = new Set<Sensitivity>();
  for (const i of r.ingredients) if (!i.omitted && i.itemId) s.sensitivity.of(i.itemId).forEach((x) => tags.add(x));
  if (!tags.size) return null;
  const names = [...tags].map((x) => SENSITIVITIES[x].name[lang]).join(", ");
  return <span className="sens" title={names} aria-label={names}>{[...tags].map((x) => SENSITIVITIES[x].icon).join("")}</span>;
}
