"use client";

/** Combine 2+ modifier groups into a new shared group the owner names, then assign it. */
import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { combineGroupsAction } from "@/app/stores/[storeId]/actions";
import { useConfirm } from "@/components/editor/confirm";
import { useMenuCategories, useMenuTemplates } from "@/components/editor/menu-data";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AssignTarget } from "@/lib/menu/changes";
import { AssignTargets, EMPTY_TARGET, targetCount } from "./assign-targets";

export function CombineGroupsDialog({ storeId, open, onOpenChange }: { storeId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const templates = useMenuTemplates();
  const categories = useMenuCategories();
  const confirm = useConfirm();
  const { run, pending } = useChange();
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [min, setMin] = useState("0");
  const [max, setMax] = useState("");
  const [target, setTarget] = useState<AssignTarget>(EMPTY_TARGET);
  const [replace, setReplace] = useState(true);

  const reset = () => {
    setPicked([]);
    setSearch("");
    setName("");
    setMin("0");
    setMax("");
    setTarget(EMPTY_TARGET);
    setReplace(true);
  };
  const q = search.trim().toLowerCase();
  const list = templates.filter((t) => !q || t.name.toLowerCase().includes(q) || picked.includes(t.id));
  const chosen = picked.map((id) => templates.find((t) => t.id === id)!).filter(Boolean);
  const names = new Set<string>();
  for (const t of chosen) for (const m of t.modifiers) names.add(m.name.trim().toLowerCase());
  const total = chosen.reduce((n, t) => n + t.modifiers.length, 0);
  const count = targetCount(categories, target);
  const minN = Number(min);
  const maxN = max.trim() === "" ? null : Number(max);
  const valid = picked.length >= 2 && name.trim() !== "" && Number.isInteger(minN) && minN >= 0 && (maxN === null || (Number.isInteger(maxN) && maxN >= 1 && maxN >= minN));

  const submit = async () => {
    if (replace && count > 0) {
      const ok = await confirm({
        title: `Replace the old groups on ${count} item${count === 1 ? "" : "s"}?`,
        description: `On those items, ${chosen.map((t) => t.name).join(" and ")} are unlinked and "${name.trim()}" takes their place. Their "this item only" changes on the old groups go with them. The old groups stay in the library. You can undo before publishing.`,
        confirmLabel: "Combine and replace",
        destructive: true,
      });
      if (!ok) return;
    }
    const ok = await run(() => combineGroupsAction({ storeId, groupIds: picked, name, minSelect: minN, maxSelect: maxN, target, replace: replace && count > 0 }));
    if (ok) {
      reset();
      onOpenChange(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="flex max-h-[92vh] flex-col overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Combine modifier groups</DialogTitle>
          <DialogDescription>Makes ONE new shared group with every modifier from the groups you pick (a name in two groups is kept once). The old groups are not changed.</DialogDescription>
        </DialogHeader>

        <section className="grid gap-2">
          <Label>1. Pick the groups to combine</Label>
          <div className="relative">
            <SearchIcon className="absolute top-2 left-2 size-4 text-muted-foreground" />
            <Input placeholder="Search modifier groups…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8" />
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
            {list.map((t) => (
              <li key={t.id}>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={picked.includes(t.id)} onCheckedChange={(v) => setPicked((p) => (v ? [...p, t.id] : p.filter((x) => x !== t.id)))} />
                  <span className="flex-1">{t.name}</span>
                  <span className="text-xs text-muted-foreground">{t.modifiers.length} modifiers</span>
                </label>
              </li>
            ))}
          </ul>
          {chosen.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {chosen.map((t) => t.name).join(" + ")} → {names.size} modifier{names.size === 1 ? "" : "s"}
              {total > names.size && ` (${total - names.size} duplicate name${total - names.size === 1 ? "" : "s"} kept once)`}
            </p>
          )}
        </section>

        <section className="grid gap-2">
          <Label htmlFor="cg-name">2. Name the new group</Label>
          <Input id="cg-name" placeholder="e.g. Sandwich Condiments" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="cg-min" className="text-xs">Min</Label>
              <Input id="cg-min" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cg-max" className="text-xs">Max (empty = no limit)</Label>
              <Input id="cg-max" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />
            </div>
          </div>
        </section>

        <section className="grid gap-2">
          <Label>3. Assign it (optional — you can do this later)</Label>
          <AssignTargets categories={categories} value={target} onChange={setTarget} />
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={replace} onCheckedChange={(v) => setReplace(!!v)} disabled={count === 0} />
            <span>
              Replace the combined groups on these items
              <span className="block text-xs text-muted-foreground">Off = the new group is added and the old groups stay linked too.</span>
            </span>
          </label>
        </section>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!valid || pending} onClick={submit}>
            {count ? `Combine & assign to ${count} item${count === 1 ? "" : "s"}` : "Combine & save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
