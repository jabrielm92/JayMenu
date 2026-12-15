"use server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { PREFIXES } from "@/lib/order/prefixes";
import { recentOrders, saveOrder } from "@/lib/order/orders";

const id = z.string().min(1).max(64);
const cents = z.number().int().min(-1_000_000).max(10_000_000);
const mod = z.object({
  id,
  kind: z.enum(["modifier", "divider"]),
  name: z.string().min(1).max(200),
  prefix: z.enum(PREFIXES).nullable(),
  priceCents: cents,
  source: z.enum(["attached", "library"]),
  groupId: id.nullable(),
  groupName: z.string().max(200).nullable().optional(),
  modifierId: id.nullable(),
  extraId: id.nullable(),
  parentDividerId: id.nullable(),
  part: z.number().int().min(1).max(4).nullable(),
});
const line = z.object({
  id,
  itemId: id,
  name: z.string().min(1).max(200),
  unitPriceCents: cents,
  qty: z.number().int().min(1).max(99),
  mods: z.array(mod).max(200),
  categoryName: z.string().max(200).nullable().optional(),
});

export async function saveOrderAction(input: unknown): Promise<{ ok: true; number: number } | { ok: false; error: string }> {
  await requireAdmin();
  const parsed = z.object({ storeId: id, lines: z.array(line).min(1).max(200) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid order" };
  const order = await saveOrder(getPrisma(), parsed.data.storeId, parsed.data.lines);
  return { ok: true, number: order.number };
}

export async function recentOrdersAction(input: unknown) {
  await requireAdmin();
  const { storeId } = z.object({ storeId: id }).parse(input);
  return JSON.parse(JSON.stringify(await recentOrders(getPrisma(), storeId)));
}
