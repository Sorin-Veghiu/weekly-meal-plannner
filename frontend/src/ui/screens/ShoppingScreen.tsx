import { useLang, useServices } from "../AppContext";
import { Toast } from "../components/common";
import { useToast } from "../hooks";
import type { ShoppingLine } from "../../domain/ShoppingListBuilder";

export function ShoppingScreen() {
  const s = useServices();
  const { lang, t } = useLang();
  const [toast, showToast] = useToast();
  const lines = s.shopping.lines(lang);
  const plan = s.plan.get();
  if (!lines.length) return <p className="note">{t.shopEmpty}</p>;

  const groups: [string, ShoppingLine[]][] = [];
  for (const l of lines) {
    const g = l.pantry ? t.pantry : t.aisles[l.aisle];
    const last = groups[groups.length - 1];
    if (last && last[0] === g) last[1].push(l); else groups.push([g, [l]]);
  }

  const shareText = s.shopping.asText(lang);
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: t.tabShop, text: shareText });
      else { await navigator.clipboard.writeText(shareText); showToast(t.copied); }
    } catch { /* user cancelled */ }
  };

  return (
    <>
      <p className="note">{t.shelfNote}</p>
      <p className="small muted">{t.tapBought}</p>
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
                    <span className="used">{t.usedIn}: {l.usedIn.join(", ")}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="row">
        <button type="button" className="btn" onClick={share}>{t.share}</button>
        <button type="button" className="btn ghost" onClick={async () => { try { await navigator.clipboard.writeText(shareText); showToast(t.copied); } catch { showToast("✕"); } }}>{t.copyList}</button>
      </div>
      <Toast message={toast} />
    </>
  );
}
