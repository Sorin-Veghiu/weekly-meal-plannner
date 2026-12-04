import type { NutritionSearchResponse } from "@shared/contract";
import { OfflineError, SignedOutError, type NutritionGateway, type NutritionHit } from "../../application/ports";

/** Asks our own server (which asks the nutrition database), so the app never talks to a third party directly. */
export class HttpNutritionGateway implements NutritionGateway {
  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a), private readonly timeoutMs = 10000) {}

  async search(query: string): Promise<NutritionHit[]> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(`/api/nutrition/search?q=${encodeURIComponent(query)}`, { redirect: "manual", credentials: "same-origin", signal: ctrl.signal });
    } catch {
      throw new OfflineError();
    } finally {
      clearTimeout(timer);
    }
    if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403) throw new SignedOutError();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json().catch(() => null)) as Partial<NutritionSearchResponse> | null;
    if (!Array.isArray(body?.results)) throw new Error("bad response");
    return body.results.filter((h) => typeof h?.name === "string" && Number.isFinite(h?.kcal100));
  }
}
