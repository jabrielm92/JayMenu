"use client";

/** Item grid (with folders and gaps), the always-visible Mod Bar, and the 3×6 category bar. */
import { ChevronLeftIcon } from "lucide-react";
import { place, rowsNeeded } from "@/lib/menu/layout";
import { colsStyle, usePosTheme } from "./theme";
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
  shown,
  itemsById,
}: {
  /** Is a button shown right now (not hidden on the order screen, and within its time slots)? */
  shown: (x: { posHidden?: boolean; timeSlotIds?: string[] }) => boolean;
  /** For shortcut buttons (items from other categories). */
  itemsById: Map<string, ResolvedItem>;
  category: ResolvedCategory;
  folderId: string | null;
  onItem: (item: ResolvedItem) => void;
  onFolder: (folderId: string) => void;
  onBack: () => void;
  /** Set for a "mods" category: show this group's modifiers instead of items. */
  modsView: GroupView | null;
  onModOption: (g: GroupView, o: PosOption) => void;
}) {
  const theme = usePosTheme();
  const cols = category.gridCols ?? theme.gridCols;
  if (modsView) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <p className="px-1 pb-2 text-xs text-[var(--pos-muted)]">
          {modsView.name} — tap to add to the selected line{modsView.source === "library" ? " as an add-on (not one of this item's modifier groups)" : ""}.
        </p>
        <div className="grid gap-2" style={colsStyle(cols)}>
          {modsView.options.map((o) => (
            <PosButton key={o.key} color={o.color ?? theme.modifierColor} disabled={!o.inStock} onClick={() => onModOption(modsView, o)}>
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
  type Cell = { id: string; name: string; sortOrder: number; row: number | null; col: number | null; item?: ResolvedItem; color?: string | null; folder?: { id: string; color: string | null } };
  const inThis = (fid: string | null | undefined) => (folder ? fid === folder.id : !fid || !category.folders.some((f) => f.id === fid));
  const shortcuts: Cell[] = category.shortcuts
    .filter((x) => inThis(x.folderId) && shown(x) && itemsById.has(x.itemId))
    .map((x) => {
      const item = itemsById.get(x.itemId)!;
      return { id: `sc:${x.id}`, name: item.posName ?? item.name, sortOrder: 1000 + x.sortOrder, row: x.gridRow, col: x.gridCol, item, color: x.color ?? item.color };
    });
  const items: Cell[] = category.items
    .filter((i) => inThis(i.folderId) && shown(i))
    .map((i) => ({ id: i.id, name: i.posName ?? i.name, sortOrder: i.sortOrder, row: i.gridRow ?? null, col: i.gridCol ?? null, item: i, color: i.color }));
  const folders: Cell[] = folder
    ? []
    : category.folders.filter((f) => shown(f)).map((f) => ({ id: f.id, name: f.name, sortOrder: f.sortOrder - 1000, row: f.gridRow, col: f.gridCol, folder: f }));
  const cells: Cell[] = [...folders, ...items, ...shortcuts];
  const placed = place(cells, cols);
  const rows = rowsNeeded(placed, 4);

  return (
    <div className="flex min-h-0 flex-1 flex-col p-2">
      {folder && (
        <div className="mb-2 flex items-center gap-2">
          <button type="button" onClick={onBack} className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[var(--pos-border)] px-3 text-sm font-semibold hover:bg-[var(--pos-soft)]">
            <ChevronLeftIcon className="size-4" /> Back
          </button>
          <span className="font-semibold">{folder.name}</span>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-2" style={{ ...colsStyle(cols), gridTemplateRows: `repeat(${rows}, auto)` }}>
          {placed.map((c) =>
            c.folder ? (
              <PosButton key={c.id} style={cellStyle(c.row, c.col)} color={c.folder.color ?? theme.folderColor} onClick={() => onFolder(c.id)}>
                {c.name} ▸
              </PosButton>
            ) : (
              <PosButton
                key={c.id}
                style={cellStyle(c.row, c.col)}
                color={c.color ?? theme.itemColor}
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
    <div className="space-y-1.5 border-t border-[var(--pos-border)] bg-[var(--pos-panel)] p-2">
      {prefixesFor && prefixesFor.length > 0 && <PrefixRow prefix={prefix} onPrefix={onPrefix} allowed={new Set(prefixesFor)} />}
      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:thin]">
        {pinned.length === 0 && <span className="py-3 text-xs text-[var(--pos-muted)]">No modifier groups pinned for this category — use All Mods.</span>}
        {pinned.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => onGroup(g.id)}
            className="min-h-[44px] shrink-0 rounded-md border border-[var(--pos-border)] bg-[var(--pos-soft)] px-3 text-sm font-semibold whitespace-nowrap hover:bg-[var(--pos-soft)]"
          >
            {g.name}
          </button>
        ))}
        <button type="button" onClick={onAllMods} className="ml-auto min-h-[44px] shrink-0 rounded-md bg-[var(--pos-accent)] px-4 text-sm font-bold text-[var(--pos-accent-text)]">
          All Mods
        </button>
      </div>
    </div>
  );
}

export function CategoryBar({ categories, activeId, onSelect, top }: { categories: ResolvedCategory[]; activeId: string | null; onSelect: (id: string) => void; top?: boolean }) {
  const theme = usePosTheme();
  const placed = place(
    categories.map((c) => ({ ...c, row: c.barRow, col: c.barCol })),
    theme.barCols,
  );
  const rows = rowsNeeded(placed, theme.barRows);
  return (
    <nav className={cn("border-[var(--pos-border)] bg-[var(--pos-bg)] p-2 max-sm:p-1.5", top ? "border-b" : "border-t")}>
      <div className={cn("grid gap-1.5 max-sm:gap-1", rows > theme.barRows && "max-h-[40vh] overflow-y-auto")} style={{ ...colsStyle(theme.barCols), gridTemplateRows: `repeat(${rows}, auto)` }}>
        {placed.map((c) => (
          <PosButton key={c.id} style={cellStyle(c.row, c.col)} className="max-sm:!min-h-11" color={c.color ?? theme.categoryColor} selected={c.id === activeId} onClick={() => onSelect(c.id)}>
            {c.posName ?? c.name}
          </PosButton>
        ))}
      </div>
    </nav>
  );
}
