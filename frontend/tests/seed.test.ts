import { describe, expect, it } from "vitest";
import { CookingMethodRegistry } from "../src/domain/cooking/CookingMethodRegistry";
import { seedBundle as seed } from "../src/infrastructure/seed/seedBundle";

const registry = CookingMethodRegistry.withDefaults();
const both = (l: { ro: string; en: string }) => l.ro.trim().length > 0 && l.en.trim().length > 0;

describe("seed data integrity", () => {
  it("every item has both names and a known cooking method", () => {
    for (const [id, item] of Object.entries(seed.items)) {
      expect(both(item.name), id).toBe(true);
      if (item.protein) expect(registry.has(item.protein.method), id).toBe(true);
      if (item.side) expect(registry.has(item.side.method), id).toBe(true);
    }
  });

  it("every recipe references existing items, tools and side dishes", () => {
    for (const r of seed.recipes) {
      expect(both(r.title), r.id).toBe(true);
      r.protein?.options.forEach((p) => expect(seed.items[p]?.protein, `${r.id} ${p}`).toBeDefined());
      r.side?.options.filter((s) => s !== "none").forEach((s) => expect(seed.items[s]?.side, `${r.id} ${s}`).toBeDefined());
      for (const ing of r.ingredients) {
        if (ing.item) expect(seed.items[ing.item], `${r.id} ${ing.item}`).toBeDefined();
        ing.alts?.forEach((a) => a.item && expect(seed.items[a.item], `${r.id} ${a.item}`).toBeDefined());
      }
      for (const s of r.steps) {
        if (typeof s === "string") continue;
        expect(both(s.title) && both(s.text), `${r.id} step`).toBe(true);
        s.tools?.forEach((t) => expect(seed.tools[t], `${r.id} tool ${t}`).toBeDefined());
        if (s.requires) expect(r.ingredients.some((i) => i.slot === s.requires), `${r.id} requires ${s.requires}`).toBe(true);
      }
      r.suggestedSides.forEach((g) => expect(seed.sideDishes[g], `${r.id} side ${g}`).toBeDefined());
    }
  });

  it("defaults are reflux-friendly: no recipe's default version contains a trigger", () => {
    for (const r of seed.recipes) {
      for (const ing of r.ingredients) {
        if (ing.item) expect(seed.items[ing.item].irritant, `${r.id} ${ing.item}`).toBeUndefined();
      }
      if (r.protein) expect(seed.items[r.protein.options[0]].irritant).toBeUndefined();
    }
  });

  it("slots are unique within a recipe", () => {
    for (const r of seed.recipes) {
      const slots = r.ingredients.map((i) => i.slot);
      expect(new Set(slots).size, r.id).toBe(slots.length);
    }
  });

  it("glossary terms have both languages and match patterns", () => {
    for (const g of seed.glossary) {
      expect(both(g.term) && both(g.def), g.id).toBe(true);
      expect(g.match.ro.length && g.match.en.length, g.id).toBeTruthy();
    }
  });
});
