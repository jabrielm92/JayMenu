"use client";

/**
 * Which menu the register is ringing from. The order screen uses the published menu (like customers);
 * "Preview edits" switches to the working copy so staff can try changes before publishing.
 */
import Link from "next/link";
import type { MenuSource } from "@/lib/order/pos-data";
import { cn } from "@/lib/utils";

const chip = "rounded px-2 py-1 font-semibold";

export function MenuSourceBar({ storeId, source }: { storeId: string; source: MenuSource }) {
  const order = `/order/${storeId}`;
  const edits = source.unpublished === 1 ? "1 edit not published" : `${source.unpublished} edits not published`;
  if (source.kind === "published")
    return (
      <Bar tone="ok">
        <span>
          Published menu v{source.versionNumber}
          {source.unpublished > 0 && <span className="text-[var(--pos-muted)]"> · {edits}</span>}
        </span>
        {source.unpublished > 0 && (
          <Link href={`${order}?preview=1`} replace scroll={false} className={cn(chip, "hover:bg-[var(--pos-soft)]")}>
            Preview edits
          </Link>
        )}
      </Bar>
    );
  if (source.reason === "preview")
    return (
      <Bar tone="warn">
        <span>Previewing edits · not published</span>
        <Link href={order} replace scroll={false} className={cn(chip, "bg-black/80 text-white")}>
          Back to published
        </Link>
      </Bar>
    );
  return (
    <Bar tone="warn">
      <span>{source.reason === "never-published" ? "Working copy · nothing published yet" : "Working copy · publish once to lock the register to the published menu"}</span>
      <Link href={`/stores/${storeId}/publish`} className={cn(chip, "bg-black/80 text-white")}>
        Publish
      </Link>
    </Bar>
  );
}

function Bar({ tone, children }: { tone: "ok" | "warn"; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-3 py-1.5 text-xs", tone === "warn" && "bg-amber-300 text-black")}>
      {children}
    </div>
  );
}
