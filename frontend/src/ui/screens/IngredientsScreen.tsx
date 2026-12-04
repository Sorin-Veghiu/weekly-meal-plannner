import { useState } from "react";
import { IngredientError, type IngredientRow } from "../../application/services";
import { OfflineError, SignedOutError } from "../../application/ports";
import type { Aisle } from "../../domain/SeedTypes";
import { useLang, useServices } from "../AppContext";
import type { Route } from "../hooks";

const AISLES: Aisle[] = ["produce", "meat", "deli", "dairy", "bakery", "frozen", "pantry"];
interface Form { ro: string; en: string; aisle: Aisle; shelf: string; kcal: string; grams: string }
const num = (x: string) => (x.trim() === "" ? undefined : Number(x.replace(",", ".")));
const blank: Form = { ro: "", en: "", aisle: "produce", shelf: "", kcal: "", grams: "" };

/** The list of every ingredient: rename it (all recipes follow), add new ones, delete the unused. */
export function IngredientsScreen({ go }: { go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null); // an id, or "new"
  const [form, setForm] = useState<Form>(blank);
  const [problem, setProblem] = useState("");
  const [hits, setHits] = useState<{ name: string; kcal100: number }[] | null>(null);
  const [looking, setLooking] = useState(false);
  const [mergeInto, setMergeInto] = useState("");

  const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const all = s.ingredients.list().sort((a, b) => a.name[lang].localeCompare(b.name[lang], lang));
  const rows = all
    .filter((r) => !q.trim() || norm(s.catalog.itemNames(r.id).join(" ")).includes(norm(q.trim())))
    .sort((a, b) => a.name[lang].localeCompare(b.name[lang], lang));

  const edit = (r: IngredientRow) => {
    setProblem(""); setOpen(r.id);
    setForm({ ro: r.name.ro, en: r.name.en, aisle: r.aisle === "none" ? "pantry" : r.aisle, shelf: r.shelf, kcal: r.kcal100 === undefined ? "" : String(r.kcal100), grams: r.gramsPerPiece === undefined ? "" : String(r.gramsPerPiece) });
    setHits(null); setMergeInto("");
  };
  const add = () => { setProblem(""); setOpen("new"); setForm(blank); };
  const explain = (e: unknown) => setProblem(e instanceof IngredientError ? t.ingredientErrors[e.code] : t.spaceFailed);
  const input = () => ({ ro: form.ro, en: form.en, aisle: form.aisle, shelf: form.shelf, kcal100: num(form.kcal), gramsPerPiece: num(form.grams) });
  const save = () => {
    try { if (open === "new") s.ingredients.add(input()); else if (open) s.ingredients.update(open, input()); setOpen(null); setProblem(""); }
    catch (e) { explain(e); }
  };
  const lookup = async () => {
    setLooking(true); setProblem(""); setHits(null);
    try {
      const found = await s.nutrition.search(form.en.trim() || form.ro.trim());
      setHits(found);
      if (!found.length) setProblem(t.lookupNone);
    } catch (e) {
      setProblem(e instanceof OfflineError ? t.lookupOffline : e instanceof SignedOutError ? t.lookupSignedOut : t.lookupFailed);
    } finally { setLooking(false); }
  };
  const run = (fn: () => void, ask?: string) => {
    if (ask && !confirm(ask)) return;
    try { fn(); setOpen(null); setProblem(""); } catch (e) { explain(e); }
  };

  const editor = (r?: IngredientRow) => (
    <form className="ing-edit" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {problem && <p className="small warn" role="status">{problem}</p>}
      <label>{t.ingNameRo}<input value={form.ro} maxLength={80} onChange={(e) => setForm({ ...form, ro: e.target.value })} /></label>
      <label>{t.ingNameEn}<input value={form.en} maxLength={80} onChange={(e) => setForm({ ...form, en: e.target.value })} /></label>
      <label>{t.ingAisle}
        <select value={form.aisle} onChange={(e) => setForm({ ...form, aisle: e.target.value as Aisle })}>
          {AISLES.map((a) => <option key={a} value={a}>{t.aisles[a]}</option>)}
        </select>
      </label>
      <label>{t.ingShelf}<input value={form.shelf} maxLength={80} onChange={(e) => setForm({ ...form, shelf: e.target.value })} /></label>
      <label>{t.ingKcal}<input inputMode="decimal" value={form.kcal} maxLength={5} onChange={(e) => setForm({ ...form, kcal: e.target.value })} /></label>
      <button type="button" className="btn ghost" disabled={looking || !(form.en.trim() || form.ro.trim())} onClick={lookup}>{looking ? t.looking : `🔎 ${t.lookup}`}</button>
      {hits && hits.length > 0 && (
        <ul className="hits">
          {hits.map((h) => <li key={h.name}><button type="button" className="btn ghost" onClick={() => { setForm({ ...form, kcal: String(h.kcal100) }); setHits(null); }}>{h.name} — {h.kcal100} {t.kcalPer100}</button></li>)}
        </ul>
      )}
      <label>{t.ingGrams}<input inputMode="decimal" value={form.grams} maxLength={6} onChange={(e) => setForm({ ...form, grams: e.target.value })} /></label>
      <div className="row">
        <button type="submit" className="btn">{t.save}</button>
        <button type="button" className="btn ghost" onClick={() => { setOpen(null); setProblem(""); }}>{t.cancel}</button>
        {r?.edited && <button type="button" className="btn ghost" onClick={() => run(() => s.ingredients.reset(r.id))}>{t.ingReset}</button>}
        {r && r.usedIn.length === 0 && <button type="button" className="btn ghost danger" onClick={() => run(() => s.ingredients.remove(r.id), t.ingDeleteConfirm(r.name[lang]))}>{t.ingDelete}</button>}
      </div>
      {r && r.usedIn.length > 0 && <p className="small muted">{t.ingInUse}: {r.usedIn.map((x) => x[lang]).join(", ")}</p>}
      {r && (
        <div className="ing-merge">
          <b>{t.ingMerge}</b>
          <p className="small muted">{t.ingMergeHelp}</p>
          <div className="row">
            <select aria-label={t.ingMergeInto} value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
              <option value="">{t.ingMergeInto}…</option>
              {all.filter((x) => x.id !== r.id).map((x) => <option key={x.id} value={x.id}>{x.name[lang]}</option>)}
            </select>
            <button type="button" className="btn" disabled={!mergeInto}
              onClick={() => run(() => s.ingredients.merge(r.id, mergeInto), t.ingMergeConfirm(r.name[lang], s.catalog.itemName(mergeInto, lang)))}>{t.ingMergeBtn}</button>
          </div>
        </div>
      )}
    </form>
  );

  return (
    <>
      <button type="button" className="btn ghost" onClick={() => go({ name: "settings" })}>← {t.back}</button>
      <h2>{t.ingTitle}</h2>
      <p className="note">{t.ingHelp}</p>
      <div className="addrow">
        <input type="search" aria-label={t.search} placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn" onClick={add}>+ {t.ingNew}</button>
      </div>
      {open === "new" && editor()}
      <ul className="ing-list">
        {rows.map((r) => (
          <li key={r.id}>
            <button type="button" className="ing-row" aria-expanded={open === r.id} onClick={() => (open === r.id ? setOpen(null) : edit(r))}>
              <span><b>{r.name[lang]}</b>{r.edited ? " ✎" : ""}</span>
              <span className="small muted">{t.aisles[r.aisle]} · {r.usedIn.length ? t.ingUsed(r.usedIn.length) : t.ingUnused}</span>
            </button>
            {open === r.id && editor(r)}
          </li>
        ))}
      </ul>
    </>
  );
}
