/** Order-screen prefixes ("Lite Mayo", "1/2 Pepperoni") and how they change a modifier's price. Pure. */

export const PREFIXES = ["No", "Lite", "Extra", "Side", "1/2", "1/4"] as const;
export type Prefix = (typeof PREFIXES)[number];

/** Fraction prefixes group their modifiers under a $0 "1/2" / "1/4" divider line on the ticket. */
export const FRACTION_PREFIXES: readonly Prefix[] = ["1/2", "1/4"];

export const PRICE_RULES = ["free", "full", "half", "quarter", "double"] as const;
export type PriceRule = (typeof PRICE_RULES)[number];

export const PRICE_RULE_LABEL: Record<PriceRule, string> = {
  free: "$0",
  full: "Full price",
  half: "Half price",
  quarter: "Quarter price",
  double: "Double price",
};

export const DEFAULT_PRICE_RULES: Record<Prefix, PriceRule> = {
  No: "free",
  Lite: "free",
  Extra: "full",
  Side: "full",
  "1/2": "half",
  "1/4": "quarter",
};

export const isPrefix = (v: unknown): v is Prefix => typeof v === "string" && (PREFIXES as readonly string[]).includes(v);
export const isPriceRule = (v: unknown): v is PriceRule => typeof v === "string" && (PRICE_RULES as readonly string[]).includes(v);

/** A group's stored rules (JSON) merged over the defaults; unknown keys/values are ignored. */
export function priceRules(json: unknown): Record<Prefix, PriceRule> {
  const rules = { ...DEFAULT_PRICE_RULES };
  if (json && typeof json === "object")
    for (const [k, v] of Object.entries(json as Record<string, unknown>)) if (isPrefix(k) && isPriceRule(v)) rules[k] = v;
  return rules;
}

/** Only the rules that differ from the defaults (what gets stored). */
export function changedRules(rules: Partial<Record<Prefix, PriceRule>>): Partial<Record<Prefix, PriceRule>> {
  const out: Partial<Record<Prefix, PriceRule>> = {};
  for (const p of PREFIXES) if (rules[p] && rules[p] !== DEFAULT_PRICE_RULES[p]) out[p] = rules[p];
  return out;
}

/** Integer cents for a modifier with an optional prefix. */
export function prefixedPrice(baseCents: number, prefix: Prefix | null | undefined, rules: Record<Prefix, PriceRule>): number {
  if (!prefix) return baseCents;
  switch (rules[prefix]) {
    case "free":
      return 0;
    case "half":
      return Math.round(baseCents / 2);
    case "quarter":
      return Math.round(baseCents / 4);
    case "double":
      return baseCents * 2;
    default:
      return baseCents;
  }
}

/** How many parts a fraction prefix splits into ("1/2" → halves 1–2, "1/4" → quarters 1–4). */
export const PART_COUNT: Partial<Record<Prefix, number>> = { "1/2": 2, "1/4": 4 };

export const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

/** An armed prefix, with the half / quarter for fraction prefixes. */
export type Armed = { prefix: Prefix; part: number | null };

/** "Lite", "1/2" (older orders: "1st 1/2") */
export const armedLabel = (a: Armed) => (a.part ? `${ordinal(a.part)} ${a.prefix}` : a.prefix);

/**
 * Every armable button for a set of allowed prefixes, in order. Fractions are plain "1/2" / "1/4":
 * each topping prints on its own line ("1/2 Pepperoni", "1/2 Mushrooms"). `part` is only on older orders.
 */
export function armables(allowed: Iterable<string>): Armed[] {
  const set = new Set(allowed);
  return PREFIXES.filter((p) => set.has(p)).map((p) => ({ prefix: p, part: null }));
}
