import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { MenusView } from "@/components/stores/menus-view";
import { requireAdmin } from "@/lib/auth/guard";
import { getMenuList } from "@/lib/menu/queries";
import { SELECTED_MENU_COOKIE } from "@/lib/menu/selected";

export const metadata = { title: "Menus · JayMenu" };

async function MenusContent() {
  await connection();
  await requireAdmin();
  const [menus, jar] = await Promise.all([getMenuList(), cookies()]);
  return (
    <MenusView
      selectedId={jar.get(SELECTED_MENU_COOKIE)?.value ?? null}
      menus={menus.map((m) => ({ ...m, live: m.live && { versionNumber: m.live.versionNumber, publishedAt: m.live.publishedAt.toISOString() } }))}
    />
  );
}

export default function MenusPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading menus…</div>}>
      <MenusContent />
    </Suspense>
  );
}
