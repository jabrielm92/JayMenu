"use client";

/**
 * POS Layout editor: the 3×6 category bar, each category's item grid (positions, colors, folders),
 * "mods" categories, and Mod Bar pins. What you set here is exactly what the order screen shows.
 * Moves save the whole grid's current positions so nothing else shifts.
 */
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, ExternalLinkIcon, FolderPlusIcon, MoveIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  createFolderAction,
  deleteFolderAction,
  setBarPositionsAction,
  setGridPositionsAction,
  setModBarPinsAction,
  setPinTimeSlotsAction,
  createShortcutAction,
  updateShortcutAction,
  deleteShortcutAction,
  updateCategoryAction,
  updateFolderAction,
  updateItemAction,
} from "@/app/stores/[storeId]/actions";
import { useConfirm } from "@/components/editor/confirm";
import { MenuDataProvider } from "@/components/editor/menu-data";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { place, rowsNeeded } from "@/lib/menu/layout";
import type { ResolvedCategory } from "@/lib/menu/resolve";
import type { PosData } from "@/lib/order/pos-data";
import { cn } from "@/lib/utils";
import { ColorPicker } from "./color-picker";
import { PosSettingsPanel } from "./pos-settings-panel";
import { SlotPicker, TimeSlotsManager } from "./time-slots";
import { LayoutGrid, type GridCell } from "./layout-grid";

type Pos = { row: number; col: number };

/** Positions for every cell after moving `key` to `to` (an occupant swaps into `key`'s old cell). */
function withMove<T extends { key: string } & Pos>(cells: T[], key: string, to: Pos): Map<string, Pos> {
  const from = cells.find((c) => c.key === key)!;
  const occupant = cells.find((c) => c.row === to.row && c.col === to.col && c.key !== key);
  const out = new Map(cells.map((c) => [c.key, { row: c.row, col: c.col }]));
  out.set(key, to);
  if (occupant) out.set(occupant.key, { row: from.row, col: from.col });
  return out;
}

function RowColPicker({ value, maxRow, maxCol, onPick }: { value: Pos; maxRow: number; maxCol: number; onPick: (p: Pos) => void }) {
  return (
    <div className="flex items-center gap-1 text-sm">
      <span className="text-muted-foreground">Row</span>
      <select value={value.row} onChange={(e) => onPick({ row: Number(e.target.value), col: value.col })} className="h-8 rounded-md border bg-background px-1">
        {Array.from({ length: maxRow }, (_, i) => i + 1).map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
      <span className="ml-1 text-muted-foreground">Col</span>
      <select value={value.col} onChange={(e) => onPick({ row: value.row, col: Number(e.target.value) })} className="h-8 rounded-md border bg-background px-1">
        {Array.from({ length: maxCol }, (_, i) => i + 1).map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
    </div>
  );
}

/** Show on order screen · button name · time slots. */
function ShowControls({
  hidden,
  onHidden,
  name,
  nameFallback,
  onName,
  slots,
  timeSlotIds,
  onSlots,
}: {
  hidden: boolean;
  onHidden: (v: boolean) => void;
  name?: string | null;
  nameFallback?: string;
  onName?: (v: string | null) => void;
  slots: PosData["timeSlots"];
  timeSlotIds: string[];
  onSlots: (ids: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          <Switch checked={!hidden} onCheckedChange={(v) => onHidden(!v)} aria-label="Show on order screen" /> Show on order screen
        </label>
        {onName && (
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Button name</span>
            <Input
              key={name ?? ""}
              defaultValue={name ?? ""}
              placeholder={nameFallback}
              className="h-8 w-40"
              onBlur={(e) => (e.target.value.trim() || null) !== (name ?? null) && onName(e.target.value.trim() || null)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </label>
        )}
      </div>
      <SlotPicker slots={slots} value={timeSlotIds} onChange={onSlots} />
    </div>
  );
}

function PinList({ title, pins, data, onSave, onSlots }: { title: string; pins: PosData["pins"]; data: PosData; onSave: (ids: string[]) => void; onSlots: (pinId: string, ids: string[]) => void }) {
  const ids = pins.map((p) => p.groupId);
  const name = (id: string) => data.templates.find((t) => t.id === id)?.name ?? "?";
  const move = (i: number, d: -1 | 1) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onSave(next);
  };
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium">{title}</h4>
      {ids.length === 0 && <p className="text-xs text-muted-foreground">Nothing pinned.</p>}
      <ol className="space-y-1">
        {ids.map((id, i) => (
          <li key={id} className="space-y-1 rounded-md border px-2 py-1 text-sm">
            <div className="flex items-center gap-1">
            <span className="flex-1">{name(id)}</span>
            <Button variant="ghost" size="icon-xs" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUpIcon />
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label="Move down" disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
              <ArrowDownIcon />
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label={`Unpin ${name(id)}`} onClick={() => onSave(ids.filter((x) => x !== id))}>
              <XIcon />
            </Button>
            </div>
            {data.timeSlots.length > 0 && <SlotPicker slots={data.timeSlots} value={pins[i].timeSlotIds} onChange={(v) => onSlots(pins[i].id, v)} />}
          </li>
        ))}
      </ol>
      <select
        value=""
        onChange={(e) => e.target.value && onSave([...ids, e.target.value])}
        className="h-8 w-full rounded-md border bg-background px-2 text-sm"
        aria-label={`Pin a modifier group — ${title}`}
      >
        <option value="">+ Pin a modifier group…</option>
        {data.templates
          .filter((t) => !ids.includes(t.id))
          .map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.type ? ` (${t.type})` : ""}
            </option>
          ))}
      </select>
    </div>
  );
}

export function PosLayoutEditor({ data }: { data: PosData }) {
  const { run } = useChange();
  const confirm = useConfirm();
  const cats = data.menu.categories;
  const [catId, setCatId] = useState<string | null>(cats[0]?.id ?? null);
  const [barMoving, setBarMoving] = useState(false);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [cellKey, setCellKey] = useState<string | null>(null);
  const [cellMoving, setCellMoving] = useState(false);
  const [newFolder, setNewFolder] = useState("");

  const cat: ResolvedCategory | undefined = cats.find((c) => c.id === catId) ?? cats[0];
  const S = data.settings;
  const gridCols = cat?.gridCols ?? S.gridCols;

  // ----- category bar -----
  const barPlaced = place(cats.map((c) => ({ ...c, key: c.id, row: c.barRow, col: c.barCol })), S.barCols);
  const barRows = rowsNeeded(barPlaced, S.barRows);
  const timed = (ids: string[] | undefined) => (ids?.length ? "⏱" : undefined);
  const barCells: GridCell[] = barPlaced.map((c) => ({ key: c.id, label: c.posName ?? c.name, row: c.row, col: c.col, color: c.color ?? S.categoryColor, dim: c.posHidden || (!c.isActive && !c.modGroupId), marker: timed(c.timeSlotIds) }));
  const moveCategory = (to: Pos, key = cat?.id) => {
    if (!key) return;
    const pos = withMove(barPlaced, key, to);
    setBarMoving(false);
    void run(() => setBarPositionsAction({ storeId: data.storeId, cells: [...pos].map(([categoryId, p]) => ({ categoryId, ...p })) }));
  };

  // ----- item grid -----
  const folder = cat && folderId ? cat.folders.find((f) => f.id === folderId) : undefined;
  type Thing = { key: string; kind: "item" | "folder" | "shortcut"; id: string; name: string; sortOrder: number; row: number | null; col: number | null; color: string; dim?: boolean; marker?: string };
  const allItems = new Map(cats.flatMap((c) => c.items.map((i) => [i.id, i] as const)));
  const inThis = (fid: string | null | undefined) => (folder ? fid === folder.id : !fid || !cat?.folders.some((f) => f.id === fid));
  const things: Thing[] = !cat
    ? []
    : [
        ...(folder ? [] : cat.folders.map((f): Thing => ({ key: `folder:${f.id}`, kind: "folder", id: f.id, name: f.name, sortOrder: f.sortOrder - 1000, row: f.gridRow, col: f.gridCol, color: f.color ?? S.folderColor, dim: f.posHidden, marker: [timed(f.timeSlotIds), "▸"].filter(Boolean).join(" ") }))),
        ...cat.items
          .filter((i) => inThis(i.folderId))
          .map((i): Thing => ({ key: `item:${i.id}`, kind: "item", id: i.id, name: i.posName ?? i.name, sortOrder: i.sortOrder, row: i.gridRow ?? null, col: i.gridCol ?? null, color: i.color ?? S.itemColor, dim: !i.isAvailable || i.posHidden, marker: timed(i.timeSlotIds) })),
        ...cat.shortcuts
          .filter((x) => inThis(x.folderId) && allItems.has(x.itemId))
          .map((x): Thing => {
            const it = allItems.get(x.itemId)!;
            return { key: `shortcut:${x.id}`, kind: "shortcut", id: x.id, name: it.posName ?? it.name, sortOrder: 1000 + x.sortOrder, row: x.gridRow, col: x.gridCol, color: x.color ?? it.color ?? S.itemColor, dim: x.posHidden, marker: [timed(x.timeSlotIds), "↗"].filter(Boolean).join(" ") };
          }),
      ];
  const placed = place(things, gridCols);
  const gridRows = rowsNeeded(placed, 3) + 1; // one spare row to move things into
  const selected = placed.find((p) => p.key === cellKey);
  const saveGrid = (pos: Map<string, Pos | { row: null; col: null }>) =>
    cat &&
    run(() =>
      setGridPositionsAction({
        categoryId: cat.id,
        cells: [...pos].map(([key, p]) => {
          const [kind, id] = key.split(":") as ["item" | "folder" | "shortcut", string];
          return { kind, id, row: p.row, col: p.col };
        }),
      }),
    );
  const moveCell = (to: Pos, key = selected?.key) => {
    if (!key) return;
    setCellMoving(false);
    void saveGrid(withMove(placed, key, to));
  };

  const selectCategory = (id: string) => {
    setCatId(id);
    setFolderId(null);
    setCellKey(null);
    setCellMoving(false);
    setBarMoving(false);
  };

  const catPins = data.pins.filter((p) => p.categoryId === cat?.id);
  const globalPins = data.pins.filter((p) => p.categoryId === null);
  const selItem = selected?.kind === "item" ? cat?.items.find((i) => i.id === selected.id) : undefined;
  const selFolder = selected?.kind === "folder" ? cat?.folders.find((f) => f.id === selected.id) : undefined;
  const selShortcut = selected?.kind === "shortcut" ? cat?.shortcuts.find((x) => x.id === selected.id) : undefined;
  const scItem = selShortcut ? allItems.get(selShortcut.itemId) : undefined;

  return (
    <MenuDataProvider categories={data.menu.categories} templates={data.templates}>
      <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">POS Layout</h1>
              <p className="text-sm text-muted-foreground">Tap a button to select it, then use Move and tap where it should go (an occupied spot swaps).</p>
            </div>
            <Link href={`/order/${data.storeId}`} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">
              Open order screen <ExternalLinkIcon className="size-3.5" />
            </Link>
          </div>

          <PosSettingsPanel storeId={data.storeId} settings={S} />
          <TimeSlotsManager storeId={data.storeId} slots={data.timeSlots} />

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            {/* ---------- left: category bar + category settings + pins ---------- */}
            <div className="space-y-4">
              <section className="space-y-2">
                <h2 className="font-semibold">Category bar</h2>
                <LayoutGrid cells={barCells} rows={barRows + (barMoving ? 1 : 0)} selectedKey={cat?.id ?? null} moving={barMoving} onSelect={selectCategory} onTarget={(row, col) => moveCategory({ row, col })} minHeight={44} cols={S.barCols} background={S.background} onDropMove={(key, row, col) => moveCategory({ row, col }, key)} />
              </section>

              {cat && (
                <section className="space-y-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="flex-1 font-semibold">{cat.name}</h3>
                    <Button size="sm" variant={barMoving ? "default" : "outline"} onClick={() => setBarMoving(!barMoving)}>
                      <MoveIcon /> {barMoving ? "Tap a spot on the bar…" : "Move on bar"}
                    </Button>
                    {(() => {
                      const p = barPlaced.find((c) => c.id === cat.id)!;
                      return <RowColPicker value={p} maxRow={barRows + 1} maxCol={S.barCols} onPick={moveCategory} />;
                    })()}
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Color</span>
                    <ColorPicker value={cat.color} onChange={(color) => run(() => updateCategoryAction({ categoryId: cat.id, patch: { color } }))} />
                  </div>
                  <ShowControls
                    hidden={cat.posHidden}
                    onHidden={(v) => run(() => updateCategoryAction({ categoryId: cat.id, patch: { posHidden: v } }))}
                    name={cat.posName}
                    nameFallback={cat.name}
                    onName={(v) => run(() => updateCategoryAction({ categoryId: cat.id, patch: { posName: v } }))}
                    slots={data.timeSlots}
                    timeSlotIds={cat.timeSlotIds}
                    onSlots={(v) => run(() => updateCategoryAction({ categoryId: cat.id, patch: { timeSlotIds: v } }))}
                  />
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Item grid columns</span>
                    <select
                      value={cat.gridCols ?? ""}
                      onChange={(e) => run(() => updateCategoryAction({ categoryId: cat.id, patch: { gridCols: e.target.value ? Number(e.target.value) : null } }))}
                      className="h-8 rounded-md border bg-background px-2"
                    >
                      <option value="">Default ({S.gridCols})</option>
                      {Array.from({ length: 8 }, (_, i) => i + 3).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Mods category</span>
                    <select
                      value={cat.modGroupId ?? ""}
                      onChange={(e) => run(() => updateCategoryAction({ categoryId: cat.id, patch: { modGroupId: e.target.value || null } }))}
                      className="h-8 rounded-md border bg-background px-2"
                    >
                      <option value="">No — shows its items</option>
                      {data.templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          Yes — shows {t.name} modifiers
                        </option>
                      ))}
                    </select>
                  </label>
                </section>
              )}

              {cat && (
                <section className="grid gap-4 rounded-lg border p-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <h3 className="font-semibold">Mod Bar pins</h3>
                    <p className="text-xs text-muted-foreground">Modifier groups shown as buttons on the order screen&apos;s Mod Bar. “All Mods” always reaches every group.</p>
                  </div>
                  <PinList title={`For ${cat.name}`} pins={catPins} data={data} onSlots={(pinId, v) => run(() => setPinTimeSlotsAction({ pinId, timeSlotIds: v }))} onSave={(ids) => run(() => setModBarPinsAction({ storeId: data.storeId, categoryId: cat.id, groupIds: ids }))} />
                  <PinList title="For every category" pins={globalPins} data={data} onSlots={(pinId, v) => run(() => setPinTimeSlotsAction({ pinId, timeSlotIds: v }))} onSave={(ids) => run(() => setModBarPinsAction({ storeId: data.storeId, categoryId: null, groupIds: ids }))} />
                </section>
              )}
            </div>

            {/* ---------- right: item grid ---------- */}
            {cat && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {folder ? (
                    <>
                      <Button variant="outline" size="sm" onClick={() => (setFolderId(null), setCellKey(null), setCellMoving(false))}>
                        <ChevronLeftIcon /> {cat.name}
                      </Button>
                      <h2 className="font-semibold">Folder: {folder.name}</h2>
                    </>
                  ) : (
                    <h2 className="font-semibold">{cat.name} — item grid</h2>
                  )}
                  <div className="ml-auto flex flex-wrap gap-2">
                    {!folder && !cat.modGroupId && (
                      <form
                        className="flex gap-1"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (newFolder.trim() && (await run(() => createFolderAction({ categoryId: cat.id, name: newFolder })))) setNewFolder("");
                        }}
                      >
                        <Input value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="New folder name" className="h-8 w-40" />
                        <Button size="sm" variant="outline" type="submit" disabled={!newFolder.trim()}>
                          <FolderPlusIcon /> Add
                        </Button>
                      </form>
                    )}
                    {!cat.modGroupId && (
                      <select
                        value=""
                        aria-label="Add a shortcut to an item from another category"
                        onChange={(e) => e.target.value && run(() => createShortcutAction({ categoryId: cat.id, itemId: e.target.value, folderId: folder?.id ?? null }))}
                        className="h-8 max-w-48 rounded-md border bg-background px-2 text-sm"
                      >
                        <option value="">+ Shortcut to an item…</option>
                        {cats
                          .filter((c) => c.id !== cat.id && c.items.length)
                          .map((c) => (
                            <optgroup key={c.id} label={c.name}>
                              {c.items.map((i) => (
                                <option key={i.id} value={i.id}>
                                  {i.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                      </select>
                    )}
                    {!cat.modGroupId && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          if (await confirm({ title: "Reset to automatic layout?", description: "Saved positions in this grid are cleared; buttons fill in order.", confirmLabel: "Reset" }))
                            void saveGrid(new Map(placed.map((p) => [p.key, { row: null, col: null }])));
                        }}
                      >
                        <RotateCcwIcon /> Auto layout
                      </Button>
                    )}
                  </div>
                </div>

                {cat.modGroupId ? (
                  <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    This is a mods category: on the order screen its grid shows the <b>{data.templates.find((t) => t.id === cat.modGroupId)?.name}</b> modifiers, applied to the selected line.
                  </p>
                ) : (
                  <LayoutGrid
                    cells={placed.map((p) => ({ key: p.key, label: p.name, row: p.row, col: p.col, color: p.color, dim: p.dim, marker: p.marker }))}
                    rows={gridRows}
                    selectedKey={cellKey}
                    moving={cellMoving}
                    onSelect={(k) => (setCellKey(k === cellKey ? null : k), setCellMoving(false))}
                    onTarget={(row, col) => moveCell({ row, col })}
                    cols={gridCols}
                    background={S.background}
                    onDropMove={(key, row, col) => moveCell({ row, col }, key)}
                  />
                )}

                {selected && (selItem || selFolder || selShortcut) && (
                  <section className="space-y-3 rounded-lg border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="flex-1 font-semibold">
                        {selected.name}
                        {selFolder && <span className="ml-1 text-xs font-normal text-muted-foreground">folder</span>}
                        {selShortcut && <span className="ml-1 text-xs font-normal text-muted-foreground">shortcut ↗ (same item, from {cats.find((c) => c.id === scItem?.categoryId)?.name})</span>}
                      </h3>
                      <Button size="sm" variant={cellMoving ? "default" : "outline"} onClick={() => setCellMoving(!cellMoving)}>
                        <MoveIcon /> {cellMoving ? "Tap a cell…" : "Move"}
                      </Button>
                      <RowColPicker value={selected} maxRow={gridRows} maxCol={gridCols} onPick={moveCell} />
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs text-muted-foreground">Button color</span>
                      <ColorPicker
                        value={(selItem ? selItem.color : selFolder ? selFolder.color : selShortcut!.color) ?? null}
                        onChange={(color) =>
                          run(() =>
                            selItem
                              ? updateItemAction({ itemId: selItem.id, patch: { color } })
                              : selFolder
                                ? updateFolderAction({ folderId: selFolder.id, patch: { color } })
                                : updateShortcutAction({ shortcutId: selShortcut!.id, patch: { color } }),
                          )
                        }
                      />
                    </div>
                    {selItem && (
                      <>
                        <ShowControls
                          hidden={selItem.posHidden ?? false}
                          onHidden={(v) => run(() => updateItemAction({ itemId: selItem.id, patch: { posHidden: v } }))}
                          name={selItem.posName}
                          nameFallback={selItem.name}
                          onName={(v) => run(() => updateItemAction({ itemId: selItem.id, patch: { posName: v } }))}
                          slots={data.timeSlots}
                          timeSlotIds={selItem.timeSlotIds ?? []}
                          onSlots={(v) => run(() => updateItemAction({ itemId: selItem.id, patch: { timeSlotIds: v } }))}
                        />
                        <label className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="text-muted-foreground">Modifier pop-up</span>
                          <select
                            value={selItem.posPopup ?? "required"}
                            onChange={(e) => run(() => updateItemAction({ itemId: selItem.id, patch: { posPopup: e.target.value as "always" | "required" | "never" } }))}
                            className="h-8 rounded-md border bg-background px-2"
                          >
                            <option value="required">Opens only if it has required choices</option>
                            <option value="always">Always opens when added</option>
                            <option value="never">Never opens (use the Mod Bar)</option>
                          </select>
                        </label>
                      </>
                    )}
                    {selFolder && (
                      <ShowControls
                        hidden={selFolder.posHidden ?? false}
                        onHidden={(v) => run(() => updateFolderAction({ folderId: selFolder.id, patch: { posHidden: v } }))}
                        slots={data.timeSlots}
                        timeSlotIds={selFolder.timeSlotIds ?? []}
                        onSlots={(v) => run(() => updateFolderAction({ folderId: selFolder.id, patch: { timeSlotIds: v } }))}
                      />
                    )}
                    {selShortcut && (
                      <>
                        <ShowControls
                          hidden={selShortcut.posHidden}
                          onHidden={(v) => run(() => updateShortcutAction({ shortcutId: selShortcut.id, patch: { posHidden: v } }))}
                          slots={data.timeSlots}
                          timeSlotIds={selShortcut.timeSlotIds}
                          onSlots={(v) => run(() => updateShortcutAction({ shortcutId: selShortcut.id, patch: { timeSlotIds: v } }))}
                        />
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="text-muted-foreground">Folder</span>
                          <select
                            value={selShortcut.folderId ?? ""}
                            onChange={(e) => (setCellKey(null), run(() => updateShortcutAction({ shortcutId: selShortcut.id, patch: { folderId: e.target.value || null } })))}
                            className="h-8 rounded-md border bg-background px-2"
                          >
                            <option value="">Main grid ({cat.name})</option>
                            {cat.folders.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name} ▸
                              </option>
                            ))}
                          </select>
                          {scItem && (
                            <Link href={`/stores/${data.storeId}/menu?item=${scItem.id}`} className="text-xs text-primary hover:underline">
                              Edit {scItem.name} →
                            </Link>
                          )}
                          <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => (setCellKey(null), run(() => deleteShortcutAction({ shortcutId: selShortcut.id })))}>
                            <Trash2Icon /> Remove shortcut
                          </Button>
                        </div>
                      </>
                    )}
                    {selItem && (
                      <label className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Folder</span>
                        <select
                          value={selItem.folderId ?? ""}
                          onChange={(e) => {
                            setCellKey(null);
                            void run(() => updateItemAction({ itemId: selItem.id, patch: { folderId: e.target.value || null } }));
                          }}
                          className="h-8 rounded-md border bg-background px-2"
                        >
                          <option value="">Main grid ({cat.name})</option>
                          {cat.folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ▸
                            </option>
                          ))}
                        </select>
                        <Link href={`/stores/${data.storeId}/menu?item=${selItem.id}`} className="text-xs text-primary hover:underline">
                          Edit item & modifier groups →
                        </Link>
                      </label>
                    )}
                    {selFolder && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          key={selFolder.name}
                          defaultValue={selFolder.name}
                          aria-label="Folder name"
                          className="h-8 w-48"
                          onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== selFolder.name && run(() => updateFolderAction({ folderId: selFolder.id, patch: { name: e.target.value.trim() } }))}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        />
                        <Button size="sm" variant="outline" onClick={() => (setFolderId(selFolder.id), setCellKey(null), setCellMoving(false))}>
                          Open folder
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={async () => {
                            if (await confirm({ title: `Delete folder "${selFolder.name}"?`, description: "Its items move back to the main grid. You can undo before publishing.", confirmLabel: "Delete folder", destructive: true })) {
                              setCellKey(null);
                              await run(() => deleteFolderAction({ folderId: selFolder.id }));
                            }
                          }}
                        >
                          <Trash2Icon /> Delete
                        </Button>
                      </div>
                    )}
                  </section>
                )}
                {!selected && !cat.modGroupId && <p className={cn("text-xs text-muted-foreground")}>Tip: dashed cells are gaps — they stay empty on the order screen.</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </MenuDataProvider>
  );
}
