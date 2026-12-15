/** Read-side loaders that feed lib/menu/resolve.ts. No writes here. */
import type { DB } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { resolveMenu, type LinkWithData, type ResolvedMenu, type StoreInput, type TemplateInput } from "./resolve";

export type Reader = DB | Prisma.TransactionClient;

const linkInclude = {
  group: { include: { modifiers: true } },
  modOverrides: true,
  extras: true,
} as const;

/** Load a store in the nested shape resolveMenu() expects. */
export async function loadStoreInput(db: Reader, storeId: string): Promise<StoreInput | null> {
  return db.store.findUnique({
    where: { id: storeId },
    include: {
      categories: {
        include: { items: { include: { groupLinks: { include: linkInclude } } }, folders: true, shortcuts: true },
      },
    },
  });
}

export async function loadResolvedMenu(db: Reader, storeId: string): Promise<ResolvedMenu | null> {
  const store = await loadStoreInput(db, storeId);
  return store ? resolveMenu(store) : null;
}

/** All raw rows for a store (used for MenuVersion.rawSnapshot). */
export async function loadRawSnapshot(db: Reader, storeId: string) {
  // Sequential on purpose: this also runs inside transactions (one connection).
  const store = await db.store.findUnique({ where: { id: storeId } });
  const categories = await db.category.findMany({
    where: { storeId },
    include: {
      items: { include: { groupLinks: { include: { modOverrides: true, extras: true } } } },
      folders: true,
      shortcuts: true,
    },
  });
  const groups = await db.modifierGroup.findMany({ where: { storeId }, include: { modifiers: true } });
  const pins = await db.modBarPin.findMany({ where: { storeId } });
  const timeSlots = await db.posTimeSlot.findMany({ where: { storeId } });
  return JSON.parse(JSON.stringify({ store, categories, groups, pins, timeSlots }));
}

/** The rows a published MenuVersion.rawSnapshot holds (older versions may miss later fields). */
export type RawSnapshot = {
  store: { id: string; name: string; taxRatePct: StoreInput["taxRatePct"]; posSettings?: unknown };
  categories: Array<
    Omit<StoreInput["categories"][number], "items"> & {
      items: Array<Omit<StoreInput["categories"][number]["items"][number], "groupLinks"> & { groupLinks: Array<Omit<LinkWithData, "group">> }>;
    }
  >;
  groups: TemplateInput[];
  pins?: { id: string; categoryId: string | null; groupId: string; sortOrder: number; timeSlotIds?: string[] }[];
  timeSlots?: { id: string; storeId: string; name: string; days: number[]; start: string; end: string; sortOrder: number }[];
};

/** Live stock: out-of-stock and unavailable switches apply right away, published or not. */
export type LiveStock = { modifiers: Map<string, boolean>; extras: Map<string, boolean>; items: Map<string, boolean> };

export async function loadLiveStock(db: Reader, storeId: string): Promise<LiveStock> {
  const [mods, extras, items] = await Promise.all([
    db.modifier.findMany({ where: { group: { storeId } }, select: { id: true, inStock: true } }),
    db.linkExtraModifier.findMany({ where: { link: { group: { storeId } } }, select: { id: true, inStock: true } }),
    db.item.findMany({ where: { category: { storeId } }, select: { id: true, isAvailable: true } }),
  ]);
  return {
    modifiers: new Map(mods.map((m) => [m.id, m.inStock])),
    extras: new Map(extras.map((e) => [e.id, e.inStock])),
    items: new Map(items.map((i) => [i.id, i.isAvailable])),
  };
}

/** Rebuild resolver input from a published snapshot, with live stock on top. */
export function storeInputFromRaw(raw: RawSnapshot, stock?: LiveStock): StoreInput {
  const groups = new Map(
    raw.groups.map((g) => [g.id, { ...g, modifiers: g.modifiers.map((m) => ({ ...m, inStock: stock?.modifiers.get(m.id) ?? m.inStock })) }]),
  );
  return {
    id: raw.store.id,
    name: raw.store.name,
    taxRatePct: raw.store.taxRatePct,
    categories: raw.categories.map((c) => ({
      ...c,
      items: c.items.map((i) => ({
        ...i,
        isAvailable: stock?.items.get(i.id) ?? i.isAvailable,
        groupLinks: i.groupLinks
          .filter((l) => groups.has(l.groupId))
          .map((l) => ({
            ...l,
            group: groups.get(l.groupId)!,
            extras: l.extras.map((e) => ({ ...e, inStock: stock?.extras.get(e.id) ?? e.inStock })),
          })),
      })),
    })),
  };
}
