import { describe, expect, it } from "vitest";
import { receiptEscPos, receiptRows, receiptText, toAscii, type ReceiptOrder } from "./receipt";

const mod = (name: string, groupName: string, extra: Partial<ReceiptOrder["lines"][0]["modifiers"][0]> = {}) => ({
  kind: "modifier",
  name,
  prefix: null,
  priceCents: 0,
  source: "attached",
  groupId: groupName,
  groupName,
  parentDividerId: null,
  part: null,
  ...extra,
});

const order: ReceiptOrder = {
  storeName: "Big Demo Diner",
  number: 42,
  createdAt: new Date(2026, 11, 15, 9, 5),
  totalCents: 2973,
  lines: [
    {
      name: "Cheeseburger",
      qty: 1,
      unitPriceCents: 1199,
      categoryName: "Burgers",
      modifiers: [mod("Medium", "Burger Temperature"), mod("Cheddar", "Add Cheese", { priceCents: 75 }), mod("Ketchup", "Condiments", { source: "library", prefix: "Extra" })],
    },
    {
      name: "Large Plain Pizza",
      qty: 1,
      unitPriceCents: 1599,
      categoryName: "Pizza",
      modifiers: [mod("Pepperoni", "Pizza Toppings", { prefix: "1/2", priceCents: 100 }), mod("Jalapeños", "Pizza Toppings", { prefix: "1/2" })],
    },
  ],
};

describe("order ticket printing", () => {
  it("prints category and modifier-group headings, prices and the total", () => {
    const text = receiptText(receiptRows(order));
    expect(text.split("\n").every((l) => l.length <= 48)).toBe(true);
    expect(text).toContain("ORDER #42");
    expect(text).toContain("2026-12-15 09:05");
    const lines = text.split("\n").map((l) => l.trimEnd());
    expect(lines).toContain("-- BURGERS --");
    expect(lines.find((l) => l.startsWith("Cheeseburger"))).toMatch(/Cheeseburger +\$11\.99$/);
    expect(lines).toContain("  Add Cheese:");
    expect(lines.find((l) => l.includes("Cheddar"))).toMatch(/^ {4}Cheddar +\$0\.75$/);
    expect(lines).toContain("  Condiments: (add-on)");
    expect(lines).toContain("    Extra Ketchup");
    expect(lines).toContain("-- PIZZA --");
    expect(lines).toContain("    1/2 Jalapenos");
    expect(lines.find((l) => l.startsWith("TOTAL"))).toMatch(/TOTAL +\$29\.73$/);
  });

  it("wraps long names and keeps prices right-aligned", () => {
    const long = { ...order, lines: [{ ...order.lines[0], name: "Extra Large Supreme Deluxe Cheeseburger With Everything On It", modifiers: [] }] };
    const lines = receiptText(receiptRows(long)).split("\n");
    const i = lines.findIndex((l) => l.startsWith("Extra Large"));
    expect(lines[i]).not.toContain("$");
    expect(lines[i + 1]).toMatch(/\$11\.99$/);
  });

  it("encodes ESC/POS: init first, cut last, ASCII only", () => {
    const bytes = receiptEscPos(receiptRows(order));
    expect([...bytes.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...bytes.slice(-4)]).toEqual([0x1d, 0x56, 66, 0]);
    expect([...bytes].every((b) => b < 0x80)).toBe(true);
    expect(new TextDecoder().decode(bytes)).toContain("ORDER #42");
  });

  it("toAscii strips accents and symbols", () => {
    expect(toAscii("Jalapeños × 2 – “hot”")).toBe('Jalapenos x 2 - "hot"');
  });
});
