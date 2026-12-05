import type { ChangeNotifier } from "./ChangeNotifier";
import { SHARED_KINDS } from "@shared/contract";
import { OfflineError, SignedOutError, type Clock, type ActivityLog, type DocumentSet, type StoredDocument, type SyncGateway, type SyncSettingsStore } from "./ports";

export type SyncState =
  /** no server behind this copy of the app: everything stays on this device */
  | { status: "off" }
  | { status: "idle"; email: string; lastSyncAt: number }
  | { status: "syncing"; email: string }
  | { status: "signedOut" }
  | { status: "offline"; email: string }
  | { status: "error"; message: string };

/**
 * Keeps this device's documents and your account on the server in step (last write wins).
 * The app never waits on it — everything works offline from local storage.
 *
 * One device can hold one person's data at a time: when a different person signs in on the same
 * browser, the previous person's local copy is dropped first, so nobody sees someone else's recipes.
 */
export class SyncService {
  private state: SyncState = { status: "off" };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private serverless = false;

  constructor(
    private readonly docs: DocumentSet,
    private readonly gateway: SyncGateway,
    private readonly settings: SyncSettingsStore,
    private readonly notifier: ChangeNotifier,
    private readonly clock: Clock,
    private readonly debounceMs = 2000,
    private readonly activity?: ActivityLog
  ) {
    docs.onWrite((d) => { if (d.kind !== "local") this.schedule(); });
  }

  getState(): SyncState { return this.state; }

  /**
   * Is there an account behind this copy of the app? True once this device has signed in, also while offline,
   * signed out or after a failed sync: shared features keep working and catch up at the next successful sync.
   */
  hasAccount(): boolean {
    if (this.serverless) return false;
    return !!this.settings.get().email || ["idle", "syncing", "offline", "error", "signedOut"].includes(this.state.status);
  }

  schedule(): void {
    if (this.serverless || this.state.status === "signedOut") return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.syncNow(), this.debounceMs);
  }

  syncNow(): Promise<void> {
    if (this.serverless) return Promise.resolve();
    if (!this.running) this.running = this.run().finally(() => { this.running = null; });
    return this.running;
  }

  /**
   * For a shared device: upload what is pending, then remove the local copy.
   * Returns "unsynced" (and removes nothing) when the upload could not be confirmed.
   */
  async signOutAndWipe(): Promise<"ok" | "unsynced"> {
    await this.syncNow();
    if (this.state.status !== "idle") return "unsynced";
    await this.discardLocalData();
    return "ok";
  }

  /** Remove this device's copy without uploading (the user accepted losing unsynced edits). */
  async discardLocalData(): Promise<void> {
    await this.docs.replaceAll([]);
    this.activity?.clear();
    this.settings.save({ email: "", lastSyncAt: 0 });
    this.set({ status: "signedOut" });
  }

  private async run(): Promise<void> {
    const known = this.settings.get().email;
    try {
      const session = await this.gateway.session();
      if (session.kind === "unavailable") { this.serverless = true; this.set({ status: "off" }); return; }
      if (session.kind === "signedOut") { this.set({ status: "signedOut" }); return; }

      this.set({ status: "syncing", email: session.email });
      if (known && known !== session.email) { await this.docs.replaceAll([]); this.activity?.clear(); } // someone else's data: drop it
      if (known !== session.email) this.settings.save({ email: session.email, lastSyncAt: 0 }); // first sign-in adopts existing local data

      // Joining, leaving or being removed from a shared space changes whose plans and recipes this person sees.
      // The old local copies belong to the other side, and last-write-wins would let them overwrite it: drop them first.
      const before = this.settings.get().scope;
      if (session.scope !== undefined && (before === undefined ? session.shared === true : before !== session.scope)) {
        await this.docs.replaceAll(this.docs.all().filter((d) => !(SHARED_KINDS as readonly string[]).includes(d.kind)));
        this.activity?.clear(); // what was waiting to be announced belonged to the other side
      }

      const outgoing: StoredDocument[] = this.docs.all().filter((d) => d.kind !== "local");
      const announce = this.activity?.pending() ?? [];
      const result = await this.gateway.exchange(outgoing, announce);
      await this.docs.merge(result.docs);
      this.activity?.sent(announce.map((a) => a.id));
      if (result.activity) this.activity?.receive(result.activity);
      this.settings.save({ email: session.email, lastSyncAt: this.clock.now(), scope: session.scope });
      this.set({ status: "idle", email: session.email, lastSyncAt: this.clock.now() });
    } catch (e) {
      if (e instanceof SignedOutError) this.set({ status: "signedOut" });
      else if (e instanceof OfflineError) this.set(known ? { status: "offline", email: known } : { status: "off" });
      else this.set({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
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
      ["variant", "plan", "prefs", "recipe", "item"].includes(d.kind) && typeof d.key === "string" && typeof d.updatedAt === "number");
    await this.docs.replaceAll(valid);
    this.notifier.notify();
    return valid.length;
  }
}
