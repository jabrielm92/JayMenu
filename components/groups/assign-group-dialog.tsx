"use client";

import { useState } from "react";
import { assignGroupAction } from "@/app/stores/[storeId]/actions";
import { useMenuCategories } from "@/components/editor/menu-data";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AssignTarget } from "@/lib/menu/changes";
import type { TemplateSummary } from "@/lib/menu/resolve";
import { AssignTargets, EMPTY_TARGET, targetCount } from "./assign-targets";

/** Opened from an item's group card: that item, its link to the group, and whether it has its own changes. */
export type AssignFrom = { itemName: string; linkId: string; customized: boolean };

/**
 * Link one shared modifier group to whole categories and/or single items.
 * Opened from an item (`from`) whose group is customized, it can also copy that item's own changes.
 */
export function AssignGroupDialog({
  template,
  from,
  open,
  onOpenChange,
}: {
  template: TemplateSummary;
  from?: AssignFrom;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const categories = useMenuCategories();
  const [target, setTarget] = useState<AssignTarget>(EMPTY_TARGET);
  const [withChanges, setWithChanges] = useState(true);
  const offerChanges = !!from?.customized;
  const { run, pending } = useChange();
  const hasIt = new Set(template.links.map((l) => l.itemId));
  const count = targetCount(categories, target);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setTarget(EMPTY_TARGET);
          setWithChanges(true);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign “{template.name}”</DialogTitle>
          <DialogDescription>Every picked item gets the same shared group — edit it once here, change it for all of them. Items that already have it are left as they are.</DialogDescription>
        </DialogHeader>
        <AssignTargets categories={categories} value={target} onChange={setTarget} hasIt={hasIt} />
        {offerChanges && (
          <label className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm">
            <Checkbox className="mt-0.5" checked={withChanges} onCheckedChange={(v) => setWithChanges(!!v)} />
            <span>
              Include {from!.itemName}&apos;s own changes
              <span className="block text-xs text-muted-foreground">
                Off = they get the plain shared group. On = they also get {from!.itemName}&apos;s prices, hidden modifiers and order-screen settings (each can still change its own later).
              </span>
            </span>
          </label>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={count === 0 || pending}
            onClick={async () => {
              if (await run(() => assignGroupAction({ groupId: template.id, target, fromLinkId: offerChanges && withChanges ? from!.linkId : undefined }))) {
                setTarget(EMPTY_TARGET);
                onOpenChange(false);
              }
            }}
          >
            Assign to {count} item{count === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
