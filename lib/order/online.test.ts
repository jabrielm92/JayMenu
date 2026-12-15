import { describe, expect, it } from "vitest";
import { choicePrice, choicesFor, onlinePrice, readOnlineSettings, ticketWording, type OnlineSettings } from "./online";
import { priceRules } from "./prefixes";

const s = (o: Partial<OnlineSettings>): OnlineSettings => ({ markupPct: 0, rounding: "none", choices: true, ...o });

describe("online prices", () => {
  it("adds the markup; items round, add-ons go up to the next 5¢, free stays free", () => {
    expect(onlinePrice(899, s({ markupPct: 15 }), "item")).toBe(1034); // 10.3385 → ceil
    expect(onlinePrice(899, s({ markupPct: 15, rounding: "99" }), "item")).toBe(1099);
    expect(onlinePrice(812, s({ rounding: "49-99" }), "item")).toBe(849);
    expect(onlinePrice(855, s({ rounding: "49-99" }), "item")).toBe(899);
    expect(onlinePrice(843, s({ rounding: "x9" }), "item")).toBe(849);
    expect(onlinePrice(849, s({ rounding: "x9" }), "item")).toBe(849);
    expect(onlinePrice(150, s({ markupPct: 15 }), "addon")).toBe(175); // 172.5 → 173 → 175
    expect(onlinePrice(0, s({ markupPct: 15, rounding: "99" }), "addon")).toBe(0);
    expect(onlinePrice(899, s({}), "item")).toBe(899);
  });

  it("reads settings defensively", () => {
    expect(readOnlineSettings(null)).toEqual({ markupPct: 0, rounding: "none", choices: true });
    expect(readOnlineSettings({ markupPct: 12.345, rounding: "99", choices: false })).toEqual({ markupPct: 12.3, rounding: "99", choices: false });
    expect(readOnlineSettings({ markupPct: -5, rounding: "weird" })).toEqual({ markupPct: 0, rounding: "none", choices: true });
  });
});

describe("online choices from the Mod Bar prefixes", () => {
  it("1/2 → Where, Lite/Extra/Side → How much", () => {
    expect(choicesFor(["No", "Extra", "1/2"])).toEqual({ placement: ["whole", "left", "right"], amount: ["regular", "extra"] });
    expect(choicesFor(["No", "Lite", "Extra", "Side"])).toEqual({ placement: null, amount: ["light", "regular", "extra", "side"] });
    expect(choicesFor(["No"])).toEqual({ placement: null, amount: null });
  });

  it("prices follow the register's prefix rules", () => {
    const rules = priceRules({}); // 1/2 half, Extra full, Lite free, Side full
    expect(choicePrice(250, rules, "left")).toBe(125);
    expect(choicePrice(250, rules, "whole", "extra")).toBe(250);
    expect(choicePrice(250, rules, "whole", "light")).toBe(0);
    expect(choicePrice(250, priceRules({ Extra: "double" }), "right", "extra")).toBe(250);
  });

  it("words online picks the way the register's ticket does", () => {
    expect(ticketWording({ name: "Pepperoni" })).toBe("Pepperoni");
    expect(ticketWording({ name: "Pepperoni", placement: "left" })).toBe("1/2 Pepperoni (L)");
    expect(ticketWording({ name: "Mushrooms", placement: "right", amount: "extra" })).toBe("1/2 Extra Mushrooms (R)");
    expect(ticketWording({ name: "Onion", amount: "light" })).toBe("Lite Onion");
    expect(ticketWording({ name: "Mayo", amount: "side" })).toBe("Side Mayo");
  });
});
