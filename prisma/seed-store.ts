// Declarative store seeder: describe a store as plain data, get it created (wipe-and-recreate).
// Throws on any unknown item / group / modifier name so specs can't silently drift.
import type { PrismaClient } from "../lib/generated/prisma/client";
import { readPosSettings, THEME_VERSION } from "../lib/order/settings";

/** [name, priceCents] or [name, priceCents, { inStock: false }] */
export type OptionSpec = [string, number] | [string, number, { inStock?: boolean }];

export type GroupSpec = {
  name: string;
  min: number;
  max: number | null;
  options: OptionSpec[];
  // Order screen
  type?: string;
  prefixes?: string[];
  prefixRules?: Record<string, string>;
};

export type ItemSpec = {
  name: string;
  price: number;
  description?: string;
  /** Group names, in display order. */
  groups: string[];
  available?: boolean;
  // Order-screen grid position / button color (optional; otherwise auto-placed / category default)
  row?: number;
  col?: number;
  color?: string;
};

export type FolderSpec = { name: string; items: string[]; color?: string; row?: number; col?: number };

export type CategorySpec = {
  name: string;
  description?: string;
  items: ItemSpec[];
  // Order screen
  color?: string;
  /** [row, col] in the 3×6 category bar */
  bar?: [number, number];
  /** Default button color for this category's items */
  itemColor?: string;
  folders?: FolderSpec[];
  /** "Mods" category: the grid shows this modifier group's modifiers as buttons */
  modGroup?: string;
};

export type PinSpec = { category: string | null; groups: string[] };

/** Per-item customizations, applied on the item ↔ group link (never on the shared group). */
export type OverrideSpec =
  | { kind: "modifier"; item: string; group: string; modifier: string; price?: number; name?: string; hidden?: boolean }
  | { kind: "extra"; item: string; group: string; name: string; price: number }
  | { kind: "group"; item: string; group: string; name?: string; min?: number; max?: number | null };

export type StoreSpec = {
  id: string;
  name: string;
  taxRatePct: string;
  groups: GroupSpec[];
  categories: CategorySpec[];
  overrides: OverrideSpec[];
  pins?: PinSpec[];
  /** Colors an earlier seed set; cleared once (exact matches only) when the default look changes. */
  legacyColors?: { categories: Record<string, string>; itemsByCategory: Record<string, string>; folders: Record<string, string> };
};

export async function seedStore(prisma: PrismaClient, spec: StoreSpec) {
  // Validate before touching the database.
  const groupNames = new Set(spec.groups.map((g) => g.name));
  const itemNames = new Set<string>();
  for (const c of spec.categories)
    for (const i of c.items) {
      if (itemNames.has(i.name)) throw new Error(`Duplicate item name "${i.name}"`);
      itemNames.add(i.name);
      for (const g of i.groups) if (!groupNames.has(g)) throw new Error(`Item "${i.name}" uses unknown group "${g}"`);
    }

  await prisma.store.deleteMany({ where: { id: spec.id } });
  const store = await prisma.store.create({ data: { id: spec.id, name: spec.name, taxRatePct: spec.taxRatePct } });

  const groupIds = new Map<string, string>();
  const modIds = new Map<string, Map<string, { id: string; sortOrder: number }>>();
  for (const g of spec.groups) {
    const created = await prisma.modifierGroup.create({
      data: {
        storeId: store.id,
        name: g.name,
        minSelect: g.min,
        maxSelect: g.max,
        modifiers: {
          create: g.options.map(([name, priceCents, opts], i) => ({ name, priceCents, sortOrder: i, inStock: opts?.inStock ?? true })),
        },
      },
      include: { modifiers: true },
    });
    groupIds.set(g.name, created.id);
    modIds.set(g.name, new Map(created.modifiers.map((m) => [m.name, { id: m.id, sortOrder: m.sortOrder }])));
  }

  const linkIds = new Map<string, string>(); // `${item}|${group}` → linkId
  for (const [ci, c] of spec.categories.entries()) {
    const category = await prisma.category.create({
      data: { storeId: store.id, name: c.name, description: c.description, sortOrder: ci },
    });
    for (const [ii, i] of c.items.entries()) {
      const item = await prisma.item.create({
        data: {
          categoryId: category.id,
          name: i.name,
          description: i.description,
          priceCents: i.price,
          isAvailable: i.available ?? true,
          sortOrder: ii,
          groupLinks: { create: i.groups.map((g, gi) => ({ groupId: groupIds.get(g)!, sortOrder: gi })) },
        },
        include: { groupLinks: true },
      });
      for (const l of item.groupLinks) linkIds.set(`${i.name}|${i.groups[l.sortOrder]}`, l.id);
    }
  }

  const extraCount = new Map<string, number>();
  for (const o of spec.overrides) {
    const linkId = linkIds.get(`${o.item}|${o.group}`);
    if (!linkId) throw new Error(`Override: "${o.item}" is not linked to "${o.group}"`);
    if (o.kind === "group") {
      await prisma.itemGroupLink.update({
        where: { id: linkId },
        data: {
          nameOverride: o.name ?? null,
          minOverride: o.min ?? null,
          ...(o.max !== undefined ? { maxOverride: o.max, maxOverrideSet: true } : {}),
        },
      });
    } else if (o.kind === "extra") {
      const n = extraCount.get(linkId) ?? 0;
      extraCount.set(linkId, n + 1);
      await prisma.linkExtraModifier.create({ data: { linkId, name: o.name, priceCents: o.price, sortOrder: 100 + n } });
    } else {
      const mod = modIds.get(o.group)?.get(o.modifier);
      if (!mod) throw new Error(`Override: "${o.group}" has no option "${o.modifier}"`);
      await prisma.modifierOverride.upsert({
        where: { linkId_modifierId: { linkId, modifierId: mod.id } },
        create: { linkId, modifierId: mod.id, priceCentsOverride: o.price ?? null, nameOverride: o.name ?? null, hidden: o.hidden ?? false },
        update: {
          ...(o.price !== undefined ? { priceCentsOverride: o.price } : {}),
          ...(o.name !== undefined ? { nameOverride: o.name } : {}),
          ...(o.hidden !== undefined ? { hidden: o.hidden } : {}),
        },
      });
    }
  }
  await applyPosSetup(prisma, spec);
  return store;
}

/**
 * Fill in the order-screen setup from a spec, without overwriting anything already set:
 * adds missing modifier groups and categories (with their items), and sets colors, positions,
 * folders, group types/prefixes and Mod Bar pins only where they are still empty.
 * Safe to run on every start (used for databases seeded before the order screen existed).
 */
export async function applyPosSetup(prisma: PrismaClient, spec: StoreSpec) {
  const storeId = spec.id;
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store) return;

  // One-time move to the current default look: clear colors the old seed set (exact matches only).
  const settings = readPosSettings(store.posSettings);
  if (settings.themeVersion !== THEME_VERSION) {
    const legacy = spec.legacyColors;
    if (legacy) {
      const cats = await prisma.category.findMany({ where: { storeId }, include: { folders: true } });
      for (const c of cats) {
        if (c.color && legacy.categories[c.name] === c.color) await prisma.category.update({ where: { id: c.id }, data: { color: null } });
        const itemColor = legacy.itemsByCategory[c.name];
        if (itemColor) await prisma.item.updateMany({ where: { categoryId: c.id, color: itemColor }, data: { color: null } });
        for (const f of c.folders) if (f.color && legacy.folders[f.name] === f.color) await prisma.gridFolder.update({ where: { id: f.id }, data: { color: null } });
      }
    }
    await prisma.store.update({ where: { id: storeId }, data: { posSettings: { ...settings, themeVersion: THEME_VERSION } } });
  }

  // Modifier groups: create missing ones; set type/prefixes where never set.
  const groupIds = new Map<string, string>();
  const newGroups = new Set<string>();
  for (const g of spec.groups) {
    let row = await prisma.modifierGroup.findFirst({ where: { storeId, name: g.name } });
    if (!row) {
      newGroups.add(g.name);
      row = await prisma.modifierGroup.create({
        data: {
          storeId,
          name: g.name,
          minSelect: g.min,
          maxSelect: g.max,
          modifiers: { create: g.options.map(([name, priceCents, o], i) => ({ name, priceCents, sortOrder: i, inStock: o?.inStock ?? true })) },
        },
      });
    }
    if (row.type === null && row.allowedPrefixes.length === 0 && (g.type || g.prefixes?.length)) {
      await prisma.modifierGroup.update({
        where: { id: row.id },
        data: { type: g.type ?? null, allowedPrefixes: g.prefixes ?? [], ...(g.prefixRules ? { prefixPriceRules: g.prefixRules } : {}) },
      });
    }
    groupIds.set(g.name, row.id);
  }

  // Categories: create missing ones (with items and links); fill empty layout fields.
  const existing = await prisma.category.findMany({ where: { storeId }, include: { items: true, folders: true } });
  let nextSort = existing.length ? Math.max(...existing.map((c) => c.sortOrder)) + 1 : 0;
  for (const c of spec.categories) {
    let cat = existing.find((x) => x.name === c.name);
    if (!cat) {
      const created = await prisma.category.create({
        data: { storeId, name: c.name, description: c.description, sortOrder: nextSort++ },
      });
      for (const [ii, i] of c.items.entries()) {
        await prisma.item.create({
          data: {
            categoryId: created.id,
            name: i.name,
            description: i.description,
            priceCents: i.price,
            isAvailable: i.available ?? true,
            sortOrder: ii,
            groupLinks: { create: i.groups.map((g, gi) => ({ groupId: groupIds.get(g)!, sortOrder: gi })) },
          },
        });
      }
      cat = { ...created, items: await prisma.item.findMany({ where: { categoryId: created.id } }), folders: [] };
    }
    const patch: Record<string, unknown> = {};
    if (cat.color === null && c.color) patch.color = c.color;
    if (cat.barRow === null && cat.barCol === null && c.bar) [patch.barRow, patch.barCol] = c.bar;
    if (cat.modGroupId === null && c.modGroup) patch.modGroupId = groupIds.get(c.modGroup);
    if (Object.keys(patch).length) await prisma.category.update({ where: { id: cat.id }, data: patch });

    // Item buttons: color / position only where unset.
    for (const spec of c.items) {
      const it = cat.items.find((x) => x.name === spec.name);
      if (!it) continue;
      const ip: Record<string, unknown> = {};
      const color = spec.color ?? c.itemColor;
      if (it.color === null && color) ip.color = color;
      if (it.gridRow === null && it.gridCol === null && spec.row && spec.col) [ip.gridRow, ip.gridCol] = [spec.row, spec.col];
      if (Object.keys(ip).length) await prisma.item.update({ where: { id: it.id }, data: ip });
    }

    // Folders: only if the category has none yet.
    if (cat.folders.length === 0 && c.folders?.length) {
      for (const [fi, f] of c.folders.entries()) {
        const folder = await prisma.gridFolder.create({
          data: { categoryId: cat.id, name: f.name, color: f.color ?? null, gridRow: f.row ?? null, gridCol: f.col ?? null, sortOrder: fi },
        });
        const ids = cat.items.filter((x) => f.items.includes(x.name) && x.folderId === null).map((x) => x.id);
        if (ids.length) await prisma.item.updateMany({ where: { id: { in: ids } }, data: { folderId: folder.id } });
      }
    }
  }

  // Mod Bar pins: all of them if the store has none yet; otherwise only pins of groups added just now
  // (so a pin the owner removed is never put back).
  const firstTime = (await prisma.modBarPin.count({ where: { storeId } })) === 0;
  if (spec.pins?.length) {
    const cats = await prisma.category.findMany({ where: { storeId } });
    for (const pin of spec.pins) {
      const categoryId = pin.category === null ? null : (cats.find((c) => c.name === pin.category)?.id ?? undefined);
      if (categoryId === undefined) continue;
      for (const [i, g] of pin.groups.entries()) {
        if (!firstTime && !newGroups.has(g)) continue;
        const groupId = groupIds.get(g);
        if (groupId) await prisma.modBarPin.create({ data: { storeId, categoryId, groupId, sortOrder: i } });
      }
    }
  }
}
