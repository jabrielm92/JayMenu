/** Everything the order screen needs, read through the resolver (draft menu, so editor changes show instantly). */
import { getPrisma } from "@/lib/db";
import { getEditorData } from "@/lib/menu/queries";

export async function getPosData(storeId: string) {
  const data = await getEditorData(storeId);
  if (!data) return null;
  const pins = await getPrisma().modBarPin.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" }, select: { categoryId: true, groupId: true } });
  return { ...data, pins };
}

export type PosData = NonNullable<Awaited<ReturnType<typeof getPosData>>>;
