import { useEffect, useRef } from "react";
import { useLang, useServices } from "../AppContext";
import type { Route } from "../hooks";

/** "#/plan" from the "/#/plan" the server stores. */
const hashOf = (url: string): string => url.replace(/^\//, "");

/** What changed in the shared space, newest first, with who did it and where to look. */
export function ActivityScreen({ go }: { go: (r: Route) => void }) {
  const s = useServices();
  const { lang, t } = useLang();
  const entries = s.activity.entries();
  // what was new when the screen opened stays marked while it is open; it counts as seen once the person has been here
  const seenWhenOpened = useRef(s.activity.seenAt());
  useEffect(() => { s.activity.markSeen(); }, [s, entries.length]);

  const when = (at: number) => new Date(at).toLocaleString(lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  void go;

  return (
    <section aria-labelledby="act-title">
      <h2 id="act-title">{t.activityTitle}</h2>
      <p className="small">{t.activityHelp}</p>
      {!entries.length && <p className="note">{t.activityEmpty}</p>}
      <ul className="activity">
        {entries.map((e) => (
          <li key={e.id} className={!e.mine && e.at > seenWhenOpened.current ? "fresh" : ""}>
            <a href={hashOf(e.url)}>
              <span className="who">{e.mine ? t.activityYou : e.by}</span>
              <span className="what">{e[lang]}</span>
              <span className="when">{when(e.at)}{!e.mine && e.at > seenWhenOpened.current && <b className="badge-new"> · {t.activityNew}</b>}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
