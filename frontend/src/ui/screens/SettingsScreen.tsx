import { useRef, useState } from "react";
import { useLang, useServices } from "../AppContext";
import { Segmented, Stepper, Toast } from "../components/common";
import { useToast } from "../hooks";

export function SettingsScreen() {
  const s = useServices();
  const { lang, t } = useLang();
  const [toast, showToast] = useToast();
  const prefs = s.prefs.get();
  const state = s.sync.getState();
  const [url, setUrl] = useState(() => (s.sync.enabled ? "" : location.origin));
  const [token, setToken] = useState("");
  const file = useRef<HTMLInputElement>(null);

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
        <p className="small">{t.syncHelp}</p>
        <p><b>{t.syncStatus[state.status]}</b>
          {state.status === "idle" && state.lastSyncAt > 0 && <span className="small muted"> · {t.lastSync} {new Date(state.lastSyncAt).toLocaleString(lang)}</span>}
          {state.status === "error" && <span className="small warn"> · {state.message}</span>}</p>
        {s.sync.enabled ? (
          <div className="row">
            <button type="button" className="btn" onClick={() => void s.sync.syncNow()}>{t.syncNow}</button>
            <button type="button" className="btn ghost" onClick={() => s.sync.disable()}>{t.syncOff}</button>
          </div>
        ) : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); s.sync.configure(url, token); void s.sync.syncNow(); }}>
            <label>{t.syncUrl}<input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
            <label>{t.syncToken}<input type="password" required minLength={16} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></label>
            <button type="submit" className="btn">{t.syncSave}</button>
          </form>
        )}
      </section>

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
      <Toast message={toast} />
    </div>
  );
}
