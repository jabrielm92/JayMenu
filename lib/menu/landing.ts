/** Where `/` and `/order` go: the selected menu if it still exists, else the oldest menu, else the Menus page. */
import { cookies } from "next/headers";
import { getPrisma } from "@/lib/db";
import { SELECTED_MENU_COOKIE } from "./selected";

export async function landingMenuId(fallbackToFirst: boolean): Promise<string | null> {
  const db = getPrisma();
  const selected = (await cookies()).get(SELECTED_MENU_COOKIE)?.value;
  if (selected && (await db.store.findUnique({ where: { id: selected }, select: { id: true } }))) return selected;
  if (!fallbackToFirst) return null;
  const first = await db.store.findFirst({ orderBy: [{ createdAt: "asc" }, { name: "asc" }], select: { id: true } });
  return first?.id ?? null;
}
