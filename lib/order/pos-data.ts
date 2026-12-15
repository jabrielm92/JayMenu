/**
 * Everything the order screen and POS Layout editor need, read through the resolver.
 * - POS Layout (editing) always uses the working copy (draft).
 * - The order screen uses the PUBLISHED menu, like customers, so half-finished edits never reach the
 *   register. "Preview edits" shows the working copy instead. Stock is always live.
 */
import { getPrisma } from "@/lib/db";
import { loadLiveStock, storeInputFromRaw, type RawSnapshot } from "@/lib/menu/load";
import { getEditorData } from "@/lib/menu/queries";
import { resolveMenu, summarizeTemplates } from "@/lib/menu/resolve";
import { readPosSettings } from "./settings";

export async function getPosData(storeId: string) {
  const data = await getEditorData(storeId);
  if (!data) return null;
  const db = getPrisma();
  const [pins, store] = await Promise.all([
    db.modBarPin.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" }, select: { id: true, categoryId: true, groupId: true, timeSlotIds: true } }),
    db.store.findUnique({ where: { id: storeId }, select: { posSettings: true } }),
  ]);
  return { ...data, pins, settings: readPosSettings(store?.posSettings) };
}

export type PosData = NonNullable<Awaited<ReturnType<typeof getPosData>>>;

/** Where the order screen's menu came from. */
export type MenuSource =
  | { kind: "published"; versionNumber: number; publishedAt: string; unpublished: number }
  | { kind: "draft"; reason: "preview" | "never-published" | "old-version"; unpublished: number };

/** The menu as a published version saw it: same shape as getPosData, rebuilt from the version's raw snapshot. */
function posDataFromRaw(raw: RawSnapshot, stock: Awaited<ReturnType<typeof loadLiveStock>>): PosData {
  const menu = resolveMenu(storeInputFromRaw(raw, stock));
  const groups = raw.groups.map((g) => ({ ...g, modifiers: g.modifiers.map((m) => ({ ...m, inStock: stock.modifiers.get(m.id) ?? m.inStock })) }));
  return {
    storeId: raw.store.id,
    storeName: raw.store.name,
    menu,
    templates: summarizeTemplates(menu, groups),
    pins: [...(raw.pins ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map((p) => ({ id: p.id, categoryId: p.categoryId, groupId: p.groupId, timeSlotIds: p.timeSlotIds ?? [] })),
    settings: readPosSettings(raw.store.posSettings),
    timeSlots: [...(raw.timeSlots ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
  };
}

/**
 * The order screen's data. `preview` = the working copy. Without a published version that has
 * order-screen data (never published, or last published before the order screen existed), the
 * working copy is shown and the screen says so.
 */
export async function getOrderScreenData(storeId: string, preview: boolean): Promise<(PosData & { source: MenuSource }) | null> {
  const db = getPrisma();
  const [version, unpublished] = await Promise.all([
    preview ? null : db.menuVersion.findFirst({ where: { storeId }, orderBy: { versionNumber: "desc" }, select: { versionNumber: true, publishedAt: true, rawSnapshot: true } }),
    db.changeLog.count({ where: { storeId, undone: false, versionId: null } }),
  ]);
  const raw = version?.rawSnapshot as RawSnapshot | undefined;
  if (version && raw?.pins) {
    const data = posDataFromRaw(raw, await loadLiveStock(db, storeId));
    return { ...data, source: { kind: "published", versionNumber: version.versionNumber, publishedAt: version.publishedAt.toISOString(), unpublished } };
  }
  const data = await getPosData(storeId);
  if (!data) return null;
  const reason = preview ? "preview" : version ? "old-version" : "never-published";
  return { ...data, source: { kind: "draft", reason, unpublished } };
}
