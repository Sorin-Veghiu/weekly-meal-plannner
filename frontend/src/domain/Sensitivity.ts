import type { Catalog } from "./Catalog";
import type { Localized } from "./Localized";
import type { IrritantTag } from "./SeedTypes";

/** Something in an ingredient that some people do not tolerate: a reflux trigger, or lactose, gluten or egg. */
export type Sensitivity = IrritantTag | "lactose" | "gluten" | "egg";

export interface SensitivityInfo {
  icon: string;
  name: Localized;
  /** reflux triggers are listed together in the legend */
  group: "reflux" | "intolerance";
}

export const SENSITIVITIES: Record<Sensitivity, SensitivityInfo> = {
  tomato: { icon: "🍅", group: "reflux", name: { ro: "Roșii (acid)", en: "Tomato (acidic)" } },
  citrus: { icon: "🍋", group: "reflux", name: { ro: "Citrice (acid)", en: "Citrus (acidic)" } },
  onion: { icon: "🧅", group: "reflux", name: { ro: "Ceapă crudă", en: "Raw onion" } },
  garlic: { icon: "🧄", group: "reflux", name: { ro: "Usturoi", en: "Garlic" } },
  mustard: { icon: "🌭", group: "reflux", name: { ro: "Muștar", en: "Mustard" } },
  vinegar: { icon: "🫙", group: "reflux", name: { ro: "Oțet", en: "Vinegar" } },
  chili: { icon: "🌶️", group: "reflux", name: { ro: "Iute", en: "Chili heat" } },
  fat: { icon: "🥓", group: "reflux", name: { ro: "Gras", en: "Fatty" } },
  lactose: { icon: "🥛", group: "intolerance", name: { ro: "Lactoză", en: "Lactose" } },
  gluten: { icon: "🌾", group: "intolerance", name: { ro: "Gluten", en: "Gluten" } },
  egg: { icon: "🥚", group: "intolerance", name: { ro: "Ou", en: "Egg" } }
};

export const INTOLERANCE_NOTES: Record<"lactose" | "gluten" | "egg", Localized> = {
  lactose: { ro: "Produse lactate. Există variante fără lactoză pentru iaurt, brânză și unt.", en: "Dairy. Lactose-free yogurt, cheese and butter exist." },
  gluten: { ro: "Grâu (pâine, lipii, cuscus, făină). Se poate înlocui cu orez, cartofi sau pâine fără gluten.", en: "Wheat (bread, wraps, couscous, flour). Rice, potatoes or gluten-free bread work instead." },
  egg: { ro: "Ouă sau maioneză (făcută cu ou).", en: "Eggs, or mayonnaise (made with egg)." }
};

/** The built-in ingredients that contain lactose, gluten or egg. Others are judged by their aisle (dairy, bakery). */
const KNOWN: Record<string, ("lactose" | "gluten" | "egg")[]> = {
  butter: ["lactose"], greek_yogurt: ["lactose"], light_feta: ["lactose"], light_cheese: ["lactose"], cottage_cheese: ["lactose"],
  wholegrain_bread: ["gluten"], couscous: ["gluten"], pita: ["gluten"], tortilla: ["gluten"], flatbread: ["gluten"],
  flour: ["gluten"], wholegrain_flour: ["gluten"],
  eggs: ["egg"], light_mayo: ["egg"]
};

/** Says which sensitivities an ingredient touches. Only informs: it never changes a recipe. */
export class SensitivityTagger {
  constructor(private readonly catalog: Catalog) {}

  of(itemId: string): Sensitivity[] {
    if (!this.catalog.hasItem(itemId)) return [];
    const id = this.catalog.canon(itemId);
    const item = this.catalog.item(id);
    const out = new Set<Sensitivity>();
    if (item.irritant) out.add(item.irritant);
    const known = KNOWN[id];
    if (known) known.forEach((k) => out.add(k));
    else if (!this.catalog.isBuiltIn(id)) {
      // ingredients people added themselves: a fair guess from where they are in the shop
      if (item.aisle === "dairy" && !/\b(ou|ouă|egg)/i.test(`${item.name.ro} ${item.name.en}`)) out.add("lactose");
      if (item.aisle === "bakery") out.add("gluten");
    }
    return [...out];
  }
}
