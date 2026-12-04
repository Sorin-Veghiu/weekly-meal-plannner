import { useState } from "react";
import { useLang, useServices } from "../AppContext";
import { Toast, WeekBar } from "../components/common";
import { useToast } from "../hooks";
import type { ShoppingLine } from "../../domain/ShoppingListBuilder";

export function ShoppingScreen() {
  const s = useServices();
  const { lang, t } = useLang();
  const [toast, showToast] = useToast();
  const lines = s.shopping.lines(lang);
  const plan = s.plan.get();
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const add = () => {
    if (!name.trim()) return;
    s.plan.addExtra(name, qty);
    setName(""); setQty("");
  };
  const addForm = (
    <form className="addrow" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <input aria-label={t.itemName} placeholder={t.itemName} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <input aria-label={t.itemQty} placeholder={t.itemQty} value={qty} maxLength={40} onChange={(e) => setQty(e.target.value)} />
      <button type="submit" className="btn" disabled={!name.trim()}>{t.addItem}</button>
    </form>
  );

  const groups: [string, ShoppingLine[]][] = [];
  for (const l of lines) {
    const g = l.extra ? t.myItems : l.pantry ? t.pantry : t.aisles[l.aisle];
    const last = groups[groups.length - 1];
    if (last && last[0] === g) last[1].push(l); else groups.push([g, [l]]);
  }

  const [withTicked, setWithTicked] = useState(false);
  const ticked = lines.filter((l) => plan.isChecked(l.key)).length;
  const left = lines.length - ticked;
  // ticked items (already at home, or bought) stay out of the text, so it only lists what is still to get
  const shareText = s.shopping.asText(lang, withTicked);
  const nothingToSend = !shareText;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: t.tabShop, text: shareText });
      else { await navigator.clipboard.writeText(shareText); showToast(t.copied); }
    } catch { /* user cancelled */ }
  };

  const startEdit = (l: ShoppingLine) => { setEditing(l.key); setDraft(l.quantities.join(" + ")); };
  const saveEdit = (key: string) => { s.plan.setQuantity(key, draft); setEditing(null); };

  return (
    <>
      <WeekBar />
      {addForm}
      {!lines.length && <p className="note">{t.shopEmpty}</p>}
      <p className="note">{t.shelfNote}</p>
      <p className="small muted">{t.tapBought}</p>
      {lines.length > 0 && <p className="small"><b>{t.shopLeft(left, lines.length)}</b></p>}
      {groups.map(([g, items]) => (
        <section key={g}>
          <h4>{g}</h4>
          <ul className="ing shop">
            {items.map((l) => (
              <li key={l.key} className={plan.isChecked(l.key) ? "got" : ""}>
                <button type="button" className="shop-item" aria-pressed={plan.isChecked(l.key)} onClick={() => s.plan.toggleChecked(l.key)}>
                  <span className="check" aria-hidden>{plan.isChecked(l.key) ? "✓" : ""}</span>
                  <span className="q">{l.quantities.join(" + ")}</span>
                  <span className="n">{l.name}{l.shelf && <span className="de">{l.shelf}</span>}
                    {l.edited && <span className="used">{t.edited}</span>}
                    {l.usedIn.length > 0 && <span className="used">{t.usedIn}: {l.usedIn.join(", ")}</span>}</span>
                </button>
                {editing === l.key ? (
                  <form className="editrow" onSubmit={(e) => { e.preventDefault(); saveEdit(l.key); }}>
                    <input aria-label={t.editQty} value={draft} maxLength={40} autoFocus onChange={(e) => setDraft(e.target.value)} />
                    <button type="submit" className="btn">{t.saveQty}</button>
                    <button type="button" className="btn ghost" onClick={() => setEditing(null)}>{t.cancel}</button>
                  </form>
                ) : (
                  <span className="itemtools">
                    {!l.extra && <button type="button" className="btn ghost" onClick={() => startEdit(l)}>{t.editQty}</button>}
                    <button type="button" className="btn ghost" onClick={() => (l.extra ? s.plan.removeExtra(l.key.slice(6)) : s.plan.hideItem(l.key))}>{t.removeItem}</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="row">
        <button type="button" className="btn" disabled={nothingToSend} onClick={share}>{t.share}{ticked > 0 && !withTicked ? ` (${left})` : ""}</button>
        <button type="button" className="btn ghost" disabled={nothingToSend} onClick={async () => { try { await navigator.clipboard.writeText(shareText); showToast(t.copied); } catch { showToast("✕"); } }}>{t.copyList}</button>
        {ticked > 0 && (
          <label className="small tick-all"><input type="checkbox" checked={withTicked} onChange={(e) => setWithTicked(e.target.checked)} /> {t.shareTicked}</label>
        )}
        {plan.hiddenCount > 0 && <button type="button" className="btn ghost" onClick={() => s.plan.restoreHidden()}>{t.restoreRemoved}</button>}
        <button type="button" className="btn ghost" onClick={() => s.plan.clearChecked()}>{t.uncheckAll}</button>
      </div>
      <Toast message={toast} />
    </>
  );
}
