import { describe, expect, it } from "vitest";
import { Quantity } from "../src/domain/Quantity";

describe("Quantity", () => {
  it("scales grams and rounds to measurable steps", () => {
    expect(Quantity.of(350, "g").scale(2).amount).toBe(700);
    expect(Quantity.of(350, "g").scale(0.5).amount).toBe(180); // 175 -> nearest 10 above 100
    expect(Quantity.of(15, "g").scale(0.5).amount).toBe(10);  // 7.5 -> nearest 5
    expect(Quantity.of(5, "g").scale(0.5).amount).toBe(5);    // never below 5 g
  });

  it("rounds spoons to halves and cloves to whole numbers", () => {
    expect(Quantity.of(1, "tsp").scale(1.5).amount).toBe(1.5);
    expect(Quantity.of(0.5, "tsp").scale(0.5).amount).toBe(0.25);
    expect(Quantity.of(1, "clove").scale(1.5).amount).toBe(2);
    expect(Quantity.of(2, "stalk").scale(0.5).amount).toBe(1);
  });

  it("keeps 'to taste' untouched", () => {
    const q = Quantity.toTaste().scale(3);
    expect(q.isToTaste).toBe(true);
    expect(q.format("en")).toBe("to taste");
    expect(q.format("ro")).toBe("după gust");
  });

  it("formats fractions and localized units", () => {
    expect(Quantity.of(0.5, "pc").format("en")).toBe("½");
    expect(Quantity.of(1.5, "tsp").format("en")).toBe("1½ tsp");
    expect(Quantity.of(2, "tbsp").format("ro")).toBe("2 linguri");
    expect(Quantity.of(1, "tbsp").format("ro")).toBe("1 lingură");
  });

  it("adds only same units", () => {
    expect(Quantity.of(100, "g").add(Quantity.of(250, "g")).amount).toBe(350);
    expect(Quantity.of(1, "tsp").canAdd(Quantity.of(10, "g"))).toBe(false);
    expect(() => Quantity.of(1, "tsp").add(Quantity.of(1, "g"))).toThrow();
  });

  it("rejects invalid amounts", () => {
    expect(() => Quantity.of(-1, "g")).toThrow(RangeError);
    expect(() => Quantity.of(Number.NaN, "g")).toThrow(RangeError);
  });
});
