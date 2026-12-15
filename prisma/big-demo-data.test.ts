import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadResolvedMenu } from "@/lib/menu/load";
import { summarizeTemplates, type ResolvedMenu } from "@/lib/menu/resolve";
import { db } from "@/test/db";
import { BIG_DEMO, BIG_DEMO_STORE_ID, seedBigDemo } from "./big-demo-data";

let menu: ResolvedMenu;
const items = () => menu.categories.flatMap((c) => c.items);
const group = (item: string, groupName: string) => {
  const i = items().find((x) => x.name === item)!;
  return i.groups.find((g) => g.groupId === groupIdByName.get(groupName))!;
};
const groupIdByName = new Map<string, string>();

beforeAll(async () => {
  await seedBigDemo(db, { quiet: true });
  await seedBigDemo(db, { quiet: true }); // idempotent
  menu = (await loadResolvedMenu(db, BIG_DEMO_STORE_ID))!;
  for (const g of await db.modifierGroup.findMany({ where: { storeId: BIG_DEMO_STORE_ID } })) groupIdByName.set(g.name, g.id);
});

afterAll(async () => {
  await db.store.deleteMany({ where: { id: BIG_DEMO_STORE_ID } });
  await db.$disconnect();
});

describe("Big Demo Diner seed", () => {
  it("is a large menu with heavily shared group modifiers", async () => {
    expect(menu.categories.length).toBeGreaterThanOrEqual(10);
    expect(items().length).toBeGreaterThanOrEqual(60);
    expect(groupIdByName.size).toBe(BIG_DEMO.groups.length);
    const groups = await db.modifierGroup.findMany({ where: { storeId: BIG_DEMO_STORE_ID }, include: { modifiers: true } });
    const summary = summarizeTemplates(menu, groups);
    const busiest = Math.max(...summary.map((t) => t.usedBy));
    expect(busiest).toBeGreaterThanOrEqual(15);
    expect(summary.filter((t) => t.usedBy >= 10).length).toBeGreaterThanOrEqual(4);
    // Condiments is a library group: used from the Mod Bar / its category key, not linked to items.
    expect(summary.filter((t) => t.name !== "Condiments").every((t) => t.usedBy > 0)).toBe(true);
  });

  it("every group resolves without validation warnings", () => {
    const warnings = items().flatMap((i) => i.groups.flatMap((g) => g.warnings.map((w) => `${i.name} / ${g.name}: ${w}`)));
    expect(warnings).toEqual([]);
  });

  it("item-only customizations stay on their item", () => {
    expect(group("Steak & Eggs", "Choice of Meat").modifiers.find((m) => m.name === "Bacon")?.priceCents).toBe(150);
    expect(group("Two Eggs w/ Meat", "Choice of Meat").modifiers.find((m) => m.name === "Bacon")?.priceCents).toBe(0);
    expect(group("Breakfast Burrito", "Choice of Meat").modifiers.map((m) => m.name)).toContain("Chorizo");
    expect(group("Meat Omelette", "Choice of Meat").modifiers.map((m) => m.name)).not.toContain("Chorizo");
    expect(group("Biscuits & Gravy", "Choice of Meat")).toMatchObject({ name: "Add a Side of Meat", minSelect: 0, isCustomized: true });
    expect(group("Waffle & Meat", "Choice of Meat")).toMatchObject({ name: "Choice of Meat", minSelect: 1, isCustomized: false });
    expect(group("Wings (12 pc)", "Wing Sauce").maxSelect).toBe(3);
    expect(group("Wings (6 pc)", "Wing Sauce").maxSelect).toBe(2);
  });

  it("stock is global: Real Maple Syrup is out of stock on every item", () => {
    for (const i of items())
      for (const g of i.groups)
        for (const m of g.modifiers.filter((x) => x.name === "Real Maple Syrup")) expect(m.inStock).toBe(false);
  });
});

describe("order-screen setup", () => {
  it("seeds the category bar, folders, pins, prefixes, Pizza and Sandwich Mods", async () => {
    await seedBigDemo(db, { quiet: true });
    const cats = await db.category.findMany({ where: { storeId: BIG_DEMO_STORE_ID }, include: { folders: { include: { items: true } } } });
    const slots = cats.filter((c) => c.barRow !== null).map((c) => `${c.barRow},${c.barCol}`);
    expect(new Set(slots).size).toBe(slots.length);
    expect(cats.find((c) => c.name === "Pizza")).toMatchObject({ barRow: 1, barCol: 1, color: null }); // colors come from POS Settings
    const mods = cats.find((c) => c.name === "Sandwich Mods")!;
    expect(mods.modGroupId).not.toBeNull();
    const cheesesteaks = cats.find((c) => c.name === "Hoagies & Cheesesteaks")!.folders[0];
    expect(cheesesteaks.items.map((i) => i.name).sort()).toEqual(["Cheesesteak", "Chicken Cheesesteak", "Pizza Steak"]);
    const toppings = await db.modifierGroup.findFirstOrThrow({ where: { storeId: BIG_DEMO_STORE_ID, name: "Pizza Toppings" } });
    expect(toppings.allowedPrefixes).toContain("1/2");
    expect(await db.modBarPin.count({ where: { storeId: BIG_DEMO_STORE_ID } })).toBeGreaterThan(20);
    const m = (await loadResolvedMenu(db, BIG_DEMO_STORE_ID))!;
    const { toPublicMenu } = await import("@/lib/menu/resolve");
    expect(toPublicMenu(m).categories.map((c) => c.name)).not.toContain("Sandwich Mods");
  });

  it("start-up upgrade fills gaps on an older database without overwriting edits", async () => {
    await seedBigDemo(db, { quiet: true });
    const { upgradeBigDemoPos } = await import("./big-demo-data");
    // Simulate a database from before the order screen, plus one edit by the owner.
    const pizza = await db.category.findFirstOrThrow({ where: { storeId: BIG_DEMO_STORE_ID, name: "Pizza" } });
    await db.category.delete({ where: { id: pizza.id } });
    await db.modifierGroup.deleteMany({ where: { storeId: BIG_DEMO_STORE_ID, name: { in: ["Pizza Toppings", "Pizza Prep"] } } });
    await db.modBarPin.deleteMany({ where: { storeId: BIG_DEMO_STORE_ID } });
    await db.category.updateMany({ where: { storeId: BIG_DEMO_STORE_ID }, data: { color: null, barRow: null, barCol: null } });
    await db.category.updateMany({ where: { storeId: BIG_DEMO_STORE_ID, name: "Salads" }, data: { color: "#123456" } });
    // Old seeded colors + no theme version yet (an older database).
    await db.store.update({ where: { id: BIG_DEMO_STORE_ID }, data: { posSettings: { background: "#000000" } } });
    await db.category.updateMany({ where: { storeId: BIG_DEMO_STORE_ID, name: "Burgers" }, data: { color: "#c94a77" } });
    await db.item.updateMany({ where: { category: { name: "Burgers" } }, data: { color: "#e8a3bd" } });
    await db.item.updateMany({ where: { name: "Hamburger" }, data: { color: "#123456" } });

    await upgradeBigDemoPos(db);
    await upgradeBigDemoPos(db); // idempotent
    const cats = await db.category.findMany({ where: { storeId: BIG_DEMO_STORE_ID } });
    expect(cats.filter((c) => c.name === "Pizza")).toHaveLength(1);
    expect(cats.find((c) => c.name === "Salads")!.color).toBe("#123456");
    expect(cats.find((c) => c.name === "Burgers")).toMatchObject({ barRow: 1, barCol: 4, color: null });
    expect((await db.item.findFirstOrThrow({ where: { name: "Cheeseburger" } })).color).toBeNull();
    expect((await db.item.findFirstOrThrow({ where: { name: "Hamburger" } })).color).toBe("#123456");
    const settings = (await db.store.findUniqueOrThrow({ where: { id: BIG_DEMO_STORE_ID } })).posSettings as Record<string, unknown>;
    expect(settings).toMatchObject({ background: "#000000", themeVersion: 2 }); // owner's settings kept
    expect(await db.item.count({ where: { category: { storeId: BIG_DEMO_STORE_ID, name: "Pizza" } } })).toBe(5);
    expect(await db.modBarPin.count({ where: { storeId: BIG_DEMO_STORE_ID } })).toBeGreaterThan(20);
  });

  it("adds Condiments (group, category key, pin on every Mod Bar) to an existing database once", async () => {
    await seedBigDemo(db, { quiet: true });
    const { upgradeBigDemoPos } = await import("./big-demo-data");
    const condiments = await db.modifierGroup.findFirstOrThrow({ where: { storeId: BIG_DEMO_STORE_ID, name: "Condiments" }, include: { modifiers: true } });
    expect(condiments.allowedPrefixes).toEqual(["No", "Lite", "Extra", "Side"]);
    expect(condiments.modifiers.map((m) => m.name)).toEqual(expect.arrayContaining(["Ketchup", "Mayo", "Mustard", "Salt", "Pepper"]));
    expect(await db.modBarPin.count({ where: { storeId: BIG_DEMO_STORE_ID, categoryId: null, groupId: condiments.id } })).toBe(1);
    expect((await db.category.findFirstOrThrow({ where: { storeId: BIG_DEMO_STORE_ID, name: "Condiments" } })).modGroupId).toBe(condiments.id);

    // Older database: no Condiments yet, other pins exist.
    await db.category.deleteMany({ where: { storeId: BIG_DEMO_STORE_ID, name: "Condiments" } });
    await db.modifierGroup.delete({ where: { id: condiments.id } });
    const pins = await db.modBarPin.count({ where: { storeId: BIG_DEMO_STORE_ID } });
    await upgradeBigDemoPos(db);
    const added = await db.modifierGroup.findFirstOrThrow({ where: { storeId: BIG_DEMO_STORE_ID, name: "Condiments" } });
    expect(await db.modBarPin.count({ where: { storeId: BIG_DEMO_STORE_ID } })).toBe(pins + 1);
    expect((await db.category.findFirstOrThrow({ where: { storeId: BIG_DEMO_STORE_ID, name: "Condiments" } })).modGroupId).toBe(added.id);

    // A pin the owner removed is not put back.
    await db.modBarPin.deleteMany({ where: { groupId: added.id } });
    await upgradeBigDemoPos(db);
    expect(await db.modBarPin.count({ where: { storeId: BIG_DEMO_STORE_ID } })).toBe(pins);
  });
});
