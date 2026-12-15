/**
 * Order-screen ticket logic. Pure functions on plain data (no React, no DB), so they're easy to test.
 * A ticket is a list of item lines; each line has modifier rows. Half / quarter toppings print one per
 * line with their position ("1st 1/2 Pepperoni", "2nd 1/2 Mushrooms") and are kept together by position.
 */
import { armedLabel, FRACTION_PREFIXES, prefixedPrice, type Armed, type Prefix, type PriceRule } from "./prefixes";

export type ModSource = "attached" | "library";

export type TicketMod = {
  id: string;
  kind: "modifier" | "divider";
  /** Modifier name (no prefix); for a divider, the fraction ("1/2"). */
  name: string;
  prefix: Prefix | null;
  priceCents: number;
  source: ModSource;
  groupId: string | null;
  modifierId: string | null;
  extraId: string | null;
  /** Legacy (older saved orders): the "1/2 with" divider row this sat under. New tickets don't use dividers. */
  parentDividerId: string | null;
  /** Half (1–2) or quarter (1–4) — older orders only; new "1/2" toppings print as "1/2 Pepperoni". */
  part: number | null;
  /** Modifier group heading printed above this modifier ("Pizza Toppings"). */
  groupName?: string | null;
};

export type TicketLine = {
  id: string;
  itemId: string;
  name: string;
  unitPriceCents: number;
  qty: number;
  mods: TicketMod[];
  /** Category heading printed above the item ("Pizza"). */
  categoryName?: string | null;
};
export type Ticket = { lines: TicketLine[]; selectedLineId: string | null };

/** A modifier the user can tap, with everything needed to price it. */
export type ModChoice = {
  groupId: string;
  groupName?: string | null;
  modifierId: string | null;
  extraId: string | null;
  name: string;
  basePriceCents: number;
  source: ModSource;
  rules: Record<Prefix, PriceRule>;
};

export type IdGen = () => string;

export const emptyTicket = (): Ticket => ({ lines: [], selectedLineId: null });

export function addLine(t: Ticket, item: { id: string; name: string; priceCents: number; categoryName?: string | null }, newId: IdGen): Ticket {
  const line: TicketLine = { id: newId(), itemId: item.id, name: item.name, unitPriceCents: item.priceCents, qty: 1, mods: [], categoryName: item.categoryName ?? null };
  return { lines: [...t.lines, line], selectedLineId: line.id };
}

export const selectLine = (t: Ticket, lineId: string): Ticket => ({ ...t, selectedLineId: lineId });

export function removeLine(t: Ticket, lineId: string): Ticket {
  const lines = t.lines.filter((l) => l.id !== lineId);
  const selectedLineId = t.selectedLineId === lineId ? (lines.at(-1)?.id ?? null) : t.selectedLineId;
  return { lines, selectedLineId };
}

export const replaceLine = (t: Ticket, line: TicketLine): Ticket => ({ ...t, lines: t.lines.map((l) => (l.id === line.id ? line : l)) });

/** What the ticket prints for a modifier row, e.g. "Lite Mayo", "1/2 Pepperoni". */
export function modLabel(m: TicketMod): string {
  if (m.kind === "divider") return m.name;
  if (!m.prefix) return m.name;
  return `${armedLabel({ prefix: m.prefix, part: m.part })} ${m.name}`;
}

/** Whole modifiers keep their order; then 1/2 toppings, then 1/4 toppings (each on its own line). */
function arrange(mods: TicketMod[]): TicketMod[] {
  const rank = (m: TicketMod) => (m.prefix && FRACTION_PREFIXES.includes(m.prefix) ? (m.prefix === "1/2" ? 10 : 20) + (m.part ?? 0) : 0);
  return mods.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map((x) => x.m);
}

const sameChoice = (m: TicketMod, c: ModChoice) =>
  m.kind === "modifier" && m.groupId === c.groupId && (c.modifierId ? m.modifierId === c.modifierId : m.extraId === c.extraId);

/** Modifier rows (not dividers) on a line for a group. */
export const countInGroup = (line: TicketLine, groupId: string) => line.mods.filter((m) => m.kind === "modifier" && m.groupId === groupId).length;

export const hasChoice = (line: TicketLine, c: ModChoice) => line.mods.some((m) => sameChoice(m, c));

/** Remove a row. Removing a divider removes what's under it; an emptied divider goes too. */
export function removeMod(line: TicketLine, modId: string): TicketLine {
  const target = line.mods.find((m) => m.id === modId);
  if (!target) return line;
  let mods = line.mods.filter((m) => m.id !== modId && m.parentDividerId !== modId);
  if (target.parentDividerId && !mods.some((m) => m.parentDividerId === target.parentDividerId))
    mods = mods.filter((m) => m.id !== target.parentDividerId);
  return { ...line, mods };
}

export type ApplyResult = { line: TicketLine; ok: true } | { line: TicketLine; ok: false; reason: string };

/**
 * Tap a modifier on a line with an optional armed prefix. Tapping one that's already there with the
 * same prefix removes it; with a different prefix it's replaced (e.g. "Mayo" → "Lite Mayo").
 * `max` is the group's max picks (null = no limit).
 */
export function toggleMod(line: TicketLine, c: ModChoice, armed: Armed | null, max: number | null, newId: IdGen): ApplyResult {
  const prefix = armed?.prefix ?? null;
  const part = armed?.part ?? null;
  const existing = line.mods.find((m) => sameChoice(m, c));
  if (existing && existing.prefix === prefix && existing.part === part) return { line: removeMod(line, existing.id), ok: true };
  const base = existing ? removeMod(line, existing.id) : line;
  if (!existing && max !== null && countInGroup(line, c.groupId) >= max) return { line, ok: false, reason: `Up to ${max} — remove one first` };

  const mod: TicketMod = {
    id: newId(),
    kind: "modifier",
    name: c.name,
    prefix,
    priceCents: prefixedPrice(c.basePriceCents, prefix, c.rules),
    source: c.source,
    groupId: c.groupId,
    groupName: c.groupName ?? null,
    modifierId: c.modifierId,
    extraId: c.extraId,
    parentDividerId: null,
    part,
  };
  return { line: { ...base, mods: arrange([...base.mods, mod]) }, ok: true };
}

/** Selections still needed to meet each group's minimum. */
export function requiredRemaining(line: TicketLine, groups: { groupId: string; min: number }[]): number {
  return groups.reduce((n, g) => n + Math.max(0, g.min - countInGroup(line, g.groupId)), 0);
}

export const lineTotal = (l: TicketLine) => (l.unitPriceCents + l.mods.reduce((s, m) => s + m.priceCents, 0)) * l.qty;
export const ticketTotal = (t: Ticket) => t.lines.reduce((s, l) => s + lineTotal(l), 0);

// ----- Kitchen layout: category headings, then each item's modifiers under their group heading -----

/** Lines under their category heading, categories in the order they were first rung in; lines keep their order. */
export function byCategory<L extends { categoryName?: string | null }>(lines: L[]): { category: string | null; lines: L[] }[] {
  const out: { category: string | null; lines: L[] }[] = [];
  for (const l of lines) {
    const key = l.categoryName ?? null;
    const sec = out.find((s) => s.category === key);
    if (sec) sec.lines.push(l);
    else out.push({ category: key, lines: [l] });
  }
  return out;
}

/** A line's modifiers under their modifier-group heading (groups in first-tapped order; add-ons are their own group). */
export function byGroup<M extends { groupId: string | null; groupName?: string | null; source: string }>(mods: M[]): { key: string; name: string | null; source: string; mods: M[] }[] {
  const out: { key: string; name: string | null; source: string; mods: M[] }[] = [];
  for (const m of mods) {
    const key = `${m.source}:${m.groupId ?? m.groupName ?? ""}`;
    const g = out.find((x) => x.key === key);
    if (g) g.mods.push(m);
    else out.push({ key, name: m.groupName ?? null, source: m.source, mods: [m] });
  }
  return out;
}
