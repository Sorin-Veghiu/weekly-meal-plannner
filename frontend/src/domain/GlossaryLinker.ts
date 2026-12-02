import type { Lang } from "./Localized";
import type { GlossarySeed } from "./SeedTypes";

export type TextSegment = { text: string; termId?: string };

/** Splits step text into plain and glossary-linked segments (first match of each term only). */
export class GlossaryLinker {
  constructor(private readonly terms: readonly GlossarySeed[]) {}

  link(text: string, lang: Lang): TextSegment[] {
    const hits: { start: number; end: number; id: string }[] = [];
    const lower = text.toLocaleLowerCase(lang);
    for (const term of this.terms) {
      let best: { start: number; end: number } | null = null;
      for (const stem of term.match[lang]) {
        const at = this.findWordStart(lower, stem.toLocaleLowerCase(lang));
        if (at >= 0 && (!best || at < best.start)) best = { start: at, end: this.wordEnd(text, at + stem.length) };
      }
      if (best && !hits.some((h) => best!.start < h.end && best!.end > h.start)) hits.push({ ...best, id: term.id });
    }
    hits.sort((a, b) => a.start - b.start);
    const out: TextSegment[] = [];
    let pos = 0;
    for (const h of hits) {
      if (h.start > pos) out.push({ text: text.slice(pos, h.start) });
      out.push({ text: text.slice(h.start, h.end), termId: h.id });
      pos = h.end;
    }
    if (pos < text.length) out.push({ text: text.slice(pos) });
    return out;
  }

  private findWordStart(haystack: string, needle: string): number {
    let from = 0;
    while (from <= haystack.length) {
      const i = haystack.indexOf(needle, from);
      if (i < 0) return -1;
      if (i === 0 || !/[\p{L}]/u.test(haystack[i - 1])) return i;
      from = i + 1;
    }
    return -1;
  }

  /** Extend a stem match to the end of the word ("rumen" -> "rumenește"). */
  private wordEnd(text: string, from: number): number {
    let e = from;
    while (e < text.length && /[\p{L}-]/u.test(text[e])) e++;
    return e;
  }
}
