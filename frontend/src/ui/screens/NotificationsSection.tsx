import { useCallback, useEffect, useState } from "react";
import { OfflineError, SignedOutError } from "../../application/ports";
import type { NotificationState } from "../../application/services";
import { useLang, useServices } from "../AppContext";

/** Switch notifications for changes in the shared space on or off, on this phone. Needs a signed-in app. */
export function NotificationsSection({ syncStatus }: { syncStatus: string }) {
  const s = useServices();
  const { t } = useLang();
  const [state, setState] = useState<NotificationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [info, setInfo] = useState("");

  const refresh = useCallback(() => { void s.notifications.state().then(setState).catch(() => setState("unsupported")); }, [s]);
  useEffect(refresh, [refresh]);

  const run = async (action: () => Promise<NotificationState>) => {
    setBusy(true); setProblem("");
    try { setState(await action()); } catch (e) {
      setProblem(e instanceof OfflineError ? t.spaceOffline : e instanceof SignedOutError ? t.lookupSignedOut : t.notifFailed);
    } finally { setBusy(false); }
  };

  const test = async () => {
    setBusy(true); setProblem(""); setInfo("");
    try { const r = await s.notifications.test(); if (r === "sent") setInfo(t.notifTestSent); else setProblem(t.notifTestFailed); } catch (e) {
      setProblem(e instanceof OfflineError ? t.spaceOffline : e instanceof SignedOutError ? t.lookupSignedOut : t.notifFailed);
    } finally { setBusy(false); }
  };

  if (syncStatus === "off" || syncStatus === "signedOut" || state === null) return null;
  return (
    <section aria-labelledby="notif-title">
      <h4 id="notif-title">{t.notifTitle}</h4>
      <p className="small">{t.notifHelp}</p>
      {info && <p className="small" role="status">{info}</p>}
      {problem && <p className="small warn" role="status">{problem}</p>}
      {state === "needs-install" && <p className="note">{t.notifNeedsInstall}</p>}
      {state === "unsupported" && <p className="note">{t.notifUnsupported}</p>}
      {state === "blocked" && <p className="note">{t.notifBlocked}</p>}
      {state === "off" && <button type="button" className="btn" disabled={busy} onClick={() => run(() => s.notifications.enable())}>🔔 {t.notifEnable}</button>}
      {state === "on" && (
        <>
          <p><b>✓ {t.notifOn}</b></p>
          <button type="button" className="btn" disabled={busy} onClick={test}>🔔 {t.notifTest}</button>{" "}
          <button type="button" className="btn ghost" disabled={busy} onClick={() => run(() => s.notifications.disable())}>{t.notifDisable}</button>
        </>
      )}
    </section>
  );
}
