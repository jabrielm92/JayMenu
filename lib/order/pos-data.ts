/** Everything the order screen and POS Layout editor need, read through the resolver (draft menu). */
import { getPrisma } from "@/lib/db";
import { getEditorData } from "@/lib/menu/queries";
import { readPosSettings } from "./settings";

export async function getPosData(storeId: string) {
  const data = await getEditorData(storeId);
  if (!data) return null;
  const db = getPrisma();
  const [pins, store, timeSlots] = await Promise.all([
    db.modBarPin.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" }, select: { id: true, categoryId: true, groupId: true, timeSlotIds: true } }),
    db.store.findUnique({ where: { id: storeId }, select: { posSettings: true } }),
    db.posTimeSlot.findMany({ where: { storeId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  return { ...data, pins, settings: readPosSettings(store?.posSettings), timeSlots };
}

export type PosData = NonNullable<Awaited<ReturnType<typeof getPosData>>>;
