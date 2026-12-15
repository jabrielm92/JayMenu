import { describe, expect, it } from "vitest";
import { armables, armedLabel, priceRules, type Armed } from "./prefixes";
import { addLine, countInGroup, emptyTicket, lineTotal, modLabel, removeLine, requiredRemaining, ticketTotal, toggleMod, type ModChoice } from "./ticket";

let n = 0;
const id = () => `id${++n}`;
const rules = priceRules(null);
const choice = (name: string, price = 0, extra: Partial<ModChoice> = {}): ModChoice => ({
  groupId: "g-top",
  modifierId: `m-${name}`,
  extraId: null,
  name,
  basePriceCents: price,
  source: "attached",
  rules,
  ...extra,
});
const a = (prefix: Armed["prefix"], part: number | null = null): Armed => ({ prefix, part });

describe("ticket", () => {
  it("adding a line selects it; removing the selected line selects the last one", () => {
    let t = addLine(emptyTicket(), { id: "i1", name: "Turkey Hoagie", priceCents: 1049 }, id);
    t = addLine(t, { id: "i2", name: "Coffee", priceCents: 199 }, id);
    expect(t.selectedLineId).toBe(t.lines[1].id);
    t = removeLine(t, t.lines[1].id);
    expect(t.selectedLineId).toBe(t.lines[0].id);
  });

  it("prefixes print with the modifier and use the price rule", () => {
    const line = addLine(emptyTicket(), { id: "i1", name: "Turkey Hoagie", priceCents: 1049 }, id).lines[0];
    const r = toggleMod(line, choice("Mayo"), a("Lite"), null, id);
    expect(r.ok).toBe(true);
    expect(modLabel(r.line.mods[0])).toBe("Lite Mayo");
    const extra = toggleMod(r.line, choice("Provolone", 75, { groupId: "g-cheese" }), a("Extra"), null, id).line;
    expect(lineTotal(extra)).toBe(1049 + 75);
  });

  it("halves and quarters print one topping per line: 1/2 Pepperoni, 1/2 Mushrooms", () => {
    let line = addLine(emptyTicket(), { id: "p", name: "Large Plain Pizza", priceCents: 1599 }, id).lines[0];
    line = toggleMod(line, choice("Pepperoni", 200), a("1/2"), null, id).line;
    line = toggleMod(line, choice("Mushrooms", 150), a("1/2"), null, id).line;
    line = toggleMod(line, choice("Extra Cheese", 200), null, null, id).line;
    line = toggleMod(line, choice("Olives", 150), a("1/4"), null, id).line;
    line = toggleMod(line, choice("Onions", 150), a("1/2"), null, id).line;
    expect(line.mods.map(modLabel)).toEqual(["Extra Cheese", "1/2 Pepperoni", "1/2 Mushrooms", "1/2 Onions", "1/4 Olives"]);
    expect(line.mods.map((m) => m.priceCents)).toEqual([200, 100, 75, 75, 38]);
    expect(line.mods.every((m) => m.kind === "modifier")).toBe(true); // no "1/2 with" divider rows
  });

  it("older saved orders with a half position still print it", () => {
    expect(modLabel({ id: "x", kind: "modifier", name: "Pepperoni", prefix: "1/2", part: 2, priceCents: 0, source: "attached", groupId: null, modifierId: null, extraId: null, parentDividerId: null })).toBe("2nd 1/2 Pepperoni");
  });

  it("same modifier + same prefix removes it; a different prefix replaces it", () => {
    let line = addLine(emptyTicket(), { id: "p", name: "Pizza", priceCents: 1000 }, id).lines[0];
    line = toggleMod(line, choice("Pepperoni", 200), a("1/2"), null, id).line;
    line = toggleMod(line, choice("Pepperoni", 200), a("1/4"), null, id).line;
    expect(line.mods.map(modLabel)).toEqual(["1/4 Pepperoni"]);
    line = toggleMod(line, choice("Pepperoni", 200), a("1/4"), null, id).line;
    expect(line.mods).toHaveLength(0);
  });

  it("tapping a modifier that's already on the line removes it; max is respected", () => {
    let line = addLine(emptyTicket(), { id: "i", name: "Hamburger", priceCents: 1099 }, id).lines[0];
    line = toggleMod(line, choice("Medium", 0, { groupId: "temp" }), null, 1, id).line;
    const blocked = toggleMod(line, choice("Well Done", 0, { groupId: "temp" }), null, 1, id);
    expect(blocked.ok).toBe(false);
    line = toggleMod(line, choice("Medium", 0, { groupId: "temp" }), null, 1, id).line;
    expect(countInGroup(line, "temp")).toBe(0);
  });

  it("counts required selections still needed and keeps the library source", () => {
    let line = addLine(emptyTicket(), { id: "i", name: "Turkey Hoagie", priceCents: 1049 }, id).lines[0];
    const groups = [{ groupId: "roll", min: 1 }, { groupId: "dressing", min: 2 }, { groupId: "toppings", min: 0 }];
    expect(requiredRemaining(line, groups)).toBe(3);
    line = toggleMod(line, choice("Long Roll", 0, { groupId: "roll" }), null, 1, id).line;
    line = toggleMod(line, choice("Pickles", 0, { groupId: "sandwich", source: "library" }), null, null, id).line;
    expect(requiredRemaining(line, groups)).toBe(2);
    expect(line.mods.at(-1)?.source).toBe("library");
    const t = { lines: [line, { ...line, id: "x", qty: 2 }], selectedLineId: null };
    expect(ticketTotal(t)).toBe(1049 * 3);
  });

  it("prefix buttons: only allowed ones, in order, fractions plain", () => {
    expect(armables(["1/2", "Lite"]).map(armedLabel)).toEqual(["Lite", "1/2"]);
    expect(armables(["1/4"]).map(armedLabel)).toEqual(["1/4"]);
  });
});

describe("kitchen headings", () => {
  it("groups lines by category and modifiers by modifier group", async () => {
    const { byCategory, byGroup } = await import("./ticket");
    const lines = [
      { id: "a", categoryName: "Pizza" },
      { id: "b", categoryName: "Burgers" },
      { id: "c", categoryName: "Pizza" },
      { id: "d", categoryName: null },
    ];
    expect(byCategory(lines).map((s) => [s.category, s.lines.map((l) => l.id)])).toEqual([
      ["Pizza", ["a", "c"]],
      ["Burgers", ["b"]],
      [null, ["d"]],
    ]);
    const mods = [
      { groupId: "t", groupName: "Pizza Toppings", source: "item", n: 1 },
      { groupId: "p", groupName: "Pizza Prep", source: "item", n: 2 },
      { groupId: "t", groupName: "Pizza Toppings", source: "item", n: 3 },
      { groupId: "c", groupName: "Condiments", source: "library", n: 4 },
    ];
    expect(byGroup(mods).map((g) => [g.name, g.mods.map((m) => m.n)])).toEqual([
      ["Pizza Toppings", [1, 3]],
      ["Pizza Prep", [2]],
      ["Condiments", [4]],
    ]);
  });
});
