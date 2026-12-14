"use client";

/** Item grid (with folders and gaps), the always-visible Mod Bar, and the 3×6 category bar. */
import { ChevronLeftIcon } from "lucide-react";
import { BAR_COLS, BAR_ROWS, DEFAULT_CATEGORY_COLOR, DEFAULT_FOLDER_COLOR, DEFAULT_ITEM_COLOR, GRID_COLS, place, rowsNeeded } from "@/lib/menu/layout";
import type { ResolvedCategory, ResolvedItem, TemplateSummary } from "@/lib/menu/resolve";
import { formatAddOn } from "@/lib/money";
import type { Armed } from "@/lib/order/prefixes";
import { cn } from "@/lib/utils";
import { PrefixRow } from "./group-popup";
import { PosButton } from "./pos-button";
import type { GroupView, PosOption } from "./pos-model";

const cellStyle = (row: number, col: number): React.CSSProperties => ({ gridRow: row, gridColumn: col });

export function ItemGrid({
  category,
  folderId,
  onItem,
  onFolder,
  onBack,
  modsView,
  onModOption,
}: {
  category: ResolvedCategory;
  folderId: string | null;
  onItem: (item: ResolvedItem) => void;
  onFolder: (folderId: string) => void;
  onBack: () => void;
  /** Set for a "mods" category: show this group's modifiers instead of items. */
  modsView: GroupView | null;
  onModOption: (g: GroupView, o: PosOption) => void;
}) {
  if (modsView) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <p className="px-1 pb-2 text-xs text-white/60">
          {modsView.name} — tap to add to the selected line{modsView.source === "library" ? " (from the Modifier Library)" : ""}.
        </p>
        <div className="grid grid-cols-6 gap-2">
          {modsView.options.map((o) => (
            <PosButton key={o.key} color={category.color ?? DEFAULT_CATEGORY_COLOR} disabled={!o.inStock} onClick={() => onModOption(modsView, o)}>
              <span>
                {o.name}
                {o.priceCents > 0 && <span className="block text-[11px] font-normal opacity-80">{formatAddOn(o.priceCents)}</span>}
              </span>
            </PosButton>
          ))}
        </div>
      </div>
    );
  }

  const folder = folderId ? category.folders.find((f) => f.id === folderId) : null;
  type Cell = { id: string; name: string; sortOrder: number; row: number | null; col: number | null; item?: ResolvedItem; folder?: { id: string; color: string | null } };
  const cells: Cell[] = folder
    ? category.items.filter((i) => i.folderId === folder.id).map((i) => ({ id: i.id, name: i.name, sortOrder: i.sortOrder, row: i.gridRow ?? null, col: i.gridCol ?? null, item: i }))
    : [
        ...category.folders.map((f) => ({ id: f.id, name: f.name, sortOrder: f.sortOrder - 1000, row: f.gridRow, col: f.gridCol, folder: f })),
        ...category.items
          .filter((i) => !i.folderId || !category.folders.some((f) => f.id === i.folderId))
          .map((i) => ({ id: i.id, name: i.name, sortOrder: i.sortOrder, row: i.gridRow ?? null, col: i.gridCol ?? null, item: i })),
      ];
  const placed = place(cells, GRID_COLS);
  const rows = rowsNeeded(placed, 4);

  return (
    <div className="flex min-h-0 flex-1 flex-col p-2">
      {folder && (
        <div className="mb-2 flex items-center gap-2">
          <button type="button" onClick={onBack} className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-white/25 px-3 text-sm font-semibold hover:bg-white/10">
            <ChevronLeftIcon className="size-4" /> Back
          </button>
          <span className="font-semibold">{folder.name}</span>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-6 gap-2" style={{ gridTemplateRows: `repeat(${rows}, minmax(56px, auto))` }}>
          {placed.map((c) =>
            c.folder ? (
              <PosButton key={c.id} style={cellStyle(c.row, c.col)} color={c.folder.color ?? category.color ?? DEFAULT_FOLDER_COLOR} onClick={() => onFolder(c.id)}>
                {c.name} ▸
              </PosButton>
            ) : (
              <PosButton
                key={c.id}
                style={cellStyle(c.row, c.col)}
                color={c.item!.color ?? DEFAULT_ITEM_COLOR}
                disabled={!c.item!.isAvailable}
                title={c.item!.isAvailable ? undefined : "Unavailable"}
                onClick={() => onItem(c.item!)}
              >
                {c.name}
              </PosButton>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Mod Bar: pinned modifier groups + All Mods. Prefixes live in the modifier pop-ups; the prefix row only
 * shows here while a "mods" category is open (its buttons apply straight to the ticket, no pop-up).
 */
export function ModBar({
  prefix,
  onPrefix,
  prefixesFor,
  pinned,
  onGroup,
  onAllMods,
}: {
  prefix: Armed | null;
  onPrefix: (p: Armed | null) => void;
  /** Allowed prefixes of the open mods category's group; null = no prefix row. */
  prefixesFor: string[] | null;
  pinned: TemplateSummary[];
  onGroup: (groupId: string) => void;
  onAllMods: () => void;
}) {
  return (
    <div className="space-y-1.5 border-t border-white/10 bg-[#141118] p-2">
      {prefixesFor && prefixesFor.length > 0 && <PrefixRow prefix={prefix} onPrefix={onPrefix} allowed={new Set(prefixesFor)} />}
      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:thin]">
        {pinned.length === 0 && <span className="py-3 text-xs text-white/50">No modifier groups pinned for this category — use All Mods.</span>}
        {pinned.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => onGroup(g.id)}
            className="min-h-[44px] shrink-0 rounded-md border border-white/20 bg-white/10 px-3 text-sm font-semibold whitespace-nowrap hover:bg-white/20"
          >
            {g.name}
          </button>
        ))}
        <button type="button" onClick={onAllMods} className="ml-auto min-h-[44px] shrink-0 rounded-md bg-sky-500 px-4 text-sm font-bold text-black">
          All Mods
        </button>
      </div>
    </div>
  );
}

export function CategoryBar({ categories, activeId, onSelect }: { categories: ResolvedCategory[]; activeId: string | null; onSelect: (id: string) => void }) {
  const placed = place(
    categories.map((c) => ({ ...c, row: c.barRow, col: c.barCol })),
    BAR_COLS,
  );
  const rows = rowsNeeded(placed, BAR_ROWS);
  return (
    <nav className="border-t border-white/10 bg-[#0d0b10] p-2">
      <div className={cn("grid grid-cols-6 gap-1.5", rows > BAR_ROWS && "max-h-[180px] overflow-y-auto")} style={{ gridTemplateRows: `repeat(${rows}, minmax(48px, auto))` }}>
        {placed.map((c) => (
          <PosButton key={c.id} style={cellStyle(c.row, c.col)} color={c.color ?? DEFAULT_CATEGORY_COLOR} selected={c.id === activeId} onClick={() => onSelect(c.id)} className="min-h-[48px]">
            {c.name}
          </PosButton>
        ))}
      </div>
    </nav>
  );
}
