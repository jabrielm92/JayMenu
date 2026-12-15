/** Read-only queries for screens. Menu data is always shaped by lib/menu/resolve.ts. */
import { getPrisma } from "@/lib/db";
import type { TimeSlot } from "@/lib/order/timeslots";
import { readOnlineSettings, toOnlineMenu } from "@/lib/order/online";
import { loadLiveStock, loadStoreInput, storeInputFromRaw, type RawSnapshot } from "./load";
import { resolveMenu, summarizeTemplates, toPublicMenu, type PublicMenu, type ResolvedMenu, type TemplateSummary } from "./resolve";

export type EditorData = {
  storeId: string;
  storeName: string;
  menu: ResolvedMenu;
  templates: TemplateSummary[];
  /** Order-screen time slots (items, categories and groups can be limited to them). */
  timeSlots: TimeSlot[];
};

export async function getEditorData(storeId: string): Promise<EditorData | null> {
  const db = getPrisma();
  const [store, groups, timeSlots] = await Promise.all([
    loadStoreInput(db, storeId),
    db.modifierGroup.findMany({ where: { storeId }, include: { modifiers: true } }),
    db.posTimeSlot.findMany({ where: { storeId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  if (!store) return null;
  const menu = resolveMenu(store);
  return { storeId, storeName: store.name, menu, templates: summarizeTemplates(menu, groups), timeSlots };
}

export type MenuListEntry = {
  id: string;
  name: string;
  categories: number;
  items: number;
  unpublished: number;
  /** Latest published version, if any. */
  live: { versionNumber: number; publishedAt: Date } | null;
};

/** Every menu (store), oldest first, with a few numbers for the Menus page and the switchers. */
export async function getMenuList(): Promise<MenuListEntry[]> {
  const db = getPrisma();
  const [stores, items, pending, versions] = await Promise.all([
    db.store.findMany({ orderBy: [{ createdAt: "asc" }, { name: "asc" }], select: { id: true, name: true, _count: { select: { categories: true } } } }),
    db.category.findMany({ select: { storeId: true, _count: { select: { items: true } } } }),
    db.changeLog.groupBy({ by: ["storeId"], where: { undone: false, versionId: null }, _count: true }),
    db.menuVersion.findMany({ orderBy: { versionNumber: "desc" }, distinct: ["storeId"], select: { storeId: true, versionNumber: true, publishedAt: true } }),
  ]);
  const itemCount = new Map<string, number>();
  for (const c of items) itemCount.set(c.storeId, (itemCount.get(c.storeId) ?? 0) + c._count.items);
  const pendingBy = new Map(pending.map((p) => [p.storeId, p._count]));
  const liveBy = new Map(versions.map((v) => [v.storeId, { versionNumber: v.versionNumber, publishedAt: v.publishedAt }]));
  return stores.map((s) => ({
    id: s.id,
    name: s.name,
    categories: s._count.categories,
    items: itemCount.get(s.id) ?? 0,
    unpublished: pendingBy.get(s.id) ?? 0,
    live: liveBy.get(s.id) ?? null,
  }));
}

/** Just the names, for the menu switchers. */
export async function getMenuNames() {
  return getPrisma().store.findMany({ orderBy: [{ createdAt: "asc" }, { name: "asc" }], select: { id: true, name: true } });
}

export async function getStoreHeader(storeId: string) {
  const db = getPrisma();
  const [store, unpublished, latest] = await Promise.all([
    db.store.findUnique({ where: { id: storeId }, select: { id: true, name: true } }),
    db.changeLog.count({ where: { storeId, undone: false, versionId: null } }),
    db.changeLog.findFirst({
      where: { storeId, undone: false, versionId: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, summary: true },
    }),
  ]);
  return store ? { ...store, unpublished, latest } : null;
}

export async function getPublishData(storeId: string) {
  const db = getPrisma();
  const [store, pending, versions] = await Promise.all([
    db.store.findUnique({ where: { id: storeId }, select: { id: true, name: true } }),
    db.changeLog.findMany({
      where: { storeId, versionId: null, undone: false },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, summary: true, scope: true, createdAt: true },
    }),
    db.menuVersion.findMany({
      where: { storeId },
      orderBy: { versionNumber: "desc" },
      select: { id: true, versionNumber: true, note: true, publishedAt: true },
    }),
  ]);
  if (!store) return null;
  const counts = await db.changeLog.groupBy({ by: ["versionId"], where: { storeId, undone: false, versionId: { not: null } }, _count: true });
  const countBy = new Map(counts.map((c) => [c.versionId, c._count]));
  return {
    store,
    pending,
    versions: versions.map((v) => ({ ...v, changeCount: countBy.get(v.id) ?? 0 })),
  };
}

/** Customer-facing menu: the current draft, or the latest published snapshot. */
export async function getPreviewMenu(storeId: string, which: "draft" | "published") {
  const db = getPrisma();
  if (which === "published") {
    const v = await db.menuVersion.findFirst({ where: { storeId }, orderBy: { versionNumber: "desc" } });
    return v ? { menu: v.resolvedSnapshot as unknown as PublicMenu, versionNumber: v.versionNumber, publishedAt: v.publishedAt } : null;
  }
  const store = await loadStoreInput(db, storeId);
  return store ? { menu: toPublicMenu(resolveMenu(store)), versionNumber: null, publishedAt: null } : null;
}

/** Latest published snapshot for the public API. */
export async function getPublishedMenu(storeId: string) {
  const v = await getPrisma().menuVersion.findFirst({ where: { storeId }, orderBy: { versionNumber: "desc" } });
  return v ? { version: v.versionNumber, publishedAt: v.publishedAt.toISOString(), menu: v.resolvedSnapshot as unknown as PublicMenu } : null;
}

export async function listStores() {
  return getPrisma().store.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** The online (website / delivery) menu: working copy, or the latest published version (stock live). */
export async function getOnlineMenu(storeId: string, which: "draft" | "published") {
  const db = getPrisma();
  if (which === "published") {
    const v = await db.menuVersion.findFirst({ where: { storeId }, orderBy: { versionNumber: "desc" } });
    if (!v) return null;
    const raw = v.rawSnapshot as unknown as RawSnapshot & { store: { onlineSettings?: unknown } };
    const menu = resolveMenu(storeInputFromRaw(raw, await loadLiveStock(db, storeId)));
    return { menu: toOnlineMenu(menu, readOnlineSettings(raw.store.onlineSettings)), versionNumber: v.versionNumber, publishedAt: v.publishedAt };
  }
  const [store, row] = await Promise.all([loadStoreInput(db, storeId), db.store.findUnique({ where: { id: storeId }, select: { onlineSettings: true } })]);
  return store ? { menu: toOnlineMenu(resolveMenu(store), readOnlineSettings(row?.onlineSettings)), versionNumber: null, publishedAt: null } : null;
}
