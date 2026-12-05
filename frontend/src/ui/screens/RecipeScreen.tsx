import { dayOf, mealOf, slotOf } from "../../domain/MealPlan";
import { useState } from "react";
import { Quantity, type Unit } from "../../domain/Quantity";
import { MAX_SERVINGS, MIN_SERVINGS, type ResolvedIngredient, type ResolvedRecipe } from "../../domain/RecipeResolver";
import { NO_SIDE } from "../../domain/Recipe";
import type { RenderedStep } from "../../domain/Step";
import { useLang, useServices } from "../AppContext";
import { GlossaryText, KcalBadge, Modal, Pencil, Segmented, SensitivityIcons, StepDetails, Stepper, Toast } from "../components/common";
import { INTOLERANCE_NOTES, SENSITIVITIES, type Sensitivity } from "../../domain/Sensitivity";
import { OfflineError, SignedOutError } from "../../application/ports";
import { IngredientError } from "../../application/services";
import { useToast, type Route } from "../hooks";
import { ProposeMeal } from "../components/Proposals";

export function RecipeScreen({ id, slot, go }: { id: string; slot?: number; go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [editing, setEditing] = useState(false);
  const [meal, setMeal] = useState<number | null>(null);
  const [toast, showToast] = useToast();
  if (!s.catalog.hasRecipe(id)) return <p className="empty">404</p>;

  const plan = s.plan.get();
  const planEntry = slot !== undefined ? plan.entry(slot) : null;
  const r = s.recipes.resolve(id, planEntry?.recipeId === id ? planEntry.servings : undefined);
  const steps = s.recipes.steps(r, lang);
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
        <button type="button" className={`btn ghost heart${s.favourites.isMine(id) ? " on" : ""}`} aria-pressed={s.favourites.isMine(id)} aria-label={t.favToggle}
          onClick={() => showToast(s.favourites.toggle(id) ? t.favAdded : t.favRemoved)}>{s.favourites.isMine(id) ? "♥" : "♡"}</button>
        <button type="button" className="btn" onClick={() => go({ name: "cook", id, slot })}>▶ {t.startCooking}</button>
      </div>

      <p className="small muted">{recipe.source === "I" ? t.sourceI : recipe.source === "T" ? t.sourceT : t.sourceX}{slot !== undefined ? ` · ${t.days[dayOf(slot)]}, ${t.meals[mealOf(slot)].toLowerCase()}` : ""}</p>
      <h2>{recipe.title[lang]}</h2>
      <div className="meta"><span>⏱ {r.minutes} {t.min}</span><KcalBadge r={r} /></div>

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
            {meal === null ? <p className="small muted">{t.pickMealFirst}</p> : (
              <div className="days">
                {t.daysShort.map((d, i) => {
                  const at = slotOf(i, meal);
                  const on = plan.entry(at)?.recipeId === id;
                  return <button key={i} type="button" aria-pressed={on} aria-label={`${t.days[i]}, ${t.meals[meal]}`} className={on ? "on" : ""}
                    onClick={() => { s.plan.toggleSlot(at, id, r.servings); showToast(on ? t.removed : `${t.added}: ${t.days[i]}, ${t.meals[meal].toLowerCase()}`); }}>{d}</button>;
                })}
              </div>
            )}</div>
        )}
        <ProposeMeal recipeId={id} servings={r.servings} onSent={showToast} />
      </div>

      <SensitivityLegend r={r} />

      <div className="section-head">
        <h4>{t.ingredients} ({r.servings})</h4>
        <Pencil on={editing} label={editing ? t.doneEditing : t.editIngredients} onClick={() => setEditing(!editing)} inline />
      </div>
      <ul className="ing">
        {r.ingredients.map((i) => <IngredientRow key={i.slot} ing={i} editing={editing} recipeId={id} factor={r.factor} />)}
      </ul>
      {editing && <AddIngredient recipeId={id} factor={r.factor} />}
      {!r.variant.isPristine && (
        <button type="button" className="btn ghost danger" onClick={() => { if (confirm(t.resetConfirm)) s.variants.reset(id); }}>↺ {t.resetRecipe}</button>
      )}

      <CaloriesPanel r={r} recipeId={id} />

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

function IngredientRow({ ing, editing: editingAll, recipeId, factor }: { ing: ResolvedIngredient; editing: boolean; recipeId: string; factor: number }) {
  const s = useServices();
  const { lang, t } = useLang();
  // the pencil in the corner of one ingredient opens just that one; the one by the heading opens all of them
  const [openOne, setOpenOne] = useState(false);
  const editing = editingAll || openOne;
  const editable = ing.slot !== "panOil";
  const label = ing.customName ?? (ing.itemId ? s.catalog.itemName(ing.itemId, lang) : "");
  const shelf = ing.itemId ? s.catalog.item(ing.itemId).shelf : "";
  const update = (fn: Parameters<typeof s.variants.update>[1]) => s.variants.update(recipeId, fn);
  const removed = !ing.custom && ing.kind === "ingredient" && s.variants.get(recipeId).isRemoved(ing.slot);
  const ref = ing.options.find((o) => o.itemId)?.itemId;
  const omittedName = ref ? s.catalog.itemName(ref, lang) : "";
  // ingredients merged into one another can leave the same choice twice: show it once
  const firstSame = (i: number) => ing.options.findIndex((x) => x.itemId === ing.options[i].itemId);
  const distinct = ing.options.filter((_, i) => firstSame(i) === i);
  const chosenIdx = ing.options[ing.optionIndex] ? firstSame(ing.optionIndex) : ing.optionIndex;
  const editableAmount = !ing.quantity.isToTaste && !ing.omitted && ing.slot !== "panOil";

  if (ing.omitted && !editing) return null;
  return (
    <li className={`${ing.changed ? "changed" : ""} ${ing.omitted ? "omitted" : ""} ${editable ? "has-pencil" : ""}`}>
      {editable && <Pencil on={editing} label={editing ? t.doneEditing : t.editIngredient} onClick={() => setOpenOne(!openOne)} disabled={editingAll} />}
      <span className="q">{ing.omitted ? "–" : ing.quantity.format(lang)}</span>
      <span className="n">
        {ing.omitted ? <s>{omittedName || t.leaveOut}</s> : label}
        {!ing.omitted && <SensitivityIcons itemId={ing.itemId} />}
        {shelf && !ing.omitted && <span className="de">{shelf}</span>}
        {editing && (
          <span className="edit">
            {distinct.length > 1 && (
              <span className="alts" role="radiogroup" aria-label={t.choose}>
                {ing.options.map((o, idx) => idx !== firstSame(idx) ? null : (
                  <button key={idx} type="button" role="radio" aria-checked={idx === chosenIdx && !removed}
                    className={idx === chosenIdx && !removed ? "on" : ""}
                    onClick={() => update((v) => v.withRemoved(ing.slot, false).withChoice(ing.slot, idx, ing.defaultIndex ?? 0))}>
                    {o.itemId ? s.catalog.itemName(o.itemId, lang) : t.leaveOut}
                    <SensitivityIcons itemId={o.itemId} />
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
            {ing.kind === "ingredient" && !ing.custom && !ing.omitted && ing.itemId && ing.slot !== "panOil" && (
              <ReplaceItem recipeId={recipeId} slot={ing.slot} current={ing.itemId} />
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

/** Use another ingredient you already have in this recipe, or merge the two everywhere. */
function ReplaceItem({ recipeId, slot, current }: { recipeId: string; slot: string; current: string }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [target, setTarget] = useState("");
  const options = s.catalog.itemIds.filter((id) => id !== current)
    .map((id) => ({ id, name: s.catalog.itemName(id, lang) })).sort((a, b) => a.name.localeCompare(b.name, lang));
  const attempt = (fn: () => void) => {
    try { fn(); setTarget(""); } catch (e) { alert(e instanceof IngredientError ? t.ingredientErrors[e.code] : t.spaceFailed); }
  };
  return (
    <span className="replace">
      <select aria-label={t.replaceWith} value={target} onChange={(e) => setTarget(e.target.value)}>
        <option value="">{t.replaceWith}…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      {target && (
        <span className="row">
          <button type="button" className="btn" onClick={() => attempt(() => s.ingredients.useInRecipe(recipeId, slot, target))}>{t.replaceHere}</button>
          <button type="button" className="btn ghost" onClick={() => {
            const from = s.catalog.itemName(current, lang), to = s.catalog.itemName(target, lang);
            if (confirm(t.ingMergeConfirm(from, to))) attempt(() => s.ingredients.merge(current, target));
          }}>{t.replaceEverywhere}</button>
        </span>
      )}
    </span>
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
    <li className={`step ${step.key !== "intro" ? "has-pencil" : ""}`}>
      {step.key !== "intro" && <Pencil label={t.editStep} onClick={() => { setDraft(step.text); setEdit(true); }} />}
      <span className="num" aria-hidden>{index === 0 ? "★" : index}</span>
      <div className="body">
        <h5>{step.title}</h5>
        <StepDetails step={step} />
        {step.key !== "intro" && step.edited && (
          <div className="row">
            <button type="button" className="link" onClick={() => setShowOrig(!showOrig)}>{t.showOriginal}</button>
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

/** Shows the calorie total and, for ingredients with a missing number, lets you type it or look it up. */
function CaloriesPanel({ r, recipeId }: { r: ResolvedRecipe; recipeId: string }) {
  const s = useServices();
  const { t } = useLang();
  const k = s.recipes.kcal(r);
  // only ingredients the user owns can be filled in; built-in ones already carry their numbers
  const rows = k.unknown.flatMap((u) => {
    const ing = r.ingredients.find((i) => i.slot === u.slot);
    return ing && (ing.custom || ing.itemId?.startsWith("u-")) ? [{ ing, missing: u.missing }] : [];
  });
  if (!rows.length) return null;
  return (
    <details className="kcal-panel" open>
      <summary>🔥 {t.kcalTitle}: {k.perServing === null ? t.kcalNone : <KcalBadge r={r} />}</summary>
      <p className="small muted">{t.kcalIntro}</p>
      {rows.map(({ ing, missing }) => <NutritionRow key={`${ing.slot}-${missing}`} ing={ing} missing={missing} recipeId={recipeId} />)}
    </details>
  );
}

function NutritionRow({ ing, missing, recipeId }: { ing: ResolvedIngredient; missing: "kcal" | "weight"; recipeId: string }) {
  const s = useServices();
  const { lang, t } = useLang();
  const name = ing.customName ?? (ing.itemId ? s.catalog.itemName(ing.itemId, lang) : "");
  const [value, setValue] = useState("");
  const [hits, setHits] = useState<{ name: string; kcal100: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const apply = (patch: { kcal100?: number; totalGrams?: number }) => {
    const per = patch.totalGrams !== undefined && ing.quantity.amount ? patch.totalGrams / ing.quantity.amount : undefined;
    if (ing.custom) {
      s.variants.update(recipeId, (v) => {
        const c = v.custom.find((x) => x.id === ing.slot);
        return c ? v.withCustom({ ...c, ...(patch.kcal100 !== undefined ? { kcal100: patch.kcal100 } : {}), ...(per !== undefined ? { gramsPerUnit: per } : {}) }) : v;
      });
    } else if (ing.itemId) {
      s.userRecipes.setNutrition(recipeId, ing.itemId, {
        ...(patch.kcal100 !== undefined ? { kcal100: patch.kcal100 } : {}),
        ...(per !== undefined ? { gramsPerUnit: { unit: ing.quantity.unit, grams: per } } : {})
      });
    }
  };

  const save = () => {
    const n = Number(value.replace(",", "."));
    if (!Number.isFinite(n) || n < 0) return;
    if (missing === "kcal") apply({ kcal100: Math.min(900, n) });
    else if (n > 0) apply({ totalGrams: n });
  };

  const lookup = async () => {
    setBusy(true); setProblem(""); setHits(null);
    try {
      const found = await s.nutrition.search(name);
      setHits(found);
      if (!found.length) setProblem(t.lookupNone);
    } catch (e) {
      setProblem(e instanceof OfflineError ? t.lookupOffline : e instanceof SignedOutError ? t.lookupSignedOut : t.lookupFailed);
    } finally { setBusy(false); }
  };

  return (
    <div className="nrow">
      <b>{name}</b> <span className="small muted">{ing.quantity.format(lang)}</span>
      <form className="row" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input inputMode="decimal" aria-label={missing === "kcal" ? t.kcalPer100 : `${t.weighs} (${t.weighsHint})`}
          placeholder={missing === "kcal" ? t.kcalPer100 : `${t.weighs} (g)`} value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="btn" disabled={!value.trim()}>{t.setKcal}</button>
        {missing === "kcal" && <button type="button" className="btn ghost" disabled={busy} onClick={lookup}>{busy ? t.looking : `🔎 ${t.lookup}`}</button>}
      </form>
      {missing === "weight" && <p className="small muted">{t.weighsHint}</p>}
      {problem && <p className="small warn" role="status">{problem}</p>}
      {hits && hits.length > 0 && (
        <ul className="hits">
          {hits.map((h) => <li key={h.name}><button type="button" className="btn ghost" onClick={() => apply({ kcal100: h.kcal100 })}>{h.name} — {h.kcal100} {t.kcalPer100}</button></li>)}
        </ul>
      )}
    </div>
  );
}

/** Which marked ingredients this version contains, what each icon means, and that the choice is the person's. */
function SensitivityLegend({ r }: { r: ResolvedRecipe }) {
  const s = useServices();
  const { lang, t } = useLang();
  const found = new Map<Sensitivity, string[]>();
  for (const i of r.ingredients) {
    if (i.omitted || !i.itemId) continue;
    for (const tag of s.sensitivity.of(i.itemId)) found.set(tag, [...(found.get(tag) ?? []), s.catalog.itemName(i.itemId, lang)]);
  }
  const notes = s.catalog.dietary.tags as Record<string, { ro: string; en: string }>;
  const note = (tag: Sensitivity) => (tag in INTOLERANCE_NOTES ? INTOLERANCE_NOTES[tag as keyof typeof INTOLERANCE_NOTES] : notes[tag])?.[lang] ?? "";
  const rows = [...found.entries()].sort(([a], [b]) => (SENSITIVITIES[a].group === SENSITIVITIES[b].group ? 0 : SENSITIVITIES[a].group === "reflux" ? -1 : 1));
  return (
    <details className="reflux" open={rows.length > 0}>
      <summary>🩺 {t.sensTitle}{rows.length > 0 ? ` · ${rows.map(([tag]) => SENSITIVITIES[tag].icon).join(" ")}` : ""}</summary>
      <p>{s.catalog.dietary.intro[lang]}</p>
      {rows.length === 0 ? <p>✓ {t.sensNone}</p> : (
        <ul className="legend">
          {rows.map(([tag, items]) => (
            <li key={tag}>
              <span className="ico" aria-hidden>{SENSITIVITIES[tag].icon}</span>
              <span><b>{SENSITIVITIES[tag].name[lang]}</b>{SENSITIVITIES[tag].group === "reflux" ? ` · ${t.sensReflux}` : ""}: {[...new Set(items)].join(", ")}. <span className="muted">{note(tag)}</span></span>
            </li>
          ))}
        </ul>
      )}
      <ul className="small">{s.catalog.dietary.general.map((g, k) => <li key={k}>{g[lang]}</li>)}</ul>
    </details>
  );
}
