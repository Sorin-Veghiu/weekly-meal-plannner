import type { ChangeNotifier } from "./ChangeNotifier";
import type { Clock, DocumentSet, StoredDocument, SyncGateway, SyncSettingsStore } from "./ports";

export type SyncState =
  | { status: "off" }
  | { status: "idle"; lastSyncAt: number }
  | { status: "syncing" }
  | { status: "error"; message: string };

/**
 * Optional: pushes local documents to the backend and pulls newer ones (last write wins).
 * The app never waits on it — everything works offline from local storage.
 */
export class SyncService {
  private state: SyncState = { status: "off" };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;

  constructor(
    private readonly docs: DocumentSet,
    private readonly gateway: SyncGateway,
    private readonly settings: SyncSettingsStore,
    private readonly notifier: ChangeNotifier,
    private readonly clock: Clock,
    private readonly debounceMs = 2000
  ) {
    this.refreshState();
    docs.onWrite((d) => { if (d.kind !== "local") this.schedule(); });
  }

  get enabled(): boolean {
    const s = this.settings.get();
    return !!s.url && !!s.token;
  }

  getState(): SyncState { return this.state; }

  configure(url: string, token: string): void {
    this.settings.save({ ...this.settings.get(), url: url.trim(), token: token.trim(), lastSyncAt: 0 });
    this.refreshState();
    this.notifier.notify();
  }

  disable(): void { this.configure("", ""); }

  schedule(): void {
    if (!this.enabled) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.syncNow(), this.debounceMs);
  }

  async syncNow(): Promise<void> {
    if (!this.enabled) return;
    if (this.running) return this.running;
    this.running = this.run().finally(() => { this.running = null; });
    return this.running;
  }

  private async run(): Promise<void> {
    const s = this.settings.get();
    this.set({ status: "syncing" });
    try {
      const outgoing: StoredDocument[] = this.docs.all().filter((d) => d.kind !== "local");
      const result = await this.gateway.exchange(s.url, s.token, outgoing);
      await this.docs.merge(result.docs);
      this.settings.save({ ...this.settings.get(), lastSyncAt: this.clock.now() });
      this.set({ status: "idle", lastSyncAt: this.clock.now() });
    } catch (e) {
      this.set({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  private refreshState(): void {
    this.state = this.enabled ? { status: "idle", lastSyncAt: this.settings.get().lastSyncAt } : { status: "off" };
  }

  private set(s: SyncState): void {
    this.state = s;
    this.notifier.notify();
  }
}

/** Export/import everything as JSON — the backup path when there is no backend. */
export class BackupService {
  constructor(private readonly docs: DocumentSet, private readonly notifier: ChangeNotifier, private readonly clock: Clock) {}

  export(): string {
    return JSON.stringify({ app: "weekly-meal-planner", version: 1, exportedAt: this.clock.now(),
      documents: this.docs.all().filter((d) => d.kind !== "local") }, null, 2);
  }

  async import(json: string): Promise<number> {
    const parsed = JSON.parse(json) as { app?: string; documents?: StoredDocument[] };
    if (parsed.app !== "weekly-meal-planner" || !Array.isArray(parsed.documents)) {
      throw new Error("Not a Weekly Meal Planner backup file");
    }
    const valid = parsed.documents.filter((d) =>
      ["variant", "plan", "prefs", "recipe"].includes(d.kind) && typeof d.key === "string" && typeof d.updatedAt === "number");
    await this.docs.replaceAll(valid);
    this.notifier.notify();
    return valid.length;
  }
}
