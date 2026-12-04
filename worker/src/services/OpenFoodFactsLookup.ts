import type { NutritionHit } from "../../../shared/contract";
import type { NutritionLookup } from "../ports";
import { ServiceError } from "../ports";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const ENDPOINT = "https://world.openfoodfacts.org/cgi/search.pl";
const MAX_HITS = 5;

/**
 * Open Food Facts (a free, community-run food database). Values come from product labels entered by volunteers,
 * so they are a starting point the person can correct, not an authority.
 */
export class OpenFoodFactsLookup implements NutritionLookup {
  constructor(private readonly fetchImpl: Fetch = (i, init) => fetch(i, init), private readonly timeoutMs = 4000) {}

  async search(query: string): Promise<NutritionHit[]> {
    const url = `${ENDPOINT}?${new URLSearchParams({
      search_terms: query, search_simple: "1", action: "process", json: "1", page_size: "20", fields: "product_name,nutriments"
    })}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { "User-Agent": "weekly-meal-planner/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
        // the same food is looked up again and again; let Cloudflare keep the answer for a day
        cf: { cacheTtl: 86_400, cacheEverything: true }
      } as RequestInit);
    } catch {
      throw new ServiceError(502, "lookup_unavailable");
    }
    if (!res.ok) throw new ServiceError(502, "lookup_unavailable");
    const body = (await res.json().catch(() => null)) as { products?: unknown } | null;
    if (!Array.isArray(body?.products)) throw new ServiceError(502, "lookup_unavailable");

    const seen = new Set<string>();
    const hits: NutritionHit[] = [];
    for (const p of body.products as { product_name?: unknown; nutriments?: Record<string, unknown> }[]) {
      const name = typeof p?.product_name === "string" ? p.product_name.trim().slice(0, 80) : "";
      const kcal = Number(p?.nutriments?.["energy-kcal_100g"]);
      // a label can hold a typo; nothing real exceeds ~900 kcal per 100 g (pure fat)
      if (!name || !Number.isFinite(kcal) || kcal < 0 || kcal > 900 || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      hits.push({ name, kcal100: Math.round(kcal) });
      if (hits.length === MAX_HITS) break;
    }
    return hits;
  }
}
