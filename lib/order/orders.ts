/** Saving and listing orders from the order screen. Orders are not menu edits, so they don't use the change engine. */
import type { DB } from "@/lib/db";
import type { TicketLine } from "./ticket";
import { lineTotal } from "./ticket";

/** Save a ticket as the store's next numbered order. Dividers are saved before their modifiers so links resolve. */
export async function saveOrder(db: DB, storeId: string, lines: TicketLine[]) {
  if (!lines.length) throw new Error("The ticket is empty.");
  return db.$transaction(async (tx) => {
    const last = await tx.order.findFirst({ where: { storeId }, orderBy: { number: "desc" }, select: { number: true } });
    const order = await tx.order.create({
      data: { storeId, number: (last?.number ?? 0) + 1, totalCents: lines.reduce((s, l) => s + lineTotal(l), 0) },
    });
    for (const [li, l] of lines.entries()) {
      const line = await tx.orderLine.create({
        data: { orderId: order.id, itemId: l.itemId, name: l.name, qty: l.qty, unitPriceCents: l.unitPriceCents, categoryName: l.categoryName ?? null, sortOrder: li },
      });
      const dbIds = new Map<string, string>();
      const ordered = [...l.mods.entries()].sort(([, a], [, b]) => Number(b.kind === "divider") - Number(a.kind === "divider"));
      for (const [mi, m] of ordered) {
        const row = await tx.orderLineModifier.create({
          data: {
            lineId: line.id,
            kind: m.kind,
            modifierId: m.modifierId,
            extraId: m.extraId,
            groupId: m.groupId,
            groupName: m.groupName ?? null,
            name: m.name,
            prefix: m.prefix,
            priceCents: m.priceCents,
            source: m.source,
            parentDividerId: m.parentDividerId ? (dbIds.get(m.parentDividerId) ?? null) : null,
            part: m.part,
            sortOrder: mi,
          },
        });
        dbIds.set(m.id, row.id);
      }
    }
    return order;
  });
}

export async function recentOrders(db: DB, storeId: string, take = 10) {
  return db.order.findMany({
    where: { storeId },
    orderBy: { number: "desc" },
    take,
    include: { lines: { orderBy: { sortOrder: "asc" }, include: { modifiers: { orderBy: { sortOrder: "asc" } } } } },
  });
}
