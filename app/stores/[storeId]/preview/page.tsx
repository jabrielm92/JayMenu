import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CustomerMenu } from "@/components/preview/customer-menu";
import { OnlineMenuView } from "@/components/preview/online-menu";
import { OnlineSettingsCard } from "@/components/preview/online-settings";
import { requireAdmin } from "@/lib/auth/guard";
import { getOnlineMenu, getPreviewMenu } from "@/lib/menu/queries";
import { cn } from "@/lib/utils";

async function PreviewContent({ params, searchParams }: PageProps<"/stores/[storeId]/preview">) {
  await connection();
  await requireAdmin();
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const which = sp.v === "published" ? "published" : "draft";
  const channel = sp.ch === "online" ? "online" : "instore";
  const [instore, online] = await Promise.all([
    channel === "instore" ? getPreviewMenu(storeId, which) : null,
    channel === "online" ? getOnlineMenu(storeId, which) : null,
  ]);
  const data = instore ?? online;
  const href = (v: "draft" | "published", ch: "instore" | "online") => {
    const q = new URLSearchParams();
    if (v === "published") q.set("v", "published");
    if (ch === "online") q.set("ch", "online");
    const s = q.toString();
    return `/stores/${storeId}/preview${s ? `?${s}` : ""}`;
  };
  const tab = (active: boolean, to: string, label: string) => (
    <Link href={to} className={cn("rounded-md px-3 py-1 text-sm whitespace-nowrap", active ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}>
      {label}
    </Link>
  );

  return (
    <div className="h-full overflow-y-auto bg-muted/40">
      <div className="mx-auto max-w-3xl p-4 sm:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-lg bg-muted p-1">
              {tab(channel === "instore", href(which, "instore"), "In-store")}
              {tab(channel === "online", href(which, "online"), "Online")}
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1">
              {tab(which === "draft", href("draft", channel), "Draft")}
              {tab(which === "published", href("published", channel), "Last published")}
            </div>
          </div>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {which === "draft"
              ? "Includes unpublished changes"
              : data?.versionNumber
                ? `Version ${data.versionNumber} · ${data.publishedAt!.toLocaleString()}`
                : ""}
          </span>
        </div>
        {online && which === "draft" && <OnlineSettingsCard storeId={storeId} settings={online.menu.settings} />}
        {online && (
          <p className="mb-4 text-xs text-muted-foreground">
            What customers see on the website and delivery apps. Same menu as the register; toppings carry their Mod Bar choices. Feed:{" "}
            <code className="rounded bg-muted px-1">/api/public/stores/{storeId}/menu?channel=online</code> (published version).
          </p>
        )}
        {instore && <CustomerMenu menu={instore.menu} />}
        {online && <OnlineMenuView menu={online.menu} />}
        {!data && <p className="text-sm text-muted-foreground">Nothing published yet.</p>}
      </div>
    </div>
  );
}

export default function PreviewPage(props: PageProps<"/stores/[storeId]/preview">) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading preview…</div>}>
      <PreviewContent {...props} />
    </Suspense>
  );
}
