/**
 * One person's progress through one recipe while cooking: which steps are done, and which timers run.
 * Everything is stored as absolute times ("ends at 18:42:10"), never "seconds left", so the numbers stay true
 * when the app is closed, reloaded or (later) shown on another phone. Immutable.
 */
export interface CookTimerData {
  step: number;
  /** when it rings; null while paused */
  endsAt: number | null;
  /** time left while paused */
  leftMs: number | null;
  /** the full length, for showing progress */
  totalMs: number;
  /** who started it (cooking together): only that person hears it */
  by?: string;
}

export interface CookData {
  startedAt: number;
  /** steps ticked off as finished */
  done: number[];
  timers: CookTimerData[];
}

export type TimerState = "running" | "paused" | "finished";

export const STALE_MS = 12 * 3600_000;

export class CookSession {
  private constructor(private readonly data: CookData) {}

  static fresh(now: number): CookSession { return new CookSession({ startedAt: now, done: [], timers: [] }); }

  /** Yesterday's half-finished cook is not today's. */
  static fromJSON(d: Partial<CookData> | undefined, now: number): CookSession {
    if (!d || typeof d.startedAt !== "number" || now - d.startedAt > STALE_MS) return CookSession.fresh(now);
    return new CookSession({ startedAt: d.startedAt, done: [...(d.done ?? [])], timers: (d.timers ?? []).map((t) => ({ ...t })) });
  }

  toJSON(): CookData { return structuredClone(this.data); }

  get isUntouched(): boolean { return this.data.done.length === 0 && this.data.timers.length === 0; }
  get doneCount(): number { return this.data.done.length; }
  isDone(step: number): boolean { return this.data.done.includes(step); }

  toggleDone(step: number): CookSession {
    const done = this.isDone(step) ? this.data.done.filter((s) => s !== step) : [...this.data.done, step];
    return new CookSession({ ...this.data, done });
  }

  get timers(): readonly CookTimerData[] { return this.data.timers; }
  timer(step: number): CookTimerData | undefined { return this.data.timers.find((t) => t.step === step); }

  state(t: CookTimerData, now: number): TimerState {
    if (t.endsAt === null) return "paused";
    return t.endsAt <= now ? "finished" : "running";
  }

  leftMs(t: CookTimerData, now: number): number {
    return t.endsAt === null ? (t.leftMs ?? 0) : Math.max(0, t.endsAt - now);
  }

  /** Start (or restart) the timer of a step. Other steps' timers are left alone: that is the point. */
  start(step: number, minutes: number, now: number, by?: string): CookSession {
    const total = Math.round(minutes * 60_000);
    return this.withTimer({ step, endsAt: now + total, leftMs: null, totalMs: total, ...(by ? { by } : {}) });
  }

  pause(step: number, now: number): CookSession {
    const t = this.timer(step);
    if (!t || t.endsAt === null) return this;
    return this.withTimer({ ...t, endsAt: null, leftMs: Math.max(0, t.endsAt - now) });
  }

  resume(step: number, now: number): CookSession {
    const t = this.timer(step);
    if (!t || t.endsAt !== null) return this;
    return this.withTimer({ ...t, endsAt: now + (t.leftMs ?? 0), leftMs: null });
  }

  cancel(step: number): CookSession {
    return new CookSession({ ...this.data, timers: this.data.timers.filter((t) => t.step !== step) });
  }

  /** The person has seen that a timer finished: it goes away and its step counts as done. */
  acknowledge(step: number): CookSession {
    const gone = this.cancel(step);
    return gone.isDone(step) ? gone : gone.toggleDone(step);
  }

  /** Timers whose time is up. */
  finished(now: number): CookTimerData[] { return this.data.timers.filter((t) => this.state(t, now) === "finished"); }

  /** Timers that are still counting down or paused, soonest first. */
  active(now: number): CookTimerData[] {
    return this.data.timers.filter((t) => this.state(t, now) !== "finished").sort((a, b) => this.leftMs(a, now) - this.leftMs(b, now));
  }

  /** The step to go to after `from`: the next one not yet done, else an earlier one still open, else none. */
  nextOpen(from: number, total: number): number | null {
    for (let i = from + 1; i < total; i++) if (!this.isDone(i)) return i;
    for (let i = 0; i < from; i++) if (!this.isDone(i)) return i;
    return null;
  }

  /** Every step that has something to say (done or a timer). */
  get touchedSteps(): number[] { return [...new Set([...this.data.done, ...this.data.timers.map((t) => t.step)])]; }

  /** One step's part, as stored when cooking together. */
  stepState(step: number): { done: boolean; timer: CookTimerData | null } {
    return { done: this.isDone(step), timer: this.timer(step) ?? null };
  }

  static fromSteps(startedAt: number, steps: { step: number; done: boolean; timer: CookTimerData | null }[]): CookSession {
    return new CookSession({
      startedAt,
      done: steps.filter((x) => x.done).map((x) => x.step),
      timers: steps.flatMap((x) => (x.timer ? [{ ...x.timer, step: x.step }] : []))
    });
  }

  private withTimer(t: CookTimerData): CookSession {
    return new CookSession({ ...this.data, timers: [...this.data.timers.filter((x) => x.step !== t.step), t] });
  }
}
