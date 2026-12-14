/**
 * Order-screen ticket logic. Pure functions on plain data (no React, no DB), so they're easy to test.
 * A ticket is a list of item lines; each line has modifier rows. A "1/2" or "1/4" modifier sits
 * under a $0 divider row for that fraction, like the old POS's "1/2 with" lines.
 */
import { FRACTION_PREFIXES, prefixedPrice, type Prefix, type PriceRule } from "./prefixes";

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
  parentDividerId: string | null;
};

export type TicketLine = { id: string; itemId: string; name: string; unitPriceCents: number; qty: number; mods: TicketMod[] };
export type Ticket = { lines: TicketLine[]; selectedLineId: string | null };

/** A modifier the user can tap, with everything needed to price it. */
export type ModChoice = {
  groupId: string;
  modifierId: string | null;
  extraId: string | null;
  name: string;
  basePriceCents: number;
  source: ModSource;
  rules: Record<Prefix, PriceRule>;
};

export type IdGen = () => string;

export const emptyTicket = (): Ticket => ({ lines: [], selectedLineId: null });

export function addLine(t: Ticket, item: { id: string; name: string; priceCents: number }, newId: IdGen): Ticket {
  const line: TicketLine = { id: newId(), itemId: item.id, name: item.name, unitPriceCents: item.priceCents, qty: 1, mods: [] };
  return { lines: [...t.lines, line], selectedLineId: line.id };
}

export const selectLine = (t: Ticket, lineId: string): Ticket => ({ ...t, selectedLineId: lineId });

export function removeLine(t: Ticket, lineId: string): Ticket {
  const lines = t.lines.filter((l) => l.id !== lineId);
  const selectedLineId = t.selectedLineId === lineId ? (lines.at(-1)?.id ?? null) : t.selectedLineId;
  return { lines, selectedLineId };
}

export const replaceLine = (t: Ticket, line: TicketLine): Ticket => ({ ...t, lines: t.lines.map((l) => (l.id === line.id ? line : l)) });

/** What the ticket prints for a modifier row. */
export function modLabel(m: TicketMod): string {
  if (m.kind === "divider") return m.name;
  if (m.parentDividerId) return m.name; // shown under its "1/2" divider
  return m.prefix ? `${m.prefix} ${m.name}` : m.name;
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
 * Tap a modifier on a line. Tapping one that's already there (any prefix) removes it.
 * `max` is the group's max picks (null = no limit).
 */
export function toggleMod(line: TicketLine, c: ModChoice, prefix: Prefix | null, max: number | null, newId: IdGen): ApplyResult {
  const existing = line.mods.find((m) => sameChoice(m, c));
  if (existing) return { line: removeMod(line, existing.id), ok: true };
  if (max !== null && countInGroup(line, c.groupId) >= max) return { line, ok: false, reason: `Up to ${max} — remove one first` };

  const mod: TicketMod = {
    id: newId(),
    kind: "modifier",
    name: c.name,
    prefix,
    priceCents: prefixedPrice(c.basePriceCents, prefix, c.rules),
    source: c.source,
    groupId: c.groupId,
    modifierId: c.modifierId,
    extraId: c.extraId,
    parentDividerId: null,
  };
  if (!prefix || !FRACTION_PREFIXES.includes(prefix)) return { line: { ...line, mods: [...line.mods, mod] }, ok: true };

  // 1/2, 1/4: group under that fraction's divider (created on first use).
  let mods = [...line.mods];
  let divider = mods.find((m) => m.kind === "divider" && m.name === prefix);
  if (!divider) {
    divider = { id: newId(), kind: "divider", name: prefix, prefix, priceCents: 0, source: c.source, groupId: null, modifierId: null, extraId: null, parentDividerId: null };
    mods.push(divider);
  }
  const lastChild = mods.map((m, i) => (m.parentDividerId === divider!.id || m.id === divider!.id ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
  mods = [...mods.slice(0, lastChild + 1), { ...mod, parentDividerId: divider.id }, ...mods.slice(lastChild + 1)];
  return { line: { ...line, mods }, ok: true };
}

/** Selections still needed to meet each group's minimum. */
export function requiredRemaining(line: TicketLine, groups: { groupId: string; min: number }[]): number {
  return groups.reduce((n, g) => n + Math.max(0, g.min - countInGroup(line, g.groupId)), 0);
}

export const lineTotal = (l: TicketLine) => (l.unitPriceCents + l.mods.reduce((s, m) => s + m.priceCents, 0)) * l.qty;
export const ticketTotal = (t: Ticket) => t.lines.reduce((s, l) => s + lineTotal(l), 0);
