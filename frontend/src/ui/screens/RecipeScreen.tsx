import { dayOf, mealOf, slotOf } from "../../domain/MealPlan";
import { useState } from "react";
import { Quantity, type Unit } from "../../domain/Quantity";
import { MAX_SERVINGS, MIN_SERVINGS, type ResolvedIngredient } from "../../domain/RecipeResolver";
import { NO_SIDE } from "../../domain/Recipe";
import type { RenderedStep } from "../../domain/Step";
import { useLang, useServices } from "../AppContext";
import { GlossaryText, Modal, Segmented, StepDetails, Stepper, Toast } from "../components/common";
import { useToast, type Route } from "../hooks";

export function RecipeScreen({ id, slot, go }: { id: string; slot?: number; go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [editing, setEditing] = useState(false);
  const [meal, setMeal] = useState(2);
  const [toast, showToast] = useToast();
  if (!s.catalog.hasRecipe(id)) return <p className="empty">404</p>;

  const plan = s.plan.get();
  const planEntry = slot !== undefined ? plan.entry(slot) : null;
  const r = s.recipes.resolve(id, planEntry?.recipeId === id ? planEntry.servings : undefined);
  const steps = s.recipes.steps(r, lang);
  const obs = s.recipes.observation(r, lang);
  const recipe = r.recipe;
  const name = (itemId: string) => s.catalog.itemName(itemId, lang);
  const update = (fn: Parameters<typeof s.variants.update>[1]) => s.variants.update(id, fn);

  const setServings = (n: number) => {
    if (planEntry?.recipeId === id && slot !== undefined) s.plan.setServings(slot, n);
    else update((v) => v.withServings(n));
  };

  return (
    <div className="detail">
      <div className="detail-bar">
        <button type="button" className="btn ghost" onClick={() => history.length > 1 ? history.back() : go({ name: "recipes" })}>← {t.back}</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => go({ name: "cook", id, slot })}>▶ {t.startCooking}</button>
      </div>

      <p className="small muted">{recipe.source === "I" ? t.sourceI : recipe.source === "T" ? t.sourceT : t.sourceX}{slot !== undefined ? ` · ${t.days[dayOf(slot)]}, ${t.meals[mealOf(slot)].toLowerCase()}` : ""}</p>
      <h2>{recipe.title[lang]}</h2>
      <div className="meta"><span>⏱ {r.minutes} {t.min}</span>{r.kcalPerServing > 0 && <span>≈ {r.kcalPerServing} {t.kcal}</span>}</div>

      <div className="controls">
        <div><h4>{t.servings}</h4><Stepper value={r.servings} min={MIN_SERVINGS} max={MAX_SERVINGS} label={t.servings} onChange={setServings} /></div>
        {recipe.protein && (
          <div><h4>{t.protein}</h4>
            <Segmented label={t.protein} value={r.proteinId!} onChange={(v) => update((x) => x.withProtein(v))}
              options={recipe.protein.options.map((o) => ({ value: o, label: name(o) }))} /></div>
        )}
        {recipe.side && (
          <div><h4>{t.side}</h4>
            <Segmented label={t.side} value={r.sideId!} onChange={(v) => update((x) => x.withSide(v))}
              options={recipe.side.options.map((o) => ({ value: o, label: o === NO_SIDE ? t.none : name(o) }))} /></div>
        )}
        {slot === undefined && (
          <div><h4>{t.addToPlan} · {t.week} {s.plan.week().number}</h4>
            <div className="seg" role="group" aria-label={t.meal}>
              {t.meals.map((m, k) => (
                <button key={k} type="button" aria-pressed={meal === k} className={meal === k ? "on" : ""} onClick={() => setMeal(k)}>{m}</button>
              ))}
            </div>
            <div className="days">
              {t.daysShort.map((d, i) => {
                const at = slotOf(i, meal);
                const on = plan.entry(at)?.recipeId === id;
                return <button key={i} type="button" aria-pressed={on} aria-label={`${t.days[i]}, ${t.meals[meal]}`} className={on ? "on" : ""}
                  onClick={() => { s.plan.toggleSlot(at, id, r.servings); showToast(on ? t.removed : `${t.added}: ${t.days[i]}, ${t.meals[meal].toLowerCase()}`); }}>{d}</button>;
              })}
            </div></div>
        )}
      </div>

      <details className="reflux" open={obs.present.length > 0}>
        <summary>🩺 {t.refluxTitle}{obs.present.length > 0 ? " ⚠" : ""}</summary>
        <p>{obs.intro}</p>
        {obs.present.length > 0
          ? <><p className="warn"><b>{t.refluxPresent}</b></p><ul>{obs.present.map((p) => <li key={p.tag}><b>{p.items.join(", ")}</b> — {p.note}</li>)}</ul></>
          : <p>✓ {t.refluxAllGood}</p>}
        {obs.avoided.length > 0 && <><p>{t.refluxAvoided}</p><ul>{obs.avoided.map((a) => <li key={a.tag}><b>{a.items.join(", ")}</b> — {a.note}</li>)}</ul></>}
        <ul className="small">{obs.tips.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </details>

      <div className="section-head">
        <h4>{t.ingredients} ({r.servings})</h4>
        <button type="button" className="btn ghost small-btn" onClick={() => setEditing(!editing)}>{editing ? `✓ ${t.doneEditing}` : `✎ ${t.editIngredients}`}</button>
      </div>
      <ul className="ing">
        {r.ingredients.map((i) => <IngredientRow key={i.slot} ing={i} editing={editing} recipeId={id} factor={r.factor} />)}
      </ul>
      {editing && <AddIngredient recipeId={id} factor={r.factor} />}
      {!r.variant.isPristine && (
        <button type="button" className="btn ghost danger" onClick={() => { if (confirm(t.resetConfirm)) s.variants.reset(id); }}>↺ {t.resetRecipe}</button>
      )}

      <h4>{t.steps}</h4>
      <ol className="steps">
        {steps.map((st, i) => <StepItem key={st.key} step={st} index={i} recipeId={id} />)}
      </ol>
      {recipe.isUser && (
        <button type="button" className="btn ghost danger" onClick={() => { if (confirm(t.deleteRecipeConfirm)) { s.userRecipes.remove(id); go({ name: "recipes" }); } }}>🗑 {t.deleteRecipe}</button>
      )}
      <button type="button" className="btn wide" onClick={() => go({ name: "cook", id, slot })}>▶ {t.startCooking}</button>

      {recipe.suggestedSides.length > 0 && (
        <>
          <h4>{t.suggestedSides}</h4>
          <div className="gars">
            {recipe.suggestedSides.map((g) => {
              const d = s.catalog.sideDish(g);
              return d ? <div key={g} className="gar"><b>{d.name[lang]}</b> <span className="small muted">⏱ {d.minutes} {t.min}</span><p><GlossaryText text={d.how[lang]} /></p></div> : null;
            })}
          </div>
        </>
      )}
      <Toast message={toast} />
    </div>
  );
}

function IngredientRow({ ing, editing, recipeId, factor }: { ing: ResolvedIngredient; editing: boolean; recipeId: string; factor: number }) {
  const s = useServices();
  const { lang, t } = useLang();
  const label = ing.customName ?? (ing.itemId ? s.catalog.itemName(ing.itemId, lang) : "");
  const shelf = ing.itemId ? s.catalog.item(ing.itemId).shelf : "";
  const update = (fn: Parameters<typeof s.variants.update>[1]) => s.variants.update(recipeId, fn);
  const removed = !ing.custom && ing.kind === "ingredient" && s.variants.get(recipeId).isRemoved(ing.slot);
  const ref = ing.options.find((o) => o.itemId)?.itemId;
  const omittedName = ref ? s.catalog.itemName(ref, lang) : "";
  const editableAmount = !ing.quantity.isToTaste && !ing.omitted && ing.slot !== "panOil";

  if (ing.omitted && !editing) return null;
  return (
    <li className={`${ing.changed ? "changed" : ""} ${ing.omitted ? "omitted" : ""}`}>
      <span className="q">{ing.omitted ? "–" : ing.quantity.format(lang)}</span>
      <span className="n">
        {ing.omitted ? <s>{omittedName || t.leaveOut}</s> : label}
        {ing.irritant && !ing.omitted && <span className="warn" title={t.irritantFlag}> ⚠</span>}
        {shelf && !ing.omitted && <span className="de">{shelf}</span>}
        {editing && (
          <span className="edit">
            {ing.options.length > 1 && (
              <span className="alts" role="radiogroup" aria-label={t.choose}>
                {ing.options.map((o, idx) => (
                  <button key={idx} type="button" role="radio" aria-checked={idx === ing.optionIndex && !removed}
                    className={idx === ing.optionIndex && !removed ? "on" : ""}
                    onClick={() => update((v) => v.withRemoved(ing.slot, false).withChoice(ing.slot, idx))}>
                    {o.itemId ? s.catalog.itemName(o.itemId, lang) : t.leaveOut}
                    {o.itemId && s.catalog.item(o.itemId).irritant ? " ⚠" : ""}
                  </button>
                ))}
              </span>
            )}
            {editableAmount && (
              <label className="amount">{t.amount}:{" "}
                <input type="number" inputMode="decimal" min={0} step="any" defaultValue={ing.quantity.amount ?? ""} key={`${ing.slot}-${ing.quantity.amount}`}
                  onBlur={(e) => {
                    const n = Number(e.target.value);
                    if (!Number.isFinite(n) || n <= 0 || n === ing.quantity.amount) return;
                    if (ing.custom) {
                      const c = s.variants.get(recipeId).custom.find((x) => x.id === ing.slot);
                      if (c) update((v) => v.withCustom({ ...c, amount: n / factor }));
                    } else update((v) => v.withAmount(ing.slot, n / factor));
                  }} /> {ing.quantity.unitLabel(lang)}
              </label>
            )}
            {ing.custom
              ? <button type="button" className="link danger" onClick={() => update((v) => v.withoutCustom(ing.slot))}>{t.remove}</button>
              : ing.kind === "ingredient" && ing.slot !== "panOil" && (removed
                ? <button type="button" className="link" onClick={() => update((v) => v.withRemoved(ing.slot, false))}>{t.restore}</button>
                : !ing.omitted && <button type="button" className="link danger" onClick={() => update((v) => v.withRemoved(ing.slot, true))}>{t.remove}</button>)}
          </span>
        )}
      </span>
    </li>
  );
}

const UNITS: Unit[] = ["g", "ml", "pc", "tsp", "tbsp", "pinch", "handful", "slice", "can", "clove", "stalk"];

function AddIngredient({ recipeId, factor }: { recipeId: string; factor: number }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<Unit>("g");
  return (
    <form className="add-ing" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return;
      const n = Number(amount);
      s.variants.update(recipeId, (v) => v.withCustom({
        id: `c${Date.now().toString(36)}`, name: name.trim(),
        amount: amount && Number.isFinite(n) && n > 0 ? n / factor : null, unit: amount ? unit : null
      }));
      setName(""); setAmount("");
    }}>
      <input aria-label={t.ingName} placeholder={t.ingName} value={name} onChange={(e) => setName(e.target.value)} />
      <input aria-label={t.ingAmount} placeholder={t.ingAmount} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <select aria-label="unit" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
        {UNITS.map((u) => <option key={u} value={u}>{u === "pc" ? "×" : Quantity.of(2, u).unitLabel(lang)}</option>)}
      </select>
      <button type="submit" className="btn">+ {t.add}</button>
    </form>
  );
}

function StepItem({ step, index, recipeId }: { step: RenderedStep; index: number; recipeId: string }) {
  const s = useServices();
  const { t } = useLang();
  const [edit, setEdit] = useState(false);
  const [showOrig, setShowOrig] = useState(false);
  const [draft, setDraft] = useState(step.text);
  return (
    <li className="step">
      <span className="num" aria-hidden>{index === 0 ? "★" : index}</span>
      <div className="body">
        <h5>{step.title}</h5>
        <StepDetails step={step} />
        {step.key !== "intro" && (
          <div className="row">
            <button type="button" className="link" onClick={() => { setDraft(step.text); setEdit(true); }}>✎ {t.editStep}</button>
            {step.edited && <button type="button" className="link" onClick={() => setShowOrig(!showOrig)}>{t.showOriginal}</button>}
          </div>
        )}
        {showOrig && <p className="small muted orig">{t.original}: {step.originalText}</p>}
        {edit && (
          <Modal title={`${t.editStep}: ${step.title}`} onClose={() => setEdit(false)}>
            <textarea rows={7} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t.yourEdit} />
            <div className="row">
              <button type="button" className="btn" onClick={() => {
                s.variants.update(recipeId, (v) => v.withStepNote(step.key, draft === step.originalText ? null : draft));
                setEdit(false);
              }}>{t.save}</button>
              {step.edited && <button type="button" className="btn ghost" onClick={() => { s.variants.update(recipeId, (v) => v.withStepNote(step.key, null)); setEdit(false); }}>{t.revert}</button>}
            </div>
          </Modal>
        )}
      </div>
    </li>
  );
}
