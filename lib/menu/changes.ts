/**
 * Change engine — ALL menu writes go through this module (JAYMENU_PLAN.md Section 6).
 *
 * Every public function:
 *  - runs in one transaction,
 *  - records every touched row (before/after) and writes one ChangeLog row,
 *  - returns { ok, changeId, summary, conflicts? } or { ok: false, error }.
 *
 * Undo replays a ChangeLog's `before` snapshot and deletes rows the change created.
 */
import { getPrisma, type DB } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { formatCents } from "@/lib/money";
import { changedRules, PREFIXES, priceRules } from "@/lib/order/prefixes";
import { readOnlineSettings, ROUNDING_LABEL, type OnlineSettings } from "@/lib/order/online";
import { readPosSettings, type PosSettings } from "@/lib/order/settings";
import { place } from "./layout";
import type { MenuPlan } from "./csv";
import { loadRawSnapshot, loadStoreInput } from "./load";
import { resolveGroup, resolveMenu, toPublicMenu, type GroupField, type ModifierField, type PosGroupField, type PosModifierField } from "./resolve";

type Tx = Prisma.TransactionClient;

// ---------- Public types ----------

export type Scope =
  | { type: "item"; itemId: string }
  | { type: "items"; itemIds: string[] }
  | { type: "all" };

export type Conflict = {
  linkId: string;
  itemId: string;
  itemName: string;
  /** The item's own (overridden) value. */
  value: string | number | null;
};

export type ChangeOk = {
  ok: true;
  /** null when the request changed nothing (no ChangeLog row written). */
  changeId: string | null;
  summary: string;
  conflicts?: Conflict[];
};
export type ChangeFail = { ok: false; error: string };
export type ChangeResult = ChangeOk | ChangeFail;

export type PublishResult =
  | { ok: true; versionId: string; versionNumber: number; changeCount: number; summary: string }
  | ChangeFail;

export type ResetTarget =
  | { kind: "group"; field: GroupField }
  | { kind: "modifier"; modifierId: string; field?: ModifierField | PosModifierField | "hidden" }
  | { kind: "pos"; field: PosGroupField }
  | { kind: "extras" };

export type SetOptions = {
  /** With scope "all": also clear items' own values for this field (same transaction). */
  resetConflicts?: boolean;
};

export class ChangeError extends Error {}

export type ImportMode = "merge" | "replace";
export type ImportStats = {
  categories: { added: number; existing: number };
  items: { added: number; updated: number };
  groups: { added: number; updated: number };
  modifiers: { added: number; updated: number };
  /** New item ↔ group links */
  links: number;
  /** "This item only" prices / hidden modifiers */
  overrides: number;
  /** Time slots added (all day) because the file names them */
  timeSlots: number;
  /** Replace mode: what was removed first */
  removed: { categories: number; items: number; groups: number } | null;
};
/** problems = reasons the import can't run (nothing written); notes = things worth knowing. */
export type ImportReport = { stats: ImportStats; problems: string[]; notes: string[] };

// ---------- Row recorder (before/after snapshots for undo) ----------

const MODELS = [
  "store", // order-screen settings live on the store row
  "posTimeSlot",
  "modifierGroup", // before category: Category.modGroupId points at a group
  "modifier",
  "category",
  "gridFolder",
  "item", // after gridFolder: Item.folderId points at a folder
  "gridShortcut", // after item and gridFolder
  "itemGroupLink",
  "modifierOverride",
  "linkExtraModifier",
  "modBarPin",
] as const; // parent-first order
type Model = (typeof MODELS)[number];
type Row = { id: string } & Record<string, unknown>;
type Data = Record<string, unknown>;
export type Snapshot = Partial<Record<Model, Row[]>>;

type Delegate = {
  findUnique(a: { where: { id: string } }): Promise<Row | null>;
  findMany(a: { where: Data }): Promise<Row[]>;
  create(a: { data: Data }): Promise<Row>;
  update(a: { where: { id: string }; data: Data }): Promise<Row>;
  delete(a: { where: { id: string } }): Promise<Row>;
  deleteMany(a: { where: Data }): Promise<unknown>;
  upsert(a: { where: { id: string }; create: Data; update: Data }): Promise<Row>;
};
const delegate = (tx: Tx, m: Model) => (tx as unknown as Record<Model, Delegate>)[m];

/** Children removed by ON DELETE CASCADE — captured so undo can restore them. */
const CHILDREN: Partial<Record<Model, { model: Model; fk: string }[]>> = {
  category: [
    { model: "item", fk: "categoryId" },
    { model: "gridFolder", fk: "categoryId" },
    { model: "modBarPin", fk: "categoryId" },
    { model: "gridShortcut", fk: "categoryId" },
  ],
  item: [
    { model: "itemGroupLink", fk: "itemId" },
    { model: "gridShortcut", fk: "itemId" },
  ],
  modifierGroup: [
    { model: "modifier", fk: "groupId" },
    { model: "itemGroupLink", fk: "groupId" },
    { model: "modBarPin", fk: "groupId" },
  ],
  modifier: [{ model: "modifierOverride", fk: "modifierId" }],
  itemGroupLink: [
    { model: "modifierOverride", fk: "linkId" },
    { model: "linkExtraModifier", fk: "linkId" },
  ],
};

/** Rows whose foreign key is SET NULL when the parent is deleted — captured so undo can restore the link. */
const NULLED: Partial<Record<Model, { model: Model; fk: string }[]>> = {
  modifierGroup: [{ model: "category", fk: "modGroupId" }],
  gridFolder: [
    { model: "item", fk: "folderId" },
    { model: "gridShortcut", fk: "folderId" },
  ],
};

const key = (m: Model, id: string) => `${m}:${id}`;

/** JSON columns: a stored null must be written back as Prisma.DbNull when undo restores a row. */
const JSON_FIELDS: Partial<Record<Model, string[]>> = {
  modifierGroup: ["prefixPriceRules"],
  store: ["posSettings", "onlineSettings"],
  itemGroupLink: ["prefixPriceRulesOverride"],
};
function restorable(m: Model, row: Row): Data {
  const out: Data = { ...row };
  for (const f of JSON_FIELDS[m] ?? []) if (out[f] === null) out[f] = Prisma.DbNull;
  return out;
}

class Recorder {
  private before = new Map<string, { model: Model; id: string; row: Row | null }>();
  constructor(private tx: Tx) {}

  private async touch(model: Model, id: string) {
    const k = key(model, id);
    if (!this.before.has(k)) {
      const row = await delegate(this.tx, model).findUnique({ where: { id } });
      this.before.set(k, { model, id, row });
    }
  }

  private async captureTree(model: Model, id: string) {
    await this.touch(model, id);
    for (const n of NULLED[model] ?? []) {
      const rows = await delegate(this.tx, n.model).findMany({ where: { [n.fk]: id } });
      for (const r of rows) if (!this.before.has(key(n.model, r.id))) this.before.set(key(n.model, r.id), { model: n.model, id: r.id, row: r });
    }
    for (const child of CHILDREN[model] ?? []) {
      const rows = await delegate(this.tx, child.model).findMany({ where: { [child.fk]: id } });
      for (const r of rows) {
        const k = key(child.model, r.id);
        if (!this.before.has(k)) this.before.set(k, { model: child.model, id: r.id, row: r });
        await this.captureTree(child.model, r.id);
      }
    }
  }

  async create<T = Row>(model: Model, data: Data): Promise<T> {
    const row = await delegate(this.tx, model).create({ data });
    const k = key(model, row.id);
    if (!this.before.has(k)) this.before.set(k, { model, id: row.id, row: null });
    return row as unknown as T;
  }

  async update<T = Row>(model: Model, id: string, data: Data): Promise<T> {
    await this.touch(model, id);
    return (await delegate(this.tx, model).update({ where: { id }, data })) as unknown as T;
  }

  async delete(model: Model, id: string) {
    await this.captureTree(model, id);
    await delegate(this.tx, model).delete({ where: { id } });
  }

  async finish(): Promise<{ before: Snapshot; after: Snapshot; changed: boolean }> {
    const before: Snapshot = {};
    const after: Snapshot = {};
    let changed = false;
    for (const { model, id, row } of this.before.values()) {
      const now = await delegate(this.tx, model).findUnique({ where: { id } });
      if (row) (before[model] ??= []).push(row);
      if (now) (after[model] ??= []).push(now);
      if (JSON.stringify(row) !== JSON.stringify(now)) changed = true;
    }
    return { before, after, changed };
  }
}

// ---------- Helpers ----------

type LinkWithItem = Prisma.ItemGroupLinkGetPayload<{ include: { item: { select: { id: true; name: true } } } }>;

function fmtValue(field: GroupField | ModifierField, v: string | number | null): string {
  if (field === "price") return formatCents(v as number);
  if (field === "max" && v === null) return "no limit";
  if (field === "name") return `"${v}"`;
  return String(v);
}

const FIELD_LABEL: Record<GroupField | ModifierField, string> = {
  name: "name",
  min: "min",
  max: "max",
  price: "price",
  sortOrder: "position",
};

function scopeText(all: boolean, links: LinkWithItem[]): string {
  if (all) return "on all linked items";
  if (links.length === 1) return `on ${links[0].item.name} only`;
  return `on ${links.length} items (${links.map((l) => l.item.name).join(", ")})`;
}

function scopeKind(all: boolean, links: LinkWithItem[]): "item" | "items" | "all" {
  return all ? "all" : links.length === 1 ? "item" : "items";
}

/** Work out which links a scope targets. `items` covering every link is treated as `all`. */
async function linksForScope(tx: Tx, groupId: string, scope: Scope) {
  const allLinks = await tx.itemGroupLink.findMany({
    where: { groupId },
    include: { item: { select: { id: true, name: true } } },
    orderBy: { item: { name: "asc" } },
  });
  if (scope.type === "all") return { all: true, links: allLinks, allLinks };
  const ids = scope.type === "item" ? [scope.itemId] : [...new Set(scope.itemIds)];
  if (ids.length === 0) throw new ChangeError("No items selected.");
  const links = allLinks.filter((l) => ids.includes(l.itemId));
  if (links.length !== ids.length) throw new ChangeError("Some selected items are not linked to this group.");
  if (scope.type === "items" && links.length === allLinks.length) return { all: true, links: allLinks, allLinks };
  return { all: false, links, allLinks };
}

type GroupTemplate = { name: string; minSelect: number; maxSelect: number | null };

/** Group-level override data for a link after setting `field` to `value` (equal-to-template → cleared). */
function groupOverrideData(t: GroupTemplate, field: GroupField, value: string | number | null): Data {
  if (field === "name") return { nameOverride: value === t.name ? null : value };
  if (field === "min") return { minOverride: value === t.minSelect ? null : value };
  return value === t.maxSelect
    ? { maxOverride: null, maxOverrideSet: false }
    : { maxOverride: value, maxOverrideSet: true };
}

function linkGroupOverride(l: { nameOverride: string | null; minOverride: number | null; maxOverride: number | null; maxOverrideSet: boolean }, field: GroupField) {
  if (field === "name") return { has: l.nameOverride !== null, value: l.nameOverride as string | number | null };
  if (field === "min") return { has: l.minOverride !== null, value: l.minOverride as string | number | null };
  return { has: l.maxOverrideSet, value: l.maxOverride as string | number | null };
}

const CLEAR_GROUP_FIELD: Record<GroupField, Data> = {
  name: { nameOverride: null },
  min: { minOverride: null },
  max: { maxOverride: null, maxOverrideSet: false },
};

// ----- Order-screen settings: same shared → this-item-only model as name / price -----

const CLEAR_POS_GROUP: Record<PosGroupField, Data> = {
  prefixes: { prefixesOverrideSet: false, allowedPrefixesOverride: [] },
  prefixRules: { prefixPriceRulesOverride: Prisma.DbNull },
  posColor: { posColorOverride: null },
};
const CLEAR_POS_GROUP_ALL: Data = { ...CLEAR_POS_GROUP.prefixes, ...CLEAR_POS_GROUP.prefixRules, ...CLEAR_POS_GROUP.posColor };
const POS_GROUP_LABEL: Record<PosGroupField, string> = { prefixes: "prefixes", prefixRules: "prefix prices", posColor: "button color" };
const POS_MOD_LABEL: Record<PosModifierField, string> = { posName: "button name", posColor: "button color", posHidden: "order-screen visibility" };

type PosLink = { prefixesOverrideSet: boolean; prefixPriceRulesOverride: unknown; posColorOverride: string | null };
const hasPosGroupOverrides = (l: PosLink) => l.prefixesOverrideSet || l.prefixPriceRulesOverride != null || l.posColorOverride != null;

/** Prefixes in their standard order, no repeats. */
const normPrefixes = (list: string[]) => PREFIXES.filter((p) => list.includes(p)) as string[];
/** Prefix price rules as stored: only the ones that differ from the defaults. */
const normRules = (json: unknown) => changedRules(priceRules(json));
const sameRules = (a: unknown, b: unknown) => JSON.stringify(normRules(a)) === JSON.stringify(normRules(b));

type PosGroupPatch = Partial<{ allowedPrefixes: string[]; prefixPriceRules: Record<string, string> | null; posColor: string | null }>;
type PosGroupRow = { allowedPrefixes: string[]; prefixPriceRules: unknown; posColor: string | null };

/** A link's order-screen override data after applying `patch` for this item (equal to shared → cleared). */
function posGroupOverrideData(g: PosGroupRow, patch: PosGroupPatch): Data {
  const data: Data = {};
  if (patch.allowedPrefixes !== undefined) {
    const v = normPrefixes(patch.allowedPrefixes);
    data.prefixesOverrideSet = JSON.stringify(v) !== JSON.stringify(normPrefixes(g.allowedPrefixes));
    data.allowedPrefixesOverride = data.prefixesOverrideSet ? v : [];
  }
  if (patch.prefixPriceRules !== undefined)
    data.prefixPriceRulesOverride = sameRules(patch.prefixPriceRules, g.prefixPriceRules) ? Prisma.DbNull : normRules(patch.prefixPriceRules);
  if (patch.posColor !== undefined) data.posColorOverride = patch.posColor === g.posColor ? null : patch.posColor;
  return data;
}

type TemplateMod = { id: string; name: string; priceCents: number; sortOrder: number; posName?: string | null; posColor?: string | null; posHidden?: boolean };
type OverridePatch = Partial<{
  nameOverride: string | null;
  priceCentsOverride: number | null;
  hidden: boolean;
  sortOrderOverride: number | null;
  posNameOverride: string | null;
  posColorOverride: string | null;
  posHiddenOverride: boolean | null;
}>;

/** Order-screen modifier field → override column / shared column. */
const POS_MOD_COLUMN: Record<PosModifierField, "posNameOverride" | "posColorOverride" | "posHiddenOverride"> = {
  posName: "posNameOverride",
  posColor: "posColorOverride",
  posHidden: "posHiddenOverride",
};

const MOD_FIELD_COLUMN: Record<ModifierField, "nameOverride" | "priceCentsOverride" | "sortOrderOverride"> = {
  name: "nameOverride",
  price: "priceCentsOverride",
  sortOrder: "sortOrderOverride",
};
const MOD_TEMPLATE_COLUMN: Record<ModifierField, "name" | "priceCents" | "sortOrder"> = {
  name: "name",
  price: "priceCents",
  sortOrder: "sortOrder",
};

/** Upsert / clean a ModifierOverride. Values equal to the template are dropped; empty rows deleted. */
async function writeModOverride(tx: Tx, rec: Recorder, linkId: string, mod: TemplateMod, patch: OverridePatch) {
  const existing = await tx.modifierOverride.findUnique({
    where: { linkId_modifierId: { linkId, modifierId: mod.id } },
  });
  const next = {
    nameOverride: existing?.nameOverride ?? null,
    priceCentsOverride: existing?.priceCentsOverride ?? null,
    hidden: existing?.hidden ?? false,
    sortOrderOverride: existing?.sortOrderOverride ?? null,
    posNameOverride: existing?.posNameOverride ?? null,
    posColorOverride: existing?.posColorOverride ?? null,
    posHiddenOverride: existing?.posHiddenOverride ?? null,
    ...patch,
  };
  if (next.nameOverride === mod.name) next.nameOverride = null;
  if (next.priceCentsOverride === mod.priceCents) next.priceCentsOverride = null;
  if (next.sortOrderOverride === mod.sortOrder) next.sortOrderOverride = null;
  if (next.posNameOverride === (mod.posName ?? null)) next.posNameOverride = null;
  if (next.posColorOverride === (mod.posColor ?? null)) next.posColorOverride = null;
  if (next.posHiddenOverride === (mod.posHidden ?? false)) next.posHiddenOverride = null;
  const empty =
    next.nameOverride === null &&
    next.priceCentsOverride === null &&
    next.sortOrderOverride === null &&
    !next.hidden &&
    next.posNameOverride === null &&
    next.posColorOverride === null &&
    next.posHiddenOverride === null;

  if (existing) {
    if (empty) await rec.delete("modifierOverride", existing.id);
    else await rec.update("modifierOverride", existing.id, next);
  } else if (!empty) {
    await rec.create("modifierOverride", { linkId, modifierId: mod.id, ...next });
  }
}

async function storeIdForGroup(tx: Tx, groupId: string) {
  const g = await tx.modifierGroup.findUnique({ where: { id: groupId }, include: { modifiers: true } });
  if (!g) throw new ChangeError("Group not found.");
  return g;
}

async function getModifier(tx: Tx, modifierId: string) {
  const m = await tx.modifier.findUnique({ where: { id: modifierId }, include: { group: true } });
  if (!m) throw new ChangeError("Modifier not found.");
  return m;
}

async function getLink(tx: Tx, linkId: string) {
  const l = await tx.itemGroupLink.findUnique({
    where: { id: linkId },
    include: {
      item: { include: { category: true } },
      group: { include: { modifiers: true } },
      modOverrides: true,
      extras: true,
    },
  });
  if (!l) throw new ChangeError("Link not found.");
  return l;
}

async function nextSortOrder(rows: { sortOrder: number }[]) {
  return rows.length ? Math.max(...rows.map((r) => r.sortOrder)) + 1 : 0;
}

// ---------- Engine ----------

type Body = (tx: Tx, rec: Recorder) => Promise<{
  storeId: string;
  summary: string;
  scope: "item" | "items" | "all" | "none";
  conflicts?: Conflict[];
}>;

/** Single items and/or whole categories (every item in them). */
export type AssignTarget = { itemIds: string[]; categoryIds: string[] };

export function createChangeEngine(db: DB) {
  async function run(body: Body, opts?: { timeout?: number }): Promise<ChangeResult> {
    try {
      return await db.$transaction(async (tx) => {
        const rec = new Recorder(tx);
        const r = await body(tx, rec);
        const { before, after, changed } = await rec.finish();
        let changeId: string | null = null;
        if (changed) {
          const log = await tx.changeLog.create({
            data: {
              storeId: r.storeId,
              summary: r.summary,
              scope: r.scope,
              before: before as Prisma.InputJsonValue,
              after: after as Prisma.InputJsonValue,
            },
          });
          changeId = log.id;
        }
        const res: ChangeOk = { ok: true, changeId, summary: changed ? r.summary : "No changes" };
        if (r.conflicts?.length) res.conflicts = r.conflicts;
        return res;
      }, opts?.timeout ? { timeout: opts.timeout, maxWait: 10_000 } : undefined);
    } catch (e) {
      if (e instanceof ChangeError) return { ok: false, error: e.message };
      throw e;
    }
  }

  // ----- Read-only helpers for the Scope Prompt -----

  /** Links that have their own value for a group field which differs from `newValue`. */
  async function getGroupFieldConflicts(groupId: string, field: GroupField, newValue: string | number | null): Promise<Conflict[]> {
    const links = await db.itemGroupLink.findMany({ where: { groupId }, include: { item: { select: { id: true, name: true } } } });
    return links
      .map((l) => ({ l, o: linkGroupOverride(l, field) }))
      .filter(({ o }) => o.has && o.value !== newValue)
      .map(({ l, o }) => ({ linkId: l.id, itemId: l.itemId, itemName: l.item.name, value: o.value }));
  }

  /** Links that have their own value for a modifier field which differs from `newValue`. */
  async function getModifierFieldConflicts(modifierId: string, field: ModifierField, newValue: string | number): Promise<Conflict[]> {
    const col = MOD_FIELD_COLUMN[field];
    const ovs = await db.modifierOverride.findMany({
      where: { modifierId, NOT: { [col]: null } },
      include: { link: { include: { item: { select: { id: true, name: true } } } } },
    });
    return ovs
      .filter((o) => o[col] !== newValue)
      .map((o) => ({ linkId: o.linkId, itemId: o.link.itemId, itemName: o.link.item.name, value: o[col] }));
  }

  /** Items with their own order-screen value for a modifier that differs from `value`. */
  async function getModifierPosConflicts(modifierId: string, field: PosModifierField, value: string | boolean | null): Promise<Conflict[]> {
    const col = POS_MOD_COLUMN[field];
    const ovs = await db.modifierOverride.findMany({
      where: { modifierId, NOT: { [col]: null } },
      include: { link: { include: { item: { select: { id: true, name: true } } } } },
    });
    return ovs
      .filter((o) => o[col] !== value)
      .map((o) => ({ linkId: o.linkId, itemId: o.link.itemId, itemName: o.link.item.name, value: String(o[col]) }));
  }

  /** Items with their own order-screen value for a modifier group that differs from `value`. */
  async function getGroupPosConflicts(groupId: string, field: PosGroupField, value: unknown): Promise<Conflict[]> {
    const links = await db.itemGroupLink.findMany({ where: { groupId }, include: { item: { select: { id: true, name: true } } } });
    const out: Conflict[] = [];
    for (const l of links) {
      if (field === "prefixes" && l.prefixesOverrideSet && JSON.stringify(normPrefixes(l.allowedPrefixesOverride)) !== JSON.stringify(normPrefixes((value as string[]) ?? [])))
        out.push({ linkId: l.id, itemId: l.itemId, itemName: l.item.name, value: normPrefixes(l.allowedPrefixesOverride).join(", ") || "none" });
      if (field === "prefixRules" && l.prefixPriceRulesOverride != null && !sameRules(l.prefixPriceRulesOverride, value))
        out.push({ linkId: l.id, itemId: l.itemId, itemName: l.item.name, value: "its own prefix prices" });
      if (field === "posColor" && l.posColorOverride != null && l.posColorOverride !== value)
        out.push({ linkId: l.id, itemId: l.itemId, itemName: l.item.name, value: l.posColorOverride });
    }
    return out;
  }

  // ----- Group fields -----

  function setGroupField(
    groupId: string,
    field: GroupField,
    value: string | number | null,
    scope: Scope,
    opts: SetOptions = {},
  ) {
    return run(async (tx, rec) => {
      if (field === "name" && (typeof value !== "string" || !value.trim())) throw new ChangeError("Name is required.");
      if (field === "min" && (typeof value !== "number" || value < 0)) throw new ChangeError("Min must be 0 or more.");
      if (field === "max" && value !== null && (typeof value !== "number" || value < 1)) throw new ChangeError("Max must be at least 1 (or no limit).");
      const g = await storeIdForGroup(tx, groupId);
      const { all, links, allLinks } = await linksForScope(tx, groupId, scope);
      const conflicts: Conflict[] = [];
      let reset = 0;

      if (all) {
        const col = { name: "name", min: "minSelect", max: "maxSelect" }[field];
        await rec.update("modifierGroup", groupId, { [col]: value });
        for (const l of allLinks) {
          const o = linkGroupOverride(l, field);
          if (!o.has) continue;
          if (o.value === value || opts.resetConflicts) {
            await rec.update("itemGroupLink", l.id, CLEAR_GROUP_FIELD[field]);
            if (o.value !== value) reset++;
          } else {
            conflicts.push({ linkId: l.id, itemId: l.itemId, itemName: l.item.name, value: o.value });
          }
        }
      } else {
        for (const l of links) await rec.update("itemGroupLink", l.id, groupOverrideData(g, field, value));
      }

      const what = field === "name" ? `${g.name} renamed to ${fmtValue(field, value)}` : `${g.name} ${FIELD_LABEL[field]} → ${fmtValue(field, value)}`;
      const extra = reset ? ` (reset ${reset} item${reset === 1 ? "" : "s"})` : "";
      return { storeId: g.storeId, summary: `${what} ${scopeText(all, links)}${extra}`, scope: scopeKind(all, links), conflicts };
    });
  }

  // ----- Modifier fields -----

  function setModifierField(modifierId: string, field: ModifierField, value: string | number, scope: Scope, opts: SetOptions = {}) {
    return run(async (tx, rec) => {
      if (field === "name" && (typeof value !== "string" || !value.trim())) throw new ChangeError("Name is required.");
      if (field !== "name" && (typeof value !== "number" || !Number.isInteger(value))) throw new ChangeError("Value must be a whole number.");
      const m = await getModifier(tx, modifierId);
      const { all, links } = await linksForScope(tx, m.groupId, scope);
      const conflicts: Conflict[] = [];
      let reset = 0;
      const col = MOD_FIELD_COLUMN[field];

      if (all) {
        await rec.update("modifier", modifierId, { [MOD_TEMPLATE_COLUMN[field]]: value });
        const updated = { ...m, [MOD_TEMPLATE_COLUMN[field]]: value };
        const ovs = await tx.modifierOverride.findMany({
          where: { modifierId, NOT: { [col]: null } },
          include: { link: { include: { item: { select: { name: true } } } } },
        });
        for (const o of ovs) {
          if (o[col] === value || opts.resetConflicts) {
            await writeModOverride(tx, rec, o.linkId, updated, { [col]: null });
            if (o[col] !== value) reset++;
          } else {
            conflicts.push({ linkId: o.linkId, itemId: o.link.itemId, itemName: o.link.item.name, value: o[col] });
          }
        }
      } else {
        for (const l of links) await writeModOverride(tx, rec, l.id, m, { [col]: value });
      }

      const what =
        field === "name"
          ? `"${m.name}" renamed to "${value}"`
          : field === "price"
            ? `${m.name} price → ${formatCents(value as number)}`
            : `${m.name} position → ${value}`;
      const extra = reset ? ` (reset ${reset} item${reset === 1 ? "" : "s"})` : "";
      return { storeId: m.group.storeId, summary: `${what} ${scopeText(all, links)}${extra}`, scope: scopeKind(all, links), conflicts };
    });
  }

  /** item/items scope: hide on those items. all scope: DELETE the template option (UI must confirm). */
  function hideModifier(modifierId: string, scope: Scope) {
    return run(async (tx, rec) => {
      const m = await getModifier(tx, modifierId);
      const { all, links } = await linksForScope(tx, m.groupId, scope);
      if (all) {
        await rec.delete("modifier", modifierId);
        return { storeId: m.group.storeId, summary: `Deleted modifier "${m.name}" from ${m.group.name} (all linked items)`, scope: "all" };
      }
      for (const l of links) await writeModOverride(tx, rec, l.id, m, { hidden: true });
      return { storeId: m.group.storeId, summary: `Hid "${m.name}" ${scopeText(false, links)}`, scope: scopeKind(false, links) };
    });
  }

  /** Un-hide an option on the scoped items (all = everywhere it is hidden). */
  function showModifier(modifierId: string, scope: Scope) {
    return run(async (tx, rec) => {
      const m = await getModifier(tx, modifierId);
      const { all, links } = await linksForScope(tx, m.groupId, scope);
      for (const l of links) await writeModOverride(tx, rec, l.id, m, { hidden: false });
      return { storeId: m.group.storeId, summary: `Showed "${m.name}" ${scopeText(all, links)}`, scope: scopeKind(all, links) };
    });
  }

  function addModifier(groupId: string, data: { name: string; priceCents: number }, scope: Scope) {
    return run(async (tx, rec) => {
      if (!data.name.trim()) throw new ChangeError("Name is required.");
      const g = await storeIdForGroup(tx, groupId);
      const { all, links } = await linksForScope(tx, groupId, scope);
      const label = `"${data.name}"${data.priceCents ? ` ${formatCents(data.priceCents)}` : ""}`;
      if (all) {
        await rec.create("modifier", { groupId, name: data.name.trim(), priceCents: data.priceCents, sortOrder: await nextSortOrder(g.modifiers) });
        return { storeId: g.storeId, summary: `Added modifier ${label} to ${g.name} (all linked items)`, scope: "all" };
      }
      for (const l of links) {
        const extras = await tx.linkExtraModifier.findMany({ where: { linkId: l.id } });
        const sortOrder = Math.max(await nextSortOrder(g.modifiers), await nextSortOrder(extras));
        await rec.create("linkExtraModifier", { linkId: l.id, name: data.name.trim(), priceCents: data.priceCents, sortOrder });
      }
      return { storeId: g.storeId, summary: `Added modifier ${label} to ${g.name} ${scopeText(false, links)}`, scope: scopeKind(false, links) };
    });
  }

  /** Stock is always global. */
  function setModifierStock(modifierId: string, inStock: boolean) {
    return run(async (tx, rec) => {
      const m = await getModifier(tx, modifierId);
      await rec.update("modifier", modifierId, { inStock });
      return { storeId: m.group.storeId, summary: `${m.name} (${m.group.name}) marked ${inStock ? "in stock" : "out of stock"} everywhere`, scope: "all" };
    });
  }

  // ----- Item-only extras -----

  function updateExtra(
    extraId: string,
    patch: Partial<{ name: string; priceCents: number; sortOrder: number; inStock: boolean; posName: string | null; posColor: string | null; posHidden: boolean }>,
  ) {
    return run(async (tx, rec) => {
      const e = await tx.linkExtraModifier.findUnique({ where: { id: extraId }, include: { link: { include: { item: true, group: true } } } });
      if (!e) throw new ChangeError("Modifier not found.");
      if (patch.name !== undefined && !patch.name.trim()) throw new ChangeError("Name is required.");
      if (patch.posName !== undefined) patch = { ...patch, posName: patch.posName?.trim() || null };
      await rec.update("linkExtraModifier", extraId, patch);
      const parts = [
        patch.name !== undefined && patch.name !== e.name ? `renamed to "${patch.name}"` : null,
        patch.priceCents !== undefined ? `price → ${formatCents(patch.priceCents)}` : null,
        patch.inStock !== undefined ? (patch.inStock ? "in stock" : "out of stock") : null,
        patch.sortOrder !== undefined ? `position → ${patch.sortOrder}` : null,
        patch.posName !== undefined ? (patch.posName ? `button name → "${patch.posName}"` : "button name reset") : null,
        patch.posColor !== undefined ? (patch.posColor ? `button color → ${patch.posColor}` : "button color reset") : null,
        patch.posHidden !== undefined ? (patch.posHidden ? "hidden on order screen" : "shown on order screen") : null,
      ].filter(Boolean);
      return { storeId: e.link.group.storeId, summary: `"${e.name}" ${parts.join(", ")} on ${e.link.item.name} only`, scope: "item" };
    });
  }

  function deleteExtra(extraId: string) {
    return run(async (tx, rec) => {
      const e = await tx.linkExtraModifier.findUnique({ where: { id: extraId }, include: { link: { include: { item: true, group: true } } } });
      if (!e) throw new ChangeError("Modifier not found.");
      await rec.delete("linkExtraModifier", extraId);
      return { storeId: e.link.group.storeId, summary: `Removed modifier "${e.name}" from ${e.link.group.name} on ${e.link.item.name}`, scope: "item" };
    });
  }

  // ----- Reset / detach / link -----

  function resetOverrides(linkId: string, targets?: ResetTarget[]) {
    return run(async (tx, rec) => {
      const l = await getLink(tx, linkId);
      const storeId = l.group.storeId;
      if (!targets) {
        await rec.update("itemGroupLink", linkId, { nameOverride: null, minOverride: null, maxOverride: null, maxOverrideSet: false, ...CLEAR_POS_GROUP_ALL });
        for (const o of l.modOverrides) await rec.delete("modifierOverride", o.id);
        for (const e of l.extras) await rec.delete("linkExtraModifier", e.id);
        return { storeId, summary: `Reset ${l.group.name} on ${l.item.name} to shared`, scope: "item" };
      }
      const labels: string[] = [];
      for (const t of targets) {
        if (t.kind === "group") {
          await rec.update("itemGroupLink", linkId, CLEAR_GROUP_FIELD[t.field]);
          labels.push(`${l.group.name} ${FIELD_LABEL[t.field]}`);
        } else if (t.kind === "extras") {
          for (const e of l.extras) await rec.delete("linkExtraModifier", e.id);
          labels.push("item-only modifiers");
        } else if (t.kind === "pos") {
          await rec.update("itemGroupLink", linkId, CLEAR_POS_GROUP[t.field]);
          labels.push(`${l.group.name} ${POS_GROUP_LABEL[t.field]}`);
        } else {
          const mod = l.group.modifiers.find((m) => m.id === t.modifierId);
          if (!mod) throw new ChangeError("Modifier not found.");
          const o = l.modOverrides.find((x) => x.modifierId === t.modifierId);
          if (!o) continue;
          if (!t.field) {
            await rec.delete("modifierOverride", o.id);
            labels.push(mod.name);
          } else if (t.field === "hidden") {
            await writeModOverride(tx, rec, linkId, mod, { hidden: false });
            labels.push(`${mod.name} visibility`);
          } else if (t.field in POS_MOD_COLUMN) {
            const f = t.field as PosModifierField;
            await writeModOverride(tx, rec, linkId, mod, { [POS_MOD_COLUMN[f]]: null });
            labels.push(`${mod.name} ${POS_MOD_LABEL[f]}`);
          } else {
            const f = t.field as ModifierField;
            await writeModOverride(tx, rec, linkId, mod, { [MOD_FIELD_COLUMN[f]]: null });
            labels.push(`${mod.name} ${FIELD_LABEL[f]}`);
          }
        }
      }
      return { storeId, summary: `Reset ${labels.join(", ")} on ${l.item.name} to shared`, scope: "item" };
    });
  }

  /** Turn an item's resolved group into a new independent group used only by that item. */
  function detachGroup(linkId: string) {
    return run(async (tx, rec) => {
      const l = await getLink(tx, linkId);
      const resolved = resolveGroup(l, l.group, l.modOverrides, l.extras, 0);
      const newName = `${resolved.name} (${l.item.name})`;
      const group = await rec.create<{ id: string }>("modifierGroup", {
        storeId: l.group.storeId,
        name: newName,
        minSelect: resolved.minSelect,
        maxSelect: resolved.maxSelect,
        // The new group keeps this item's order-screen behavior too.
        type: l.group.type,
        allowedPrefixes: resolved.allowedPrefixes,
        prefixPriceRules: resolved.prefixPriceRules ?? Prisma.DbNull,
        posColor: resolved.posColor,
        posHidden: l.group.posHidden,
        timeSlotIds: l.group.timeSlotIds,
      });
      for (const [i, m] of resolved.modifiers.entries()) {
        await rec.create("modifier", {
          groupId: group.id,
          name: m.name,
          priceCents: m.priceCents,
          inStock: m.inStock,
          sortOrder: i,
          posName: m.posName,
          posColor: m.posColor,
          posHidden: m.posHidden,
        });
      }
      for (const o of l.modOverrides) await rec.delete("modifierOverride", o.id);
      for (const e of l.extras) await rec.delete("linkExtraModifier", e.id);
      await rec.update("itemGroupLink", linkId, {
        groupId: group.id,
        nameOverride: null,
        minOverride: null,
        maxOverride: null,
        maxOverrideSet: false,
        ...CLEAR_POS_GROUP_ALL,
      });
      return { storeId: l.group.storeId, summary: `Detached ${l.group.name} on ${l.item.name} → new group "${newName}"`, scope: "item" };
    });
  }

  function linkGroup(itemIds: string[], groupId: string) {
    return run(async (tx, rec) => {
      const g = await storeIdForGroup(tx, groupId);
      const items = await tx.item.findMany({ where: { id: { in: itemIds } }, include: { groupLinks: true, category: true } });
      if (items.length !== new Set(itemIds).size) throw new ChangeError("Item not found.");
      const linked: string[] = [];
      for (const item of items) {
        if (item.category.storeId !== g.storeId) throw new ChangeError("Item and group belong to different stores.");
        if (item.groupLinks.some((l) => l.groupId === groupId)) continue;
        await rec.create("itemGroupLink", { itemId: item.id, groupId, sortOrder: await nextSortOrder(item.groupLinks) });
        linked.push(item.name);
      }
      return { storeId: g.storeId, summary: `Linked ${g.name} to ${linked.join(", ") || "no new items"}`, scope: linked.length > 1 ? "items" : "item" };
    });
  }

  /** Items picked one by one plus every item in the picked categories (same store only). */
  async function targetItems(tx: Tx, storeId: string, target: AssignTarget) {
    const cats = target.categoryIds.length ? await tx.category.findMany({ where: { id: { in: target.categoryIds }, storeId }, orderBy: { sortOrder: "asc" } }) : [];
    if (cats.length !== new Set(target.categoryIds).size) throw new ChangeError("Category not found.");
    const items = await tx.item.findMany({
      where: { OR: [{ id: { in: target.itemIds } }, { categoryId: { in: cats.map((c) => c.id) } }] },
      include: { groupLinks: true, category: true },
      orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    });
    if (items.some((i) => i.category.storeId !== storeId)) throw new ChangeError("Item belongs to a different store.");
    const found = new Set(items.map((i) => i.id));
    if (target.itemIds.some((id) => !found.has(id))) throw new ChangeError("Item not found.");
    // Items named one by one (not already covered by a whole category).
    const catIds = new Set(cats.map((c) => c.id));
    const singles = items.filter((i) => target.itemIds.includes(i.id) && !catIds.has(i.categoryId));
    return { items, cats, singles };
  }

  function targetText(t: { cats: { name: string }[]; singles: { name: string }[] }) {
    const parts = [...t.cats.map((c) => `all of ${c.name}`), ...t.singles.map((i) => i.name)];
    return parts.join(", ");
  }

  /**
   * Link a shared modifier group to single items and/or every item in whole categories.
   * `fromLinkId` (an item's link to this group) also copies that item's own values for the group.
   */
  function assignGroup(groupId: string, target: AssignTarget, opts: { fromLinkId?: string } = {}) {
    return run(async (tx, rec) => {
      const g = await storeIdForGroup(tx, groupId);
      const src = opts.fromLinkId ? await getLink(tx, opts.fromLinkId) : null;
      if (src && src.groupId !== groupId) throw new ChangeError("That item's link is for a different modifier group.");
      const t = await targetItems(tx, g.storeId, target);
      if (!t.items.length) throw new ChangeError("Pick at least one item or category.");
      let added = 0;
      for (const item of t.items) {
        if (item.groupLinks.some((l) => l.groupId === groupId)) continue;
        await cloneLinkOnto(rec, groupId, item, src);
        added++;
      }
      if (!added) throw new ChangeError("Those items already have this modifier group.");
      const skipped = t.items.length - added;
      const note = skipped ? ` (${skipped} already had it)` : "";
      const withCustom = src && (src.modOverrides.length || src.extras.length || src.nameOverride !== null || src.minOverride !== null || src.maxOverrideSet || hasPosGroupOverrides(src));
      const changesNote = withCustom ? ` with ${src!.item.name}'s changes` : "";
      return {
        storeId: g.storeId,
        summary: `Linked ${g.name}${changesNote} to ${targetText(t)} — ${added} item${added === 1 ? "" : "s"}${note}`,
        scope: added > 1 ? "items" : "item",
      };
    });
  }

  /**
   * Combine 2+ modifier groups into ONE new shared group (the originals stay as they are).
   * Modifiers keep their order (group by group); a name seen twice is kept once (first price wins).
   * Optionally link the new group to items / whole categories and, on those items, replace the
   * combined groups (their per-item changes on the old groups go with them; undo brings them back).
   */
  function combineGroups(
    storeId: string,
    data: { groupIds: string[]; name: string; minSelect: number; maxSelect: number | null; target: AssignTarget; replace: boolean },
  ) {
    return run(async (tx, rec) => {
      const name = data.name.trim();
      if (!name) throw new ChangeError("Name the new modifier group.");
      const ids = [...new Set(data.groupIds)];
      if (ids.length < 2) throw new ChangeError("Pick at least two modifier groups to combine.");
      if (data.maxSelect !== null && data.maxSelect < data.minSelect) throw new ChangeError("Max must be at least min.");
      const rows = await tx.modifierGroup.findMany({ where: { id: { in: ids }, storeId }, include: { modifiers: { orderBy: { sortOrder: "asc" } } } });
      if (rows.length !== ids.length) throw new ChangeError("Modifier group not found.");
      const groups = ids.map((id) => rows.find((r) => r.id === id)!);
      if (await tx.modifierGroup.findFirst({ where: { storeId, name: { equals: name, mode: "insensitive" } } })) {
        throw new ChangeError(`A modifier group named "${name}" already exists.`);
      }

      const prefixes = new Set(groups.flatMap((g) => g.allowedPrefixes));
      const g = await rec.create<{ id: string }>("modifierGroup", {
        storeId,
        name,
        minSelect: data.minSelect,
        maxSelect: data.maxSelect,
        type: groups.find((x) => x.type)?.type ?? null,
        allowedPrefixes: PREFIXES.filter((p) => prefixes.has(p)),
        prefixPriceRules: (groups.find((x) => x.prefixPriceRules !== null)?.prefixPriceRules as Prisma.InputJsonValue | undefined) ?? Prisma.DbNull,
      });
      const seen = new Set<string>();
      let i = 0;
      for (const m of groups.flatMap((x) => x.modifiers)) {
        const key = m.name.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        await rec.create("modifier", {
          groupId: g.id,
          name: m.name,
          priceCents: m.priceCents,
          inStock: m.inStock,
          sortOrder: i++,
          posName: m.posName,
          posColor: m.posColor,
          posHidden: m.posHidden,
        });
      }

      let where = "";
      if (data.target.itemIds.length || data.target.categoryIds.length) {
        const t = await targetItems(tx, storeId, data.target);
        let replaced = 0;
        for (const item of t.items) {
          const old = data.replace ? item.groupLinks.filter((l) => ids.includes(l.groupId)) : [];
          // Take the place of the first combined group on this item, else go last.
          const sortOrder = old.length ? Math.min(...old.map((l) => l.sortOrder)) : await nextSortOrder(item.groupLinks);
          for (const l of old) await rec.delete("itemGroupLink", l.id);
          if (old.length) replaced++;
          await rec.create("itemGroupLink", { itemId: item.id, groupId: g.id, sortOrder });
        }
        where = `, linked to ${targetText(t)} (${t.items.length} item${t.items.length === 1 ? "" : "s"})`;
        if (data.replace) where += ` and replaced the old groups on ${replaced}`;
      }
      return { storeId, summary: `Combined ${groups.map((x) => x.name).join(" + ")} into new group "${name}" (${i} modifiers)${where}`, scope: "none" };
    });
  }

  function unlinkGroup(linkId: string) {
    return run(async (tx, rec) => {
      const l = await getLink(tx, linkId);
      await rec.delete("itemGroupLink", linkId);
      return { storeId: l.group.storeId, summary: `Unlinked ${l.group.name} from ${l.item.name}`, scope: "item" };
    });
  }

  // ----- Copy to / copy from -----
  // Copying always links the SAME shared modifier group (never a duplicate). With a source link,
  // that item's own values (overrides + item-only modifiers) are copied onto the new links too.

  type SourceLink = Awaited<ReturnType<typeof getLink>>;

  async function cloneLinkOnto(rec: Recorder, groupId: string, item: { id: string; groupLinks: { sortOrder: number }[] }, src: SourceLink | null) {
    const link = await rec.create<{ id: string }>("itemGroupLink", {
      itemId: item.id,
      groupId,
      sortOrder: await nextSortOrder(item.groupLinks),
      ...(src
        ? {
            nameOverride: src.nameOverride,
            minOverride: src.minOverride,
            maxOverride: src.maxOverride,
            maxOverrideSet: src.maxOverrideSet,
            posHidden: src.posHidden,
            prefixesOverrideSet: src.prefixesOverrideSet,
            allowedPrefixesOverride: src.allowedPrefixesOverride,
            prefixPriceRulesOverride: src.prefixPriceRulesOverride ?? Prisma.DbNull,
            posColorOverride: src.posColorOverride,
          }
        : {}),
    });
    if (src) {
      for (const o of src.modOverrides)
        await rec.create("modifierOverride", {
          linkId: link.id,
          modifierId: o.modifierId,
          nameOverride: o.nameOverride,
          priceCentsOverride: o.priceCentsOverride,
          hidden: o.hidden,
          sortOrderOverride: o.sortOrderOverride,
          posNameOverride: o.posNameOverride,
          posColorOverride: o.posColorOverride,
          posHiddenOverride: o.posHiddenOverride,
        });
      for (const e of src.extras)
        await rec.create("linkExtraModifier", {
          linkId: link.id,
          name: e.name,
          priceCents: e.priceCents,
          inStock: e.inStock,
          sortOrder: e.sortOrder,
          posName: e.posName,
          posColor: e.posColor,
          posHidden: e.posHidden,
        });
    }
  }

  const nameList = (names: string[], noun = "items") => (names.length <= 3 ? names.join(", ") : `${names.length} ${noun}`);

  async function loadItems(tx: Tx, itemIds: string[], storeId: string) {
    const ids = [...new Set(itemIds)];
    if (!ids.length) throw new ChangeError("No items selected.");
    const items = await tx.item.findMany({ where: { id: { in: ids } }, include: { groupLinks: true, category: true }, orderBy: { name: "asc" } });
    if (items.length !== ids.length) throw new ChangeError("Item not found.");
    if (items.some((i) => i.category.storeId !== storeId)) throw new ChangeError("Items belong to a different store.");
    return items;
  }

  /** Copy a modifier group to items. `fromLinkId` also copies that item's own values for the group. */
  function copyGroupToItems(groupId: string, itemIds: string[], opts: { fromLinkId?: string } = {}) {
    return run(async (tx, rec) => {
      const g = await storeIdForGroup(tx, groupId);
      const src = opts.fromLinkId ? await getLink(tx, opts.fromLinkId) : null;
      if (src && src.groupId !== groupId) throw new ChangeError("That item's link is for a different modifier group.");
      const copied: string[] = [];
      for (const item of await loadItems(tx, itemIds, g.storeId)) {
        if (item.groupLinks.some((l) => l.groupId === groupId)) continue;
        await cloneLinkOnto(rec, groupId, item, src);
        copied.push(item.name);
      }
      if (!copied.length) throw new ChangeError("Those items already have this modifier group.");
      const withCustom = src && (src.modOverrides.length || src.extras.length || src.nameOverride !== null || src.minOverride !== null || src.maxOverrideSet || hasPosGroupOverrides(src));
      return {
        storeId: g.storeId,
        summary: `Copied ${g.name}${withCustom ? ` (with ${src!.item.name}'s changes)` : ""} to ${nameList(copied)}`,
        scope: copied.length > 1 ? "items" : "item",
      };
    });
  }

  /** Copy some of one item's modifier groups onto another item. */
  function copyGroupsFromItem(sourceItemId: string, targetItemId: string, groupIds: string[], opts: { includeChanges?: boolean } = {}) {
    return run(async (tx, rec) => {
      const source = await tx.item.findUnique({ where: { id: sourceItemId }, include: { category: true, groupLinks: { include: { group: true } } } });
      if (!source) throw new ChangeError("Item not found.");
      const [target] = await loadItems(tx, [targetItemId], source.category.storeId);
      if (source.id === target.id) throw new ChangeError("Pick a different item to copy from.");
      const copied: string[] = [];
      for (const groupId of [...new Set(groupIds)]) {
        const srcLink = source.groupLinks.find((l) => l.groupId === groupId);
        if (!srcLink) throw new ChangeError(`${source.name} doesn't have that modifier group.`);
        if (target.groupLinks.some((l) => l.groupId === groupId)) continue;
        await cloneLinkOnto(rec, groupId, target, opts.includeChanges ? await getLink(tx, srcLink.id) : null);
        target.groupLinks.push({ ...srcLink, sortOrder: (await nextSortOrder(target.groupLinks)) });
        copied.push(srcLink.group.name);
      }
      if (!copied.length) throw new ChangeError(`${target.name} already has those modifier groups.`);
      return {
        storeId: source.category.storeId,
        summary: `Copied ${copied.length === 1 ? copied[0] : `${copied.length} modifier groups`} from ${source.name} to ${target.name}${opts.includeChanges ? " (with its changes)" : ""}`,
        scope: "item",
      };
    });
  }

  /** Choose which items show a shared modifier: selected items show it, the group's other items hide it. */
  function setModifierItems(modifierId: string, itemIds: string[]) {
    return run(async (tx, rec) => {
      const m = await getModifier(tx, modifierId);
      const { allLinks } = await linksForScope(tx, m.groupId, { type: "all" });
      const selected = new Set(itemIds);
      for (const id of selected) if (!allLinks.some((l) => l.itemId === id)) throw new ChangeError(`An item you picked doesn't have ${m.group.name}.`);
      for (const l of allLinks) await writeModOverride(tx, rec, l.id, m, { hidden: !selected.has(l.itemId) });
      const n = allLinks.filter((l) => selected.has(l.itemId)).length;
      return {
        storeId: m.group.storeId,
        summary: `"${m.name}" (${m.group.name}) now on ${n === allLinks.length ? "all" : `${n} of ${allLinks.length}`} items`,
        scope: n === allLinks.length ? "all" : "items",
      };
    });
  }

  /**
   * Copy a modifier into OTHER modifier groups, picked as (item, modifier group) pairs.
   *  - mode "items": added only on the picked items (item-only modifier on each link).
   *  - mode "groups": added to each picked modifier group itself, so every item using it gets it.
   * Targets that already have a modifier with the same name, or are the source's own group, are skipped.
   */
  function copyModifierToGroups(
    source: { modifierId: string } | { extraId: string },
    targets: { itemId: string; groupId: string }[],
    mode: "items" | "groups",
  ) {
    return run(async (tx, rec) => {
      let src: { name: string; priceCents: number; groupId: string; storeId: string };
      if ("modifierId" in source) {
        const m = await getModifier(tx, source.modifierId);
        src = { name: m.name, priceCents: m.priceCents, groupId: m.groupId, storeId: m.group.storeId };
      } else {
        const e = await tx.linkExtraModifier.findUnique({ where: { id: source.extraId }, include: { link: { include: { group: true } } } });
        if (!e) throw new ChangeError("Modifier not found.");
        src = { name: e.name, priceCents: e.priceCents, groupId: e.link.groupId, storeId: e.link.group.storeId };
      }
      const pairs = [...new Map(targets.map((t) => [`${t.itemId}|${t.groupId}`, t])).values()];
      if (!pairs.length) throw new ChangeError("No modifier groups selected.");
      const links = await tx.itemGroupLink.findMany({
        where: { OR: pairs.map((t) => ({ itemId: t.itemId, groupId: t.groupId })) },
        include: { item: true, group: { include: { modifiers: true } }, extras: true },
        orderBy: [{ item: { name: "asc" } }],
      });
      if (links.length !== pairs.length) throw new ChangeError("An item you picked doesn't have that modifier group.");
      if (links.some((l) => l.group.storeId !== src.storeId)) throw new ChangeError("Modifier groups belong to a different store.");
      const same = (n: string) => n.trim().toLowerCase() === src.name.trim().toLowerCase();

      const copied: string[] = [];
      if (mode === "items") {
        for (const l of links) {
          if (l.groupId === src.groupId || l.group.modifiers.some((m) => same(m.name)) || l.extras.some((e) => same(e.name))) continue;
          const sortOrder = Math.max(await nextSortOrder(l.group.modifiers), await nextSortOrder(l.extras));
          await rec.create("linkExtraModifier", { linkId: l.id, name: src.name, priceCents: src.priceCents, sortOrder });
          copied.push(`${l.group.name} on ${l.item.name}`);
        }
      } else {
        const groups = [...new Map(links.map((l) => [l.groupId, l.group])).values()];
        for (const g of groups) {
          if (g.id === src.groupId || g.modifiers.some((m) => same(m.name))) continue;
          await rec.create("modifier", { groupId: g.id, name: src.name, priceCents: src.priceCents, sortOrder: await nextSortOrder(g.modifiers) });
          copied.push(g.name);
        }
      }
      if (!copied.length) throw new ChangeError(`Those modifier groups already have "${src.name}".`);
      return mode === "items"
        ? { storeId: src.storeId, summary: `Copied "${src.name}" to ${nameList(copied, "modifier groups")} (those items only)`, scope: copied.length > 1 ? "items" : "item" }
        : { storeId: src.storeId, summary: `Added "${src.name}" to ${nameList(copied, "modifier groups")} (all their items)`, scope: "all" };
    });
  }

  /** Copy an item-only modifier to other items that have the same modifier group. */
  function copyExtraToItems(extraId: string, itemIds: string[]) {
    return run(async (tx, rec) => {
      const e = await tx.linkExtraModifier.findUnique({ where: { id: extraId }, include: { link: { include: { item: true, group: true } } } });
      if (!e) throw new ChangeError("Modifier not found.");
      const links = await tx.itemGroupLink.findMany({
        where: { groupId: e.link.groupId, itemId: { in: [...new Set(itemIds)] } },
        include: { item: true, extras: true },
      });
      if (links.length !== new Set(itemIds).size) throw new ChangeError(`An item you picked doesn't have ${e.link.group.name}.`);
      const copied: string[] = [];
      for (const l of links) {
        if (l.id === e.linkId || l.extras.some((x) => x.name.toLowerCase() === e.name.toLowerCase())) continue;
        await rec.create("linkExtraModifier", {
          linkId: l.id,
          name: e.name,
          priceCents: e.priceCents,
          inStock: e.inStock,
          sortOrder: Math.max(e.sortOrder, await nextSortOrder(l.extras)),
          posName: e.posName,
          posColor: e.posColor,
          posHidden: e.posHidden,
        });
        copied.push(l.item.name);
      }
      if (!copied.length) throw new ChangeError(`Those items already have "${e.name}".`);
      return { storeId: e.link.group.storeId, summary: `Copied "${e.name}" (${e.link.group.name}) to ${nameList(copied.sort())}`, scope: copied.length > 1 ? "items" : "item" };
    });
  }

  // ----- Group templates -----

  function createGroup(
    storeId: string,
    data: { name: string; minSelect: number; maxSelect: number | null; modifiers?: { name: string; priceCents: number }[] },
    linkToItemId?: string,
  ) {
    return run(async (tx, rec) => {
      if (!data.name.trim()) throw new ChangeError("Name is required.");
      const g = await rec.create<{ id: string }>("modifierGroup", { storeId, name: data.name.trim(), minSelect: data.minSelect, maxSelect: data.maxSelect });
      for (const [i, m] of (data.modifiers ?? []).entries()) {
        await rec.create("modifier", { groupId: g.id, name: m.name, priceCents: m.priceCents, sortOrder: i });
      }
      let where = "";
      if (linkToItemId) {
        const item = await tx.item.findUnique({ where: { id: linkToItemId }, include: { groupLinks: true } });
        if (!item) throw new ChangeError("Item not found.");
        await rec.create("itemGroupLink", { itemId: item.id, groupId: g.id, sortOrder: await nextSortOrder(item.groupLinks) });
        where = ` and linked it to ${item.name}`;
      }
      return { storeId, summary: `Created group "${data.name.trim()}"${where}`, scope: "none" };
    });
  }

  function deleteGroup(groupId: string) {
    return run(async (tx, rec) => {
      const g = await storeIdForGroup(tx, groupId);
      await rec.delete("modifierGroup", groupId);
      return { storeId: g.storeId, summary: `Deleted group "${g.name}"`, scope: "all" };
    });
  }

  // ----- Items & categories (never shared) -----

  type ItemData = {
    name: string;
    description: string | null;
    priceCents: number;
    taxable: boolean;
    isAvailable: boolean;
    imageUrl: string | null;
    sortOrder: number;
    categoryId: string;
    color: string | null;
    folderId: string | null;
    posHidden: boolean;
    posName: string | null;
    posPopup: "always" | "required" | "never";
    timeSlotIds: string[];
  };

  function createItem(categoryId: string, data: Pick<ItemData, "name" | "priceCents"> & Partial<ItemData>) {
    return run(async (tx, rec) => {
      const cat = await tx.category.findUnique({ where: { id: categoryId }, include: { items: true } });
      if (!cat) throw new ChangeError("Category not found.");
      if (!data.name.trim()) throw new ChangeError("Name is required.");
      await rec.create("item", { sortOrder: await nextSortOrder(cat.items), ...data, name: data.name.trim(), categoryId });
      return { storeId: cat.storeId, summary: `Added item "${data.name.trim()}" to ${cat.name}`, scope: "none" };
    });
  }

  function updateItem(itemId: string, patch: Partial<ItemData>) {
    return run(async (tx, rec) => {
      const item = await tx.item.findUnique({ where: { id: itemId }, include: { category: true } });
      if (!item) throw new ChangeError("Item not found.");
      if (patch.name !== undefined && !patch.name.trim()) throw new ChangeError("Name is required.");
      await rec.update("item", itemId, patch);
      const parts: string[] = [];
      if (patch.name !== undefined && patch.name !== item.name) parts.push(`renamed to "${patch.name}"`);
      if (patch.priceCents !== undefined && patch.priceCents !== item.priceCents) parts.push(`price → ${formatCents(patch.priceCents)}`);
      if (patch.isAvailable !== undefined && patch.isAvailable !== item.isAvailable) parts.push(patch.isAvailable ? "available" : "unavailable");
      if (patch.taxable !== undefined && patch.taxable !== item.taxable) parts.push(patch.taxable ? "taxable" : "not taxable");
      if (patch.description !== undefined && patch.description !== item.description) parts.push("description updated");
      if (patch.imageUrl !== undefined && patch.imageUrl !== item.imageUrl) parts.push("image updated");
      if (patch.sortOrder !== undefined && patch.sortOrder !== item.sortOrder) parts.push(`position → ${patch.sortOrder}`);
      if (patch.categoryId !== undefined && patch.categoryId !== item.categoryId) parts.push("moved category");
      if (patch.color !== undefined && patch.color !== item.color) parts.push(patch.color ? `button color → ${patch.color}` : "button color reset");
      if (patch.posHidden !== undefined && patch.posHidden !== item.posHidden) parts.push(patch.posHidden ? "hidden on order screen" : "shown on order screen");
      if (patch.posName !== undefined && patch.posName !== item.posName) parts.push(patch.posName ? `button name → "${patch.posName}"` : "button name reset");
      if (patch.posPopup !== undefined && patch.posPopup !== item.posPopup) parts.push(`pop-up → ${patch.posPopup}`);
      if (patch.timeSlotIds !== undefined) parts.push("order-screen times updated");
      if (patch.folderId !== undefined && patch.folderId !== item.folderId) parts.push(patch.folderId ? "moved into a folder" : "moved out of its folder");
      return { storeId: item.category.storeId, summary: `${item.name}: ${parts.join(", ") || "updated"}`, scope: "none" };
    });
  }

  function deleteItem(itemId: string) {
    return run(async (tx, rec) => {
      const item = await tx.item.findUnique({ where: { id: itemId }, include: { category: true } });
      if (!item) throw new ChangeError("Item not found.");
      await rec.delete("item", itemId);
      return { storeId: item.category.storeId, summary: `Deleted item "${item.name}"`, scope: "none" };
    });
  }

  function createCategory(storeId: string, data: { name: string; description?: string | null }) {
    return run(async (tx, rec) => {
      if (!data.name.trim()) throw new ChangeError("Name is required.");
      const cats = await tx.category.findMany({ where: { storeId } });
      await rec.create("category", { storeId, name: data.name.trim(), description: data.description ?? null, sortOrder: await nextSortOrder(cats) });
      return { storeId, summary: `Added category "${data.name.trim()}"`, scope: "none" };
    });
  }

  function updateCategory(categoryId: string, patch: Partial<{ name: string; description: string | null; sortOrder: number; isActive: boolean; color: string | null; modGroupId: string | null; gridCols: number | null; posHidden: boolean; posName: string | null; timeSlotIds: string[] }>) {
    return run(async (tx, rec) => {
      const cat = await tx.category.findUnique({ where: { id: categoryId } });
      if (!cat) throw new ChangeError("Category not found.");
      if (patch.name !== undefined && !patch.name.trim()) throw new ChangeError("Name is required.");
      await rec.update("category", categoryId, patch);
      return { storeId: cat.storeId, summary: `Category "${cat.name}" updated`, scope: "none" };
    });
  }

  // ----- Order-screen (POS) layout -----

  /** Place categories on the category bar (one change). Moving onto a used slot is a swap — send both. */
  function setBarPositions(storeId: string, cells: { categoryId: string; row: number | null; col: number | null }[]) {
    return run(async (tx, rec) => {
      const cats = await tx.category.findMany({ where: { storeId, id: { in: cells.map((c) => c.categoryId) } } });
      if (cats.length !== new Set(cells.map((c) => c.categoryId)).size) throw new ChangeError("Category not found.");
      // "Moved" = displayed somewhere else than before (auto-placed buttons that just get pinned don't count).
      const all = await tx.category.findMany({ where: { storeId } });
      const store = await tx.store.findUnique({ where: { id: storeId } });
      const barCols = readPosSettings(store?.posSettings).barCols;
      const shown = new Map(place(all.map((c) => ({ ...c, row: c.barRow, col: c.barCol })), barCols).map((p) => [p.id, `${p.row}:${p.col}`]));
      const moved: string[] = [];
      for (const c of cells) {
        if (c.row !== null && (c.row < 1 || c.col === null || c.col < 1 || c.col > barCols)) throw new ChangeError(`Pick a slot in the ${barCols}-column bar.`);
        const cat = cats.find((x) => x.id === c.categoryId)!;
        if (cat.barRow === c.row && cat.barCol === c.col) continue;
        await rec.update("category", c.categoryId, { barRow: c.row, barCol: c.col });
        if (c.row === null || shown.get(cat.id) !== `${c.row}:${c.col}`) moved.push(cat.name);
      }
      return { storeId, summary: `Category bar: ${moved.length ? `moved ${nameList(moved, "categories")}` : "layout saved"}`, scope: "none" };
    });
  }

  /** Place items / folders on a category's item grid (one change). Moving onto a used cell is a swap — send both. */
  function setGridPositions(categoryId: string, cells: { kind: "item" | "folder" | "shortcut"; id: string; row: number | null; col: number | null }[]) {
    return run(async (tx, rec) => {
      const cat = await tx.category.findUnique({ where: { id: categoryId }, include: { items: true, folders: true, shortcuts: { include: { item: true } } } });
      if (!cat) throw new ChangeError("Category not found.");
      const cols = cat.gridCols ?? readPosSettings((await tx.store.findUnique({ where: { id: cat.storeId } }))?.posSettings).gridCols;
      // Where each button is displayed now (per container: main grid or a folder), to name only real moves.
      const top = [
        ...cat.folders.map((f) => ({ id: `folder:${f.id}`, name: f.name, sortOrder: f.sortOrder - 1000, row: f.gridRow, col: f.gridCol })),
        ...cat.items.filter((i) => !i.folderId).map((i) => ({ id: `item:${i.id}`, name: i.name, sortOrder: i.sortOrder, row: i.gridRow, col: i.gridCol })),
        ...cat.shortcuts.filter((x) => !x.folderId).map((x) => ({ id: `shortcut:${x.id}`, name: x.item.name, sortOrder: 1000 + x.sortOrder, row: x.gridRow, col: x.gridCol })),
      ];
      const inFolders = cat.folders.flatMap((f) =>
        place(
          [
            ...cat.items.filter((i) => i.folderId === f.id).map((i) => ({ id: `item:${i.id}`, name: i.name, sortOrder: i.sortOrder, row: i.gridRow, col: i.gridCol })),
            ...cat.shortcuts.filter((x) => x.folderId === f.id).map((x) => ({ id: `shortcut:${x.id}`, name: x.item.name, sortOrder: 1000 + x.sortOrder, row: x.gridRow, col: x.gridCol })),
          ],
          cols,
        ),
      );
      const shown = new Map([...place(top, cols), ...inFolders].map((p) => [p.id, `${p.row}:${p.col}`]));
      const moved: string[] = [];
      for (const c of cells) {
        if (c.row !== null && (c.row < 1 || c.col === null || c.col < 1 || c.col > cols)) throw new ChangeError(`Pick a cell in the ${cols}-column grid.`);
        const row =
          c.kind === "item"
            ? cat.items.find((i) => i.id === c.id)
            : c.kind === "folder"
              ? cat.folders.find((f) => f.id === c.id)
              : (() => {
                  const x = cat.shortcuts.find((y) => y.id === c.id);
                  return x ? { ...x, name: x.item.name } : undefined;
                })();
        if (!row) throw new ChangeError("That button isn't in this category.");
        if (row.gridRow === c.row && row.gridCol === c.col) continue;
        await rec.update(c.kind === "item" ? "item" : c.kind === "folder" ? "gridFolder" : "gridShortcut", c.id, { gridRow: c.row, gridCol: c.col });
        if (c.row === null || shown.get(`${c.kind}:${c.id}`) !== `${c.row}:${c.col}`) moved.push(row.name);
      }
      return { storeId: cat.storeId, summary: `${cat.name} grid: ${moved.length ? `moved ${nameList(moved, "buttons")}` : "layout saved"}`, scope: "none" };
    });
  }

  function createFolder(categoryId: string, name: string) {
    return run(async (tx, rec) => {
      const cat = await tx.category.findUnique({ where: { id: categoryId }, include: { folders: true } });
      if (!cat) throw new ChangeError("Category not found.");
      if (!name.trim()) throw new ChangeError("Name is required.");
      await rec.create("gridFolder", { categoryId, name: name.trim(), sortOrder: await nextSortOrder(cat.folders) });
      return { storeId: cat.storeId, summary: `${cat.name}: added folder "${name.trim()}"`, scope: "none" };
    });
  }

  function updateFolder(folderId: string, patch: Partial<{ name: string; color: string | null; posHidden: boolean; timeSlotIds: string[] }>) {
    return run(async (tx, rec) => {
      const f = await tx.gridFolder.findUnique({ where: { id: folderId }, include: { category: true } });
      if (!f) throw new ChangeError("Folder not found.");
      if (patch.name !== undefined && !patch.name.trim()) throw new ChangeError("Name is required.");
      await rec.update("gridFolder", folderId, patch);
      return { storeId: f.category.storeId, summary: `Folder "${f.name}" ${patch.name && patch.name !== f.name ? `renamed to "${patch.name}"` : "updated"}`, scope: "none" };
    });
  }

  /** Delete a folder; its items move back to the category's main grid. */
  function deleteFolder(folderId: string) {
    return run(async (tx, rec) => {
      const f = await tx.gridFolder.findUnique({ where: { id: folderId }, include: { category: true } });
      if (!f) throw new ChangeError("Folder not found.");
      await rec.delete("gridFolder", folderId);
      return { storeId: f.category.storeId, summary: `Deleted folder "${f.name}" (its items moved to ${f.category.name})`, scope: "none" };
    });
  }

  /** Replace the Mod Bar pins for a category (categoryId null = pinned everywhere), in order. */
  function setModBarPins(storeId: string, categoryId: string | null, groupIds: string[]) {
    return run(async (tx, rec) => {
      const cat = categoryId ? await tx.category.findUnique({ where: { id: categoryId } }) : null;
      if (categoryId && (!cat || cat.storeId !== storeId)) throw new ChangeError("Category not found.");
      const ids = [...new Set(groupIds)];
      const groups = await tx.modifierGroup.findMany({ where: { storeId, id: { in: ids } } });
      if (groups.length !== ids.length) throw new ChangeError("Modifier group not found.");
      const old = await tx.modBarPin.findMany({ where: { storeId, categoryId } });
      const keepSlots = new Map(old.map((p) => [p.groupId, p.timeSlotIds])); // a pin keeps its time slots when reordered
      for (const o of old) await rec.delete("modBarPin", o.id);
      for (const [i, groupId] of ids.entries()) await rec.create("modBarPin", { storeId, categoryId, groupId, sortOrder: i, timeSlotIds: keepSlots.get(groupId) ?? [] });
      const list = ids.map((id) => groups.find((g) => g.id === id)!.name).join(", ") || "none";
      return { storeId, summary: `Mod Bar for ${cat ? cat.name : "every category"}: ${list}`, scope: "none" };
    });
  }

  /**
   * Order-screen settings for a modifier group. Prefixes, prefix prices and button color can be set for
   * all items (shared) or for some items only, like name / price. Type, All Mods and time slots are always shared.
   * With scope "all", items whose own value now equals the shared value lose it (overrides equal to shared are deleted);
   * items with a different value keep it unless `resetConflicts`.
   */
  function setGroupPosSettings(
    groupId: string,
    patch: Partial<{ type: string | null; allowedPrefixes: string[]; prefixPriceRules: Record<string, string> | null; posHidden: boolean; posColor: string | null; timeSlotIds: string[] }>,
    scope: Scope = { type: "all" },
    opts: SetOptions = {},
  ) {
    return run(async (tx, rec) => {
      const g = await storeIdForGroup(tx, groupId);
      const { all, links, allLinks } = await linksForScope(tx, groupId, scope);
      const perItem: PosGroupPatch = {};
      if (patch.allowedPrefixes !== undefined) perItem.allowedPrefixes = patch.allowedPrefixes;
      if (patch.prefixPriceRules !== undefined) perItem.prefixPriceRules = patch.prefixPriceRules;
      if (patch.posColor !== undefined) perItem.posColor = patch.posColor;
      const parts = [
        patch.type !== undefined ? `type → ${patch.type?.trim().toLowerCase() || "none"}` : null,
        patch.allowedPrefixes !== undefined ? `prefixes → ${normPrefixes(patch.allowedPrefixes).join(", ") || "none"}` : null,
        patch.prefixPriceRules !== undefined ? "prefix prices updated" : null,
        patch.posHidden !== undefined ? (patch.posHidden ? "hidden from All Mods" : "shown in All Mods") : null,
        patch.posColor !== undefined ? (patch.posColor ? `button color → ${patch.posColor}` : "button color reset") : null,
        patch.timeSlotIds !== undefined ? "order-screen times updated" : null,
      ].filter(Boolean);

      if (!all) {
        if (patch.type !== undefined || patch.posHidden !== undefined || patch.timeSlotIds !== undefined)
          throw new ChangeError("Type, All Mods and times are always shared by every item.");
        for (const l of links) {
          const data = posGroupOverrideData(g, perItem);
          if (Object.keys(data).length) await rec.update("itemGroupLink", l.id, data);
        }
        return { storeId: g.storeId, summary: `${g.name}: ${parts.join(", ")} ${scopeText(false, links)}`, scope: scopeKind(false, links) };
      }

      const data: Data = {};
      if (patch.type !== undefined) data.type = patch.type?.trim().toLowerCase() || null;
      if (patch.allowedPrefixes !== undefined) data.allowedPrefixes = normPrefixes(patch.allowedPrefixes);
      if (patch.prefixPriceRules !== undefined) {
        const r = normRules(patch.prefixPriceRules);
        data.prefixPriceRules = Object.keys(r).length ? r : Prisma.DbNull;
      }
      if (patch.posHidden !== undefined) data.posHidden = patch.posHidden;
      if (patch.posColor !== undefined) data.posColor = patch.posColor;
      if (patch.timeSlotIds !== undefined) data.timeSlotIds = [...new Set(patch.timeSlotIds)];
      const updated = await rec.update<PosGroupRow>("modifierGroup", groupId, data);

      // Items' own order-screen values: drop the ones that now match the shared group.
      let kept = 0;
      for (const l of allLinks) {
        const clear: Data = {};
        const keep = (f: PosGroupField, same: boolean, has: boolean) => {
          if (!has) return;
          if (same || opts.resetConflicts) Object.assign(clear, CLEAR_POS_GROUP[f]);
          else kept++;
        };
        if (perItem.allowedPrefixes !== undefined)
          keep("prefixes", JSON.stringify(normPrefixes(l.allowedPrefixesOverride)) === JSON.stringify(normPrefixes(updated.allowedPrefixes)), l.prefixesOverrideSet);
        if (perItem.prefixPriceRules !== undefined) keep("prefixRules", sameRules(l.prefixPriceRulesOverride, updated.prefixPriceRules), l.prefixPriceRulesOverride != null);
        if (perItem.posColor !== undefined) keep("posColor", l.posColorOverride === updated.posColor, l.posColorOverride != null);
        if (Object.keys(clear).length) await rec.update("itemGroupLink", l.id, clear);
      }
      const extra = kept ? ` (${kept} item${kept === 1 ? " keeps its" : "s keep their"} own)` : "";
      return { storeId: g.storeId, summary: `${g.name}: ${parts.join(", ")} on all linked items${extra}`, scope: "all" };
    });
  }

  /**
   * Order-screen settings of a shared modifier: button name, color, show/hide. Scope works like name / price:
   * "all" changes the shared modifier (items' own equal values are dropped); item(s) store this item's own value.
   */
  function setModifierPos(
    modifierId: string,
    patch: Partial<{ posName: string | null; posColor: string | null; posHidden: boolean }>,
    scope: Scope = { type: "all" },
    opts: SetOptions = {},
  ) {
    return run(async (tx, rec) => {
      const m = await getModifier(tx, modifierId);
      const { all, links } = await linksForScope(tx, m.groupId, scope);
      const values: Partial<Record<PosModifierField, string | boolean | null>> = {};
      if (patch.posName !== undefined) values.posName = patch.posName?.trim() || null;
      if (patch.posColor !== undefined) values.posColor = patch.posColor;
      if (patch.posHidden !== undefined) values.posHidden = patch.posHidden;
      const fields = Object.keys(values) as PosModifierField[];
      const parts = fields.map((f) =>
        f === "posName"
          ? values.posName ? `button name → "${values.posName}"` : "button name reset"
          : f === "posColor"
            ? values.posColor ? `button color → ${values.posColor}` : "button color reset"
            : values.posHidden ? "hidden on order screen" : "shown on order screen",
      );

      if (!all) {
        const ov: OverridePatch = {};
        for (const f of fields) Object.assign(ov, { [POS_MOD_COLUMN[f]]: values[f] });
        // "No short name" on one item = use the full name there: stored as the full name.
        if (values.posName === null && m.posName) ov.posNameOverride = m.name;
        for (const l of links) await writeModOverride(tx, rec, l.id, m, ov);
        return { storeId: m.group.storeId, summary: `${m.name} (${m.group.name}): ${parts.join(", ")} ${scopeText(false, links)}`, scope: scopeKind(false, links) };
      }

      const updated = await rec.update<TemplateMod>("modifier", modifierId, values);
      let kept = 0;
      for (const f of fields) {
        const col = POS_MOD_COLUMN[f];
        const ovs = await tx.modifierOverride.findMany({ where: { modifierId, NOT: { [col]: null } } });
        for (const o of ovs) {
          if (o[col] === values[f] || opts.resetConflicts) await writeModOverride(tx, rec, o.linkId, updated, { [col]: null });
          else kept++;
        }
      }
      const extra = kept ? ` (${kept} item${kept === 1 ? " keeps its" : "s keep their"} own)` : "";
      return { storeId: m.group.storeId, summary: `${m.name} (${m.group.name}): ${parts.join(", ")} on all linked items${extra}`, scope: "all" };
    });
  }

  /** Move a modifier up / down within its modifier group (order in pop-ups and on the menu). */
  function moveModifier(modifierId: string, direction: "up" | "down") {
    return run(async (tx, rec) => {
      const m = await getModifier(tx, modifierId);
      const mods = await tx.modifier.findMany({ where: { groupId: m.groupId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
      const i = mods.findIndex((x) => x.id === modifierId);
      const j = direction === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= mods.length) throw new ChangeError(`${m.name} is already ${direction === "up" ? "first" : "last"}.`);
      [mods[i], mods[j]] = [mods[j], mods[i]];
      for (const [k, x] of mods.entries()) if (x.sortOrder !== k) await rec.update("modifier", x.id, { sortOrder: k });
      return { storeId: m.group.storeId, summary: `${m.group.name}: moved ${m.name} ${direction}`, scope: "all" };
    });
  }

  /** Show / hide one of an item's modifier groups in its order-screen pop-up. */
  function setLinkPosHidden(linkId: string, posHidden: boolean) {
    return run(async (tx, rec) => {
      const l = await getLink(tx, linkId);
      await rec.update("itemGroupLink", linkId, { posHidden });
      return { storeId: l.group.storeId, summary: `${l.item.name}: ${l.group.name} ${posHidden ? "hidden from" : "shown in"} the order-screen pop-up`, scope: "item" };
    });
  }

  function setPinTimeSlots(pinId: string, timeSlotIds: string[]) {
    return run(async (tx, rec) => {
      const pin = await tx.modBarPin.findUnique({ where: { id: pinId }, include: { group: true } });
      if (!pin) throw new ChangeError("Pin not found.");
      await rec.update("modBarPin", pinId, { timeSlotIds: [...new Set(timeSlotIds)] });
      return { storeId: pin.storeId, summary: `Mod Bar pin ${pin.group.name}: times updated`, scope: "none" };
    });
  }

  // ----- Time slots -----

  type SlotData = { name: string; days: number[]; start: string; end: string };
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  function checkSlot(d: Partial<SlotData>) {
    if (d.name !== undefined && !d.name.trim()) throw new ChangeError("Name is required.");
    if (d.days !== undefined && (!d.days.length || d.days.some((x) => !Number.isInteger(x) || x < 0 || x > 6))) throw new ChangeError("Pick at least one day.");
    if ((d.start !== undefined && !TIME.test(d.start)) || (d.end !== undefined && !TIME.test(d.end))) throw new ChangeError("Use times like 06:00.");
  }

  function createTimeSlot(storeId: string, d: SlotData) {
    return run(async (tx, rec) => {
      checkSlot(d);
      const slots = await tx.posTimeSlot.findMany({ where: { storeId } });
      await rec.create("posTimeSlot", { storeId, name: d.name.trim(), days: [...new Set(d.days)].sort(), start: d.start, end: d.end, sortOrder: await nextSortOrder(slots) });
      return { storeId, summary: `Added time slot "${d.name.trim()}" (${d.start}–${d.end})`, scope: "none" };
    });
  }

  function updateTimeSlot(slotId: string, d: Partial<SlotData>) {
    return run(async (tx, rec) => {
      const slot = await tx.posTimeSlot.findUnique({ where: { id: slotId } });
      if (!slot) throw new ChangeError("Time slot not found.");
      checkSlot(d);
      await rec.update("posTimeSlot", slotId, { ...d, ...(d.name ? { name: d.name.trim() } : {}), ...(d.days ? { days: [...new Set(d.days)].sort() } : {}) });
      return { storeId: slot.storeId, summary: `Time slot "${slot.name}" updated`, scope: "none" };
    });
  }

  /** Delete a time slot; things using it lose that slot (and show at all times if it was their only one). */
  function deleteTimeSlot(slotId: string) {
    return run(async (tx, rec) => {
      const slot = await tx.posTimeSlot.findUnique({ where: { id: slotId } });
      if (!slot) throw new ChangeError("Time slot not found.");
      const has = { timeSlotIds: { has: slotId } };
      const strip = (ids: string[]) => ({ timeSlotIds: ids.filter((x) => x !== slotId) });
      for (const r of await tx.category.findMany({ where: { storeId: slot.storeId, ...has } })) await rec.update("category", r.id, strip(r.timeSlotIds));
      for (const r of await tx.item.findMany({ where: { category: { storeId: slot.storeId }, ...has } })) await rec.update("item", r.id, strip(r.timeSlotIds));
      for (const r of await tx.gridFolder.findMany({ where: { category: { storeId: slot.storeId }, ...has } })) await rec.update("gridFolder", r.id, strip(r.timeSlotIds));
      for (const r of await tx.gridShortcut.findMany({ where: { category: { storeId: slot.storeId }, ...has } })) await rec.update("gridShortcut", r.id, strip(r.timeSlotIds));
      for (const r of await tx.modBarPin.findMany({ where: { storeId: slot.storeId, ...has } })) await rec.update("modBarPin", r.id, strip(r.timeSlotIds));
      for (const r of await tx.modifierGroup.findMany({ where: { storeId: slot.storeId, ...has } })) await rec.update("modifierGroup", r.id, strip(r.timeSlotIds));
      await rec.delete("posTimeSlot", slotId);
      return { storeId: slot.storeId, summary: `Deleted time slot "${slot.name}"`, scope: "none" };
    });
  }

  // ----- Shortcut buttons -----

  /** Put an existing item on another category's grid (same item, not a copy). */
  function createShortcut(categoryId: string, itemId: string, folderId: string | null = null) {
    return run(async (tx, rec) => {
      const cat = await tx.category.findUnique({ where: { id: categoryId }, include: { shortcuts: true, folders: true } });
      const item = await tx.item.findUnique({ where: { id: itemId }, include: { category: true } });
      if (!cat || !item) throw new ChangeError("Not found.");
      if (item.category.storeId !== cat.storeId) throw new ChangeError("Item belongs to a different store.");
      if (folderId && !cat.folders.some((f) => f.id === folderId)) throw new ChangeError("Folder not found.");
      await rec.create("gridShortcut", { categoryId, itemId, folderId, sortOrder: await nextSortOrder(cat.shortcuts) });
      return { storeId: cat.storeId, summary: `${cat.name}: added a shortcut to ${item.name}`, scope: "none" };
    });
  }

  function updateShortcut(shortcutId: string, patch: Partial<{ color: string | null; posHidden: boolean; timeSlotIds: string[]; folderId: string | null }>) {
    return run(async (tx, rec) => {
      const x = await tx.gridShortcut.findUnique({ where: { id: shortcutId }, include: { item: true, category: true } });
      if (!x) throw new ChangeError("Shortcut not found.");
      await rec.update("gridShortcut", shortcutId, patch);
      return { storeId: x.category.storeId, summary: `${x.category.name}: shortcut to ${x.item.name} updated`, scope: "none" };
    });
  }

  function deleteShortcut(shortcutId: string) {
    return run(async (tx, rec) => {
      const x = await tx.gridShortcut.findUnique({ where: { id: shortcutId }, include: { item: true, category: true } });
      if (!x) throw new ChangeError("Shortcut not found.");
      await rec.delete("gridShortcut", shortcutId);
      return { storeId: x.category.storeId, summary: `${x.category.name}: removed the shortcut to ${x.item.name}`, scope: "none" };
    });
  }

  /** Order-screen look & layout settings for the store (merged over what's saved). */
  function setPosSettings(storeId: string, patch: Partial<PosSettings>) {
    return run(async (tx, rec) => {
      const store = await tx.store.findUnique({ where: { id: storeId } });
      if (!store) throw new ChangeError("Store not found.");
      const current = readPosSettings(store.posSettings);
      const next = readPosSettings({ ...current, ...patch });
      await rec.update("store", storeId, { posSettings: next as unknown as Prisma.InputJsonValue });
      const LABEL: Record<string, string> = {
        background: "background", itemColor: "item buttons", categoryColor: "category buttons", folderColor: "folder buttons",
        modifierColor: "modifier buttons", accentColor: "accent", textSize: "text size", barRows: "category bar rows", barCols: "category bar columns", gridCols: "grid columns", barPosition: "category bar position",
      };
      const changed = Object.keys(patch).filter((k) => (next as Record<string, unknown>)[k] !== (current as Record<string, unknown>)[k]);
      return { storeId, summary: `Order screen settings: ${changed.map((k) => LABEL[k] ?? k).join(", ") || "saved"}`, scope: "none" };
    });
  }

  /** Online ordering settings (website / delivery apps): markup, rounding, nested choices. */
  function setOnlineSettings(storeId: string, patch: Partial<OnlineSettings>) {
    return run(async (tx, rec) => {
      const store = await tx.store.findUnique({ where: { id: storeId } });
      if (!store) throw new ChangeError("Menu not found.");
      const current = readOnlineSettings(store.onlineSettings);
      const next = readOnlineSettings({ ...current, ...patch });
      await rec.update("store", storeId, { onlineSettings: next as unknown as Prisma.InputJsonValue });
      const parts: string[] = [];
      if (next.markupPct !== current.markupPct) parts.push(`markup ${current.markupPct}% → ${next.markupPct}%`);
      if (next.rounding !== current.rounding) parts.push(`rounding: ${ROUNDING_LABEL[next.rounding].split(" (")[0].toLowerCase()}`);
      if (next.choices !== current.choices) parts.push(next.choices ? "topping choices on" : "topping choices off");
      return { storeId, summary: `Online prices & choices: ${parts.join(", ") || "saved"}`, scope: "none" };
    });
  }

  /** Move a modifier group up or down in an item's list (the order it appears in the pop-up). */
  function moveLink(linkId: string, direction: "up" | "down") {
    return run(async (tx, rec) => {
      const l = await getLink(tx, linkId);
      const links = await tx.itemGroupLink.findMany({ where: { itemId: l.itemId }, include: { group: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
      const i = links.findIndex((x) => x.id === linkId);
      const j = direction === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= links.length) throw new ChangeError(`${l.group.name} is already ${direction === "up" ? "first" : "last"}.`);
      [links[i], links[j]] = [links[j], links[i]];
      for (const [k, x] of links.entries()) if (x.sortOrder !== k) await rec.update("itemGroupLink", x.id, { sortOrder: k });
      return { storeId: l.group.storeId, summary: `${l.item.name}: moved ${l.group.name} ${direction}`, scope: "item" };
    });
  }

  function deleteCategory(categoryId: string) {
    return run(async (tx, rec) => {
      const cat = await tx.category.findUnique({ where: { id: categoryId } });
      if (!cat) throw new ChangeError("Category not found.");
      await rec.delete("category", categoryId);
      return { storeId: cat.storeId, summary: `Deleted category "${cat.name}"`, scope: "none" };
    });
  }

  // ----- Undo -----

  /** Undo a change. Only the most recent unpublished, non-undone change can be undone (stack order). */
  // ----- CSV import (lib/menu/csv.ts → plan) -----

  /**
   * Apply an imported plan to a menu. "merge" (Add & update) adds new things and updates matching
   * names, never deletes; "replace" first removes every category and modifier group of the menu.
   * Matching is by name, ignoring case and extra spaces. Returns counts, or problems (nothing written).
   */
  async function applyImport(tx: Tx, rec: Recorder, storeId: string, plan: MenuPlan, mode: ImportMode, dry: boolean): Promise<ImportReport> {
    const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
    const stats: ImportStats = {
      categories: { added: 0, existing: 0 },
      items: { added: 0, updated: 0 },
      groups: { added: 0, updated: 0 },
      modifiers: { added: 0, updated: 0 },
      links: 0,
      overrides: 0,
      timeSlots: 0,
      removed: null,
    };
    const store = await tx.store.findUnique({ where: { id: storeId } });
    if (!store) throw new ChangeError("Menu not found.");

    // Time slots must already exist in this menu.
    const slots = await tx.posTimeSlot.findMany({ where: { storeId } });
    const slotId = new Map(slots.map((s) => [key(s.name), s.id]));
    // Time slots named in the file but not in this menu are added as "all day" (hours set later in POS Layout).
    const notes: string[] = [];
    let slotSort = await nextSortOrder(slots);
    for (const c of plan.categories)
      for (const i of c.items)
        for (const t of i.timeSlots)
          if (!slotId.has(key(t))) {
            const created = await rec.create<{ id: string }>("posTimeSlot", { storeId, name: t, days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "00:00", sortOrder: slotSort++ });
            slotId.set(key(t), created.id);
            stats.timeSlots++;
            notes.push(`Time slot "${t}" isn't in this menu yet, so it's added as all day. Set its days and hours in POS Layout → Time slots.`);
          }

    if (mode === "replace") {
      const cats = await tx.category.findMany({ where: { storeId }, include: { _count: { select: { items: true } } } });
      const groups = await tx.modifierGroup.findMany({ where: { storeId }, select: { id: true } });
      stats.removed = { categories: cats.length, items: cats.reduce((n, c) => n + c._count.items, 0), groups: groups.length };
      if (dry) {
        await tx.category.deleteMany({ where: { storeId } });
        await tx.modifierGroup.deleteMany({ where: { storeId } });
      } else {
        for (const c of cats) await rec.delete("category", c.id);
        for (const g of groups) if (await tx.modifierGroup.findUnique({ where: { id: g.id }, select: { id: true } })) await rec.delete("modifierGroup", g.id);
      }
    }

    // Modifier groups (shared) and their modifiers.
    const groupRows = await tx.modifierGroup.findMany({ where: { storeId }, include: { modifiers: true } });
    const groupId = new Map<string, string>(); // plan name key → id
    for (const g of plan.groups) {
      const row = groupRows.find((x) => key(x.name) === key(g.name));
      if (!row) {
        const created = await rec.create<{ id: string }>("modifierGroup", {
          storeId,
          name: g.name,
          minSelect: g.min ?? 0,
          maxSelect: g.max === undefined ? null : g.max,
          allowedPrefixes: g.prefixes ?? [],
        });
        for (const [i, m] of g.modifiers.entries())
          await rec.create("modifier", { groupId: created.id, name: m.name, priceCents: m.priceCents ?? 0, inStock: m.inStock ?? true, sortOrder: i });
        groupId.set(key(g.name), created.id);
        stats.groups.added++;
        stats.modifiers.added += g.modifiers.length;
        continue;
      }
      groupId.set(key(g.name), row.id);
      let touched = false;
      const patch: Data = {};
      if (g.min !== null && g.min !== row.minSelect) patch.minSelect = g.min;
      if (g.max !== undefined && g.max !== row.maxSelect) patch.maxSelect = g.max;
      if (g.prefixes !== null && JSON.stringify(g.prefixes) !== JSON.stringify(row.allowedPrefixes)) patch.allowedPrefixes = g.prefixes;
      if (Object.keys(patch).length) {
        await rec.update("modifierGroup", row.id, patch);
        touched = true;
      }
      let nextSort = await nextSortOrder(row.modifiers);
      for (const m of g.modifiers) {
        const mod = row.modifiers.find((x) => key(x.name) === key(m.name));
        if (!mod) {
          await rec.create("modifier", { groupId: row.id, name: m.name, priceCents: m.priceCents ?? 0, inStock: m.inStock ?? true, sortOrder: nextSort++ });
          stats.modifiers.added++;
          touched = true;
          continue;
        }
        const mp: Data = {};
        if (m.priceCents !== null && m.priceCents !== mod.priceCents) mp.priceCents = m.priceCents;
        if (m.inStock !== null && m.inStock !== mod.inStock) mp.inStock = m.inStock;
        if (Object.keys(mp).length) {
          await rec.update("modifier", mod.id, mp);
          stats.modifiers.updated++;
          touched = true;
        }
      }
      if (touched) stats.groups.updated++;
    }

    // Categories, items and their group links.
    const cats = await tx.category.findMany({ where: { storeId }, include: { items: { include: { groupLinks: true } } } });
    let nextCatSort = await nextSortOrder(cats);
    const itemIdOf = new Map<string, string>(); // `${category}|${item}` keys → id
    for (const c of plan.categories) {
      let cat = cats.find((x) => key(x.name) === key(c.name));
      if (!cat) {
        const created = await rec.create<{ id: string }>("category", { storeId, name: c.name, sortOrder: nextCatSort++ });
        cat = { ...(await tx.category.findUniqueOrThrow({ where: { id: created.id } })), items: [] };
        stats.categories.added++;
      } else stats.categories.existing++;
      let nextItemSort = await nextSortOrder(cat.items);
      for (const i of c.items) {
        const timeSlotIds = i.timeSlots.map((t) => slotId.get(key(t))!);
        let row = cat.items.find((x) => key(x.name) === key(i.name));
        if (!row) {
          const created = await rec.create<{ id: string }>("item", {
            categoryId: cat.id,
            name: i.name,
            priceCents: i.priceCents,
            description: i.description,
            imageUrl: i.imageUrl,
            color: i.color,
            posName: i.posName,
            posHidden: i.posHidden ?? false,
            timeSlotIds,
            sortOrder: nextItemSort++,
          });
          row = { ...(await tx.item.findUniqueOrThrow({ where: { id: created.id } })), groupLinks: [] };
          stats.items.added++;
        } else {
          const p: Data = {};
          if (i.priceCents !== row.priceCents) p.priceCents = i.priceCents;
          if (i.description !== null && i.description !== row.description) p.description = i.description;
          if (i.imageUrl !== null && i.imageUrl !== row.imageUrl) p.imageUrl = i.imageUrl;
          if (i.color !== null && i.color !== row.color) p.color = i.color;
          if (i.posName !== null && i.posName !== row.posName) p.posName = i.posName;
          if (i.posHidden !== null && i.posHidden !== row.posHidden) p.posHidden = i.posHidden;
          if (timeSlotIds.length && JSON.stringify(timeSlotIds) !== JSON.stringify(row.timeSlotIds)) p.timeSlotIds = timeSlotIds;
          if (Object.keys(p).length) {
            await rec.update("item", row.id, p);
            stats.items.updated++;
          }
        }
        itemIdOf.set(`${key(c.name)}|${key(i.name)}`, row.id);
        let nextLinkSort = await nextSortOrder(row.groupLinks);
        for (const gName of i.groups) {
          const gid = groupId.get(key(gName))!;
          if (row.groupLinks.some((l) => l.groupId === gid)) continue;
          await rec.create("itemGroupLink", { itemId: row.id, groupId: gid, sortOrder: nextLinkSort++ });
          stats.links++;
        }
      }
    }

    // "This item only" prices / hidden modifiers (never touches the shared Modifier rows).
    for (const o of plan.overrides) {
      const itemId = itemIdOf.get(`${key(o.category)}|${key(o.item)}`)!;
      const gid = groupId.get(key(o.group))!;
      const link = await tx.itemGroupLink.findUniqueOrThrow({ where: { itemId_groupId: { itemId, groupId: gid } } });
      const mod = (await tx.modifier.findMany({ where: { groupId: gid } })).find((m) => key(m.name) === key(o.modifier))!;
      await writeModOverride(tx, rec, link.id, mod, o.hidden ? { hidden: true } : { priceCentsOverride: o.priceCents! });
      stats.overrides++;
    }
    return { stats, problems: [], notes };
  }

  function importSummary(s: ImportStats, mode: ImportMode) {
    const n = (v: number, w: string) => `${v} ${w}${v === 1 ? "" : "s"}`;
    const parts = [
      `${n(s.items.added, "item")} added${s.items.updated ? `, ${s.items.updated} updated` : ""}`,
      `${n(s.groups.added, "modifier group")} added${s.groups.updated ? `, ${s.groups.updated} updated` : ""}`,
    ];
    if (s.categories.added) parts.unshift(`${s.categories.added} new categor${s.categories.added === 1 ? "y" : "ies"}`);
    if (s.overrides) parts.push(n(s.overrides, "this-item-only change"));
    if (s.timeSlots) parts.push(n(s.timeSlots, "time slot") + " added (all day)");
    return `Imported menu from CSV (${mode === "replace" ? "replaced the whole menu" : "add & update"}): ${parts.join(", ")}`;
  }

  /** Check an import without saving anything: the same steps inside a transaction that is rolled back. */
  async function previewImport(storeId: string, plan: MenuPlan, mode: ImportMode): Promise<ImportReport | ChangeFail> {
    class Rollback extends Error {
      constructor(public report: ImportReport) {
        super("rollback");
      }
    }
    try {
      await db.$transaction(async (tx) => {
        throw new Rollback(await applyImport(tx, new Recorder(tx), storeId, plan, mode, true));
      }, { timeout: 120_000, maxWait: 10_000 });
      throw new Error("unreachable");
    } catch (e) {
      if (e instanceof Rollback) return e.report;
      if (e instanceof ChangeError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /** Import a plan into a menu as ONE change (undo puts the menu back exactly). */
  function importMenu(storeId: string, plan: MenuPlan, mode: ImportMode) {
    let report: ImportReport | null = null;
    return run(
      async (tx, rec) => {
        report = await applyImport(tx, rec, storeId, plan, mode, false);
        if (report.problems.length) throw new ChangeError(report.problems[0]);
        return { storeId, summary: importSummary(report.stats, mode), scope: "all" };
      },
      { timeout: 180_000 },
    ).then((r) => (r.ok && report ? { ...r, stats: report.stats } : r));
  }

  // ----- Menus (stores) -----
  // Creating, duplicating and deleting a whole menu are not menu edits inside a menu, so they write no
  // ChangeLog row (there is no menu yet / any more to log against). Renaming is a normal, undoable change.

  // "demo-diner" is removed on every start (prisma/bootstrap.ts), so a new menu must never get it.
  const RESERVED_STORE_IDS = new Set(["demo-diner"]);

  /** A readable, unique URL id from a menu name ("Joe's Pizza" → "joes-pizza", then "joes-pizza-2"…). */
  async function uniqueStoreId(tx: Tx, name: string) {
    const base =
      name
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
        .replace(/-+$/, "") || "menu";
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`;
      if (RESERVED_STORE_IDS.has(id)) continue;
      if (!(await tx.store.findUnique({ where: { id }, select: { id: true } }))) return id;
    }
  }

  async function checkStoreName(tx: Tx, name: string, exceptId?: string) {
    const clean = name.trim();
    if (!clean) throw new ChangeError("Name the menu.");
    if (clean.length > 80) throw new ChangeError("Keep the menu name under 80 characters.");
    const clash = await tx.store.findFirst({ where: { name: { equals: clean, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
    if (clash) throw new ChangeError(`A menu named "${clash.name}" already exists.`);
    return clean;
  }

  async function storeOp<T>(body: (tx: Tx) => Promise<T>): Promise<({ ok: true } & T) | ChangeFail> {
    try {
      return { ok: true, ...(await db.$transaction(body, { timeout: 60_000, maxWait: 10_000 })) };
    } catch (e) {
      if (e instanceof ChangeError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /** A new, empty menu (default order-screen look). */
  function createStore(name: string) {
    return storeOp(async (tx) => {
      const clean = await checkStoreName(tx, name);
      const store = await tx.store.create({ data: { id: await uniqueStoreId(tx, clean), name: clean } });
      return { storeId: store.id, summary: `Created menu "${clean}"` };
    });
  }

  function renameStore(storeId: string, name: string) {
    return run(async (tx, rec) => {
      const store = await tx.store.findUnique({ where: { id: storeId } });
      if (!store) throw new ChangeError("Menu not found.");
      const clean = await checkStoreName(tx, name, storeId);
      await rec.update("store", storeId, { name: clean });
      return { storeId, summary: `Renamed menu "${store.name}" to "${clean}"`, scope: "none" };
    });
  }

  /**
   * A full copy of a menu's working copy (categories, items, shared groups, per-item changes, layout,
   * theme, pins, time slots) under a new name. Orders, change history and published versions stay behind.
   */
  function duplicateStore(sourceId: string, name: string) {
    return storeOp(async (tx) => {
      const src = await tx.store.findUnique({ where: { id: sourceId } });
      if (!src) throw new ChangeError("Menu not found.");
      const clean = await checkStoreName(tx, name);
      const storeId = await uniqueStoreId(tx, clean);
      const raw = await loadRawSnapshot(tx, sourceId);
      const newId = new Map<string, string>();
      const remap = (id: string) => {
        let v = newId.get(id);
        if (!v) newId.set(id, (v = crypto.randomUUID()));
        return v;
      };
      const opt = (id: string | null | undefined) => (id ? remap(id) : null);
      const slots = (ids: string[] | undefined) => (ids ?? []).map(remap);
      const json = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue));
      type R = Record<string, unknown> & { id: string };
      const strip = <T extends R>(r: T, ...drop: string[]) => {
        const o: Record<string, unknown> = { ...r };
        for (const k of drop) delete o[k];
        return o;
      };

      await tx.store.create({ data: { id: storeId, name: clean, taxRatePct: src.taxRatePct, posSettings: json(src.posSettings), onlineSettings: json(src.onlineSettings) } });
      const timeSlots = (raw.timeSlots ?? []) as R[];
      if (timeSlots.length) await tx.posTimeSlot.createMany({ data: timeSlots.map((t) => ({ ...strip(t), id: remap(t.id), storeId }) as never) });

      const groups = raw.groups as (R & { modifiers: R[]; prefixPriceRules: unknown; timeSlotIds?: string[] })[];
      await tx.modifierGroup.createMany({
        data: groups.map((g) => ({ ...strip(g, "modifiers"), id: remap(g.id), storeId, prefixPriceRules: json(g.prefixPriceRules), timeSlotIds: slots(g.timeSlotIds) }) as never),
      });
      await tx.modifier.createMany({ data: groups.flatMap((g) => g.modifiers.map((m) => ({ ...strip(m), id: remap(m.id), groupId: remap(g.id) }) as never)) });

      type Cat = R & { modGroupId: string | null; timeSlotIds?: string[]; folders: R[]; shortcuts: R[]; items: (R & { groupLinks: (R & { modOverrides: R[]; extras: R[] })[] })[] };
      const cats = raw.categories as Cat[];
      await tx.category.createMany({
        data: cats.map((c) => ({ ...strip(c, "items", "folders", "shortcuts"), id: remap(c.id), storeId, modGroupId: opt(c.modGroupId), timeSlotIds: slots(c.timeSlotIds) }) as never),
      });
      await tx.gridFolder.createMany({
        data: cats.flatMap((c) => c.folders.map((f) => ({ ...strip(f), id: remap(f.id), categoryId: remap(c.id), timeSlotIds: slots(f.timeSlotIds as string[]) }) as never)),
      });
      const items = cats.flatMap((c) => c.items.map((i) => ({ c, i })));
      await tx.item.createMany({
        data: items.map(({ c, i }) => ({ ...strip(i, "groupLinks"), id: remap(i.id), categoryId: remap(c.id), folderId: opt(i.folderId as string | null), timeSlotIds: slots(i.timeSlotIds as string[]) }) as never),
      });
      await tx.gridShortcut.createMany({
        data: cats.flatMap((c) =>
          c.shortcuts.map((s) => ({ ...strip(s), id: remap(s.id), categoryId: remap(c.id), itemId: remap(s.itemId as string), folderId: opt(s.folderId as string | null), timeSlotIds: slots(s.timeSlotIds as string[]) }) as never),
        ),
      });
      const links = items.flatMap(({ i }) => i.groupLinks);
      await tx.itemGroupLink.createMany({
        data: links.map((l) => ({ ...strip(l, "modOverrides", "extras"), id: remap(l.id), itemId: remap(l.itemId as string), groupId: remap(l.groupId as string), prefixPriceRulesOverride: json(l.prefixPriceRulesOverride) }) as never),
      });
      await tx.modifierOverride.createMany({
        data: links.flatMap((l) => l.modOverrides.map((o) => ({ ...strip(o), id: remap(o.id), linkId: remap(l.id), modifierId: remap(o.modifierId as string) }) as never)),
      });
      await tx.linkExtraModifier.createMany({ data: links.flatMap((l) => l.extras.map((e) => ({ ...strip(e), id: remap(e.id), linkId: remap(l.id) }) as never)) });
      const pins = (raw.pins ?? []) as (R & { categoryId: string | null; groupId: string; timeSlotIds?: string[] })[];
      if (pins.length)
        await tx.modBarPin.createMany({ data: pins.map((p) => ({ ...strip(p), id: remap(p.id), storeId, categoryId: opt(p.categoryId), groupId: remap(p.groupId), timeSlotIds: slots(p.timeSlotIds) }) as never) });

      return { storeId, summary: `Copied "${src.name}" to "${clean}"` };
    });
  }

  /** Deletes a menu and everything in it (items, orders, history). Other menus are untouched. */
  function deleteStore(storeId: string) {
    return storeOp(async (tx) => {
      const store = await tx.store.findUnique({ where: { id: storeId } });
      if (!store) throw new ChangeError("Menu not found.");
      await tx.store.delete({ where: { id: storeId } });
      return { storeId, summary: `Deleted menu "${store.name}"` };
    });
  }

  async function undo(changeId: string): Promise<ChangeResult> {
    try {
      return await db.$transaction(async (tx) => {
        const log = await tx.changeLog.findUnique({ where: { id: changeId } });
        if (!log) throw new ChangeError("Change not found.");
        if (log.undone) throw new ChangeError("That change was already undone.");
        if (log.versionId) throw new ChangeError("Published changes can't be undone.");
        const latest = await tx.changeLog.findFirst({
          where: { storeId: log.storeId, undone: false, versionId: null },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        if (latest?.id !== log.id) throw new ChangeError("Undo the newer changes first.");

        const before = log.before as Snapshot;
        const after = log.after as Snapshot;
        // 1. Delete rows this change created (children first).
        for (const m of [...MODELS].reverse()) {
          const beforeIds = new Set((before[m] ?? []).map((r) => r.id));
          const created = (after[m] ?? []).map((r) => r.id).filter((id) => !beforeIds.has(id));
          if (created.length) await delegate(tx, m).deleteMany({ where: { id: { in: created } } });
        }
        // 2. Restore every pre-change row (parents first).
        for (const m of MODELS) {
          for (const row of before[m] ?? []) {
            await delegate(tx, m).upsert({ where: { id: row.id }, create: restorable(m, row), update: restorable(m, row) });
          }
        }
        await tx.changeLog.update({ where: { id: log.id }, data: { undone: true } });
        return { ok: true as const, changeId: log.id, summary: `Undid: ${log.summary}` };
      });
    } catch (e) {
      if (e instanceof ChangeError) return { ok: false, error: e.message };
      throw e;
    }
  }

  // ----- Publish -----

  /**
   * Snapshot the current draft as a new MenuVersion and mark every pending change as published.
   * Refused when nothing changed since the last version (the first publish is always allowed).
   */
  async function publish(storeId: string, note?: string | null): Promise<PublishResult> {
    try {
      return await db.$transaction(async (tx) => {
        const store = await tx.store.findUnique({ where: { id: storeId } });
        if (!store) throw new ChangeError("Store not found.");
        const pending = await tx.changeLog.count({ where: { storeId, versionId: null, undone: false } });
        const last = await tx.menuVersion.findFirst({ where: { storeId }, orderBy: { versionNumber: "desc" } });
        if (last && pending === 0) throw new ChangeError("Nothing to publish — there are no unpublished changes.");

        const storeInput = await loadStoreInput(tx, storeId);
        const resolved = toPublicMenu(resolveMenu(storeInput!));
        const raw = await loadRawSnapshot(tx, storeId);
        const versionNumber = (last?.versionNumber ?? 0) + 1;
        const version = await tx.menuVersion.create({
          data: {
            storeId,
            versionNumber,
            note: note?.trim() || null,
            rawSnapshot: raw as Prisma.InputJsonValue,
            resolvedSnapshot: resolved as unknown as Prisma.InputJsonValue,
          },
        });
        // Undone changes are swept into the version too, so they leave the pending list.
        await tx.changeLog.updateMany({ where: { storeId, versionId: null }, data: { versionId: version.id } });
        return { ok: true as const, versionId: version.id, versionNumber, changeCount: pending, summary: `Published version ${versionNumber} (${pending} change${pending === 1 ? "" : "s"})` };
      });
    } catch (e) {
      if (e instanceof ChangeError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /** Most recent change that `undo` would accept, if any. */
  async function latestUndoable(storeId: string) {
    return db.changeLog.findFirst({
      where: { storeId, undone: false, versionId: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  return {
    getGroupFieldConflicts,
    getModifierFieldConflicts,
    getModifierPosConflicts,
    getGroupPosConflicts,
    setGroupField,
    setModifierField,
    hideModifier,
    showModifier,
    addModifier,
    setModifierStock,
    updateExtra,
    deleteExtra,
    resetOverrides,
    detachGroup,
    linkGroup,
    assignGroup,
    combineGroups,
    copyGroupToItems,
    copyGroupsFromItem,
    setModifierItems,
    copyExtraToItems,
    copyModifierToGroups,
    unlinkGroup,
    createGroup,
    deleteGroup,
    createItem,
    updateItem,
    deleteItem,
    createCategory,
    updateCategory,
    deleteCategory,
    setBarPositions,
    setGridPositions,
    createFolder,
    updateFolder,
    deleteFolder,
    setModBarPins,
    setGroupPosSettings,
    moveLink,
    setPosSettings,
    setOnlineSettings,
    setModifierPos,
    moveModifier,
    setLinkPosHidden,
    setPinTimeSlots,
    createTimeSlot,
    updateTimeSlot,
    deleteTimeSlot,
    createShortcut,
    updateShortcut,
    deleteShortcut,
    previewImport,
    importMenu,
    createStore,
    renameStore,
    duplicateStore,
    deleteStore,
    undo,
    latestUndoable,
    publish,
  };
}

export type ChangeEngine = ReturnType<typeof createChangeEngine>;

let defaultEngine: ChangeEngine | undefined;
/** The engine bound to the app's shared Prisma client. */
export function changes(): ChangeEngine {
  return (defaultEngine ??= createChangeEngine(getPrisma()));
}
