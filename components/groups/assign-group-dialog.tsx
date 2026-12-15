"use client";

import { useState } from "react";
import { assignGroupAction } from "@/app/stores/[storeId]/actions";
import { useMenuCategories } from "@/components/editor/menu-data";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AssignTarget } from "@/lib/menu/changes";
import type { TemplateSummary } from "@/lib/menu/resolve";
import { AssignTargets, EMPTY_TARGET, targetCount } from "./assign-targets";

/** Link one shared modifier group to whole categories and/or single items. */
export function AssignGroupDialog({ template, open, onOpenChange }: { template: TemplateSummary; open: boolean; onOpenChange: (o: boolean) => void }) {
  const categories = useMenuCategories();
  const [target, setTarget] = useState<AssignTarget>(EMPTY_TARGET);
  const { run, pending } = useChange();
  const hasIt = new Set(template.links.map((l) => l.itemId));
  const count = targetCount(categories, target);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setTarget(EMPTY_TARGET);
        onOpenChange(o);
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign “{template.name}”</DialogTitle>
          <DialogDescription>Every picked item gets the same shared group — edit it once here, change it for all of them. Items that already have it are left as they are.</DialogDescription>
        </DialogHeader>
        <AssignTargets categories={categories} value={target} onChange={setTarget} hasIt={hasIt} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={count === 0 || pending}
            onClick={async () => {
              if (await run(() => assignGroupAction({ groupId: template.id, target }))) {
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
