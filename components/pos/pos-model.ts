/**
 * Order-screen view of the menu: for a ticket line and a modifier group, what can be tapped and at what price.
 * A group the line's item is linked to is "attached" and uses the resolver's per-item values: the same
 * shared → this-item-only model as the menu editor (name, price, hidden, item-only modifiers, and the
 * order-screen settings: button names / colors / show, prefixes, prefix prices, group color).
 * Any other group is an "add-on" from the Modifier Library and uses the shared group's values.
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
  const attached = itemId ? lk.items.get(itemId)?.groups.find((g) => g.groupId === groupId) : undefined;
  if (attached) {
    return {
      groupId,
      name: attached.name,
      min: attached.minSelect,
      max: attached.maxSelect,
      source: "attached",
      type: t.type,
      allowedPrefixes: attached.allowedPrefixes.filter(isPrefix),
      rules: priceRules(attached.prefixPriceRules),
      color: attached.posColor,
      options: attached.modifiers
        .filter((m) => !m.posHidden)
        .map((m) => ({
          key: m.modifierId ?? m.extraId!,
          modifierId: m.modifierId ?? null,
          extraId: m.extraId ?? null,
          name: buttonName(m),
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
    allowedPrefixes: t.allowedPrefixes.filter(isPrefix),
    rules: priceRules(t.prefixPriceRules),
    color: t.posColor,
    options: t.modifiers
      .filter((m) => !m.posHidden)
      .map((m) => ({ key: m.id, modifierId: m.id, extraId: null, name: m.posName || m.name, priceCents: m.priceCents, inStock: m.inStock, color: m.posColor ?? null })),
  };
}

/**
 * The label on a modifier's button. This item's own button name wins; a shared button name is used
 * unless the item renamed the modifier (then the item's name, which is more specific, wins).
 */
export function buttonName(m: ResolvedItem["groups"][number]["modifiers"][number]): string {
  if (m.posOverridden.includes("posName") && m.posName) return m.posName;
  if (m.posName && !m.overridden.includes("name")) return m.posName;
  return m.name;
}

export const choiceOf = (g: GroupView, o: PosOption): ModChoice => ({
  groupId: g.groupId,
  groupName: g.name,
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
