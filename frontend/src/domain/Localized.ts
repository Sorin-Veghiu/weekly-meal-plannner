export type Lang = "ro" | "en";
export const LANGS: readonly Lang[] = ["ro", "en"];

/** A piece of text available in every supported language. */
export interface Localized {
  ro: string;
  en: string;
}

export const localized = (ro: string, en: string): Localized => ({ ro, en });

/** Join a list in natural language: "a, b and c" / "a, b și c". */
export function joinNatural(parts: string[], lang: Lang): string {
  const items = parts.filter(Boolean);
  if (items.length <= 1) return items.join("");
  const and = lang === "ro" ? " și " : " and ";
  return items.slice(0, -1).join(", ") + and + items[items.length - 1];
}
