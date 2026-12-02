import type { Lang } from "./Localized";

export interface PreferencesData {
  lang: Lang;
  defaultServings: number;
}

export const DEFAULT_PREFERENCES: PreferencesData = { lang: "ro", defaultServings: 2 };

/** Settings that follow the user across devices (synced). */
export class Preferences {
  private constructor(private readonly data: PreferencesData) {}
  static fromJSON(d?: Partial<PreferencesData>): Preferences {
    const lang = d?.lang === "en" ? "en" : "ro";
    const s = Number(d?.defaultServings);
    return new Preferences({ lang, defaultServings: Number.isFinite(s) && s >= 1 && s <= 6 ? Math.round(s) : 2 });
  }
  get lang(): Lang { return this.data.lang; }
  get defaultServings(): number { return this.data.defaultServings; }
  withLang(lang: Lang): Preferences { return new Preferences({ ...this.data, lang }); }
  withDefaultServings(n: number): Preferences { return Preferences.fromJSON({ ...this.data, defaultServings: n }); }
  toJSON(): PreferencesData { return { ...this.data }; }
}

/** Device-only settings: never synced (the token must not travel to other stores). */
export interface SyncSettings {
  url: string;
  token: string;
  lastSyncAt: number;
}

export const EMPTY_SYNC: SyncSettings = { url: "", token: "", lastSyncAt: 0 };
