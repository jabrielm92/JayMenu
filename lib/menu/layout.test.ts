import { describe, expect, it } from "vitest";
import { place, rowsNeeded, textOn } from "./layout";
import { prefixedPrice, priceRules } from "@/lib/order/prefixes";

const t = (id: string, sortOrder: number, row: number | null = null, col: number | null = null) => ({ id, name: id, sortOrder, row, col });

describe("grid placement", () => {
  it("keeps saved positions (gaps allowed) and auto-fills the rest row by row", () => {
    const placed = place([t("a", 0, 2, 3), t("b", 1), t("c", 2), t("d", 3, 1, 1)], 6);
    const at = Object.fromEntries(placed.map((p) => [p.id, `${p.row},${p.col}`]));
    expect(at).toEqual({ a: "2,3", d: "1,1", b: "1,2", c: "1,3" });
    expect(rowsNeeded(placed, 1)).toBe(2);
  });

  it("a contested or out-of-range cell falls back to auto-placement; earlier sortOrder wins", () => {
    const placed = place([t("first", 0, 1, 1), t("second", 1, 1, 1), t("bad", 2, 1, 9)], 6);
    const at = Object.fromEntries(placed.map((p) => [p.id, `${p.row},${p.col}`]));
    expect(at).toEqual({ first: "1,1", second: "1,2", bad: "1,3" });
  });

  it("picks readable text colors", () => {
    expect(textOn("#e3eaa9")).toBe("#111111");
    expect(textOn("#a40fe0")).toBe("#ffffff");
    expect(textOn(null)).toBe("#111111");
  });
});

describe("prefix price rules", () => {
  it("defaults: No/Lite free, Extra/Side full, 1/2 half, 1/4 quarter", () => {
    const r = priceRules(null);
    expect([prefixedPrice(200, "No", r), prefixedPrice(200, "Lite", r), prefixedPrice(200, "Extra", r), prefixedPrice(200, "1/2", r), prefixedPrice(200, "1/4", r), prefixedPrice(200, null, r)]).toEqual([0, 0, 200, 100, 50, 200]);
  });
  it("per-group rules override defaults; junk is ignored", () => {
    const r = priceRules({ Extra: "double", "1/2": "full", Bogus: "free", Lite: "nope" });
    expect([prefixedPrice(150, "Extra", r), prefixedPrice(150, "1/2", r), prefixedPrice(150, "Lite", r)]).toEqual([300, 150, 0]);
  });
});
