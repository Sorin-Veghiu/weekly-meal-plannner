const DAY_MS = 86_400_000;

/** An ISO calendar week (Monday to Sunday). Immutable value object; all maths is done in UTC so time zones never shift a day. */
export class Week {
  private constructor(readonly year: number, readonly number: number) {}

  /** The week a calendar date falls in. Only the year, month and day of `date` (in its own local time) count. */
  static of(date: Date): Week {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const thursday = new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * DAY_MS);
    const year = thursday.getUTCFullYear();
    const jan1 = Date.UTC(year, 0, 1);
    return new Week(year, 1 + Math.floor((thursday.getTime() - jan1) / DAY_MS / 7));
  }

  /** Reads "2026-W49". Anything else (including week 54) is null. */
  static parse(key: string): Week | null {
    const m = /^(\d{4})-W(\d{2})$/.exec(key);
    if (!m) return null;
    const w = new Week(Number(m[1]), Number(m[2]));
    return w.number >= 1 && w.number <= Week.weeksIn(w.year) ? w : null;
  }

  static weeksIn(year: number): number {
    return Week.of(new Date(year, 11, 28)).number; // 28 December is always in the last week
  }

  get key(): string { return `${this.year}-W${String(this.number).padStart(2, "0")}`; }

  /** Monday of this week, as a local calendar date at midnight. */
  get monday(): Date {
    const jan4 = new Date(Date.UTC(this.year, 0, 4));
    const week1Monday = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * DAY_MS;
    const m = new Date(week1Monday + (this.number - 1) * 7 * DAY_MS);
    return new Date(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate());
  }

  /** Date of day 0 (Monday) .. 6 (Sunday). */
  day(i: number): Date {
    const m = this.monday;
    return new Date(m.getFullYear(), m.getMonth(), m.getDate() + i);
  }

  shift(weeks: number): Week {
    const m = this.monday;
    return Week.of(new Date(m.getFullYear(), m.getMonth(), m.getDate() + weeks * 7));
  }

  equals(o: Week): boolean { return this.key === o.key; }
}
