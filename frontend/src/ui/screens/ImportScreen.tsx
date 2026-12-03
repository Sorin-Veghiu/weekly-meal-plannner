import { useState } from "react";
import type { Unit } from "../../domain/Quantity";
import type { RecipeDraft } from "../../domain/UserRecipeBuilder";
import { useLang, useServices } from "../AppContext";
import type { Route } from "../hooks";

const UNITS: Unit[] = ["g", "ml", "pc", "tsp", "tbsp", "pinch", "handful", "slice", "can", "clove", "stalk"];
const UNIT_LABEL: Record<Unit, string> = { g: "g", ml: "ml", pc: "×", tsp: "tsp", tbsp: "tbsp", pinch: "pinch", handful: "handful", slice: "slice", can: "can", clove: "clove", stalk: "stalk" };

/** Paste a recipe → check how the app understood it → save it as a normal recipe. */
export function ImportScreen({ go }: { go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<RecipeDraft | null>(null);
  const [error, setError] = useState("");

  const read = () => {
    const d = s.userRecipes.draft(text, "");
    if (d.ingredients.length === 0 && d.steps.length === 0) { setError(t.importNothing); return; }
    setError("");
    setDraft(d);
  };

  if (!draft) {
    return (
      <>
        <h2>{t.importTitle}</h2>
        <p className="muted">{t.importHelp}</p>
        <textarea className="paste" rows={12} value={text} aria-label={t.importTitle} placeholder={t.importPlaceholder}
          onChange={(e) => setText(e.target.value)} />
        {error && <p className="warn" role="alert">{error}</p>}
        <button type="button" className="btn wide" disabled={!text.trim()} onClick={read}>{t.importRead}</button>
      </>
    );
  }

  const set = (patch: Partial<RecipeDraft>) => setDraft({ ...draft, ...patch });
  const setIng = (i: number, patch: Partial<RecipeDraft["ingredients"][number]>) =>
    set({ ingredients: draft.ingredients.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const setStep = (i: number, text: string) => set({ steps: draft.steps.map((x, k) => (k === i ? { ...x, text, timer: s.userRecipes.timerIn(text) } : x)) });
  const items = s.catalog.itemIds.map((id) => ({ id, name: s.catalog.itemName(id, lang) })).sort((a, b) => a.name.localeCompare(b.name, lang));
  const valid = draft.title.trim() && draft.ingredients.some((i) => i.name.trim()) && draft.steps.some((x) => x.text.trim());

  const save = () => { const id = s.userRecipes.add(draft); go({ name: "recipe", id }); };

  return (
    <>
      <h2>{t.importReview}</h2>
      <p className="note">{t.importReviewHelp}</p>

      <div className="stack">
        <label>{t.importName}<input value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <div className="row">
          <label>{t.servings}<input type="number" inputMode="numeric" min={1} max={24} value={draft.servings}
            onChange={(e) => set({ servings: Math.max(1, Number(e.target.value) || 1) })} /></label>
          <label>{t.min}<input type="number" inputMode="numeric" min={1} max={600} value={draft.minutes}
            onChange={(e) => set({ minutes: Math.max(1, Number(e.target.value) || 1) })} /></label>
        </div>
      </div>

      <h4>{t.ingredients}</h4>
      {draft.ingredients.map((ing, i) => (
        <div className="imp-card" key={i}>
          <div className="imp-line">
            <input className="amt" inputMode="decimal" aria-label={t.amount} placeholder="—" value={ing.amount ?? ""}
              onChange={(e) => { const n = Number(e.target.value.replace(",", ".")); setIng(i, { amount: e.target.value === "" || !Number.isFinite(n) ? null : n }); }} />
            <select aria-label={t.unit} value={ing.unit ?? ""} onChange={(e) => setIng(i, { unit: (e.target.value || null) as Unit | null })}>
              <option value="">—</option>
              {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
            </select>
            <input className="nm" aria-label={t.ingredient} value={ing.name}
              onChange={(e) => setIng(i, { name: e.target.value, itemId: s.userRecipes.match(e.target.value) })} />
          </div>
          <div className="imp-line">
            <select aria-label={t.importMatch} value={ing.itemId ?? ""} onChange={(e) => setIng(i, { itemId: e.target.value || null })}>
              <option value="">{t.importOwn}</option>
              {items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button type="button" className="link" onClick={() => set({ ingredients: draft.ingredients.filter((_, k) => k !== i) })}>{t.remove}</button>
          </div>
          {ing.raw && <p className="small muted imp-raw">“{ing.raw}”</p>}
        </div>
      ))}
      <button type="button" className="btn ghost" onClick={() => set({ ingredients: [...draft.ingredients, { amount: null, unit: null, name: "", itemId: null }] })}>+ {t.addIngredient}</button>

      <h4>{t.steps}</h4>
      {draft.steps.map((st, i) => (
        <div className="imp-card" key={i}>
          <b>{t.stepOf(i + 1, draft.steps.length)}</b>
          <textarea rows={3} aria-label={t.stepOf(i + 1, draft.steps.length)} value={st.text} onChange={(e) => setStep(i, e.target.value)} />
          <div className="imp-line">
            {st.timer ? <span className="small muted">⏱ {st.timer} {t.min}</span> : <span />}
            <button type="button" className="link" onClick={() => set({ steps: draft.steps.filter((_, k) => k !== i) })}>{t.remove}</button>
          </div>
        </div>
      ))}
      <button type="button" className="btn ghost" onClick={() => set({ steps: [...draft.steps, { text: "" }] })}>+ {t.addStep}</button>

      <p className="small muted">{t.importKept}</p>
      <button type="button" className="btn wide" disabled={!valid} onClick={save}>{t.importSave}</button>
      <button type="button" className="link" onClick={() => setDraft(null)}>{t.importBack}</button>
    </>
  );
}
