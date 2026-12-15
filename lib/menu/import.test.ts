import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChangeEngine } from "./changes";
import { exportMenuCsv, parseMenuCsv } from "./csv";
import { loadResolvedMenu } from "./load";
import { summarizeTemplates } from "./resolve";
import { DEMO_STORE_ID, db, dump, reseed } from "@/test/db";

const engine = createChangeEngine(db);
const template = (f: string) => readFileSync(`public/csv-templates/${f}`, "utf8");

beforeEach(reseed);
afterEach(() => db.store.deleteMany({ where: { NOT: { id: DEMO_STORE_ID } } }));
afterAll(() => db.$disconnect());

async function newMenu(name = "Client Test") {
  const r = await engine.createStore(name);
  if (!r.ok) throw new Error(r.error);
  return r.storeId;
}
const templatePlan = () => {
  const p = parseMenuCsv(template("items.csv"), template("modifiers.csv"));
  expect(p.errors).toEqual([]);
  return p.plan;
};
async function resolvedItem(storeId: string, name: string) {
  const m = await loadResolvedMenu(db, storeId);
  return m!.categories.flatMap((c) => c.items).find((i) => i.name === name)!;
}

describe("CSV import", () => {
  it("adds time slots the file names but the menu doesn't have, as all day", async () => {
    const id = await newMenu();
    const r = await engine.previewImport(id, templatePlan(), "merge");
    expect(r).toMatchObject({ problems: [], notes: [expect.stringContaining('Time slot "Breakfast"')], stats: { timeSlots: 1 } });
    expect(await db.posTimeSlot.count({ where: { storeId: id } })).toBe(0); // preview saved nothing
    expect((await engine.importMenu(id, templatePlan(), "merge")).ok).toBe(true);
    const slot = await db.posTimeSlot.findFirstOrThrow({ where: { storeId: id } });
    expect(slot).toMatchObject({ name: "Breakfast", days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "00:00" });
    expect((await resolvedItem(id, "Steak & Eggs")).timeSlotIds).toEqual([slot.id]);
  });

  it("imports the templates into an empty menu: shared groups, category-row groups, this-item-only changes", async () => {
    const id = await newMenu();
    await engine.createTimeSlot(id, { name: "Breakfast", days: [0, 1, 2, 3, 4, 5, 6], start: "06:00", end: "11:00" });
    const preview = await engine.previewImport(id, templatePlan(), "merge");
    expect(preview).toMatchObject({ problems: [], stats: { categories: { added: 4 }, items: { added: 11 }, groups: { added: 11 }, overrides: 6 } });
    expect(await db.category.count({ where: { storeId: id } })).toBe(0); // preview saved nothing

    const r = await engine.importMenu(id, templatePlan(), "merge");
    expect(r).toMatchObject({ ok: true, summary: expect.stringContaining("11 items added") });
    expect(await db.changeLog.count({ where: { storeId: id } })).toBe(2); // time slot + import

    const cheeseburger = await resolvedItem(id, "Cheeseburger");
    expect(cheeseburger).toMatchObject({ priceCents: 899, posName: "CHZBRGR" });
    expect(cheeseburger.groups.map((g) => g.name)).toEqual(["Burger Temp", "Cheese", "Burger Toppings"]);
    // One shared Cheese group for all three burgers; the Hamburger hides every cheese (this item only).
    expect(cheeseburger.groups[1].sharedWithCount).toBe(2);
    expect((await resolvedItem(id, "Hamburger")).groups[1].modifiers).toEqual([]);
    const steak = await resolvedItem(id, "Steak & Eggs");
    const meat = steak.groups.find((g) => g.name === "Choice of Meat")!;
    expect(meat.modifiers.map((m) => [m.name, m.priceCents, m.overridden])).toEqual([
      ["Bacon", 150, ["price"]],
      ["Sausage", 0, []],
      ["Ham", 0, []],
    ]);
    expect((await resolvedItem(id, "Two Eggs w/ Meat")).groups.find((g) => g.name === "Choice of Meat")!.modifiers.map((m) => m.priceCents)).toEqual([0, 0, 0, 0]);
    const slot = await db.posTimeSlot.findFirstOrThrow({ where: { storeId: id } });
    expect(steak.timeSlotIds).toEqual([slot.id]);
    const toppings = await db.modifierGroup.findFirstOrThrow({ where: { storeId: id, name: "Pizza Toppings" } });
    expect(toppings).toMatchObject({ minSelect: 0, maxSelect: null, allowedPrefixes: ["No", "Extra", "1/2"] });

    // Importing the same files again changes nothing.
    const again = await engine.importMenu(id, templatePlan(), "merge");
    expect(again).toMatchObject({ ok: true, changeId: null });

    // Undo removes the whole import.
    if (r.ok) expect((await engine.undo(r.changeId!)).ok).toBe(true);
    expect(await db.category.count({ where: { storeId: id } })).toBe(0);
    expect(await db.modifierGroup.count({ where: { storeId: id } })).toBe(0);
  });

  it("add & update changes matching names and keeps everything else", async () => {
    const items = "Category,Item,Price,Modifier Groups\nBreakfast Platters,Pancake Stack,7.25,Syrup\nBreakfast Platters,French Toast,6.50,\n";
    const mods = "Group,Modifier,Price,Min,Max\nProtein,Bacon,2.25,,\nSyrup,Maple,0,0,1\nSyrup,Blueberry,0.50,,\n";
    const { plan, errors } = parseMenuCsv(items, mods);
    expect(errors).toEqual([]);
    const before = await db.item.count({ where: { category: { storeId: DEMO_STORE_ID } } });
    const r = await engine.importMenu(DEMO_STORE_ID, plan, "merge");
    expect(r).toMatchObject({ ok: true, stats: { items: { added: 1, updated: 1 }, groups: { added: 1, updated: 1 }, modifiers: { updated: 1 } } });
    expect(await db.item.count({ where: { category: { storeId: DEMO_STORE_ID } } })).toBe(before + 1);
    const pancake = (await loadResolvedMenu(db, DEMO_STORE_ID))!.categories.flatMap((c) => c.items).find((i) => i.name === "Pancake Stack")!;
    expect(pancake.priceCents).toBe(725);
    expect(pancake.groups.map((g) => g.name)).toContain("Syrup");
    // Shared Protein Bacon price changed for every item using it.
    expect((await db.modifier.findFirstOrThrow({ where: { name: "Bacon", group: { storeId: DEMO_STORE_ID, name: "Protein" } } })).priceCents).toBe(225);
  });

  it("replace whole menu, then undo restores it exactly", async () => {
    await engine.createTimeSlot(DEMO_STORE_ID, { name: "Breakfast", days: [1], start: "06:00", end: "11:00" });
    const before = await dump();
    const r = await engine.importMenu(DEMO_STORE_ID, templatePlan(), "replace");
    expect(r).toMatchObject({ ok: true, stats: { removed: { categories: expect.any(Number) }, items: { added: 11 } } });
    const names = (await loadResolvedMenu(db, DEMO_STORE_ID))!.categories.map((c) => c.name);
    expect(names).toEqual(["Breakfast Platters", "Burgers", "Pizza", "Beverages"]);
    if (r.ok) expect((await engine.undo(r.changeId!)).ok).toBe(true);
    expect(await dump()).toEqual(before);
  });

  it("export → import into a new menu gives the same menu", async () => {
    const id = await newMenu("Round Trip");
    await engine.createTimeSlot(id, { name: "Breakfast", days: [1], start: "06:00", end: "11:00" });
    await engine.importMenu(id, templatePlan(), "merge");
    const menu = (await loadResolvedMenu(db, id))!;
    const templates = summarizeTemplates(menu, await db.modifierGroup.findMany({ where: { storeId: id }, include: { modifiers: true } }));
    const out = exportMenuCsv(menu, templates, await db.posTimeSlot.findMany({ where: { storeId: id } }));
    expect(out.notExported).toEqual([]);
    const parsed = parseMenuCsv(out.items, out.modifiers);
    expect(parsed.errors).toEqual([]);
    const copy = await newMenu("Round Trip Copy");
    await engine.createTimeSlot(copy, { name: "Breakfast", days: [1], start: "06:00", end: "11:00" });
    expect((await engine.importMenu(copy, parsed.plan, "merge")).ok).toBe(true);
    const shape = async (s: string) =>
      (await loadResolvedMenu(db, s))!.categories.map((c) => ({
        name: c.name,
        items: c.items.map((i) => ({ name: i.name, price: i.priceCents, posName: i.posName, color: i.color, groups: i.groups.map((g) => ({ name: g.name, min: g.minSelect, max: g.maxSelect, mods: g.modifiers.map((m) => [m.name, m.priceCents, m.inStock]) })) })),
      }));
    expect(await shape(copy)).toEqual(await shape(id));
  });
});
