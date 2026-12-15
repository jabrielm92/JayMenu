import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv, parseMenuCsv, toCsv } from "./csv";

const template = (f: string) => readFileSync(`public/csv-templates/${f}`, "utf8");

describe("parseCsv / toCsv", () => {
  it("handles quotes, commas, newlines, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,"b, c","say ""hi"""\r\n1,"two\nlines",3\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "two\nlines", "3"],
    ]);
    const rows = [["x", 'He said "ok", then left', "", "multi\nline"]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("parseMenuCsv", () => {
  it("reads the two template files with no errors", () => {
    const { plan, errors, warnings } = parseMenuCsv(template("items.csv"), template("modifiers.csv"));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(plan.categories.map((c) => c.name)).toEqual(["Breakfast Platters", "Burgers", "Pizza", "Beverages"]);
    const burgers = plan.categories[1];
    // Category row groups go on every item, before the item's own.
    expect(burgers.items.map((i) => i.groups)).toEqual([
      ["Burger Temp", "Cheese", "Burger Toppings"],
      ["Burger Temp", "Cheese", "Burger Toppings"],
      ["Burger Temp", "Cheese", "Burger Toppings"],
    ]);
    expect(plan.categories[0].items[1]).toMatchObject({ name: "Two Eggs w/ Meat", priceCents: 899, groups: ["Eggs Style", "Side", "Bread", "Choice of Meat"], posName: "2 EGG MEAT", timeSlots: ["Breakfast"] });
    expect(plan.categories[0].items[2].color).toBe("#b91c1c");
    const meat = plan.groups.find((g) => g.name === "Choice of Meat")!;
    expect(meat).toMatchObject({ min: 1, max: 1 });
    expect(meat.modifiers.map((m) => [m.name, m.priceCents, m.inStock])).toEqual([
      ["Bacon", 0, true],
      ["Sausage", 0, true],
      ["Ham", 0, true],
      ["Scrapple", 0, false],
    ]);
    expect(plan.groups.find((g) => g.name === "Pizza Toppings")).toMatchObject({ min: 0, max: undefined, prefixes: ["No", "Extra", "1/2"] });
    expect(plan.overrides).toContainEqual({ category: "Breakfast Platters", item: "Steak & Eggs", group: "Choice of Meat", modifier: "Bacon", priceCents: 150 });
    expect(plan.overrides).toContainEqual({ category: "Breakfast Platters", item: "Steak & Eggs", group: "Choice of Meat", modifier: "Scrapple", hidden: true });
    expect(plan.overrides.filter((o) => o.item === "Hamburger")).toHaveLength(3);
  });

  it("accepts other header spellings and $ prices", () => {
    const { plan, errors } = parseMenuCsv("category name,item name,price\nDrinks,Tea,$1.50\n", "Modifier Group,Option,Price\nSize,Large,$1\n");
    expect(errors).toEqual([]);
    expect(plan.categories[0].items[0]).toMatchObject({ name: "Tea", priceCents: 150 });
    expect(plan.groups[0].modifiers[0]).toMatchObject({ name: "Large", priceCents: 100 });
  });

  it("reports problems by row", () => {
    const items = [
      "Category,Item,Price,Modifier Groups,Button Color,Show on Order Screen",
      "Drinks,Tea,abc,,,",
      "Drinks,Coffee,2,Bread,,",
      "Drinks,Coffee,2,,,",
      ",Juice,2,,,",
      "Drinks,Soda,2,,red,",
      "Drinks,Water,1,,,maybe",
    ].join("\n");
    const mods = ["Group,Modifier,Price,Min,Max,Only for Item", "Size,Small,0,2,1,", "Size,Small,0,,,", "Size,Large,x,,,", "Size,Huge,1,,,Nope", "Milk,Oat,hide,,,"].join("\n");
    const { errors } = parseMenuCsv(items, mods);
    const msg = (file: string, row: number) => errors.filter((e) => e.file === file && e.row === row).map((e) => e.message);
    expect(msg("items", 2)).toEqual(['Price "abc" isn\'t a number.']);
    expect(msg("items", 3)).toEqual(['Modifier group "Bread" isn\'t in the modifiers file.']);
    expect(msg("items", 4)).toEqual(["Coffee is listed twice in Drinks."]);
    expect(msg("items", 5)).toEqual(["Category is empty."]);
    expect(msg("items", 6)[0]).toMatch(/Button Color "red"/);
    expect(msg("items", 7)[0]).toMatch(/should be yes or no/);
    expect(msg("modifiers", 2)).toEqual(["Size: Max (1) is less than Min (2)."]);
    expect(msg("modifiers", 3)).toEqual(["Small is listed twice in Size."]);
    expect(msg("modifiers", 4)).toEqual(['Price "x" isn\'t a number.']);
    expect(msg("modifiers", 5)).toEqual(["Only for Item: Size has no shared modifier \"Huge\"."]);
    expect(msg("modifiers", 6)).toEqual(['"hide" only works with Only for Item.']);
  });

  it("needs Category > Item when an Only for Item name is in two categories, and the item must have the group", () => {
    const items = "Category,Item,Price,Modifier Groups\nLunch,Salad,8,Dressing\nDinner,Salad,10,Dressing\nDinner,Soup,5,\n";
    const mods = "Group,Modifier,Price,Only for Item\nDressing,Ranch,0,\nDressing,Ranch,1,Salad\nDressing,Ranch,1.25,Dinner > Salad\nDressing,Ranch,1,Soup\n";
    const { plan, errors } = parseMenuCsv(items, mods);
    expect(errors.map((e) => [e.row, e.message])).toEqual([
      [3, 'Only for Item: "Salad" is in more than one category. Write it as "Category > Item".'],
      [5, "Only for Item: Soup doesn't have Dressing. Add the group to it in the items file."],
    ]);
    expect(plan.overrides).toEqual([{ category: "Dinner", item: "Salad", group: "Dressing", modifier: "Ranch", priceCents: 125 }]);
  });

  it("flags missing columns and an empty file", () => {
    expect(parseMenuCsv("Category,Price\nA,1\n", "").errors.map((e) => e.message)).toEqual(['Missing the "Item" column.']);
    expect(parseMenuCsv("", "").errors.map((e) => e.message)).toEqual(["The items file is empty."]);
  });
});
