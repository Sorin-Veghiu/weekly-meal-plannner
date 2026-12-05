import { useEffect, useState } from "react";
import { useLang, useRevision, useServices } from "./AppContext";
import { routeHref, useRoute, type Route } from "./hooks";
import { ProposalsBar } from "./components/Proposals";
import { ActivityScreen } from "./screens/ActivityScreen";
import { IngredientsScreen } from "./screens/IngredientsScreen";
import { ImportScreen } from "./screens/ImportScreen";
import { CookScreen } from "./screens/CookScreen";
import { PlanScreen } from "./screens/PlanScreen";
import { RecipeScreen } from "./screens/RecipeScreen";
import { RecipesScreen } from "./screens/RecipesScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { ShoppingScreen } from "./screens/ShoppingScreen";

const TABS = ["recipes", "plan", "shop", "settings"] as const;

export function App() {
  const s = useServices();
  const { lang, t } = useLang();
  const [route, go] = useRoute();
  useRevision();
  const planCount = s.plan.get().filledCount;
  const syncing = !["off", "signedOut"].includes(s.sync.getState().status);
  const unread = s.activity.unread();

  useEffect(() => { document.documentElement.lang = lang; document.title = t.appName; }, [lang, t.appName]);
  useEffect(() => { window.scrollTo(0, 0); }, [route.name, "id" in route ? route.id : ""]);
  useEffect(() => {
    void s.sync.syncNow();
    const on = () => void s.sync.syncNow();
    addEventListener("online", on);
    const vis = () => { if (document.visibilityState === "visible") void s.sync.syncNow(); };
    document.addEventListener("visibilitychange", vis);
    // the service worker says so when a notification arrives while the app is open
    const fromSw = (e: MessageEvent) => { if ((e.data as { type?: string } | null)?.type === "sync") void s.sync.syncNow(); };
    navigator.serviceWorker?.addEventListener("message", fromSw);
    return () => { removeEventListener("online", on); document.removeEventListener("visibilitychange", vis); navigator.serviceWorker?.removeEventListener("message", fromSw); };
  }, [s]);

  if (route.name === "cook") return <main className="cook-main"><CookScreen id={route.id} slot={route.slot} go={go} /></main>;

  const tabOf = (r: Route) => (r.name === "recipe" || r.name === "import" ? "recipes" : r.name === "ingredients" || r.name === "activity" ? "settings" : r.name);
  const label = { recipes: t.tabRecipes, plan: t.tabPlan, shop: t.tabShop, settings: t.tabSettings };
  const icon = { recipes: "📖", plan: "🗓", shop: "🛒", settings: "⚙" };

  return (
    <>
      <header>
        <div className="top">
          <h1>{t.appName}</h1>
          {syncing && (
            <a className={`bell${route.name === "activity" ? " on" : ""}`} href={routeHref({ name: "activity" })} aria-label={unread ? `${t.activityBell} (${unread})` : t.activityBell}>
              <span aria-hidden>🔔</span>{unread > 0 && <span className="n">{unread}</span>}
            </a>
          )}
          <div className="lang" role="group" aria-label={t.language}>
            {(["ro", "en"] as const).map((l) => (
              <button key={l} type="button" className={lang === l ? "on" : ""} aria-pressed={lang === l}
                onClick={() => s.prefs.update((p) => p.withLang(l))}>{l.toUpperCase()}</button>
            ))}
          </div>
        </div>
      </header>
      <InstallHint />
      <main>
        <ProposalsBar all={route.name === "plan"} />
        {route.name === "recipes" && <RecipesScreen />}
        {route.name === "recipe" && <RecipeScreen id={route.id} slot={route.slot} go={go} />}
        {route.name === "plan" && <PlanScreen go={go} />}
        {route.name === "shop" && <ShoppingScreen />}
        {route.name === "settings" && <SettingsScreen />}
        {route.name === "ingredients" && <IngredientsScreen go={go} />}
        {route.name === "activity" && <ActivityScreen go={go} />}
        {route.name === "import" && <ImportScreen go={go} />}
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((k) => (
          <a key={k} href={routeHref({ name: k })} className={tabOf(route) === k ? "on" : ""} aria-current={tabOf(route) === k ? "page" : undefined}>
            <span className="ico" aria-hidden>{icon[k]}</span>
            <span>{label[k]}{k === "plan" && planCount > 0 && <span className="n">{planCount}</span>}</span>
          </a>
        ))}
      </nav>
    </>
  );
}

/** iOS Safari has no install prompt — explain Add to Home Screen once. */
function InstallHint() {
  const { t } = useLang();
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem("wmp.installHint") === "1"; } catch { return false; } });
  if (!isIos || standalone || hidden) return null;
  return (
    <div className="install">
      <span><b>{t.installTitle}.</b> {t.installSteps}</span>
      <button type="button" className="btn ghost" onClick={() => { setHidden(true); try { localStorage.setItem("wmp.installHint", "1"); } catch { /* ignore */ } }}>{t.dismiss}</button>
    </div>
  );
}
