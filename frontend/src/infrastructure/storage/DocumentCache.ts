import type { Clock, DocumentKind, DocumentSet, PersistentDocumentStore, StoredDocument } from "../../application/ports";

/**
 * Keeps every document in memory for synchronous reads (the UI renders without awaiting),
 * and writes through to the persistent store. Decorates any PersistentDocumentStore.
 */
export class DocumentCache implements DocumentSet {
  private readonly docs = new Map<string, StoredDocument>();
  private pending: Promise<void> = Promise.resolve();
  private rev = 0;
  private readonly listeners = new Set<(doc: StoredDocument, prev?: StoredDocument) => void>();

  private constructor(private readonly store: PersistentDocumentStore, private readonly clock: Clock) {}

  static async open(store: PersistentDocumentStore, clock: Clock): Promise<DocumentCache> {
    const c = new DocumentCache(store, clock);
    for (const d of await store.loadAll()) c.docs.set(DocumentCache.id(d.kind, d.key), d);
    return c;
  }

  private static id(kind: string, key: string): string { return `${kind}/${key}`; }

  get(kind: DocumentKind, key: string): StoredDocument | undefined {
    return this.docs.get(DocumentCache.id(kind, key));
  }

  all(): StoredDocument[] { return [...this.docs.values()]; }

  /** Increases on every change; lets readers memoize derived data. */
  get revision(): number { return this.rev; }

  /** Write a user change, stamped now. */
  put(kind: DocumentKind, key: string, data: unknown): StoredDocument {
    const prev = this.get(kind, key);
    // guarantee monotonic timestamps even if the clock is coarse
    const updatedAt = Math.max(this.clock.now(), (prev?.updatedAt ?? 0) + 1);
    const doc: StoredDocument = { kind, key, data, updatedAt };
    this.docs.set(DocumentCache.id(kind, key), doc);
    this.rev++;
    this.pending = this.pending.then(() => this.store.save(doc)).catch((e) => console.error("save failed", e));
    this.listeners.forEach((l) => l(doc, prev));
    return doc;
  }

  /** Apply documents from elsewhere (sync/import) if newer. Returns how many changed. */
  async merge(incoming: StoredDocument[]): Promise<number> {
    const changed = incoming.filter((d) => d.kind !== "local" && (this.get(d.kind, d.key)?.updatedAt ?? -1) < d.updatedAt);
    changed.forEach((d) => this.docs.set(DocumentCache.id(d.kind, d.key), d));
    if (changed.length) {
      this.rev++;
      this.pending = this.pending.then(() => this.store.saveMany(changed));
      await this.pending;
    }
    return changed.length;
  }

  async replaceAll(docs: StoredDocument[]): Promise<void> {
    const local = this.all().filter((d) => d.kind === "local");
    this.docs.clear();
    this.rev++;
    [...local, ...docs.filter((d) => d.kind !== "local")].forEach((d) => this.docs.set(DocumentCache.id(d.kind, d.key), d));
    this.pending = this.pending.then(async () => { await this.store.clear(); await this.store.saveMany(this.all()); });
    await this.pending;
  }

  onWrite(l: (doc: StoredDocument, prev?: StoredDocument) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  flush(): Promise<void> { return this.pending; }
}
