"use client";

/**
 * Pick where a modifier group goes: whole categories (every item in them, so each item is linked)
 * and/or single items. Controlled: `value` = { categoryIds, itemIds }.
 */
import { ChevronDownIcon, ChevronRightIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { AssignTarget } from "@/lib/menu/changes";
import { cn } from "@/lib/utils";

export type TargetCategory = { id: string; name: string; items: { id: string; name: string }[] };

export const EMPTY_TARGET: AssignTarget = { categoryIds: [], itemIds: [] };

/** How many distinct items the target covers. */
export function targetCount(categories: TargetCategory[], t: AssignTarget) {
  const ids = new Set(t.itemIds);
  for (const c of categories) if (t.categoryIds.includes(c.id)) for (const i of c.items) ids.add(i.id);
  return ids.size;
}

export function AssignTargets({
  categories,
  value,
  onChange,
  hasIt,
}: {
  categories: TargetCategory[];
  value: AssignTarget;
  onChange: (t: AssignTarget) => void;
  /** Items that already have the group (shown, marked). */
  hasIt?: Set<string>;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const list = categories
    .filter((c) => c.items.length > 0)
    .map((c) => ({ ...c, shown: !q || c.name.toLowerCase().includes(q) ? c.items : c.items.filter((i) => i.name.toLowerCase().includes(q)) }))
    .filter((c) => c.shown.length > 0);

  const toggleCat = (c: TargetCategory, on: boolean) =>
    onChange({
      categoryIds: on ? [...value.categoryIds, c.id] : value.categoryIds.filter((x) => x !== c.id),
      // Whole category covers its items: drop them from the single picks.
      itemIds: on ? value.itemIds.filter((x) => !c.items.some((i) => i.id === x)) : value.itemIds,
    });
  const toggleItem = (id: string, on: boolean) => onChange({ ...value, itemIds: on ? [...value.itemIds, id] : value.itemIds.filter((x) => x !== id) });

  return (
    <div className="grid gap-2">
      <div className="relative">
        <SearchIcon className="absolute top-2 left-2 size-4 text-muted-foreground" />
        <Input placeholder="Search categories or items…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8" />
      </div>
      <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
        {list.length === 0 && <li className="p-3 text-sm text-muted-foreground">Nothing matches.</li>}
        {list.map((c) => {
          const whole = value.categoryIds.includes(c.id);
          const picked = c.items.filter((i) => value.itemIds.includes(i.id)).length;
          const expanded = open.has(c.id) || (!!q && !c.name.toLowerCase().includes(q));
          return (
            <li key={c.id}>
              <div className="flex items-center gap-2 px-2 py-1.5">
                <button
                  type="button"
                  aria-label={expanded ? `Hide ${c.name} items` : `Show ${c.name} items`}
                  className="text-muted-foreground"
                  onClick={() => setOpen((p) => (p.has(c.id) ? new Set([...p].filter((x) => x !== c.id)) : new Set([...p, c.id])))}
                >
                  {expanded ? <ChevronDownIcon className="size-4" /> : <ChevronRightIcon className="size-4" />}
                </button>
                <label className="flex flex-1 cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={whole} onCheckedChange={(v) => toggleCat(c, !!v)} />
                  <span className="font-medium">{c.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {whole ? `whole category · ${c.items.length} items` : picked ? `${picked} of ${c.items.length} items` : `${c.items.length} items`}
                  </span>
                </label>
              </div>
              {expanded && (
                <ul className="pb-1.5 pl-12">
                  {c.shown.map((i) => (
                    <li key={i.id}>
                      <label className={cn("flex cursor-pointer items-center gap-2 py-0.5 text-sm", whole && "text-muted-foreground")}>
                        <Checkbox checked={whole || value.itemIds.includes(i.id)} disabled={whole} onCheckedChange={(v) => toggleItem(i.id, !!v)} />
                        <span className="flex-1">{i.name}</span>
                        {hasIt?.has(i.id) && <span className="pr-2 text-xs text-muted-foreground">already has it</span>}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Tick a category to give every item in it the group, or open it and tick single items.</p>
    </div>
  );
}
