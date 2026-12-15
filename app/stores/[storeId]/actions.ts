"use server";
/**
 * Server actions for the editor. Every write goes through lib/menu/changes.ts;
 * every input is validated with Zod.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guard";
import { changes, type ChangeResult, type Conflict, type ImportStats, type PublishResult } from "@/lib/menu/changes";
import { exportMenuCsv, parseMenuCsv, type CsvProblem, type MenuPlan } from "@/lib/menu/csv";
import { getEditorData } from "@/lib/menu/queries";
import { ROUNDINGS } from "@/lib/order/online";
import { PREFIXES, PRICE_RULES } from "@/lib/order/prefixes";

const id = z.string().min(1).max(64);
const cents = z.number().int().min(-1_000_000).max(10_000_000);
const name = z.string().trim().min(1, "Name is required").max(120);
const groupField = z.enum(["name", "min", "max"]);
const modField = z.enum(["name", "price", "sortOrder"]);
const scope = z.discriminatedUnion("type", [
  z.object({ type: z.literal("item"), itemId: id }),
  z.object({ type: z.literal("items"), itemIds: z.array(id).min(1) }),
  z.object({ type: z.literal("all") }),
]);
const setOpts = z.object({ resetConflicts: z.boolean().optional() }).optional();
const hex = z.string().regex(/^#[0-9a-f]{6}$/i, "Use a color like #93d6cf");

type Fail = { ok: false; error: string };

async function act<S extends z.ZodType>(
  schema: S,
  input: unknown,
  fn: (data: z.infer<S>) => Promise<ChangeResult>,
): Promise<ChangeResult> {
  await requireAdmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" } satisfies Fail;
  const result = await fn(parsed.data);
  if (result.ok) refresh();
  return result;
}

// ----- Conflict previews (read-only) -----

export async function getGroupConflictsAction(input: { groupId: string; field: "name" | "min" | "max"; value: string | number | null }): Promise<Conflict[]> {
  await requireAdmin();
  const d = z.object({ groupId: id, field: groupField, value: z.union([z.string(), z.number(), z.null()]) }).parse(input);
  return changes().getGroupFieldConflicts(d.groupId, d.field, d.value);
}

export async function getModifierConflictsAction(input: { modifierId: string; field: "name" | "price" | "sortOrder"; value: string | number }): Promise<Conflict[]> {
  await requireAdmin();
  const d = z.object({ modifierId: id, field: modField, value: z.union([z.string(), z.number()]) }).parse(input);
  return changes().getModifierFieldConflicts(d.modifierId, d.field, d.value);
}

// ----- Group & modifier edits -----

const groupValue = z.object({ field: groupField, value: z.union([z.string(), z.number(), z.null()]) }).superRefine((v, ctx) => {
  if (v.field === "name" && (typeof v.value !== "string" || !v.value.trim())) ctx.addIssue({ code: "custom", message: "Name is required" });
  if (v.field === "min" && !(typeof v.value === "number" && Number.isInteger(v.value) && v.value >= 0 && v.value <= 99)) ctx.addIssue({ code: "custom", message: "Min must be a whole number 0–99" });
  if (v.field === "max" && v.value !== null && !(typeof v.value === "number" && Number.isInteger(v.value) && v.value >= 1 && v.value <= 99)) ctx.addIssue({ code: "custom", message: "Max must be 1–99 or no limit" });
});

export async function setGroupFieldAction(input: unknown) {
  return act(z.object({ groupId: id, scope, opts: setOpts }).and(groupValue), input, (d) =>
    changes().setGroupField(d.groupId, d.field, typeof d.value === "string" ? d.value.trim() : d.value, d.scope, d.opts),
  );
}

const modValue = z.discriminatedUnion("field", [
  z.object({ field: z.literal("name"), value: name }),
  z.object({ field: z.literal("price"), value: cents }),
  z.object({ field: z.literal("sortOrder"), value: z.number().int().min(-1000).max(100000) }),
]);

export async function setModifierFieldAction(input: unknown) {
  return act(z.object({ modifierId: id, scope, opts: setOpts }).and(modValue), input, (d) =>
    changes().setModifierField(d.modifierId, d.field, d.value, d.scope, d.opts),
  );
}

export async function hideModifierAction(input: unknown) {
  return act(z.object({ modifierId: id, scope }), input, (d) => changes().hideModifier(d.modifierId, d.scope));
}

export async function showModifierAction(input: unknown) {
  return act(z.object({ modifierId: id, scope }), input, (d) => changes().showModifier(d.modifierId, d.scope));
}

export async function addModifierAction(input: unknown) {
  return act(z.object({ groupId: id, name, priceCents: cents, scope }), input, (d) =>
    changes().addModifier(d.groupId, { name: d.name, priceCents: d.priceCents }, d.scope),
  );
}

export async function setModifierStockAction(input: unknown) {
  return act(z.object({ modifierId: id, inStock: z.boolean() }), input, (d) => changes().setModifierStock(d.modifierId, d.inStock));
}

export async function updateExtraAction(input: unknown) {
  return act(
    z.object({
      extraId: id,
      patch: z.object({
        name: name.optional(),
        priceCents: cents.optional(),
        inStock: z.boolean().optional(),
        sortOrder: z.number().int().optional(),
        posName: z.string().trim().max(40).nullable().optional(),
        posColor: hex.nullable().optional(),
        posHidden: z.boolean().optional(),
      }),
    }),
    input,
    (d) => changes().updateExtra(d.extraId, d.patch),
  );
}

export async function deleteExtraAction(input: unknown) {
  return act(z.object({ extraId: id }), input, (d) => changes().deleteExtra(d.extraId));
}

// ----- Reset / detach / link -----

const resetTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("group"), field: groupField }),
  z.object({ kind: z.literal("modifier"), modifierId: id, field: z.enum(["name", "price", "sortOrder", "hidden", "posName", "posColor", "posHidden"]).optional() }),
  z.object({ kind: z.literal("pos"), field: z.enum(["prefixes", "prefixRules", "posColor"]) }),
  z.object({ kind: z.literal("extras") }),
]);

export async function resetOverridesAction(input: unknown) {
  return act(z.object({ linkId: id, targets: z.array(resetTarget).optional() }), input, (d) => changes().resetOverrides(d.linkId, d.targets));
}

export async function detachGroupAction(input: unknown) {
  return act(z.object({ linkId: id }), input, (d) => changes().detachGroup(d.linkId));
}

export async function linkGroupAction(input: unknown) {
  return act(z.object({ itemIds: z.array(id).min(1), groupId: id }), input, (d) => changes().linkGroup(d.itemIds, d.groupId));
}

const assignTarget = z.object({ itemIds: z.array(id).max(1000), categoryIds: z.array(id).max(200) });

export async function assignGroupAction(input: unknown) {
  return act(z.object({ groupId: id, target: assignTarget, fromLinkId: id.optional() }), input, (d) =>
    changes().assignGroup(d.groupId, d.target, { fromLinkId: d.fromLinkId }),
  );
}

export async function combineGroupsAction(input: unknown) {
  return act(
    z.object({
      storeId: id,
      groupIds: z.array(id).min(2).max(20),
      name,
      minSelect: z.number().int().min(0).max(99),
      maxSelect: z.number().int().min(1).max(99).nullable(),
      target: assignTarget,
      replace: z.boolean(),
    }),
    input,
    (d) => changes().combineGroups(d.storeId, d),
  );
}

export async function unlinkGroupAction(input: unknown) {
  return act(z.object({ linkId: id }), input, (d) => changes().unlinkGroup(d.linkId));
}

// ----- Copy to / copy from -----

export async function copyGroupsFromItemAction(input: unknown) {
  return act(
    z.object({ sourceItemId: id, targetItemId: id, groupIds: z.array(id).min(1).max(100), includeChanges: z.boolean() }),
    input,
    (d) => changes().copyGroupsFromItem(d.sourceItemId, d.targetItemId, d.groupIds, { includeChanges: d.includeChanges }),
  );
}

export async function setModifierItemsAction(input: unknown) {
  return act(z.object({ modifierId: id, itemIds: z.array(id).max(500) }), input, (d) => changes().setModifierItems(d.modifierId, d.itemIds));
}

export async function copyExtraToItemsAction(input: unknown) {
  return act(z.object({ extraId: id, itemIds: z.array(id).min(1).max(500) }), input, (d) => changes().copyExtraToItems(d.extraId, d.itemIds));
}

export async function copyModifierToGroupsAction(input: unknown) {
  return act(
    z.object({
      source: z.union([z.object({ modifierId: id }), z.object({ extraId: id })]),
      targets: z.array(z.object({ itemId: id, groupId: id })).min(1).max(500),
      mode: z.enum(["items", "groups"]),
    }),
    input,
    (d) => changes().copyModifierToGroups(d.source, d.targets, d.mode),
  );
}

export async function createGroupAction(input: unknown) {
  return act(
    z.object({
      storeId: id,
      name,
      minSelect: z.number().int().min(0).max(99),
      maxSelect: z.number().int().min(1).max(99).nullable(),
      modifiers: z.array(z.object({ name, priceCents: cents })).max(100).optional(),
      linkToItemId: id.optional(),
    }),
    input,
    (d) => changes().createGroup(d.storeId, d, d.linkToItemId),
  );
}

export async function deleteGroupAction(input: unknown) {
  return act(z.object({ groupId: id }), input, (d) => changes().deleteGroup(d.groupId));
}

// ----- Items & categories -----

const itemPatch = z.object({
  name: name.optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  taxable: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  imageUrl: z.union([z.url().max(2000), z.null()]).optional(),
  sortOrder: z.number().int().optional(),
  categoryId: id.optional(),
  color: hex.nullable().optional(),
  folderId: id.nullable().optional(),
  posHidden: z.boolean().optional(),
  posName: z.string().trim().max(40).nullable().optional(),
  posPopup: z.enum(["always", "required", "never"]).optional(),
  timeSlotIds: z.array(id).max(20).optional(),
});

export async function createItemAction(input: unknown) {
  return act(z.object({ categoryId: id, name, priceCents: z.number().int().min(0).max(10_000_000) }), input, (d) =>
    changes().createItem(d.categoryId, { name: d.name, priceCents: d.priceCents }),
  );
}

export async function updateItemAction(input: unknown) {
  return act(z.object({ itemId: id, patch: itemPatch }), input, (d) => changes().updateItem(d.itemId, d.patch));
}

export async function deleteItemAction(input: unknown) {
  return act(z.object({ itemId: id }), input, (d) => changes().deleteItem(d.itemId));
}

export async function createCategoryAction(input: unknown) {
  return act(z.object({ storeId: id, name }), input, (d) => changes().createCategory(d.storeId, { name: d.name }));
}

export async function updateCategoryAction(input: unknown) {
  return act(
    z.object({
      categoryId: id,
      patch: z.object({
        name: name.optional(),
        description: z.string().trim().max(1000).nullable().optional(),
        isActive: z.boolean().optional(),
        sortOrder: z.number().int().optional(),
        color: hex.nullable().optional(),
        modGroupId: id.nullable().optional(),
        gridCols: z.number().int().min(3).max(10).nullable().optional(),
        posHidden: z.boolean().optional(),
        posName: z.string().trim().max(40).nullable().optional(),
        timeSlotIds: z.array(id).max(20).optional(),
      }),
    }),
    input,
    (d) => changes().updateCategory(d.categoryId, d.patch),
  );
}

export async function deleteCategoryAction(input: unknown) {
  return act(z.object({ categoryId: id }), input, (d) => changes().deleteCategory(d.categoryId));
}

// ----- Undo -----

export async function undoAction(input: unknown) {
  return act(z.object({ changeId: id }), input, (d) => changes().undo(d.changeId));
}

// ----- Publish -----

export async function publishAction(input: unknown): Promise<PublishResult> {
  await requireAdmin();
  const parsed = z.object({ storeId: id, note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const result = await changes().publish(parsed.data.storeId, parsed.data.note);
  if (result.ok) refresh();
  return result;
}

// ----- Order-screen (POS) layout -----

const pos = z.number().int().min(1).max(99).nullable();

export async function setBarPositionsAction(input: unknown) {
  return act(z.object({ storeId: id, cells: z.array(z.object({ categoryId: id, row: pos, col: pos })).min(1).max(50) }), input, (d) =>
    changes().setBarPositions(d.storeId, d.cells),
  );
}

export async function setGridPositionsAction(input: unknown) {
  return act(
    z.object({ categoryId: id, cells: z.array(z.object({ kind: z.enum(["item", "folder", "shortcut"]), id, row: pos, col: pos })).min(1).max(300) }),
    input,
    (d) => changes().setGridPositions(d.categoryId, d.cells),
  );
}

export async function createFolderAction(input: unknown) {
  return act(z.object({ categoryId: id, name }), input, (d) => changes().createFolder(d.categoryId, d.name));
}

export async function updateFolderAction(input: unknown) {
  return act(z.object({ folderId: id, patch: z.object({ name: name.optional(), color: hex.nullable().optional(), posHidden: z.boolean().optional(), timeSlotIds: z.array(id).max(20).optional() }) }), input, (d) =>
    changes().updateFolder(d.folderId, d.patch),
  );
}

export async function deleteFolderAction(input: unknown) {
  return act(z.object({ folderId: id }), input, (d) => changes().deleteFolder(d.folderId));
}

export async function setModBarPinsAction(input: unknown) {
  return act(z.object({ storeId: id, categoryId: id.nullable(), groupIds: z.array(id).max(30) }), input, (d) =>
    changes().setModBarPins(d.storeId, d.categoryId, d.groupIds),
  );
}

export async function setGroupPosSettingsAction(input: unknown) {
  return act(
    z.object({
      groupId: id,
      patch: z.object({
        type: z.string().trim().max(40).nullable().optional(),
        allowedPrefixes: z.array(z.enum(PREFIXES)).max(6).optional(),
        prefixPriceRules: z.partialRecord(z.enum(PREFIXES), z.enum(PRICE_RULES)).nullable().optional(),
        posHidden: z.boolean().optional(),
        posColor: hex.nullable().optional(),
        timeSlotIds: z.array(id).max(20).optional(),
      }),
      scope: scope.optional(),
      opts: setOpts,
    }),
    input,
    (d) => changes().setGroupPosSettings(d.groupId, d.patch, d.scope, d.opts),
  );
}

export async function setPosSettingsAction(input: unknown) {
  return act(
    z.object({
      storeId: id,
      patch: z.object({
        background: hex.optional(),
        itemColor: hex.optional(),
        categoryColor: hex.optional(),
        folderColor: hex.optional(),
        modifierColor: hex.optional(),
        accentColor: hex.optional(),
        textSize: z.enum(["sm", "md", "lg"]).optional(),
        barRows: z.number().int().min(1).max(6).optional(),
        barCols: z.number().int().min(3).max(10).optional(),
        barPosition: z.enum(["bottom", "top"]).optional(),
        gridCols: z.number().int().min(3).max(10).optional(),
      }),
    }),
    input,
    (d) => changes().setPosSettings(d.storeId, d.patch),
  );
}

export async function moveLinkAction(input: unknown) {
  return act(z.object({ linkId: id, direction: z.enum(["up", "down"]) }), input, (d) => changes().moveLink(d.linkId, d.direction));
}

export async function setModifierPosAction(input: unknown) {
  return act(
    z.object({
      modifierId: id,
      patch: z.object({ posName: z.string().trim().max(40).nullable().optional(), posColor: hex.nullable().optional(), posHidden: z.boolean().optional() }),
      scope: scope.optional(),
      opts: setOpts,
    }),
    input,
    (d) => changes().setModifierPos(d.modifierId, d.patch, d.scope, d.opts),
  );
}

export async function moveModifierAction(input: unknown) {
  return act(z.object({ modifierId: id, direction: z.enum(["up", "down"]) }), input, (d) => changes().moveModifier(d.modifierId, d.direction));
}

export async function setLinkPosHiddenAction(input: unknown) {
  return act(z.object({ linkId: id, posHidden: z.boolean() }), input, (d) => changes().setLinkPosHidden(d.linkId, d.posHidden));
}

export async function setPinTimeSlotsAction(input: unknown) {
  return act(z.object({ pinId: id, timeSlotIds: z.array(id).max(20) }), input, (d) => changes().setPinTimeSlots(d.pinId, d.timeSlotIds));
}

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use times like 06:00");
const slot = z.object({ name, days: z.array(z.number().int().min(0).max(6)).min(1).max(7), start: hhmm, end: hhmm });

export async function createTimeSlotAction(input: unknown) {
  return act(z.object({ storeId: id, slot }), input, (d) => changes().createTimeSlot(d.storeId, d.slot));
}

export async function updateTimeSlotAction(input: unknown) {
  return act(z.object({ slotId: id, patch: slot.partial() }), input, (d) => changes().updateTimeSlot(d.slotId, d.patch));
}

export async function deleteTimeSlotAction(input: unknown) {
  return act(z.object({ slotId: id }), input, (d) => changes().deleteTimeSlot(d.slotId));
}

export async function createShortcutAction(input: unknown) {
  return act(z.object({ categoryId: id, itemId: id, folderId: id.nullable().optional() }), input, (d) => changes().createShortcut(d.categoryId, d.itemId, d.folderId ?? null));
}

export async function updateShortcutAction(input: unknown) {
  return act(
    z.object({ shortcutId: id, patch: z.object({ color: hex.nullable().optional(), posHidden: z.boolean().optional(), timeSlotIds: z.array(id).max(20).optional(), folderId: id.nullable().optional() }) }),
    input,
    (d) => changes().updateShortcut(d.shortcutId, d.patch),
  );
}

export async function deleteShortcutAction(input: unknown) {
  return act(z.object({ shortcutId: id }), input, (d) => changes().deleteShortcut(d.shortcutId));
}

// ----- Order-screen conflicts (for the Scope Prompt's "All linked items") -----

export async function getModifierPosConflictsAction(input: unknown) {
  await requireAdmin();
  const d = z
    .object({ modifierId: id, field: z.enum(["posName", "posColor", "posHidden"]), value: z.union([z.string().max(40), z.boolean()]).nullable() })
    .parse(input);
  return changes().getModifierPosConflicts(d.modifierId, d.field, d.value);
}

export async function getGroupPosConflictsAction(input: unknown) {
  await requireAdmin();
  const d = z
    .object({
      groupId: id,
      field: z.enum(["prefixes", "prefixRules", "posColor"]),
      value: z.union([z.array(z.enum(PREFIXES)).max(6), z.partialRecord(z.enum(PREFIXES), z.enum(PRICE_RULES)), hex]).nullable(),
    })
    .parse(input);
  return changes().getGroupPosConflicts(d.groupId, d.field, d.value);
}

// ----- CSV import / export -----

const csvInput = z.object({
  storeId: id,
  items: z.string().max(2_000_000, "The items file is too big (2 MB max)."),
  modifiers: z.string().max(2_000_000, "The modifiers file is too big (2 MB max)."),
  mode: z.enum(["merge", "replace"]),
});

export type ImportCheckResult =
  | { ok: true; errors: CsvProblem[]; warnings: CsvProblem[]; problems: string[]; notes: string[]; stats: ImportStats | null; plan: MenuPlan }
  | Fail;

/** Read and check both files, then dry-run the import (nothing is saved). */
export async function checkImportAction(input: unknown): Promise<ImportCheckResult> {
  await requireAdmin();
  const parsed = csvInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const d = parsed.data;
  const { plan, errors, warnings } = parseMenuCsv(d.items, d.modifiers);
  if (errors.length) return { ok: true, errors, warnings, problems: [], notes: [], stats: null, plan };
  const report = await changes().previewImport(d.storeId, plan, d.mode);
  if ("ok" in report) return report;
  return { ok: true, errors, warnings, problems: report.problems, notes: report.notes, stats: report.stats, plan };
}

export async function importMenuAction(input: unknown) {
  return act(csvInput, input, async (d) => {
    const { plan, errors } = parseMenuCsv(d.items, d.modifiers);
    if (errors.length) return { ok: false, error: `Fix the files first (${errors.length} problem${errors.length === 1 ? "" : "s"}).` };
    return changes().importMenu(d.storeId, plan, d.mode);
  });
}

/** The menu's working copy as the two CSV files. */
export async function exportMenuAction(input: unknown) {
  await requireAdmin();
  const d = z.object({ storeId: id }).parse(input);
  const data = await getEditorData(d.storeId);
  if (!data) return { ok: false as const, error: "Menu not found." };
  return { ok: true as const, storeName: data.storeName, ...exportMenuCsv(data.menu, data.templates, data.timeSlots) };
}

// ----- Online ordering (website / delivery apps) -----

export async function setOnlineSettingsAction(input: unknown) {
  return act(
    z.object({
      storeId: id,
      patch: z.object({ markupPct: z.number().min(0).max(100).optional(), rounding: z.enum(ROUNDINGS).optional(), choices: z.boolean().optional() }),
    }),
    input,
    (d) => changes().setOnlineSettings(d.storeId, d.patch),
  );
}
