"use client";

/** The menu's name in the top bar: tap to switch to another menu (same page) or open All menus. */
import { CheckIcon, ChevronDownIcon, FileSpreadsheetIcon, LayoutListIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type Menu = { id: string; name: string };

export function MenuSwitcher({ current, menus }: { current: Menu; menus: Menu[] }) {
  const router = useRouter();
  const path = usePathname();
  // Same section in the other menu: /stores/{id}/groups → /stores/{other}/groups
  const section = path.split("/")[3] || "menu";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-w-[6rem] max-w-[11rem] shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-sm hover:bg-muted 2xl:max-w-[16rem]" aria-label="Switch menu">
        <span className="truncate font-medium">{current.name}</span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Switch menu</DropdownMenuLabel>
          {menus.map((m) => (
            <DropdownMenuItem key={m.id} onClick={() => m.id !== current.id && router.push(`/stores/${m.id}/${section}`)}>
              <span className="flex-1 truncate">{m.name}</span>
              {m.id === current.id && <CheckIcon />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push(`/stores/${current.id}/import`)}>
          <FileSpreadsheetIcon /> Import / Export CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/stores")}>
          <LayoutListIcon /> All menus…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
