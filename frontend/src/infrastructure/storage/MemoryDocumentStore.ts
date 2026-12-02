import type { PersistentDocumentStore, StoredDocument } from "../../application/ports";

const id = (d: { kind: string; key: string }) => `${d.kind}/${d.key}`;

/** In-memory store: used in tests and as a fallback when IndexedDB is unavailable (private mode). */
export class MemoryDocumentStore implements PersistentDocumentStore {
  private readonly docs = new Map<string, StoredDocument>();
  async loadAll(): Promise<StoredDocument[]> { return [...this.docs.values()].map((d) => structuredClone(d)); }
  async save(doc: StoredDocument): Promise<void> { this.docs.set(id(doc), structuredClone(doc)); }
  async saveMany(docs: StoredDocument[]): Promise<void> { docs.forEach((d) => this.docs.set(id(d), structuredClone(d))); }
  async clear(): Promise<void> { this.docs.clear(); }
}
