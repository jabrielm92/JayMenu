"use client";

import { ChevronDownIcon, ChevronLeftIcon, ExternalLinkIcon, Trash2Icon, XIcon } from "lucide-react";
import Link from "next/link";
import { deleteItemAction, updateItemAction } from "@/app/stores/[storeId]/actions";
import { useConfirm } from "@/components/editor/confirm";
import { useMenuTimeSlots } from "@/components/editor/menu-data";
import { ItemPosControls } from "@/components/layout/item-pos-controls";
import { BetaBadge } from "@/components/store/nav-links";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ResolvedItem, TemplateSummary } from "@/lib/menu/resolve";
import { formatCents, parseDollarsToCents } from "@/lib/money";
import { GroupCard } from "./group-card";
import { CopyFromDialog } from "./copy-from-dialog";
import { LinkGroupDialog } from "./link-group-dialog";

type Patch = Parameters<typeof updateItemAction>[0];

export function ItemPanel({ storeId, item, templates, onClose }: { storeId: string; item: ResolvedItem; templates: TemplateSummary[]; onClose: () => void }) {
  const { run } = useChange();
  const confirm = useConfirm();
  const save = (patch: Record<string, unknown>) => run(() => updateItemAction({ itemId: item.id, patch } satisfies Patch));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Button variant="ghost" size="sm" className="-ml-2 lg:hidden" onClick={onClose}>
          <ChevronLeftIcon /> Back
        </Button>
        <h2 className="flex-1 truncate text-lg font-semibold">{item.name}</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Delete item"
          onClick={async () => {
            if (await confirm({ title: `Delete "${item.name}"?`, description: "Its group links and customizations are removed too. You can undo before publishing.", confirmLabel: "Delete item", destructive: true })) {
              if (await run(() => deleteItemAction({ itemId: item.id }))) onClose();
            }
          }}
        >
          <Trash2Icon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close panel" onClick={onClose} className="hidden lg:inline-flex">
          <XIcon />
        </Button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {/* key forces the uncontrolled inputs to pick up server values after each save */}
        <section key={JSON.stringify([item.name, item.priceCents, item.description, item.imageUrl])} className="grid gap-3">
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="item-name">Name</Label>
              <Input id="item-name" defaultValue={item.name} onBlur={(e) => e.target.value.trim() && e.target.value !== item.name && save({ name: e.target.value.trim() })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="item-price">Price</Label>
              <Input
                id="item-price"
                inputMode="decimal"
                defaultValue={formatCents(item.priceCents)}
                onBlur={(e) => {
                  const c = parseDollarsToCents(e.target.value);
                  if (c === null || c < 0) e.target.value = formatCents(item.priceCents);
                  else if (c !== item.priceCents) save({ priceCents: c });
                }}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="item-desc">Description</Label>
            <Textarea id="item-desc" rows={2} defaultValue={item.description ?? ""} onBlur={(e) => e.target.value.trim() !== (item.description ?? "") && save({ description: e.target.value.trim() || null })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="item-img">Image URL</Label>
            <Input
              id="item-img"
              type="url"
              placeholder="https://…"
              defaultValue={item.imageUrl ?? ""}
              onBlur={(e) => e.target.value.trim() !== (item.imageUrl ?? "") && save({ imageUrl: e.target.value.trim() || null })}
            />
          </div>
          <div className="flex gap-6">
            <Label className="flex items-center gap-2 font-normal">
              <Switch checked={item.isAvailable} onCheckedChange={(v) => save({ isAvailable: v })} /> Available
            </Label>
            <Label className="flex items-center gap-2 font-normal">
              <Switch checked={item.taxable} onCheckedChange={(v) => save({ taxable: v })} /> Taxable
            </Label>
          </div>
        </section>

        <ItemOrderScreen storeId={storeId} item={item} />

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Modifier Groups</h3>
            <div className="flex gap-2">
              <CopyFromDialog item={item} />
              <LinkGroupDialog storeId={storeId} item={item} templates={templates} />
            </div>
          </div>
          {item.groups.length === 0 && <p className="text-sm text-muted-foreground">No modifier groups linked yet.</p>}
          {item.groups.length > 1 && <p className="text-xs text-muted-foreground">This order is also the order on the order screen&apos;s pop-up — use ⋯ → Move up / down.</p>}
          {item.groups.map((g, i) => {
            const template = templates.find((t) => t.id === g.groupId);
            return template ? <GroupCard key={g.linkId} item={item} group={g} template={template} first={i === 0} last={i === item.groups.length - 1} /> : null;
          })}
        </section>
      </div>
    </div>
  );
}

/** The same order-screen settings POS Layout shows for this item (placement and color stay in POS Layout). */
function ItemOrderScreen({ storeId, item }: { storeId: string; item: ResolvedItem }) {
  const slots = useMenuTimeSlots();
  return (
    <details className="group rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 font-semibold">
        Order screen <BetaBadge />
        <span className="truncate text-xs font-normal text-muted-foreground">{item.posHidden ? "hidden" : (item.posName ?? "shown")}</span>
        <ChevronDownIcon className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2 px-3 pb-3">
        <Link href={`/stores/${storeId}/layout?category=${item.categoryId}&item=${item.id}`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          Placement &amp; color in POS Layout <ExternalLinkIcon className="size-3" />
        </Link>
        <ItemPosControls item={item} slots={slots} />
        <p className="text-xs text-muted-foreground">Each modifier group below has its own Order screen settings (pop-up, prefixes, buttons) — shared, or this item only.</p>
      </div>
    </details>
  );
}
