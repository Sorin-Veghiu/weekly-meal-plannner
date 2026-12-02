import { openDB, type IDBPDatabase } from "idb";
import type { PersistentDocumentStore, StoredDocument } from "../../application/ports";

const STORE = "documents";

/** Durable on-device storage (works offline, survives app restarts on iOS home-screen apps). */
export class IndexedDbDocumentStore implements PersistentDocumentStore {
  private constructor(private readonly db: IDBPDatabase) {}

  static async open(name = "weekly-meal-planner"): Promise<IndexedDbDocumentStore> {
    const db = await openDB(name, 1, {
      upgrade(d) {
        d.createObjectStore(STORE, { keyPath: ["kind", "key"] });
      }
    });
    return new IndexedDbDocumentStore(db);
  }

  async loadAll(): Promise<StoredDocument[]> {
    return (await this.db.getAll(STORE)) as StoredDocument[];
  }

  async save(doc: StoredDocument): Promise<void> {
    await this.db.put(STORE, doc);
  }

  async saveMany(docs: StoredDocument[]): Promise<void> {
    const tx = this.db.transaction(STORE, "readwrite");
    await Promise.all([...docs.map((d) => tx.store.put(d)), tx.done]);
  }

  async clear(): Promise<void> {
    await this.db.clear(STORE);
  }
}
