"use server";
/**
 * Server actions for the Menus page (create / rename / duplicate / delete a whole menu).
 * Writes go through lib/menu/changes.ts; every input is validated with Zod.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guard";
import { changes } from "@/lib/menu/changes";
import { getMenuList, type MenuListEntry } from "@/lib/menu/queries";

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1, "Name the menu").max(80, "Keep the menu name under 80 characters");

type Fail = { ok: false; error: string };
export type MenuResult = { ok: true; storeId: string; summary: string } | Fail;

async function act<S extends z.ZodType>(schema: S, input: unknown, fn: (d: z.infer<S>) => Promise<MenuResult>): Promise<MenuResult> {
  await requireAdmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const r = await fn(parsed.data);
  if (r.ok) refresh();
  return r;
}

export async function listMenusAction(): Promise<MenuListEntry[]> {
  await requireAdmin();
  return getMenuList();
}

export async function createMenuAction(input: unknown) {
  return act(z.object({ name }), input, (d) => changes().createStore(d.name));
}

export async function duplicateMenuAction(input: unknown) {
  return act(z.object({ storeId: id, name }), input, (d) => changes().duplicateStore(d.storeId, d.name));
}

export async function renameMenuAction(input: unknown) {
  return act(z.object({ storeId: id, name }), input, async (d) => {
    const r = await changes().renameStore(d.storeId, d.name);
    return r.ok ? { ok: true, storeId: d.storeId, summary: r.summary } : r;
  });
}

/** `confirmName` must match the menu's name (typed by the user in the confirm dialog). */
export async function deleteMenuAction(input: unknown) {
  return act(z.object({ storeId: id, confirmName: z.string() }), input, async (d) => {
    const list = await getMenuList();
    const menu = list.find((m) => m.id === d.storeId);
    if (!menu) return { ok: false, error: "Menu not found." };
    if (menu.name.trim().toLowerCase() !== d.confirmName.trim().toLowerCase()) return { ok: false, error: "Type the menu's name to confirm." };
    return changes().deleteStore(d.storeId);
  });
}
