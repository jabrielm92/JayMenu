import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { loginRequired, requireAdmin } from "@/lib/auth/guard";
import { getMenuNames, getStoreHeader } from "@/lib/menu/queries";
import { MenuSwitcher } from "./menu-switcher";
import { NavLinks, SectionAction, SectionSwitch } from "./nav-links";
import { SignOutButton } from "./sign-out-button";
import { UndoButton } from "./undo-button";

export async function TopBar({ params }: { params: Promise<{ storeId: string }> }) {
  await connection();
  await requireAdmin();
  const { storeId } = await params;
  const [store, menus] = await Promise.all([getStoreHeader(storeId), getMenuNames()]);
  if (!store) notFound();
  const base = `/stores/${storeId}`;
  const n = store.unpublished;

  return (
    <header className="flex min-h-14 shrink-0 items-center gap-2.5 border-b px-3 pt-[env(safe-area-inset-top)] sm:px-4 2xl:gap-4">
      <Link href="/stores" className="hidden font-semibold tracking-tight xl:inline" title="All menus">
        JayMenu
      </Link>
      <MenuSwitcher current={{ id: store.id, name: store.name }} menus={menus} />
      <div className="hidden xl:block">
        <SectionSwitch />
      </div>
      <NavLinks />
      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Link
          href={`${base}/publish`}
          className={n ? "whitespace-nowrap text-sm font-medium text-amber-700 hover:underline dark:text-amber-400" : "whitespace-nowrap text-sm text-muted-foreground"}
        >
          {n ? (
            <>
              {n}
              <span className="hidden 2xl:inline"> unpublished</span>
              <span className="hidden 2xl:inline"> change{n === 1 ? "" : "s"}</span>
              <span className="2xl:hidden"> to publish</span>
            </>
          ) : (
            <span className="hidden xl:inline">Up to date</span>
          )}
        </Link>
        <UndoButton latest={store.latest} />
        <SectionAction />
        <Link href={`${base}/publish`} className="whitespace-nowrap rounded-lg bg-primary px-2.5 py-1 text-sm font-medium text-primary-foreground hover:bg-primary/80">
          <span className="hidden xl:inline">Review &amp; </span>Publish
        </Link>
        {loginRequired() && <SignOutButton />}
      </div>
    </header>
  );
}
