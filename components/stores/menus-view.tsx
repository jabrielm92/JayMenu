"use client";

/** The Menus page: every menu (store) with open / order screen / rename / duplicate / delete, and New menu. */
import { CopyIcon, FileSpreadsheetIcon, MonitorIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createMenuAction, deleteMenuAction, duplicateMenuAction, renameMenuAction, type MenuResult } from "@/app/stores/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type MenuCard = {
  id: string;
  name: string;
  categories: number;
  items: number;
  unpublished: number;
  live: { versionNumber: number; publishedAt: string } | null;
};

type Ask =
  | { kind: "new"; csv?: boolean }
  | { kind: "rename"; menu: MenuCard }
  | { kind: "duplicate"; menu: MenuCard }
  | { kind: "delete"; menu: MenuCard };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function MenusView({ menus, selectedId }: { menus: MenuCard[]; selectedId: string | null }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const router = useRouter();

  return (
    <div className="flex h-[calc(var(--dvh)*100)] flex-col">
      <header className="flex min-h-14 shrink-0 items-center gap-3 border-b px-4 pt-[env(safe-area-inset-top)]">
        <span className="font-semibold tracking-tight">JayMenu</span>
        <span className="text-sm text-muted-foreground">Menus</span>
        <Button variant="outline" className="ml-auto" onClick={() => setAsk({ kind: "new", csv: true })}>
          <FileSpreadsheetIcon /> <span className="hidden sm:inline">New menu from</span> CSV
        </Button>
        <Button onClick={() => setAsk({ kind: "new" })}>
          <PlusIcon /> New menu
        </Button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto grid max-w-5xl gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {menus.length === 0 && <p className="text-sm text-muted-foreground">No menus yet. Tap “New menu” to start one.</p>}
          {menus.map((m) => (
            <div key={m.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-base font-semibold">{m.name}</h2>
                  <p className="text-xs text-muted-foreground">
                    {m.categories} {m.categories === 1 ? "category" : "categories"} · {plural(m.items, "item")}
                  </p>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${m.name}`} />}>
                    <MoreHorizontalIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => setAsk({ kind: "rename", menu: m })}>
                      <PencilIcon /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setAsk({ kind: "duplicate", menu: m })}>
                      <CopyIcon /> Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => router.push(`/stores/${m.id}/import`)}>
                      <FileSpreadsheetIcon /> Import / Export CSV
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onClick={() => setAsk({ kind: "delete", menu: m })}>
                      <Trash2Icon /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {m.id === selectedId && <Badge>Selected on this device</Badge>}
                {m.live ? <Badge variant="secondary">Live · v{m.live.versionNumber}</Badge> : <Badge variant="outline">Not published yet</Badge>}
                {m.unpublished > 0 && (
                  <Badge className="border-amber-300 bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">{plural(m.unpublished, "unpublished change")}</Badge>
                )}
              </div>
              <div className="mt-auto flex gap-2">
                <Button className="flex-1" nativeButton={false} render={<Link href={`/stores/${m.id}/menu`} prefetch={false} />}>
                  Open editor
                </Button>
                <Button variant="outline" className="flex-1" nativeButton={false} render={<Link href={`/order/${m.id}`} prefetch={false} />}>
                  <MonitorIcon /> Order screen
                </Button>
              </div>
            </div>
          ))}
        </div>
      </main>
      {ask && <MenuDialog ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

const COPY: Record<Ask["kind"], { title: string; button: string }> = {
  new: { title: "New menu", button: "Create menu" },
  rename: { title: "Rename menu", button: "Rename" },
  duplicate: { title: "Duplicate menu", button: "Duplicate" },
  delete: { title: "Delete menu", button: "Delete menu" },
};

function MenuDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const router = useRouter();
  const menu = ask.kind === "new" ? null : ask.menu;
  const [value, setValue] = useState(ask.kind === "rename" ? ask.menu.name : ask.kind === "duplicate" ? `${ask.menu.name} (copy)` : "");
  const [busy, setBusy] = useState(false);
  const copy = COPY[ask.kind];
  const ready = ask.kind === "delete" ? value.trim().toLowerCase() === menu!.name.trim().toLowerCase() : value.trim().length > 0;

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    let r: MenuResult;
    if (ask.kind === "new") r = await createMenuAction({ name: value });
    else if (ask.kind === "rename") r = await renameMenuAction({ storeId: ask.menu.id, name: value });
    else if (ask.kind === "duplicate") r = await duplicateMenuAction({ storeId: ask.menu.id, name: value });
    else r = await deleteMenuAction({ storeId: ask.menu.id, confirmName: value });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(r.summary);
    onClose();
    if (ask.kind === "new") router.push(`/stores/${r.storeId}/${ask.csv ? "import" : "menu"}`);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ask.kind === "new" && ask.csv ? "New menu from CSV" : copy.title}</DialogTitle>
          <DialogDescription>
            {ask.kind === "new" &&
              (ask.csv
                ? "Name the menu, then upload items.csv and modifiers.csv on the next screen. Other menus are not touched."
                : "An empty menu with the default order-screen look. Add categories and items in the editor (or import a CSV).")}
            {ask.kind === "rename" && "You can undo this from Review & Publish."}
            {ask.kind === "duplicate" &&
              `A full copy of “${ask.menu.name}”: categories, items, modifier groups, this-item-only changes, order-screen layout, theme, pins and time slots. Orders and history are not copied. The copy starts unpublished.`}
            {ask.kind === "delete" && (
              <>
                This permanently deletes <b>{ask.menu.name}</b> with all its items, modifier groups, saved orders and publish history. Other menus are not affected. This
                can&apos;t be undone.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Label htmlFor="menu-name">{ask.kind === "delete" ? `Type “${ask.menu.name}” to confirm` : "Menu name"}</Label>
          <Input id="menu-name" value={value} onChange={(e) => setValue(e.target.value)} placeholder={ask.kind === "delete" ? ask.menu.name : "e.g. Joe's Pizza"} maxLength={80} />
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={ask.kind === "delete" ? "destructive" : "default"} disabled={!ready || busy}>
              {busy ? "Working…" : ask.kind === "new" && ask.csv ? "Next: upload files" : copy.button}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
