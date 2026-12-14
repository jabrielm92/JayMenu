"use client";

/**
 * A 6-column POS grid for the layout editor. Tap a button to select it; with "Move" on, tap any cell
 * to move the selected button there (an occupied cell swaps). Empty cells are shown so gaps can be made.
 */
import { textOn } from "@/lib/menu/layout";
import { cn } from "@/lib/utils";

export type GridCell = { key: string; label: string; row: number; col: number; color: string; dim?: boolean; marker?: string };

export function LayoutGrid({
  cells,
  rows,
  selectedKey,
  moving,
  onSelect,
  onTarget,
  minHeight = 52,
  cols = 6,
  background = "#ffffff",
  onDropMove,
}: {
  /** Drag-and-drop (mouse): drop `key` onto a cell. Touch uses select + Move. */
  onDropMove?: (key: string, row: number, col: number) => void;
  cells: GridCell[];
  rows: number;
  selectedKey: string | null;
  moving: boolean;
  onSelect: (key: string) => void;
  onTarget: (row: number, col: number) => void;
  minHeight?: number;
  cols?: number;
  background?: string;
}) {
  const at = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
  const slots: { row: number; col: number }[] = [];
  for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) slots.push({ row: r, col: c });

  return (
    <div className="grid gap-1.5 rounded-lg border p-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, background }}>
      {slots.map(({ row, col }) => {
        const c = at.get(`${row}:${col}`);
        const sel = c && c.key === selectedKey;
        if (!c)
          return (
            <button
              key={`${row}:${col}`}
              type="button"
              aria-label={`Empty cell row ${row} column ${col}`}
              onClick={() => moving && onTarget(row, col)}
              onDragOver={(e) => onDropMove && e.preventDefault()}
              onDrop={(e) => onDropMove?.(e.dataTransfer.getData("text/plain"), row, col)}
              style={{ minHeight }}
              className={cn("rounded-md border border-dashed border-gray-400/40", moving && "border-amber-500/80 bg-amber-300/15 hover:bg-amber-300/30")}
            />
          );
        return (
          <button
            key={c.key}
            type="button"
            onClick={() => (moving && !sel ? onTarget(row, col) : onSelect(c.key))}
            draggable={!!onDropMove}
            onDragStart={(e) => e.dataTransfer.setData("text/plain", c.key)}
            onDragOver={(e) => onDropMove && e.preventDefault()}
            onDrop={(e) => {
              const k = e.dataTransfer.getData("text/plain");
              if (k && k !== c.key) onDropMove?.(k, row, col);
            }}
            style={{ background: c.color, color: textOn(c.color), minHeight }}
            className={cn(
              "rounded-md px-1 text-center text-xs leading-tight font-semibold break-words",
              c.dim && "opacity-40",
              sel && "ring-4 ring-amber-400 ring-offset-2",
              moving && !sel && "outline outline-2 outline-amber-400/60",
            )}
          >
            {c.label}
            {c.marker && ` ${c.marker}`}
          </button>
        );
      })}
    </div>
  );
}
