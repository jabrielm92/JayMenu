import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChangeEngine } from "./changes";
import { loadResolvedMenu } from "./load";
import { DEMO_STORE_ID, db, ids, reseed } from "@/test/db";

const engine = createChangeEngine(db);

beforeEach(reseed);
afterEach(() => db.store.deleteMany({ where: { NOT: { id: DEMO_STORE_ID } } }));
afterAll(() => db.$disconnect());

/** Resolved menu with every id replaced by its first-seen position, so two copies compare equal. */
async function shape(storeId: string) {
  const m = await loadResolvedMenu(db, storeId);
  const seen = new Map<string, string>();
  const norm = (v: unknown) => {
    if (typeof v !== "string") return v;
    if (!seen.has(v)) seen.set(v, `#${seen.size}`);
    return seen.get(v);
  };
  return JSON.parse(
    JSON.stringify({ ...m, storeId: null, storeName: null }, (k, v) =>
      /(^id$|Id$)/.test(k) ? norm(v) : /Ids$/.test(k) && Array.isArray(v) ? v.map(norm) : v,
    ),
  );
}

describe("menus (stores)", () => {
  it("creates an empty menu with a readable, unique id and rejects a duplicate name", async () => {
    const a = await engine.createStore("Joe's Pizza & Grill");
    expect(a).toMatchObject({ ok: true, storeId: "joes-pizza-grill" });
    expect(await db.category.count({ where: { storeId: "joes-pizza-grill" } })).toBe(0);
    expect((await engine.createStore("joe's pizza & grill")).ok).toBe(false);
    expect(await engine.createStore("Joes Pizza Grill")).toMatchObject({ ok: true, storeId: "joes-pizza-grill-2" });
    expect((await engine.createStore("  ")).ok).toBe(false);
    // "demo-diner" is a retired id (removed on start), so it's never handed out.
    await engine.renameStore(DEMO_STORE_ID, "Old Fixture");
    expect(await engine.createStore("Demo Diner")).toMatchObject({ ok: true, storeId: "demo-diner-2" });
  });

  it("duplicates a whole menu (items, groups, per-item changes, layout, pins, time slots) independently", async () => {
    const { groupId, itemId } = await ids();
    const cat = await db.category.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID }, orderBy: { sortOrder: "asc" } });
    await engine.createTimeSlot(DEMO_STORE_ID, { name: "Breakfast", days: [1, 2, 3], start: "06:00", end: "11:00" });
    const slot = await db.posTimeSlot.findFirstOrThrow({ where: { storeId: DEMO_STORE_ID } });
    await engine.updateCategory(cat.id, { timeSlotIds: [slot.id], color: "#123456" });
    await engine.createFolder(cat.id, "Specials");
    await engine.setModBarPins(DEMO_STORE_ID, null, [groupId("Protein")]);
    await engine.createShortcut(cat.id, itemId("BLT"));
    await engine.setPosSettings(DEMO_STORE_ID, { background: "#000000" });

    const r = await engine.duplicateStore(DEMO_STORE_ID, "Demo Copy");
    expect(r).toMatchObject({ ok: true, storeId: "demo-copy" });
    expect(await shape("demo-copy")).toEqual(await shape(DEMO_STORE_ID));

    const copy = await db.store.findUniqueOrThrow({ where: { id: "demo-copy" } });
    expect(copy.posSettings).toMatchObject({ background: "#000000" });
    const copySlot = await db.posTimeSlot.findFirstOrThrow({ where: { storeId: "demo-copy" } });
    expect(copySlot.id).not.toBe(slot.id);
    expect((await db.category.findFirstOrThrow({ where: { storeId: "demo-copy", name: cat.name } })).timeSlotIds).toEqual([copySlot.id]);
    const pin = await db.modBarPin.findFirstOrThrow({ where: { storeId: "demo-copy" }, include: { group: true } });
    expect(pin.group).toMatchObject({ storeId: "demo-copy", name: "Protein" });
    expect(await db.gridFolder.count({ where: { category: { storeId: "demo-copy" } } })).toBe(1);
    expect(await db.gridShortcut.count({ where: { category: { storeId: "demo-copy" } } })).toBe(1);
    // History and orders stay behind.
    expect(await db.changeLog.count({ where: { storeId: "demo-copy" } })).toBe(0);

    // Editing the copy leaves the original alone.
    const before = await shape(DEMO_STORE_ID);
    const copyGroup = await db.modifierGroup.findFirstOrThrow({ where: { storeId: "demo-copy", name: "Protein" } });
    await engine.setGroupField(copyGroup.id, "name", "Meats", { type: "all" });
    expect(await shape(DEMO_STORE_ID)).toEqual(before);
  });

  it("renames as an undoable change", async () => {
    await engine.createStore("Other");
    expect((await engine.renameStore(DEMO_STORE_ID, "other")).ok).toBe(false);
    const r = await engine.renameStore(DEMO_STORE_ID, "Renamed Diner");
    expect(r).toMatchObject({ ok: true });
    expect((await db.store.findUniqueOrThrow({ where: { id: DEMO_STORE_ID } })).name).toBe("Renamed Diner");
    if (r.ok) await engine.undo(r.changeId!);
    expect((await db.store.findUniqueOrThrow({ where: { id: DEMO_STORE_ID } })).name).not.toBe("Renamed Diner");
  });

  it("deletes one menu and leaves the others", async () => {
    await engine.duplicateStore(DEMO_STORE_ID, "To Delete");
    const before = await shape(DEMO_STORE_ID);
    expect(await engine.deleteStore("to-delete")).toMatchObject({ ok: true });
    expect(await db.store.findUnique({ where: { id: "to-delete" } })).toBeNull();
    expect(await db.item.count({ where: { category: { storeId: "to-delete" } } })).toBe(0);
    expect(await shape(DEMO_STORE_ID)).toEqual(before);
    expect((await engine.deleteStore("to-delete")).ok).toBe(false);
  });
});
