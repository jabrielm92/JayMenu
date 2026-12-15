/**
 * Menu CSV import / export — pure (no database). Two files, see public/csv-templates/:
 *  - items.csv:     Category, Item, Price, Description, Modifier Groups, Button Name, Button Color,
 *                   Show on Order Screen, Time Slot, Image URL
 *                   (a row with no Item = "category row": its groups go on every item in the category)
 *  - modifiers.csv: Group, Modifier, Price, Min, Max, In Stock, Prefixes, Only for Item
 *                   (Only for Item = a "this item only" price, or `hide`, for one item)
 *
 * `parseMenuCsv` turns the two files into a MenuPlan plus row-numbered problems;
 * lib/menu/changes.ts `importMenu` applies a plan. `exportMenuCsv` writes a menu back out.
 */
import { formatCents, parseDollarsToCents } from "@/lib/money";
import { isPrefix, PREFIXES, type Prefix } from "@/lib/order/prefixes";
import type { ResolvedMenu, TemplateSummary } from "./resolve";

// ---------- Plain CSV ----------

/** RFC 4180 CSV → rows of cells. Handles quotes, "" escapes, commas/newlines in quotes, CRLF and a BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// ---------- Columns ----------

export const ITEM_COLUMNS = ["Category", "Item", "Price", "Description", "Modifier Groups", "Button Name", "Button Color", "Show on Order Screen", "Time Slot", "Image URL"] as const;
export const MODIFIER_COLUMNS = ["Group", "Modifier", "Price", "Min", "Max", "In Stock", "Prefixes", "Only for Item"] as const;
type ItemCol = (typeof ITEM_COLUMNS)[number];
type ModCol = (typeof MODIFIER_COLUMNS)[number];

/** Other spellings people use for the same columns (per file). */
const ITEM_ALIASES: Record<string, ItemCol> = {
  "item name": "Item",
  name: "Item",
  "category name": "Category",
  "modifier group": "Modifier Groups",
  groups: "Modifier Groups",
  "button label": "Button Name",
  "pos name": "Button Name",
  color: "Button Color",
  "button colour": "Button Color",
  "show on pos": "Show on Order Screen",
  "time slots": "Time Slot",
  image: "Image URL",
};
const MOD_ALIASES: Record<string, ModCol> = {
  "group name": "Group",
  "modifier group": "Group",
  "modifier group name": "Group",
  "modifier name": "Modifier",
  option: "Modifier",
  minimum: "Min",
  maximum: "Max",
  stock: "In Stock",
  prefix: "Prefixes",
  "only for": "Only for Item",
  item: "Only for Item",
};

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function headerMap<C extends string>(header: string[], cols: readonly C[], aliases: Record<string, C>) {
  const byName = new Map(cols.map((c) => [norm(c), c]));
  const at = new Map<C, number>();
  const unknown: string[] = [];
  header.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    const col = byName.get(n) ?? aliases[n];
    if (col && !at.has(col)) at.set(col, i);
    else if (!col) unknown.push(h.trim());
  });
  return { at, unknown };
}

// ---------- The plan ----------

export type PlanModifier = { name: string; priceCents: number | null; inStock: boolean | null };
export type PlanGroup = { name: string; min: number | null; max: number | null | undefined; prefixes: Prefix[] | null; modifiers: PlanModifier[] };
export type PlanItem = {
  name: string;
  priceCents: number;
  description: string | null;
  imageUrl: string | null;
  /** Category-row groups first, then the item's own (no repeats). */
  groups: string[];
  posName: string | null;
  color: string | null;
  posHidden: boolean | null;
  timeSlots: string[];
};
export type PlanCategory = { name: string; items: PlanItem[] };
/** A "this item only" change from modifiers.csv. */
export type PlanOverride = { category: string; item: string; group: string; modifier: string; priceCents?: number; hidden?: true };
export type MenuPlan = { categories: PlanCategory[]; groups: PlanGroup[]; overrides: PlanOverride[] };

export type CsvProblem = { file: "items" | "modifiers"; row: number | null; message: string };
export type ParsedMenu = { plan: MenuPlan; errors: CsvProblem[]; warnings: CsvProblem[] };

const YES = new Set(["yes", "y", "true", "1", "on", "x"]);
const NO = new Set(["no", "n", "false", "0", "off"]);
function yesNo(v: string): boolean | null | "bad" {
  const n = norm(v);
  if (!n) return null;
  return YES.has(n) ? true : NO.has(n) ? false : "bad";
}

const HEX = /^#?[0-9a-f]{6}$/i;
const list = (v: string) =>
  v
    .split(/[|;]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Read both files. Nothing is saved; `errors` must be empty before importing. */
export function parseMenuCsv(itemsText: string, modifiersText: string): ParsedMenu {
  const errors: CsvProblem[] = [];
  const warnings: CsvProblem[] = [];
  const plan: MenuPlan = { categories: [], groups: [], overrides: [] };

  // ----- modifiers.csv (first: items refer to its groups) -----
  const modRows = parseCsv(modifiersText);
  const groupsByName = new Map<string, PlanGroup>();
  const pendingOverrides: { row: number; group: string; modifier: string; item: string; price: string }[] = [];
  if (modRows.length === 0 || modRows[0].every((c) => !c.trim())) {
    if (modifiersText.trim()) errors.push({ file: "modifiers", row: null, message: "The modifiers file is empty." });
  } else {
    const { at, unknown } = headerMap<ModCol>(modRows[0], MODIFIER_COLUMNS, MOD_ALIASES);
    for (const need of ["Group", "Modifier"] as const) if (!at.has(need)) errors.push({ file: "modifiers", row: 1, message: `Missing the "${need}" column.` });
    if (unknown.length) warnings.push({ file: "modifiers", row: 1, message: `Ignored column${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}` });
    const firstRowOf = new Map<string, number>();
    if (at.has("Group") && at.has("Modifier"))
      modRows.slice(1).forEach((cells, i) => {
        const row = i + 2;
        const get = (c: ModCol) => (at.has(c) ? (cells[at.get(c)!] ?? "").trim() : "");
        if (cells.every((c) => !c.trim())) return;
        const groupName = get("Group");
        const modName = get("Modifier");
        const err = (message: string) => errors.push({ file: "modifiers", row, message });
        if (!groupName) return err("Group is empty.");
        if (!modName) return err("Modifier is empty.");
        const only = get("Only for Item");
        const priceText = get("Price");

        if (only) {
          pendingOverrides.push({ row, group: groupName, modifier: modName, item: only, price: priceText });
          return;
        }

        let g = groupsByName.get(norm(groupName));
        if (!g) {
          g = { name: groupName, min: null, max: undefined, prefixes: null, modifiers: [] };
          groupsByName.set(norm(groupName), g);
          plan.groups.push(g);
          firstRowOf.set(norm(groupName), row);
        }
        // Group rules: usually on the first row; a later row may repeat the same value.
        const minText = get("Min");
        if (minText) {
          const n = Number(minText);
          if (!Number.isInteger(n) || n < 0 || n > 99) err(`Min "${minText}" must be a whole number 0–99.`);
          else if (g.min !== null && g.min !== n) err(`Min for ${g.name} is already ${g.min} (row ${firstRowOf.get(norm(groupName))}).`);
          else g.min = n;
        }
        const maxText = get("Max");
        if (maxText) {
          const n = Number(maxText);
          if (!Number.isInteger(n) || n < 1 || n > 99) err(`Max "${maxText}" must be a whole number 1–99 (leave it empty for no limit).`);
          else if (g.max !== undefined && g.max !== n) err(`Max for ${g.name} is already ${g.max ?? "no limit"} (row ${firstRowOf.get(norm(groupName))}).`);
          else g.max = n;
        }
        const prefixText = get("Prefixes");
        if (prefixText) {
          const ps = list(prefixText);
          const bad = ps.filter((p) => !isPrefix(p) && !PREFIXES.some((x) => norm(x) === norm(p)));
          if (bad.length) err(`Unknown prefix${bad.length > 1 ? "es" : ""} ${bad.map((b) => `"${b}"`).join(", ")}. Use: ${PREFIXES.join(", ")}.`);
          else g.prefixes = [...new Set(ps.map((p) => PREFIXES.find((x) => norm(x) === norm(p))!))];
        }

        if (g.modifiers.some((m) => norm(m.name) === norm(modName))) return err(`${modName} is listed twice in ${g.name}.`);
        let priceCents: number | null = null;
        if (priceText) {
          if (norm(priceText) === "hide") return err(`"hide" only works with Only for Item.`);
          priceCents = parseDollarsToCents(priceText);
          if (priceCents === null) return err(`Price "${priceText}" isn't a number.`);
        }
        const stock = yesNo(get("In Stock"));
        if (stock === "bad") return err(`In Stock "${get("In Stock")}" should be yes or no.`);
        g.modifiers.push({ name: modName, priceCents, inStock: stock });
      });
    for (const g of plan.groups)
      if (g.min !== null && g.max !== undefined && g.max !== null && g.max < g.min)
        errors.push({ file: "modifiers", row: firstRowOf.get(norm(g.name)) ?? null, message: `${g.name}: Max (${g.max}) is less than Min (${g.min}).` });
  }

  // ----- items.csv -----
  const itemRows = parseCsv(itemsText);
  const catByName = new Map<string, { cat: PlanCategory; groups: string[] }>();
  const usedGroups = new Set<string>();
  if (itemRows.length === 0 || itemRows[0].every((c) => !c.trim())) {
    errors.push({ file: "items", row: null, message: "The items file is empty." });
  } else {
    const { at, unknown } = headerMap<ItemCol>(itemRows[0], ITEM_COLUMNS, ITEM_ALIASES);
    for (const need of ["Category", "Item", "Price"] as const) if (!at.has(need)) errors.push({ file: "items", row: 1, message: `Missing the "${need}" column.` });
    if (unknown.length) warnings.push({ file: "items", row: 1, message: `Ignored column${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}` });
    if (at.has("Category") && at.has("Item") && at.has("Price")) {
      const itemsSeen: { row: number; cat: PlanCategory; item: PlanItem; own: string[] }[] = [];
      itemRows.slice(1).forEach((cells, i) => {
        const row = i + 2;
        const get = (c: ItemCol) => (at.has(c) ? (cells[at.get(c)!] ?? "").trim() : "");
        if (cells.every((c) => !c.trim())) return;
        const err = (message: string) => errors.push({ file: "items", row, message });
        const catName = get("Category");
        if (!catName) return err("Category is empty.");
        let entry = catByName.get(norm(catName));
        if (!entry) {
          entry = { cat: { name: catName, items: [] }, groups: [] };
          catByName.set(norm(catName), entry);
          plan.categories.push(entry.cat);
        }
        const groups: string[] = [];
        for (const name of list(get("Modifier Groups"))) {
          const g = groupsByName.get(norm(name));
          if (!g) {
            err(`Modifier group "${name}" isn't in the modifiers file.`);
            continue;
          }
          usedGroups.add(norm(g.name));
          if (!groups.includes(g.name)) groups.push(g.name);
        }
        const itemName = get("Item");
        if (!itemName) {
          // Category row: groups for every item in the category.
          for (const g of groups) if (!entry.groups.includes(g)) entry.groups.push(g);
          return;
        }
        if (entry.cat.items.some((x) => norm(x.name) === norm(itemName))) return err(`${itemName} is listed twice in ${entry.cat.name}.`);
        const priceText = get("Price");
        const priceCents = parseDollarsToCents(priceText);
        if (!priceText) return err(`${itemName} has no price.`);
        if (priceCents === null || priceCents < 0) return err(`Price "${priceText}" isn't a number.`);
        const colorText = get("Button Color");
        if (colorText && !HEX.test(colorText)) return err(`Button Color "${colorText}" should look like #b91c1c.`);
        const show = yesNo(get("Show on Order Screen"));
        if (show === "bad") return err(`Show on Order Screen "${get("Show on Order Screen")}" should be yes or no.`);
        const image = get("Image URL");
        if (image && !/^https?:\/\/\S+$/i.test(image)) return err(`Image URL "${image}" should start with http:// or https://.`);
        const item: PlanItem = {
          name: itemName,
          priceCents,
          description: get("Description") || null,
          imageUrl: image || null,
          groups,
          posName: get("Button Name") || null,
          color: colorText ? `#${colorText.replace(/^#/, "").toLowerCase()}` : null,
          posHidden: show === null ? null : !show,
          timeSlots: list(get("Time Slot")),
        };
        entry.cat.items.push(item);
        itemsSeen.push({ row, cat: entry.cat, item, own: groups });
      });
      // Category-row groups come first on every item of the category (rows may come before or after).
      for (const s of itemsSeen) {
        const catGroups = catByName.get(norm(s.cat.name))!.groups;
        s.item.groups = [...catGroups, ...s.own.filter((g) => !catGroups.includes(g))];
      }
    }
  }
  for (const c of plan.categories) if (c.items.length === 0) warnings.push({ file: "items", row: null, message: `${c.name} has no items.` });
  for (const g of plan.groups) if (!usedGroups.has(norm(g.name))) warnings.push({ file: "modifiers", row: null, message: `${g.name} isn't used by any item (it's still added).` });

  // ----- "Only for Item" rows -----
  const allItems = plan.categories.flatMap((c) => c.items.map((item) => ({ c, item })));
  for (const o of pendingOverrides) {
    const err = (message: string) => errors.push({ file: "modifiers", row: o.row, message });
    const g = groupsByName.get(norm(o.group));
    if (!g) {
      err(`Only for Item: group "${o.group}" has no shared rows. Add ${o.group}'s modifiers without Only for Item first.`);
      continue;
    }
    const mod = g.modifiers.find((m) => norm(m.name) === norm(o.modifier));
    if (!mod) {
      err(`Only for Item: ${g.name} has no shared modifier "${o.modifier}".`);
      continue;
    }
    // "Item" or "Category > Item" (when the same name is in two categories)
    const [catPart, itemPart] = o.item.includes(">") ? o.item.split(">").map((x) => x.trim()) : [null, o.item];
    const matches = allItems.filter(({ c, item }) => norm(item.name) === norm(itemPart) && (catPart === null || norm(c.name) === norm(catPart)));
    if (matches.length === 0) {
      err(`Only for Item: no item "${o.item}" in the items file.`);
      continue;
    }
    if (matches.length > 1) {
      err(`Only for Item: "${o.item}" is in more than one category. Write it as "Category > Item".`);
      continue;
    }
    const { c, item } = matches[0];
    if (!item.groups.includes(g.name)) {
      err(`Only for Item: ${item.name} doesn't have ${g.name}. Add the group to it in the items file.`);
      continue;
    }
    const base = { category: c.name, item: item.name, group: g.name, modifier: mod.name };
    const existing = plan.overrides.find((x) => x.category === c.name && x.item === item.name && x.group === g.name && x.modifier === mod.name);
    if (existing) {
      err(`Only for Item: ${mod.name} on ${item.name} is listed twice.`);
      continue;
    }
    if (norm(o.price) === "hide") plan.overrides.push({ ...base, hidden: true });
    else {
      const p = o.price ? parseDollarsToCents(o.price) : null;
      if (p === null) {
        err(o.price ? `Price "${o.price}" isn't a number.` : `Only for Item rows need a price, or "hide".`);
        continue;
      }
      plan.overrides.push({ ...base, priceCents: p });
    }
  }
  if (!errors.length && plan.categories.length === 0) errors.push({ file: "items", row: null, message: "No items found." });
  return { plan, errors, warnings };
}

// ---------- Export ----------

const money = (cents: number) => (cents / 100).toFixed(2);

/**
 * A menu (working copy) as the two CSV files. What the CSV can't hold — this-item-only names,
 * min/max, extra modifiers, folders, grid positions — is listed in `notExported`.
 */
export function exportMenuCsv(menu: ResolvedMenu, templates: TemplateSummary[], slots: { id: string; name: string }[]) {
  const slotName = new Map(slots.map((s) => [s.id, s.name]));
  const itemName = new Map<string, string>();
  const nameCount = new Map<string, number>();
  for (const c of menu.categories) for (const i of c.items) nameCount.set(norm(i.name), (nameCount.get(norm(i.name)) ?? 0) + 1);
  for (const c of menu.categories) for (const i of c.items) itemName.set(i.id, (nameCount.get(norm(i.name)) ?? 0) > 1 ? `${c.name} > ${i.name}` : i.name);

  const items: (string | number | null)[][] = [[...ITEM_COLUMNS]];
  const notExported = new Set<string>();
  const overrideRows: (string | number | null)[][] = [];
  const exportable = new Set(templates.filter((t) => t.modifiers.length > 0).map((t) => t.id));
  if (templates.some((t) => !exportable.has(t.id))) notExported.add("modifier groups with no modifiers");
  for (const c of menu.categories) {
    if (c.items.length === 0) items.push([c.name, null, null, null, null, null, null, null, null, null]);
    for (const i of c.items) {
      items.push([
        c.name,
        i.name,
        money(i.priceCents),
        i.description,
        i.groups
          .filter((g) => exportable.has(g.groupId))
          .map((g) => templates.find((t) => t.id === g.groupId)!.name)
          .join(" | "),
        i.posName ?? null,
        i.color ?? null,
        i.posHidden ? "no" : "yes",
        (i.timeSlotIds ?? []).map((id) => slotName.get(id)).filter(Boolean).join(" | "),
        i.imageUrl,
      ]);
      for (const g of i.groups) {
        const t = templates.find((x) => x.id === g.groupId);
        if (!t || !exportable.has(t.id)) continue;
        if (g.overriddenFields.length) notExported.add("this-item-only group names / min / max");
        for (const m of g.modifiers) {
          if (m.source === "extra") notExported.add("extra modifiers added to one item");
          else if (m.overridden.includes("price")) overrideRows.push([t.name, t.modifiers.find((x) => x.id === m.modifierId)?.name ?? m.name, money(m.priceCents), null, null, null, null, itemName.get(i.id)!]);
          if (m.overridden.includes("name")) notExported.add("this-item-only modifier names");
          if (m.posOverridden.length) notExported.add("this-item-only order-screen button settings");
        }
        for (const id of g.hiddenModifierIds) {
          const tm = t.modifiers.find((x) => x.id === id);
          if (tm) overrideRows.push([t.name, tm.name, "hide", null, null, null, null, itemName.get(i.id)!]);
        }
      }
    }
  }
  if (menu.categories.some((c) => c.folders.length)) notExported.add("order-screen folders and button positions");

  const mods: (string | number | null)[][] = [[...MODIFIER_COLUMNS]];
  for (const t of templates)
    t.modifiers.forEach((m, idx) => {
      const first = idx === 0;
      mods.push([
        t.name,
        m.name,
        money(m.priceCents),
        first ? t.minSelect : null,
        first ? t.maxSelect : null,
        m.inStock ? "yes" : "no",
        first && t.allowedPrefixes.length ? t.allowedPrefixes.join(" | ") : null,
        null,
      ]);
    });
  mods.push(...overrideRows);
  return { items: toCsv(items), modifiers: toCsv(mods), notExported: [...notExported] };
}

/** "$1.50" for previews. */
export const planMoney = (cents: number | null) => (cents === null ? "—" : formatCents(cents));
