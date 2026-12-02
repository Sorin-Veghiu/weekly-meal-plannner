import type { Catalog } from "./Catalog";

/** What the item is called on the shelf in Austrian supermarkets (Spar, Lidl, Billa). */
export class ShelfNameResolver {
  constructor(private readonly catalog: Catalog) {}

  shelfName(itemId: string | null): string {
    if (!itemId || !this.catalog.hasItem(itemId)) return "";
    return this.catalog.item(itemId).shelf;
  }
}
