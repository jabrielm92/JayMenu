import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createChangeEngine } from "./changes";
import { DEMO_STORE_ID, db, dump, group, ids, item, names, price, reseed } from "@/test/db";

const engine = createChangeEngine(db);
const PROTEIN_ITEMS = ["Two Eggs w/ Meat", "Meat Omelette", "Waffle & Meat", "Steak & Eggs", "Meat & Egg Sandwich"];

beforeEach(reseed);
afterAll(() => db.$disconnect());

async function proteinPrices(modName: string) {
  return Object.fromEntries(await Promise.all(PROTEIN_ITEMS.map(async (n) => [n, price(await group(n, "Protein"), modName)])));
}

describe("must-have: item-only edit", () => {
  it("Bacon price on Steak & Eggs (scope item) leaves every other item unchanged", async () => {
    const { mod, itemId } = await ids();
    const before = await Promise.all(PROTEIN_ITEMS.filter((n) => n !== "Meat Omelette" && n !== "Steak & Eggs").map((n) => group(n, "Protein")));
    const omeletteBefore = await group("Meat Omelette", "Protein");
    const templateBefore = await db.modifier.findUniqueOrThrow({ where: { id: mod("Protein", "Bacon") } });

    const r = await engine.setModifierField(mod("Protein", "Bacon"), "price", 200, { type: "item", itemId: itemId("Steak & Eggs") });
    expect(r).toMatchObject({ ok: true, summary: "Bacon price → $2.00 on Steak & Eggs only" });

    expect(price(await group("Steak & Eggs", "Protein"), "Bacon")).toBe(200);
    const after = await Promise.all(PROTEIN_ITEMS.filter((n) => n !== "Meat Omelette" && n !== "Steak & Eggs").map((n) => group(n, "Protein")));
    expect(after).toEqual(before);
    expect(await group("Meat Omelette", "Protein")).toEqual(omeletteBefore);
    // "This item only" never touches template rows.
    expect(await db.modifier.findUniqueOrThrow({ where: { id: mod("Protein", "Bacon") } })).toEqual(templateBefore);
  });

  it("override equal to the template value is deleted, not stored", async () => {
    const { mod, itemId, link } = await ids();
    await engine.setModifierField(mod("Protein", "Bacon"), "price", 0, { type: "item", itemId: itemId("Steak & Eggs") });
    const ov = await db.modifierOverride.findUnique({ where: { linkId_modifierId: { linkId: await link("Steak & Eggs", "Protein"), modifierId: mod("Protein", "Bacon") } } });
    expect(ov).toBeNull();
  });

  it("'choose items' only changes the checked items", async () => {
    const { mod, itemId } = await ids();
    await engine.setModifierField(mod("Protein", "Turkey Bacon"), "price", 75, { type: "items", itemIds: [itemId("Waffle & Meat"), itemId("Two Eggs w/ Meat")] });
    const p = await proteinPrices("Turkey Bacon");
    expect(p).toEqual({ "Two Eggs w/ Meat": 75, "Meat Omelette": 0, "Waffle & Meat": 75, "Steak & Eggs": 0, "Meat & Egg Sandwich": 0 });
  });

  it("'items' scope covering every linked item is treated as 'all'", async () => {
    const { mod, itemId } = await ids();
    const r = await engine.setModifierField(mod("Protein", "Scrapple"), "price", 25, { type: "items", itemIds: PROTEIN_ITEMS.map(itemId) });
    expect(r).toMatchObject({ ok: true });
    expect((await db.modifier.findUniqueOrThrow({ where: { id: mod("Protein", "Scrapple") } })).priceCents).toBe(25);
  });

  it("rejects an item that is not linked to the group", async () => {
    const { mod, itemId } = await ids();
    const r = await engine.setModifierField(mod("Protein", "Bacon"), "price", 1, { type: "item", itemId: itemId("BLT") });
    expect(r.ok).toBe(false);
  });
});

describe("must-have: 'all' scope with conflicts", () => {
  it("template Bacon price updates everyone except overridden items, returned as conflicts", async () => {
    const { mod } = await ids();
    const r = await engine.setModifierField(mod("Protein", "Bacon"), "price", 75, { type: "all" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.conflicts).toEqual([expect.objectContaining({ itemName: "Steak & Eggs", value: 150 })]);
    expect(await proteinPrices("Bacon")).toEqual({
      "Two Eggs w/ Meat": 75,
      "Meat Omelette": 75,
      "Waffle & Meat": 75,
      "Steak & Eggs": 150,
      "Meat & Egg Sandwich": 75,
    });
  });

  it("getModifierFieldConflicts previews the same conflicts without writing", async () => {
    const { mod } = await ids();
    const c = await engine.getModifierFieldConflicts(mod("Protein", "Bacon"), "price", 75);
    expect(c.map((x) => x.itemName)).toEqual(["Steak & Eggs"]);
    expect(await db.changeLog.count()).toBe(0);
  });

  it("resetConflicts also clears the items' own values in the same change", async () => {
    const { mod } = await ids();
    const r = await engine.setModifierField(mod("Protein", "Bacon"), "price", 75, { type: "all" }, { resetConflicts: true });
    expect(r).toMatchObject({ ok: true, summary: "Bacon price → $0.75 on all linked items (reset 1 item)" });
    expect(Object.values(await proteinPrices("Bacon"))).toEqual([75, 75, 75, 75, 75]);
    expect(await db.changeLog.count()).toBe(1);
    // Scrapple stays hidden on Steak & Eggs — only the price override was cleared.
    expect(names(await group("Steak & Eggs", "Protein"))).not.toContain("Scrapple");
  });

  it("template change to the item's own value cleans that override instead of conflicting", async () => {
    const { mod } = await ids();
    const r = await engine.setModifierField(mod("Protein", "Bacon"), "price", 150, { type: "all" });
    expect(r.ok && r.conflicts).toBeFalsy();
    expect((await group("Steak & Eggs", "Protein")).modifiers.find((m) => m.name === "Bacon")?.overridden).toEqual([]);
  });

  it("group min with scope all returns links with their own min as conflicts", async () => {
    const { groupId, itemId } = await ids();
    await engine.setGroupField(groupId("Protein"), "min", 0, { type: "item", itemId: itemId("Waffle & Meat") });
    const r = await engine.setGroupField(groupId("Protein"), "min", 2, { type: "all" });
    expect(r.ok && r.conflicts?.map((c) => c.itemName)).toEqual(["Waffle & Meat"]);
    expect((await group("Waffle & Meat", "Protein")).minSelect).toBe(0);
    expect((await group("Two Eggs w/ Meat", "Protein")).minSelect).toBe(2);
  });
});

describe("group fields", () => {
  it("item-only max 'no limit' and name override", async () => {
    const { groupId, itemId } = await ids();
    await engine.setGroupField(groupId("Protein"), "max", null, { type: "item", itemId: itemId("Waffle & Meat") });
    await engine.setGroupField(groupId("Protein"), "name", "Meat", { type: "item", itemId: itemId("Waffle & Meat") });
    const g = await group("Waffle & Meat", "Meat");
    expect(g.maxSelect).toBeNull();
    expect(g.overriddenFields.sort()).toEqual(["max", "name"]);
    expect((await group("Two Eggs w/ Meat", "Protein")).maxSelect).toBe(1);
  });
});

describe("hide / add / stock", () => {
  it("hide on one item only; out-of-stock is global", async () => {
    const { mod, itemId } = await ids();
    await engine.hideModifier(mod("Protein", "Beef Sausage"), { type: "item", itemId: itemId("Waffle & Meat") });
    expect(names(await group("Waffle & Meat", "Protein"))).not.toContain("Beef Sausage");
    expect(names(await group("Two Eggs w/ Meat", "Protein"))).toContain("Beef Sausage");

    await engine.setModifierStock(mod("Protein", "Pork Sausage"), false);
    for (const n of PROTEIN_ITEMS) {
      expect((await group(n, "Protein")).modifiers.find((m) => m.name === "Pork Sausage")?.inStock).toBe(false);
    }
  });

  it("hide with scope all deletes the template option", async () => {
    const { mod } = await ids();
    await engine.hideModifier(mod("Protein", "Scrapple"), { type: "all" });
    for (const n of PROTEIN_ITEMS) expect(names(await group(n, "Protein"))).not.toContain("Scrapple");
  });

  it("add option to one item creates an extra on that item only", async () => {
    const { groupId, itemId } = await ids();
    await engine.addModifier(groupId("Protein"), { name: "Chorizo", priceCents: 150 }, { type: "item", itemId: itemId("Two Eggs w/ Meat") });
    expect(names(await group("Two Eggs w/ Meat", "Protein"))).toContain("Chorizo");
    expect(names(await group("Waffle & Meat", "Protein"))).not.toContain("Chorizo");
    expect(await db.modifier.count({ where: { name: "Chorizo" } })).toBe(0);
  });
});

describe("must-have: detach", () => {
  it("creates an independent group; later template edits don't affect it", async () => {
    const { mod, link } = await ids();
    const steakLink = await link("Steak & Eggs", "Protein");
    const resolvedBefore = await group("Steak & Eggs", "Protein");

    const r = await engine.detachGroup(steakLink);
    expect(r).toMatchObject({ ok: true });
    const detached = await group("Steak & Eggs", "Protein (Steak & Eggs)");
    expect(detached.name).toBe("Protein (Steak & Eggs)");
    expect(detached.isCustomized).toBe(false);
    expect(detached.sharedWithCount).toBe(0);
    expect(detached.modifiers.map((m) => [m.name, m.priceCents])).toEqual(resolvedBefore.modifiers.map((m) => [m.name, m.priceCents]));

    await engine.setModifierField(mod("Protein", "Bacon"), "price", 999, { type: "all" });
    await engine.addModifier((await ids()).groupId("Protein"), { name: "Ham", priceCents: 0 }, { type: "all" });
    const later = await group("Steak & Eggs", "Protein (Steak & Eggs)");
    expect(price(later, "Bacon")).toBe(150);
    expect(names(later)).not.toContain("Ham");
    expect(price(await group("Waffle & Meat", "Protein"), "Bacon")).toBe(999);
    expect((await group("Waffle & Meat", "Protein")).sharedWithCount).toBe(3);
  });
});

describe("reset", () => {
  it("Reset all makes Steak & Eggs match shared Protein again", async () => {
    const { link } = await ids();
    await engine.resetOverrides(await link("Steak & Eggs", "Protein"));
    const steak = await group("Steak & Eggs", "Protein");
    const waffle = await group("Waffle & Meat", "Protein");
    expect(steak.isCustomized).toBe(false);
    expect(steak.modifiers).toEqual(waffle.modifiers);
  });

  it("reset a single field keeps the others", async () => {
    const { link, mod } = await ids();
    await engine.resetOverrides(await link("Steak & Eggs", "Protein"), [{ kind: "modifier", modifierId: mod("Protein", "Bacon"), field: "price" }]);
    const steak = await group("Steak & Eggs", "Protein");
    expect(price(steak, "Bacon")).toBe(0);
    expect(names(steak)).not.toContain("Scrapple");
    expect(steak.isCustomized).toBe(true);
  });
});

describe("must-have: undo", () => {
  it("restores the exact previous state for every change type, in stack order", async () => {
    const { mod, itemId, link, groupId } = await ids();
    const s0 = await dump();

    const ops = [
      () => engine.setModifierField(mod("Protein", "Bacon"), "price", 300, { type: "all" }, { resetConflicts: true }),
      () => engine.setGroupField(groupId("Protein"), "max", null, { type: "item", itemId: itemId("Waffle & Meat") }),
      () => engine.hideModifier(mod("Protein", "Turkey Bacon"), { type: "all" }),
      () => engine.addModifier(groupId("Bread"), { name: "Sourdough", priceCents: 50 }, { type: "item", itemId: itemId("BLT") }),
      async () => engine.detachGroup(await link("Meat Omelette", "Protein")),
      async () => engine.unlinkGroup(await link("Coffee", "Drink Size")),
      () => engine.linkGroup([itemId("Pancake Stack")], groupId("Protein")),
      () => engine.updateItem(itemId("BLT"), { priceCents: 1, isAvailable: false }),
      () => engine.deleteGroup(groupId("Side")),
    ];
    const states = [s0];
    const changeIds: string[] = [];
    for (const op of ops) {
      const r = await op();
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (r.ok && r.changeId) changeIds.push(r.changeId);
      states.push(await dump());
    }
    expect(changeIds).toHaveLength(ops.length);

    // Undoing an older change first is refused.
    expect((await engine.undo(changeIds[0])).ok).toBe(false);

    for (let i = changeIds.length - 1; i >= 0; i--) {
      const r = await engine.undo(changeIds[i]);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect(await dump()).toEqual(states[i]);
    }
    expect((await engine.latestUndoable(DEMO_STORE_ID))).toBeNull();
  });

  it("writes one ChangeLog row per change, none for no-op edits", async () => {
    const { mod, itemId } = await ids();
    await engine.setModifierField(mod("Protein", "Bacon"), "price", 150, { type: "item", itemId: itemId("Steak & Eggs") });
    expect(await db.changeLog.count()).toBe(0);
    await engine.updateItem(itemId("BLT"), { name: "B.L.T." });
    expect((await db.changeLog.findMany()).map((c) => c.summary)).toEqual(['BLT: renamed to "B.L.T."']);
    expect((await item("B.L.T.")).priceCents).toBe(799);
  });
});

describe("publish", () => {
  it("snapshots the draft, marks changes published, blocks their undo, and refuses empty publishes", async () => {
    const { mod, itemId } = await ids();
    const first = await engine.publish(DEMO_STORE_ID, "Initial");
    expect(first).toMatchObject({ ok: true, versionNumber: 1, changeCount: 0 });
    expect((await engine.publish(DEMO_STORE_ID)).ok).toBe(false);

    const r = await engine.setModifierField(mod("Protein", "Bacon"), "price", 300, { type: "item", itemId: itemId("Waffle & Meat") });
    const v1 = await db.menuVersion.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID, versionNumber: 1 } });
    const bacon = (snap: unknown) => {
      const s = snap as { categories: { items: { name: string; modifierGroups: { name: string; options: { name: string; priceCents: number }[] }[] }[] }[] };
      const item = s.categories.flatMap((c) => c.items).find((i) => i.name === "Waffle & Meat")!;
      return item.modifierGroups.find((g) => g.name === "Protein")!.options.find((o) => o.name === "Bacon")!.priceCents;
    };
    expect(bacon(v1.resolvedSnapshot)).toBe(0);

    const second = await engine.publish(DEMO_STORE_ID, "Bacon");
    expect(second).toMatchObject({ ok: true, versionNumber: 2, changeCount: 1 });
    const v2 = await db.menuVersion.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID, versionNumber: 2 } });
    expect(bacon(v2.resolvedSnapshot)).toBe(300);
    expect(await db.changeLog.count({ where: { versionId: null } })).toBe(0);
    if (r.ok && r.changeId) expect((await engine.undo(r.changeId)).ok).toBe(false);
  });
});

describe("copy to / copy from", () => {
  it("copies a modifier group to items as the same shared group (template untouched)", async () => {
    const { groupId, itemId } = await ids();
    const before = await db.modifierGroup.count();
    const r = await engine.copyGroupToItems(groupId("Protein"), [itemId("Pancake Stack"), itemId("BLT"), itemId("Waffle & Meat")]);
    expect(r).toMatchObject({ ok: true, summary: "Copied Protein to BLT, Pancake Stack" });
    expect(await db.modifierGroup.count()).toBe(before);
    const pancake = await group("Pancake Stack", "Protein");
    expect(pancake.isCustomized).toBe(false);
    expect(pancake.sharedWithCount).toBe(6);
    expect((await engine.copyGroupToItems(groupId("Protein"), [itemId("Waffle & Meat")])).ok).toBe(false);
  });

  it("copy with an item's changes carries them over, and the copies stay independent", async () => {
    const { groupId, itemId, link, mod } = await ids();
    await engine.copyGroupToItems(groupId("Protein"), [itemId("Pancake Stack")], { fromLinkId: await link("Steak & Eggs", "Protein") });
    const pancake = await group("Pancake Stack", "Protein");
    expect(price(pancake, "Bacon")).toBe(150);
    expect(names(pancake)).not.toContain("Scrapple");
    await engine.setModifierField(mod("Protein", "Bacon"), "price", 200, { type: "item", itemId: itemId("Pancake Stack") });
    expect(price(await group("Pancake Stack", "Protein"), "Bacon")).toBe(200);
    expect(price(await group("Steak & Eggs", "Protein"), "Bacon")).toBe(150);
  });

  it("copies selected modifier groups from another item", async () => {
    const { groupId, itemId } = await ids();
    const r = await engine.copyGroupsFromItem(itemId("Meat Omelette"), itemId("Pancake Stack"), [groupId("Protein"), groupId("Side")], { includeChanges: true });
    expect(r).toMatchObject({ ok: true, summary: "Copied 2 modifier groups from Meat Omelette to Pancake Stack (with its changes)" });
    const item = await (await import("@/test/db")).item("Pancake Stack");
    expect(item.groups.map((g) => g.name)).toEqual(["Protein", "Side"]);
    expect(names(item.groups[0])).toContain("Ham");
    expect(names(await group("Meat Omelette", "Protein"))).toContain("Ham");
  });

  it("chooses which items show a modifier, then back to all", async () => {
    const { mod, itemId } = await ids();
    await engine.setModifierItems(mod("Protein", "Turkey Bacon"), [itemId("Waffle & Meat"), itemId("Steak & Eggs")]);
    for (const n of PROTEIN_ITEMS)
      expect(names(await group(n, "Protein")).includes("Turkey Bacon")).toBe(n === "Waffle & Meat" || n === "Steak & Eggs");
    await engine.setModifierItems(mod("Protein", "Turkey Bacon"), PROTEIN_ITEMS.map(itemId));
    for (const n of PROTEIN_ITEMS) expect(names(await group(n, "Protein"))).toContain("Turkey Bacon");
    // Steak & Eggs keeps its own Bacon price and Scrapple hidden.
    expect(price(await group("Steak & Eggs", "Protein"), "Bacon")).toBe(150);
    expect(names(await group("Steak & Eggs", "Protein"))).not.toContain("Scrapple");
  });

  it("copies an item-only modifier to other items, and each copy is independent", async () => {
    const { itemId } = await ids();
    const ham = (await group("Meat Omelette", "Protein")).modifiers.find((m) => m.name === "Ham")!;
    const r = await engine.copyExtraToItems(ham.extraId!, [itemId("Two Eggs w/ Meat"), itemId("Meat Omelette")]);
    expect(r).toMatchObject({ ok: true, summary: 'Copied "Ham" (Protein) to Two Eggs w/ Meat' });
    const copy = (await group("Two Eggs w/ Meat", "Protein")).modifiers.find((m) => m.name === "Ham")!;
    expect(copy.priceCents).toBe(100);
    await engine.updateExtra(copy.extraId!, { priceCents: 250 });
    expect(price(await group("Meat Omelette", "Protein"), "Ham")).toBe(100);
    expect(names(await group("Waffle & Meat", "Protein"))).not.toContain("Ham");
  });

  it("each copy is one change and undo restores the exact previous state", async () => {
    const { groupId, itemId, link, mod } = await ids();
    const s0 = await dump();
    const r1 = await engine.copyGroupToItems(groupId("Protein"), [itemId("Pancake Stack"), itemId("BLT")], { fromLinkId: await link("Steak & Eggs", "Protein") });
    const r2 = await engine.setModifierItems(mod("Protein", "Scrapple"), [itemId("BLT")]);
    expect(await db.changeLog.count()).toBe(2);
    expect((await engine.undo((r2 as { changeId: string }).changeId)).ok).toBe(true);
    expect((await engine.undo((r1 as { changeId: string }).changeId)).ok).toBe(true);
    expect(await dump()).toEqual(s0);
  });
});

describe("copy a modifier into other modifier groups", () => {
  it("'items' mode adds it only on the picked items' groups", async () => {
    const { mod, itemId, groupId } = await ids();
    const side = groupId("Side");
    const r = await engine.copyModifierToGroups({ modifierId: mod("Protein", "Bacon") }, [{ itemId: itemId("Two Eggs w/ Meat"), groupId: side }], "items");
    expect(r).toMatchObject({ ok: true, summary: 'Copied "Bacon" to Side on Two Eggs w/ Meat (those items only)' });
    expect(names(await group("Two Eggs w/ Meat", "Side"))).toContain("Bacon");
    expect(names(await group("Steak & Eggs", "Side"))).not.toContain("Bacon");
    expect((await db.modifier.findMany({ where: { groupId: side } })).map((m) => m.name)).not.toContain("Bacon");
  });

  it("'groups' mode adds it to the modifier group for all its items", async () => {
    const { mod, itemId, groupId } = await ids();
    const r = await engine.copyModifierToGroups({ modifierId: mod("Protein", "Bacon") }, [{ itemId: itemId("Two Eggs w/ Meat"), groupId: groupId("Side") }], "groups");
    expect(r).toMatchObject({ ok: true, summary: 'Added "Bacon" to Side (all their items)' });
    for (const n of ["Two Eggs w/ Meat", "Steak & Eggs", "Cheeseburger"]) expect(names(await group(n, "Side"))).toContain("Bacon");
  });

  it("copies an item-only modifier, skips the source group and existing names", async () => {
    const { itemId, groupId } = await ids();
    const ham = (await group("Meat Omelette", "Protein")).modifiers.find((m) => m.name === "Ham")!;
    const r = await engine.copyModifierToGroups(
      { extraId: ham.extraId! },
      [
        { itemId: itemId("Meat Omelette"), groupId: groupId("Side") },
        { itemId: itemId("Waffle & Meat"), groupId: groupId("Protein") }, // source group → skipped
      ],
      "items",
    );
    expect(r).toMatchObject({ ok: true, summary: 'Copied "Ham" to Side on Meat Omelette (those items only)' });
    expect(price(await group("Meat Omelette", "Side"), "Ham")).toBe(100);
    const again = await engine.copyModifierToGroups({ extraId: ham.extraId! }, [{ itemId: itemId("Meat Omelette"), groupId: groupId("Side") }], "items");
    expect(again.ok).toBe(false);
  });

  it("rejects an item that doesn't have the picked group, and undo restores", async () => {
    const { mod, itemId, groupId } = await ids();
    const bad = await engine.copyModifierToGroups({ modifierId: mod("Protein", "Bacon") }, [{ itemId: itemId("BLT"), groupId: groupId("Side") }], "items");
    expect(bad.ok).toBe(false);
    const s0 = await dump();
    const r = await engine.copyModifierToGroups({ modifierId: mod("Protein", "Bacon") }, [{ itemId: itemId("Cheeseburger"), groupId: groupId("Side") }, { itemId: itemId("BLT"), groupId: groupId("Bread") }], "groups");
    expect(r.ok).toBe(true);
    expect((await engine.undo((r as { changeId: string }).changeId)).ok).toBe(true);
    expect(await dump()).toEqual(s0);
  });
});

describe("order-screen layout edits", () => {
  it("bar and grid positions, folders, pins, prefixes and group order — each one undoable change", async () => {
    const { itemId, groupId, link } = await ids();
    const cats = await db.category.findMany({ where: { storeId: DEMO_STORE_ID }, orderBy: { sortOrder: "asc" } });
    const [breakfast, sandwiches] = cats;
    const s0 = await dump();
    const pins0 = await db.modBarPin.count();
    const folders0 = await db.gridFolder.count();

    const r = [
      await engine.setBarPositions(DEMO_STORE_ID, [{ categoryId: breakfast.id, row: 1, col: 2 }, { categoryId: sandwiches.id, row: 1, col: 1 }]),
      await engine.setGridPositions(breakfast.id, [{ kind: "item", id: itemId("Steak & Eggs"), row: 3, col: 6 }]),
      await engine.createFolder(breakfast.id, "Steaks"),
    ];
    const folder = await db.gridFolder.findFirstOrThrow({ where: { categoryId: breakfast.id } });
    r.push(
      await engine.updateItem(itemId("Steak & Eggs"), { folderId: folder.id, color: "#c94a77" }),
      await engine.updateCategory(breakfast.id, { color: "#5b78e3" }),
      await engine.setModBarPins(DEMO_STORE_ID, breakfast.id, [groupId("Protein"), groupId("Eggs Style")]),
      await engine.setModBarPins(DEMO_STORE_ID, null, [groupId("Side")]),
      await engine.setGroupPosSettings(groupId("Protein"), { type: "Breakfast", allowedPrefixes: ["Extra", "Side"], prefixPriceRules: { Extra: "double" } }),
      await engine.moveLink(await link("Two Eggs w/ Meat", "Side"), "up"),
      await engine.deleteFolder(folder.id),
    );
    for (const x of r) expect(x, JSON.stringify(x)).toMatchObject({ ok: true });

    expect(await db.category.findUniqueOrThrow({ where: { id: breakfast.id } })).toMatchObject({ barRow: 1, barCol: 2, color: "#5b78e3" });
    expect(await db.item.findUniqueOrThrow({ where: { id: itemId("Steak & Eggs") } })).toMatchObject({ gridRow: 3, gridCol: 6, folderId: null, color: "#c94a77" });
    expect((await db.modBarPin.findMany({ where: { categoryId: breakfast.id }, orderBy: { sortOrder: "asc" } })).map((p) => p.groupId)).toEqual([groupId("Protein"), groupId("Eggs Style")]);
    expect(await db.modifierGroup.findUniqueOrThrow({ where: { id: groupId("Protein") } })).toMatchObject({ type: "breakfast", allowedPrefixes: ["Extra", "Side"], prefixPriceRules: { Extra: "double" } });
    expect((await item("Two Eggs w/ Meat")).groups.map((g) => g.name)).toEqual(["Protein", "Side", "Eggs Style", "Bread"]);
    expect((await engine.moveLink(await link("Two Eggs w/ Meat", "Protein"), "up")).ok).toBe(false);

    // Undo everything, newest first → exact original state.
    for (const x of [...r].reverse()) expect((await engine.undo((x as { changeId: string }).changeId)).ok).toBe(true);
    expect(await dump()).toEqual(s0);
    expect(await db.modBarPin.count()).toBe(pins0);
    expect(await db.gridFolder.count()).toBe(folders0);
    expect((await db.modifierGroup.findUniqueOrThrow({ where: { id: groupId("Protein") } })).prefixPriceRules).toBeNull();
  });

  it("deleting a category restores its folders and pins on undo; deleting a group restores the mods category link", async () => {
    const { groupId } = await ids();
    const cat = await db.category.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID, name: "Breakfast Platters" } });
    await engine.createFolder(cat.id, "Steaks");
    await engine.setModBarPins(DEMO_STORE_ID, cat.id, [groupId("Protein")]);
    await engine.updateCategory(cat.id, { modGroupId: groupId("Side") });
    const del = await engine.deleteCategory(cat.id);
    expect(await db.gridFolder.count({ where: { categoryId: cat.id } })).toBe(0);
    await engine.undo((del as { changeId: string }).changeId);
    expect(await db.gridFolder.count({ where: { categoryId: cat.id } })).toBe(1);
    expect(await db.modBarPin.count({ where: { categoryId: cat.id } })).toBe(1);

    const dg = await engine.deleteGroup(groupId("Side"));
    expect((await db.category.findUniqueOrThrow({ where: { id: cat.id } })).modGroupId).toBeNull();
    await engine.undo((dg as { changeId: string }).changeId);
    expect((await db.category.findUniqueOrThrow({ where: { id: cat.id } })).modGroupId).toBe(groupId("Side"));
  });
});

describe("order-screen customization", () => {
  it("visibility, short names, pop-up rules, modifier order, time slots and shortcuts — undoable", async () => {
    const { itemId, groupId, mod, link } = await ids();
    const cats = await db.category.findMany({ where: { storeId: DEMO_STORE_ID }, orderBy: { sortOrder: "asc" } });
    const s0 = await dump();
    const results = [];
    results.push(await engine.updateItem(itemId("BLT"), { posHidden: true, posName: "B.L.T.", posPopup: "always" }));
    results.push(await engine.updateCategory(cats[0].id, { posHidden: true, posName: "Bkfst", gridCols: 5 }));
    results.push(await engine.setModifierPos(mod("Protein", "Turkey Bacon"), { posName: "T. Bacon", posColor: "#c94a77", posHidden: true }));
    results.push(await engine.moveModifier(mod("Protein", "Pork Sausage"), "up"));
    results.push(await engine.setLinkPosHidden(await link("Steak & Eggs", "Side"), true));
    results.push(await engine.setGroupPosSettings(groupId("Protein"), { posHidden: true, posColor: "#123456" }));
    results.push(await engine.createTimeSlot(DEMO_STORE_ID, { name: "Breakfast", days: [1, 2, 3, 4, 5], start: "06:00", end: "11:00" }));
    const slot = await db.posTimeSlot.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID } });
    results.push(await engine.updateItem(itemId("Waffle & Meat"), { timeSlotIds: [slot.id] }));
    results.push(await engine.setGroupPosSettings(groupId("Eggs Style"), { timeSlotIds: [slot.id] }));
    results.push(await engine.createShortcut(cats[1].id, itemId("Waffle & Meat")));
    const sc = await db.gridShortcut.findFirstOrThrow({ where: { categoryId: cats[1].id } });
    results.push(await engine.setGridPositions(cats[1].id, [{ kind: "shortcut", id: sc.id, row: 2, col: 3 }]));
    results.push(await engine.deleteTimeSlot(slot.id));
    for (const r of results) expect(r, JSON.stringify(r)).toMatchObject({ ok: true });

    const m = await (await import("@/test/db")).menu();
    const blt = m.categories.flatMap((c) => c.items).find((i) => i.id === itemId("BLT"))!;
    expect(blt).toMatchObject({ posHidden: true, posName: "B.L.T.", posPopup: "always" });
    expect(m.categories.find((c) => c.id === cats[0].id)).toMatchObject({ posHidden: true, posName: "Bkfst", gridCols: 5 });
    const protein = (await group("Two Eggs w/ Meat", "Protein")).modifiers.find((x) => x.modifierId === mod("Protein", "Turkey Bacon"))!;
    expect(protein).toMatchObject({ posName: "T. Bacon", posColor: "#c94a77", posHidden: true });
    expect((await group("Steak & Eggs", "Side")).posHidden).toBe(true);
    expect((await group("Two Eggs w/ Meat", "Side")).posHidden).toBe(false);
    expect(m.categories.find((c) => c.id === cats[1].id)!.shortcuts[0]).toMatchObject({ itemId: itemId("Waffle & Meat"), gridRow: 2, gridCol: 3 });
    // Deleting the slot removed it from the item and the group.
    expect((await db.item.findUniqueOrThrow({ where: { id: itemId("Waffle & Meat") } })).timeSlotIds).toEqual([]);
    expect((await db.modifierGroup.findUniqueOrThrow({ where: { id: groupId("Eggs Style") } })).timeSlotIds).toEqual([]);

    // Undo the slot delete: slot and its uses come back.
    await engine.undo((results.at(-1) as { changeId: string }).changeId);
    expect((await db.item.findUniqueOrThrow({ where: { id: itemId("Waffle & Meat") } })).timeSlotIds).toEqual([slot.id]);
    for (const r of results.slice(0, -1).reverse()) expect((await engine.undo((r as { changeId: string }).changeId)).ok).toBe(true);
    expect(await dump()).toEqual(s0);
    expect(await db.posTimeSlot.count()).toBe(0);
    expect(await db.gridShortcut.count()).toBe(0);
  });

  it("POS settings save, merge and undo", async () => {
    const r1 = await engine.setPosSettings(DEMO_STORE_ID, { background: "#000000", textSize: "lg" });
    const r2 = await engine.setPosSettings(DEMO_STORE_ID, { itemColor: "#c94a77" });
    expect(r2).toMatchObject({ ok: true, summary: "Order screen settings: item buttons" });
    const { readPosSettings } = await import("@/lib/order/settings");
    expect(readPosSettings((await db.store.findUniqueOrThrow({ where: { id: DEMO_STORE_ID } })).posSettings)).toMatchObject({ background: "#000000", textSize: "lg", itemColor: "#c94a77" });
    await engine.undo((r2 as { changeId: string }).changeId);
    await engine.undo((r1 as { changeId: string }).changeId);
    expect((await db.store.findUniqueOrThrow({ where: { id: DEMO_STORE_ID } })).posSettings).toBeNull();
  });
});

describe("order-screen settings follow the shared → this-item-only model", () => {
  it("a modifier's button name / color / show can be set for one item; shared rows are untouched", async () => {
    const { mod, itemId, link } = await ids();
    const bacon = mod("Protein", "Bacon");
    const templateBefore = await db.modifier.findUniqueOrThrow({ where: { id: bacon } });
    const r = await engine.setModifierPos(bacon, { posName: "Bcn", posColor: "#c94a77", posHidden: true }, { type: "item", itemId: itemId("Waffle & Meat") });
    expect(r).toMatchObject({ ok: true });
    expect((r as { summary: string }).summary).toContain("on Waffle & Meat only");
    // Rule 4: "This item only" never modifies the shared Modifier row.
    expect(await db.modifier.findUniqueOrThrow({ where: { id: bacon } })).toEqual(templateBefore);

    const mine = (await group("Waffle & Meat", "Protein")).modifiers.find((m) => m.modifierId === bacon)!;
    expect(mine).toMatchObject({ posName: "Bcn", posColor: "#c94a77", posHidden: true, posOverridden: ["posName", "posColor", "posHidden"] });
    const other = (await group("Two Eggs w/ Meat", "Protein")).modifiers.find((m) => m.modifierId === bacon)!;
    expect(other).toMatchObject({ posName: null, posHidden: false, posOverridden: [] });
    expect((await group("Waffle & Meat", "Protein")).isCustomized).toBe(true);

    // Rule 7: setting the item back to the shared values deletes the override row.
    await engine.setModifierPos(bacon, { posName: null, posColor: null, posHidden: false }, { type: "item", itemId: itemId("Waffle & Meat") });
    expect(await db.modifierOverride.findUnique({ where: { linkId_modifierId: { linkId: await link("Waffle & Meat", "Protein"), modifierId: bacon } } })).toBeNull();
  });

  it("'all' changes the shared modifier, drops items' equal values and keeps different ones unless reset", async () => {
    const { mod, itemId } = await ids();
    const bacon = mod("Protein", "Bacon");
    await engine.setModifierPos(bacon, { posName: "Pork B" }, { type: "item", itemId: itemId("Waffle & Meat") });
    await engine.setModifierPos(bacon, { posName: "Bcn" }, { type: "item", itemId: itemId("Meat Omelette") });
    const conflicts = await engine.getModifierPosConflicts(bacon, "posName", "Bcn");
    expect(conflicts.map((c) => c.itemName)).toEqual(["Waffle & Meat"]);

    const r = await engine.setModifierPos(bacon, { posName: "Bcn" }, { type: "all" });
    expect((r as { summary: string }).summary).toContain("1 item keeps its own");
    expect((await db.modifier.findUniqueOrThrow({ where: { id: bacon } })).posName).toBe("Bcn");
    const name = async (n: string) => (await group(n, "Protein")).modifiers.find((m) => m.modifierId === bacon)!;
    expect(await name("Meat Omelette")).toMatchObject({ posName: "Bcn", posOverridden: [] }); // equal → dropped
    expect(await name("Waffle & Meat")).toMatchObject({ posName: "Pork B", posOverridden: ["posName"] }); // kept

    await engine.setModifierPos(bacon, { posName: "B" }, { type: "all" }, { resetConflicts: true });
    expect(await name("Waffle & Meat")).toMatchObject({ posName: "B", posOverridden: [] });
  });

  it("prefixes, prefix prices and group color per item; reset, undo, and shared-only fields", async () => {
    const { groupId, itemId, link } = await ids();
    const g = groupId("Protein");
    const s0 = await dump();
    await engine.setGroupPosSettings(g, { allowedPrefixes: ["No", "Extra"], prefixPriceRules: { Extra: "double" } });
    const r = await engine.setGroupPosSettings(g, { allowedPrefixes: ["Extra", "No", "1/2"], prefixPriceRules: { Extra: "full" }, posColor: "#123456" }, { type: "item", itemId: itemId("Steak & Eggs") });
    expect(r).toMatchObject({ ok: true });
    const mine = await group("Steak & Eggs", "Protein");
    expect(mine).toMatchObject({ allowedPrefixes: ["No", "Extra", "1/2"], prefixPriceRules: {}, posColor: "#123456", posOverridden: ["prefixes", "prefixRules", "posColor"] });
    expect(await group("Meat Omelette", "Protein")).toMatchObject({ allowedPrefixes: ["No", "Extra"], prefixPriceRules: { Extra: "double" }, posColor: null, posOverridden: [] });
    expect((await engine.getGroupPosConflicts(g, "prefixes", ["No"])).map((c) => c.itemName)).toEqual(["Steak & Eggs"]);

    // Shared-only settings can't be set per item.
    expect(await engine.setGroupPosSettings(g, { posHidden: true }, { type: "item", itemId: itemId("Steak & Eggs") })).toMatchObject({ ok: false });

    // Reset one field to shared; "Reset all" clears the rest.
    const linkId = await link("Steak & Eggs", "Protein");
    await engine.resetOverrides(linkId, [{ kind: "pos", field: "posColor" }]);
    expect((await group("Steak & Eggs", "Protein")).posOverridden).toEqual(["prefixes", "prefixRules"]);
    const all = await engine.resetOverrides(linkId);
    expect((await group("Steak & Eggs", "Protein")).posOverridden).toEqual([]);

    // Undo brings the item's own JSON prefix prices back.
    await engine.undo((all as { changeId: string }).changeId);
    expect((await group("Steak & Eggs", "Protein")).prefixPriceRules).toEqual({});
    // Setting the item to the shared value is the same as no override (rule 7).
    await engine.setGroupPosSettings(g, { prefixPriceRules: { Extra: "double" }, allowedPrefixes: ["No", "Extra"] }, { type: "item", itemId: itemId("Steak & Eggs") });
    const l = await db.itemGroupLink.findUniqueOrThrow({ where: { id: linkId } });
    expect(l).toMatchObject({ prefixesOverrideSet: false, prefixPriceRulesOverride: null });
    // Every change undoes back to the start.
    const logs = await db.changeLog.findMany({ where: { undone: false }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    for (const x of logs) expect((await engine.undo(x.id)).ok).toBe(true);
    expect(await dump()).toEqual(s0);
  });

  it("copy with changes and detach carry the item's order-screen values", async () => {
    const { groupId, itemId, mod, link } = await ids();
    const g = groupId("Protein");
    await engine.setGroupPosSettings(g, { allowedPrefixes: ["Lite"], posColor: "#abcdef" }, { type: "item", itemId: itemId("Steak & Eggs") });
    await engine.setModifierPos(mod("Protein", "Bacon"), { posName: "Bcn" }, { type: "item", itemId: itemId("Steak & Eggs") });
    await engine.copyGroupToItems(g, [itemId("BLT")], { fromLinkId: await link("Steak & Eggs", "Protein") });
    const blt = await group("BLT", "Protein");
    expect(blt).toMatchObject({ allowedPrefixes: ["Lite"], posColor: "#abcdef" });
    expect(blt.modifiers.find((m) => m.modifierId === mod("Protein", "Bacon"))!.posName).toBe("Bcn");

    await engine.detachGroup(await link("BLT", "Protein"));
    const own = await db.modifierGroup.findFirstOrThrow({ where: { name: "Protein (BLT)" }, include: { modifiers: true } });
    expect(own).toMatchObject({ allowedPrefixes: ["Lite"], posColor: "#abcdef" });
    expect(own.modifiers.find((m) => m.name === "Bacon")!.posName).toBe("Bcn");
    const detached = await group("BLT", "Protein (BLT)");
    expect(detached.posOverridden).toEqual([]);
  });

  it("item-only modifiers have their own order-screen settings", async () => {
    const { groupId, itemId } = await ids();
    await engine.addModifier(groupId("Protein"), { name: "Lamb", priceCents: 300 }, { type: "item", itemId: itemId("Steak & Eggs") });
    const extra = await db.linkExtraModifier.findFirstOrThrow({ where: { name: "Lamb" } });
    await engine.updateExtra(extra.id, { posName: "Lmb", posHidden: true });
    expect((await group("Steak & Eggs", "Protein")).modifiers.find((m) => m.extraId === extra.id)).toMatchObject({ posName: "Lmb", posHidden: true });
  });
});

describe("the order screen rings from the published menu", () => {
  it("published snapshot rebuilds the same menu; later draft edits don't show; stock stays live", async () => {
    const { mod, itemId } = await ids();
    const { loadLiveStock, loadRawSnapshot, storeInputFromRaw } = await import("./load");
    const { resolveMenu } = await import("./resolve");
    const { menu } = await import("@/test/db");
    await engine.setModifierPos(mod("Protein", "Bacon"), { posName: "Bcn" }, { type: "item", itemId: itemId("Steak & Eggs") });
    const pub = await engine.publish(DEMO_STORE_ID);
    expect(pub.ok).toBe(true);
    const version = await db.menuVersion.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID } });
    // Same menu as the draft at publish time.
    expect(resolveMenu(storeInputFromRaw(JSON.parse(JSON.stringify(version.rawSnapshot))))).toEqual(JSON.parse(JSON.stringify(await menu())));

    // Edit the draft after publishing: the published menu doesn't change.
    await engine.setModifierField(mod("Protein", "Bacon"), "price", 999, { type: "all" }, { resetConflicts: true });
    await engine.setModifierStock(mod("Protein", "Bacon"), false);
    const live = await loadLiveStock(db, DEMO_STORE_ID);
    const published = resolveMenu(storeInputFromRaw(JSON.parse(JSON.stringify(version.rawSnapshot)), live));
    const bacon = published.categories.flatMap((c) => c.items).find((i) => i.id === itemId("Steak & Eggs"))!.groups.find((g) => g.name === "Protein")!.modifiers.find((m) => m.modifierId === mod("Protein", "Bacon"))!;
    expect(bacon).toMatchObject({ priceCents: 150, posName: "Bcn", inStock: false }); // its published price (draft is now $9.99), its own button name, live stock
    expect((await loadRawSnapshot(db, DEMO_STORE_ID)).pins).toBeDefined();
  });
});

describe("assign to categories / combine modifier groups", () => {
  const catId = async (name: string) => (await db.category.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID, name } })).id;

  it("assigns a group to a whole category plus single items, skipping items that have it", async () => {
    const { groupId, itemId } = await ids();
    const r = await engine.assignGroup(groupId("Bread"), { categoryIds: [await catId("Lunch")], itemIds: [itemId("Pancake Stack"), itemId("BLT")] });
    expect(r).toMatchObject({ ok: true, summary: "Linked Bread to all of Lunch, Pancake Stack, BLT — 4 items (1 already had it)" });
    for (const n of ["Cheeseburger", "Chicken Tenders", "Garden Salad", "Pancake Stack"]) expect((await item(n)).groups.map((g) => g.name)).toContain("Bread");
    // Same shared group (no copies).
    expect((await group("Garden Salad", "Bread")).sharedWithCount).toBeGreaterThan(5);
    if (r.ok) expect((await engine.undo(r.changeId!)).ok).toBe(true);
    expect((await item("Garden Salad")).groups).toEqual([]);
  });

  it("assign from an item can carry that item's changes; without it the items get the plain shared group", async () => {
    const { groupId, itemId, link } = await ids();
    const from = await link("Steak & Eggs", "Protein");
    const r = await engine.assignGroup(groupId("Protein"), { categoryIds: [], itemIds: [itemId("Pancake Stack")] }, { fromLinkId: from });
    expect(r).toMatchObject({ ok: true, summary: "Linked Protein with Steak & Eggs's changes to Pancake Stack — 1 item" });
    const pancake = await group("Pancake Stack", "Protein");
    expect(price(pancake, "Bacon")).toBe(150);
    expect(names(pancake)).not.toContain("Scrapple");
    await engine.assignGroup(groupId("Protein"), { categoryIds: [], itemIds: [itemId("BLT")] });
    expect((await group("BLT", "Protein")).isCustomized).toBe(false);
    expect((await engine.assignGroup(groupId("Protein"), { categoryIds: [], itemIds: [itemId("BLT")] })).ok).toBe(false);
    expect((await engine.assignGroup(groupId("Bread"), { categoryIds: [], itemIds: [itemId("Garden Salad")] }, { fromLinkId: from })).ok).toBe(false);
  });

  it("combines groups into a new named group, assigns it and replaces the old ones; undo restores", async () => {
    const { groupId, itemId } = await ids();
    const before = await dump();
    const r = await engine.combineGroups(DEMO_STORE_ID, {
      groupIds: [groupId("Side"), groupId("Bread")],
      name: "Side & Bread",
      minSelect: 0,
      maxSelect: 2,
      target: { categoryIds: [], itemIds: [itemId("Two Eggs w/ Meat"), itemId("Pancake Stack")] },
      replace: true,
    });
    expect(r).toMatchObject({ ok: true });
    const two = await item("Two Eggs w/ Meat");
    expect(two.groups.map((g) => g.name)).toEqual(["Protein", "Eggs Style", "Side & Bread"]);
    expect(names(two.groups[2])).toEqual(["Home Fries", "Grits", "White", "Wheat", "Rye", "Potato"]);
    expect((await item("Pancake Stack")).groups.map((g) => g.name)).toEqual(["Side & Bread"]);
    // The original groups are untouched and still on other items.
    expect((await item("Meat Omelette")).groups.map((g) => g.name)).toEqual(["Protein", "Side", "Bread"]);
    expect((await engine.combineGroups(DEMO_STORE_ID, { groupIds: [groupId("Side"), groupId("Bread")], name: "side & bread", minSelect: 0, maxSelect: null, target: { categoryIds: [], itemIds: [] }, replace: false })).ok).toBe(false);
    if (r.ok) expect((await engine.undo(r.changeId!)).ok).toBe(true);
    expect(await dump()).toEqual(before);
  });

  it("combining drops duplicate modifier names and needs a name and 2+ groups", async () => {
    const { groupId } = await ids();
    expect((await engine.combineGroups(DEMO_STORE_ID, { groupIds: [groupId("Side")], name: "X", minSelect: 0, maxSelect: null, target: { categoryIds: [], itemIds: [] }, replace: false })).ok).toBe(false);
    expect((await engine.combineGroups(DEMO_STORE_ID, { groupIds: [groupId("Side"), groupId("Bread")], name: " ", minSelect: 0, maxSelect: null, target: { categoryIds: [], itemIds: [] }, replace: false })).ok).toBe(false);
    const r = await engine.combineGroups(DEMO_STORE_ID, { groupIds: [groupId("Side"), groupId("Side"), groupId("Bread")], name: "Twice", minSelect: 0, maxSelect: null, target: { categoryIds: [], itemIds: [] }, replace: false });
    expect(r).toMatchObject({ ok: true, summary: 'Combined Side + Bread into new group "Twice" (6 modifiers)' });
  });
});
