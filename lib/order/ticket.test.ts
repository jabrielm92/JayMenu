import { describe, expect, it } from "vitest";
import { priceRules } from "./prefixes";
import { addLine, countInGroup, emptyTicket, lineTotal, modLabel, removeLine, removeMod, requiredRemaining, ticketTotal, toggleMod, type ModChoice } from "./ticket";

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
    const r = toggleMod(line, choice("Mayo"), "Lite", null, id);
    expect(r.ok).toBe(true);
    expect(modLabel(r.line.mods[0])).toBe("Lite Mayo");
    const extra = toggleMod(r.line, choice("Provolone", 75, { groupId: "g-cheese" }), "Extra", null, id).line;
    expect(lineTotal(extra)).toBe(1049 + 75);
  });

  it("1/2 and 1/4 toppings group under a $0 divider, half / quarter priced", () => {
    let line = addLine(emptyTicket(), { id: "p", name: "Large Plain Pizza", priceCents: 1599 }, id).lines[0];
    line = toggleMod(line, choice("Pepperoni", 200), "1/2", null, id).line;
    line = toggleMod(line, choice("Mushrooms", 150), null, null, id).line;
    line = toggleMod(line, choice("Onions", 150), "1/2", null, id).line;
    line = toggleMod(line, choice("Olives", 150), "1/4", null, id).line;
    expect(line.mods.map(modLabel)).toEqual(["1/2", "Pepperoni", "Onions", "Mushrooms", "1/4", "Olives"]);
    expect(line.mods.map((m) => m.priceCents)).toEqual([0, 100, 75, 150, 0, 38]);
    // Removing the last topping under a divider removes the divider too.
    const olives = line.mods.find((m) => m.name === "Olives")!;
    expect(removeMod(line, olives.id).mods.map(modLabel)).toEqual(["1/2", "Pepperoni", "Onions", "Mushrooms"]);
    // Removing a divider removes its toppings.
    const half = line.mods.find((m) => m.name === "1/2")!;
    expect(removeMod(line, half.id).mods.map(modLabel)).toEqual(["Mushrooms", "1/4", "Olives"]);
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
});
