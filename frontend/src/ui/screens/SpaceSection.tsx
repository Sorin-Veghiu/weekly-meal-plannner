import { useCallback, useEffect, useState } from "react";
import { OfflineError, SignedOutError, type SpaceInfo } from "../../application/ports";
import { SpaceError } from "../../infrastructure/http/HttpSpaceGateway";
import { useLang, useServices } from "../AppContext";

/** Share plans, recipes and shopping with the people you cook with. Only shown while signed in. */
export function SpaceSection({ syncStatus }: { syncStatus: string }) {
  const s = useServices();
  const { t } = useLang();
  const [info, setInfo] = useState<SpaceInfo | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const explain = useCallback((e: unknown): string => {
    if (e instanceof OfflineError) return t.spaceOffline;
    if (e instanceof SignedOutError) return t.lookupSignedOut;
    if (e instanceof SpaceError) return (t.spaceErrors as Record<string, string>)[e.code] ?? t.spaceFailed;
    return t.spaceFailed;
  }, [t]);

  const load = useCallback(async () => {
    try { setInfo(await s.space.get()); setProblem(""); } catch (e) { setProblem(explain(e)); }
  }, [s, explain]);

  // look again whenever a sync finishes, so an invitation sent from the other phone shows up
  useEffect(() => { if (syncStatus === "idle") void load(); }, [syncStatus, load]);

  const run = async (action: () => Promise<SpaceInfo>, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true); setProblem("");
    try { setInfo(await action()); setEmail(""); } catch (e) { setProblem(explain(e)); } finally { setBusy(false); }
  };

  if (syncStatus === "off" || syncStatus === "signedOut") return null;
  const inSpace = info?.role === "member" || info?.role === "owner";

  return (
    <section aria-labelledby="space-title">
      <h4 id="space-title">{t.spaceTitle}</h4>
      <p className="small">{t.spaceHelp}</p>
      {problem && <p className="small warn" role="status">{problem}</p>}

      {info?.pending.map((p) => (
        <div className="notice" key={p.ownerEmail}>
          <p><b>{p.ownerEmail}</b> {t.spaceInvitedYou}</p>
          <button type="button" className="btn" disabled={busy || inSpace} onClick={() => run(() => s.space.join(p.ownerEmail), t.spaceJoinConfirm(p.ownerEmail))}>{t.spaceJoin}</button>
        </div>
      ))}

      {info?.role === "member" && (
        <>
          <p>{t.spaceMemberOf} <b>{info.ownerEmail}</b></p>
          <ul className="people">{info.members.map((m) => <li key={m}>{m}</li>)}</ul>
          <button type="button" className="btn ghost danger" disabled={busy} onClick={() => run(() => s.space.leave(), t.spaceLeaveConfirm)}>{t.spaceLeave}</button>
        </>
      )}

      {info && info.role !== "member" && (
        <>
          {info.members.length > 0 && (
            <>
              <p className="small muted">{t.spaceSharingWith}</p>
              <ul className="people">{info.members.map((m) => (
                <li key={m}>{m} <button type="button" className="btn ghost small-btn" disabled={busy} onClick={() => run(() => s.space.remove(m), t.spaceRemoveConfirm(m))}>{t.removeItem}</button></li>
              ))}</ul>
            </>
          )}
          {info.invites.length > 0 && (
            <>
              <p className="small muted">{t.spaceWaiting}</p>
              <ul className="people">{info.invites.map((m) => (
                <li key={m}>{m} <button type="button" className="btn ghost small-btn" disabled={busy} onClick={() => run(() => s.space.uninvite(m))}>{t.cancel}</button></li>
              ))}</ul>
            </>
          )}
          <form className="addrow" onSubmit={(e) => { e.preventDefault(); if (email.trim()) void run(() => s.space.invite(email)); }}>
            <input type="email" inputMode="email" autoCapitalize="none" aria-label={t.spaceEmail} placeholder={t.spaceEmail} value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} />
            <button type="submit" className="btn" disabled={busy || !email.trim()}>{t.spaceInvite}</button>
          </form>
          <p className="small muted">{t.spaceAccessNote}</p>
        </>
      )}
    </section>
  );
}
