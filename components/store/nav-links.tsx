"use client";

/**
 * The app has two sections ("two demos in one app"):
 *  - Menu Editor — the original JayMenu (Foodhub-style menu editing, Preview, Publish).
 *  - Order Screen (Beta) — the POS order screen and its layout editor.
 * The section comes from the URL, so links, back buttons and refreshes keep it.
 */
import { ExternalLinkIcon, EyeIcon, LayersIcon, LayoutGridIcon, ListIcon, MonitorIcon, SlidersHorizontalIcon, UtensilsIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type Section = "menu" | "pos";

type NavLink = { href: string; label: string; short?: string; icon: typeof ListIcon; external?: boolean };

// Same four sections as Foodhub's menu editor.
const MENU_LINKS: NavLink[] = [
  { href: "/categories", label: "Categories", icon: ListIcon },
  { href: "/menu", label: "Items", icon: UtensilsIcon },
  { href: "/groups", label: "Modifier Groups", icon: LayersIcon },
  { href: "/modifiers", label: "Modifiers", icon: SlidersHorizontalIcon },
];

/** Paths that belong to the Order Screen (Beta) section. `/order/{id}` is the full-screen register itself. */
const POS_PATHS = ["/layout"];

function posLinks(storeId: string): NavLink[] {
  return [
    { href: "/layout", label: "POS Layout", short: "Layout", icon: LayoutGridIcon },
    { href: `/order/${storeId}`, label: "Open order screen", short: "Order screen", icon: MonitorIcon, external: true },
  ];
}

/** `/stores/{id}` and the current section from the current path. */
export function useStoreNav() {
  const path = usePathname();
  const parts = path.split("/");
  const base = `/${parts[1]}/${parts[2]}`;
  const storeId = parts[2];
  const section: Section = POS_PATHS.some((p) => path.startsWith(base + p)) ? "pos" : "menu";
  const links = section === "pos" ? posLinks(storeId) : MENU_LINKS;
  const hrefOf = (l: NavLink) => (l.external ? l.href : base + l.href);
  return { path, base, storeId, section, links, hrefOf };
}

export function BetaBadge({ className }: { className?: string }) {
  return <span className={cn("rounded-full bg-emerald-600 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white", className)}>Beta</span>;
}

/** Menu Editor | Order Screen (Beta) switch. `full` = full-width row (phones). */
export function SectionSwitch({ full }: { full?: boolean }) {
  const { base, section } = useStoreNav();
  const item = (active: boolean) =>
    cn("flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-sm", active ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground", full && "flex-1");
  return (
    <div role="tablist" aria-label="Section" className={cn("flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5", full && "w-full")}>
      <Link role="tab" aria-selected={section === "menu"} href={`${base}/menu`} className={item(section === "menu")}>
        Menu Editor
      </Link>
      <Link role="tab" aria-selected={section === "pos"} href={`${base}/layout`} className={item(section === "pos")}>
        Order Screen <BetaBadge />
      </Link>
    </div>
  );
}

/** Desktop / tablet: the current section's tabs in the top bar. */
export function NavLinks() {
  const { path, links, hrefOf } = useStoreNav();
  return (
    <nav className="hidden gap-1 md:flex">
      {links.map((l) => (
        <Link
          key={l.href}
          href={hrefOf(l)}
          className={cn(
            "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-sm hover:bg-muted",
            !l.external && path.startsWith(hrefOf(l)) ? "bg-muted font-medium" : "text-muted-foreground",
          )}
        >
          {l.label}
          {l.external && <ExternalLinkIcon className="size-3" />}
        </Link>
      ))}
    </nav>
  );
}

/** Phones: section switch under the top bar. */
export function MobileSectionBar() {
  return (
    <div className="shrink-0 border-b px-3 py-1.5 md:hidden">
      <SectionSwitch full />
    </div>
  );
}

/** Phones: app-style tab bar at the bottom of the screen, for the current section. */
export function BottomNav() {
  const { path, links, hrefOf } = useStoreNav();
  return (
    <nav className={cn("grid shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden", links.length === 4 ? "grid-cols-4" : "grid-cols-2")}>
      {links.map((l) => {
        const active = !l.external && path.startsWith(hrefOf(l));
        return (
          <Link
            key={l.href}
            href={hrefOf(l)}
            className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px] leading-tight", active ? "font-medium text-foreground" : "text-muted-foreground")}
          >
            <l.icon className={cn("size-5", active && "text-primary")} />
            {l.short ?? l.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Right side of the top bar that depends on the section: Preview (customer menu) or Open order screen. */
export function SectionAction() {
  const { base, section, storeId } = useStoreNav();
  if (section === "pos")
    return (
      <Link href={`/order/${storeId}`} aria-label="Open order screen" className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-sm hover:bg-muted sm:px-2.5">
        <MonitorIcon className="size-4 sm:hidden" />
        <span className="hidden sm:inline">Open order screen</span>
      </Link>
    );
  return (
    <Link href={`${base}/preview`} aria-label="Preview" className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-sm hover:bg-muted sm:px-2.5">
      <EyeIcon className="size-4 sm:hidden" />
      <span className="hidden sm:inline">Preview</span>
    </Link>
  );
}

