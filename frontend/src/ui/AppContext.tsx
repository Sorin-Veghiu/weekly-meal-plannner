import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { AppServices } from "../composition";
import type { Lang } from "../domain/Localized";
import { STRINGS, type Strings } from "./i18n/strings";

const Ctx = createContext<AppServices | null>(null);

export function AppProvider({ services, children }: { services: AppServices; children: ReactNode }) {
  return <Ctx.Provider value={services}>{children}</Ctx.Provider>;
}

export function useServices(): AppServices {
  const s = useContext(Ctx);
  if (!s) throw new Error("AppProvider missing");
  return s;
}

/** Re-render whenever any service reports a change. */
export function useRevision(): number {
  const { notifier } = useServices();
  return useSyncExternalStore(notifier.subscribe, notifier.getRevision);
}

export function useLang(): { lang: Lang; t: Strings } {
  const s = useServices();
  useRevision();
  const lang = s.prefs.get().lang;
  return { lang, t: STRINGS[lang] };
}
