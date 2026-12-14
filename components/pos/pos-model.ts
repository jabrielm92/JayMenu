/**
 * Order-screen view of the menu: for a ticket line and a modifier group, what can be tapped and at what price.
 * A group the line's item is linked to is "attached" and uses the resolver's per-item values (overrides,
 * hidden modifiers, item-only modifiers). Any other group is "library" and uses the shared group's values.
 */
import type { ResolvedItem, TemplateSummary } from "@/lib/menu/resolve";
import type { PosData } from "@/lib/order/pos-data";
import { isPrefix, priceRules, type Prefix, type PriceRule } from "@/lib/order/prefixes";
import type { ModChoice, ModSource } from "@/lib/order/ticket";

export type PosOption = { key: string; modifierId: string | null; extraId: string | null; name: string; priceCents: number; inStock: boolean; color: string | null };

export type GroupView = {
  groupId: string;
  name: string;
  min: number;
  max: number | null;
  source: ModSource;
  type: string | null;
  allowedPrefixes: Prefix[];
  rules: Record<Prefix, PriceRule>;
  options: PosOption[];
  /** Default button color for this group's modifiers */
  color: string | null;
};

export function buildLookups(data: PosData) {
  const items = new Map<string, ResolvedItem>();
  for (const c of data.menu.categories) for (const i of c.items) items.set(i.id, i);
  const templates = new Map<string, TemplateSummary>(data.templates.map((t) => [t.id, t]));
  return { items, templates };
}
export type Lookups = ReturnType<typeof buildLookups>;

export function groupView(lk: Lookups, itemId: string | null, groupId: string): GroupView | null {
  const t = lk.templates.get(groupId);
  if (!t) return null;
  const allowedPrefixes = t.allowedPrefixes.filter(isPrefix);
  const rules = priceRules(t.prefixPriceRules);
  const attached = itemId ? lk.items.get(itemId)?.groups.find((g) => g.groupId === groupId) : undefined;
  if (attached) {
    return {
      groupId,
      name: attached.name,
      min: attached.minSelect,
      max: attached.maxSelect,
      source: "attached",
      type: t.type,
      allowedPrefixes,
      rules,
      color: t.posColor,
      options: attached.modifiers
        .filter((m) => !m.posHidden)
        .map((m) => ({
          key: m.modifierId ?? m.extraId!,
          modifierId: m.modifierId ?? null,
          extraId: m.extraId ?? null,
          // A short button name only replaces the shared name (an item's own rename wins).
          name: m.posName && !m.overridden.includes("name") ? m.posName : m.name,
          priceCents: m.priceCents,
          inStock: m.inStock,
          color: m.posColor,
        })),
    };
  }
  return {
    groupId,
    name: t.name,
    min: 0, // a group applied from the library is always optional
    max: t.maxSelect,
    source: "library",
    type: t.type,
    allowedPrefixes,
    rules,
    color: t.posColor,
    options: t.modifiers
      .filter((m) => !m.posHidden)
      .map((m) => ({ key: m.id, modifierId: m.id, extraId: null, name: m.posName || m.name, priceCents: m.priceCents, inStock: m.inStock, color: m.posColor ?? null })),
  };
}

export const choiceOf = (g: GroupView, o: PosOption): ModChoice => ({
  groupId: g.groupId,
  modifierId: o.modifierId,
  extraId: o.extraId,
  name: o.name,
  basePriceCents: o.priceCents,
  source: g.source,
  rules: g.rules,
});

/** The item's own groups, in its order, for the add-item pop-up. */
export const itemGroups = (lk: Lookups, itemId: string) =>
  (lk.items.get(itemId)?.groups ?? [])
    .filter((g) => !g.posHidden) // hidden from this item's order-screen pop-up
    .map((g) => groupView(lk, itemId, g.groupId))
    .filter((g): g is GroupView => !!g);
