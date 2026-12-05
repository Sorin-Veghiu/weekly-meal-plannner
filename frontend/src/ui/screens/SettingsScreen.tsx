import { useRef } from "react";
import { useLang, useServices } from "../AppContext";
import { Segmented, Stepper, Toast } from "../components/common";
import { NotificationsSection } from "./NotificationsSection";
import { SpaceSection } from "./SpaceSection";
import { useToast } from "../hooks";

export function SettingsScreen() {
  const s = useServices();
  const { lang, t } = useLang();
  const [toast, showToast] = useToast();
  const prefs = s.prefs.get();
  const state = s.sync.getState();
  const file = useRef<HTMLInputElement>(null);

  const leave = () => { location.assign("/cdn-cgi/access/logout"); };
  const signOut = async () => {
    if (await s.sync.signOutAndWipe() === "ok") return leave();
    // the upload could not be confirmed: never throw away edits without asking
    if (confirm(t.signOutUnsynced)) { await s.sync.discardLocalData(); leave(); }
  };

  const download = () => {
    const blob = new Blob([s.backup.export()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `weekly-meal-planner-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="settings">
      <section>
        <h4>{t.language}</h4>
        <Segmented label={t.language} value={lang} onChange={(v) => s.prefs.update((p) => p.withLang(v))}
          options={[{ value: "ro", label: "Română" }, { value: "en", label: "English" }]} />
        <h4>{t.defaultServings}</h4>
        <Stepper value={prefs.defaultServings} min={1} max={6} label={t.defaultServings} onChange={(n) => s.prefs.update((p) => p.withDefaultServings(n))} />
      </section>

      <section>
        <h4>{t.syncTitle}</h4>
        <p className="small">{state.status === "off" ? t.syncHelpOff : t.syncHelp}</p>
        <p><b>{t.syncStatus[state.status]}</b>
          {"email" in state && <span className="small muted"> · {state.email}</span>}
          {state.status === "idle" && state.lastSyncAt > 0 && <span className="small muted"> · {t.lastSync} {new Date(state.lastSyncAt).toLocaleString(lang)}</span>}
          {state.status === "error" && <span className="small warn"> · {state.message}</span>}</p>
        {state.status !== "off" && (
          <div className="row">
            {state.status === "signedOut"
              ? <a className="btn" href="/api/login">{t.signIn}</a>
              : <button type="button" className="btn" onClick={() => void s.sync.syncNow()}>{t.syncNow}</button>}
            {state.status !== "signedOut" && (
              <button type="button" className="btn ghost" onClick={signOut}>{t.signOut}</button>
            )}
          </div>
        )}
        {state.status !== "off" && <p className="small muted">{t.signOutHelp}</p>}
      </section>

      <section>
        <h4>{t.ingTitle}</h4>
        <p className="small">{t.ingHelpShort}</p>
        <a className="btn" href="#/ingredients">{t.ingManage}</a>
      </section>

      <SpaceSection syncStatus={state.status} />

      <NotificationsSection syncStatus={state.status} />

      <section>
        <h4>{t.backupTitle}</h4>
        <p className="small">{t.backupHelp}</p>
        <div className="row">
          <button type="button" className="btn" onClick={download}>{t.exportData}</button>
          <button type="button" className="btn ghost" onClick={() => file.current?.click()}>{t.importData}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { showToast(t.imported(await s.backup.import(await f.text()))); } catch { showToast(t.importFailed); }
            e.target.value = "";
          }} />
        </div>
      </section>

      <section>
        <h4>{t.installTitle}</h4>
        <p className="small">{t.installSteps}</p>
      </section>

      <p className="small muted" data-testid="app-version">{t.version}: {__APP_VERSION__}</p>
      <Toast message={toast} />
    </div>
  );
}
