/**
 * Online ordering (website + delivery apps via Foodhub) — pure.
 *
 * Delivery apps have no prefix bar, so the in-store Mod Bar setup is translated into choices
 * INSIDE each modifier (one toppings list, no extra groups to maintain):
 *  - a group that allows "1/2"         → every topping gets  Where: Whole · Left half · Right half
 *  - a group that allows Lite/Extra/Side → every topping gets  How much: Light · Regular · Extra · On the side
 * Prices follow the same prefix price rules as the register (lib/order/prefixes.ts), on top of the
 * menu's online markup. An online selection maps back to the register's ticket wording
 * ("1/2 Pepperoni (L)", "Extra Cheese"), so the kitchen reads one format.
 */
import { PREFIXES, priceRules, type Prefix, type PriceRule } from "./prefixes";
import type { ResolvedMenu } from "@/lib/menu/resolve";
import { toCustomerMenu } from "@/lib/menu/resolve";

// ---------- Settings ----------

export const ROUNDINGS = ["none", "x9", "49-99", "99"] as const;
export type Rounding = (typeof ROUNDINGS)[number];
export const ROUNDING_LABEL: Record<Rounding, string> = {
  none: "No rounding",
  x9: "Up to the next …9 (8.43 → 8.49)",
  "49-99": "Up to .49 or .99 (8.12 → 8.49)",
  "99": "Up to .99 (8.12 → 8.99)",
};

export type OnlineSettings = {
  /** Online price increase over in-store, in percent (0–100). Covers delivery-app fees. */
  markupPct: number;
  /** Item prices only; add-on prices are rounded up to the next 5¢. */
  rounding: Rounding;
  /** Build Where / How much choices from the Mod Bar prefixes. */
  choices: boolean;
};

export const DEFAULT_ONLINE_SETTINGS: OnlineSettings = { markupPct: 0, rounding: "none", choices: true };

export function readOnlineSettings(json: unknown): OnlineSettings {
  const s = { ...DEFAULT_ONLINE_SETTINGS };
  if (!json || typeof json !== "object") return s;
  const j = json as Record<string, unknown>;
  if (typeof j.markupPct === "number" && Number.isFinite(j.markupPct) && j.markupPct >= 0 && j.markupPct <= 100) s.markupPct = Math.round(j.markupPct * 10) / 10;
  if (typeof j.rounding === "string" && (ROUNDINGS as readonly string[]).includes(j.rounding)) s.rounding = j.rounding as Rounding;
  if (typeof j.choices === "boolean") s.choices = j.choices;
  return s;
}

// ---------- Prices ----------

function roundUp(cents: number, rounding: Rounding): number {
  if (cents <= 0 || rounding === "none") return cents;
  const dollars = Math.floor(cents / 100);
  const c = cents % 100;
  if (rounding === "99") return dollars * 100 + 99;
  if (rounding === "49-99") return c <= 49 ? dollars * 100 + 49 : dollars * 100 + 99;
  // x9: next price ending in 9
  return cents % 10 === 9 ? cents : cents + ((9 - (cents % 10) + 10) % 10);
}

/** In-store price → online price. Items get the rounding; add-ons go up to the next 5¢. Free stays free. */
export function onlinePrice(cents: number, s: OnlineSettings, kind: "item" | "addon"): number {
  if (cents <= 0 || s.markupPct === 0) return kind === "item" ? roundUp(cents, s.rounding) : cents;
  const raised = Math.ceil((cents * (100 + s.markupPct)) / 100);
  return kind === "item" ? roundUp(raised, s.rounding) : Math.ceil(raised / 5) * 5;
}

const FACTOR: Record<PriceRule, number> = { free: 0, full: 1, half: 0.5, quarter: 0.25, double: 2 };

// ---------- Choices ----------

export type Placement = "whole" | "left" | "right";
export type Amount = "light" | "regular" | "extra" | "side";
export type OnlineChoice<K extends string> = { key: K; label: string; /** price of the topping with only this choice */ priceCents: number };

export type OnlineOption = {
  id: string;
  name: string;
  priceCents: number;
  /** Where on the item (pizza halves). Missing = whole only. */
  placement?: OnlineChoice<Placement>[];
  /** How much. Missing = regular only. */
  amount?: OnlineChoice<Amount>[];
};
export type OnlineGroup = { id: string; name: string; minSelect: number; maxSelect: number | null; options: OnlineOption[]; rules: Partial<Record<Prefix, PriceRule>> };
export type OnlineItem = { id: string; name: string; description: string | null; priceCents: number; inStorePriceCents: number; imageUrl: string | null; modifierGroups: OnlineGroup[] };
export type OnlineMenu = { storeId: string; storeName: string; channel: "online"; settings: OnlineSettings; categories: { id: string; name: string; description: string | null; items: OnlineItem[] }[] };

const AMOUNT_PREFIX: Record<Exclude<Amount, "regular">, Prefix> = { light: "Lite", extra: "Extra", side: "Side" };
const AMOUNT_LABEL: Record<Amount, string> = { light: "Light", regular: "Regular", extra: "Extra", side: "On the side" };
const PLACEMENT_LABEL: Record<Placement, string> = { whole: "Whole", left: "Left half", right: "Right half" };

/** Price of one topping with a placement and amount (same rules as the register's prefixes). */
export function choicePrice(baseCents: number, rules: Record<Prefix, PriceRule>, placement: Placement = "whole", amount: Amount = "regular"): number {
  const a = amount === "regular" ? 1 : FACTOR[rules[AMOUNT_PREFIX[amount]]];
  const p = placement === "whole" ? 1 : FACTOR[rules["1/2"]];
  return Math.round(baseCents * a * p);
}

/** Choices a group's modifiers get online, from the group's allowed Mod Bar prefixes. */
export function choicesFor(allowed: readonly string[]): { placement: Placement[] | null; amount: Amount[] | null } {
  const has = (p: Prefix) => allowed.includes(p);
  const amount: Amount[] = ["regular"];
  if (has("Lite")) amount.unshift("light");
  if (has("Extra")) amount.push("extra");
  if (has("Side")) amount.push("side");
  return { placement: has("1/2") ? ["whole", "left", "right"] : null, amount: amount.length > 1 ? amount : null };
}

/** The menu as customers see it online (website and delivery apps). */
export function toOnlineMenu(menu: ResolvedMenu, settings: OnlineSettings): OnlineMenu {
  const customer = toCustomerMenu(menu);
  return {
    storeId: customer.storeId,
    storeName: customer.storeName,
    channel: "online",
    settings,
    categories: customer.categories.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      items: c.items.map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description,
        priceCents: onlinePrice(i.priceCents, settings, "item"),
        inStorePriceCents: i.priceCents,
        imageUrl: i.imageUrl,
        modifierGroups: i.groups.map((g) => {
          const rules = priceRules(g.prefixPriceRules);
          const allowed = g.allowedPrefixes.filter((p): p is Prefix => (PREFIXES as readonly string[]).includes(p));
          const ch = settings.choices ? choicesFor(allowed) : { placement: null, amount: null };
          return {
            id: g.groupId,
            name: g.name,
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            rules: Object.fromEntries(allowed.map((p) => [p, rules[p]])),
            options: g.modifiers.map((m) => {
              const base = onlinePrice(m.priceCents, settings, "addon");
              const o: OnlineOption = { id: (m.modifierId ?? m.extraId)!, name: m.name, priceCents: base };
              if (ch.placement) o.placement = ch.placement.map((k) => ({ key: k, label: PLACEMENT_LABEL[k], priceCents: choicePrice(base, rules, k) }));
              if (ch.amount) o.amount = ch.amount.map((k) => ({ key: k, label: AMOUNT_LABEL[k], priceCents: choicePrice(base, rules, "whole", k) }));
              return o;
            }),
          };
        }),
      })),
    })),
  };
}

// ---------- Orders back to the kitchen ----------

export type OnlineSelection = { name: string; placement?: Placement; amount?: Amount };

/** How the register's ticket words an online pick: "Pepperoni", "Extra Cheese", "1/2 Pepperoni (L)". */
export function ticketWording(sel: OnlineSelection): string {
  const amount = sel.amount && sel.amount !== "regular" ? `${AMOUNT_PREFIX[sel.amount]} ` : "";
  if (sel.placement === "left" || sel.placement === "right") return `1/2 ${amount}${sel.name} (${sel.placement === "left" ? "L" : "R"})`;
  return `${amount}${sel.name}`;
}
