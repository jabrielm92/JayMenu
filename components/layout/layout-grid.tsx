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
}: {
  cells: GridCell[];
  rows: number;
  selectedKey: string | null;
  moving: boolean;
  onSelect: (key: string) => void;
  onTarget: (row: number, col: number) => void;
  minHeight?: number;
}) {
  const at = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
  const slots: { row: number; col: number }[] = [];
  for (let r = 1; r <= rows; r++) for (let c = 1; c <= 6; c++) slots.push({ row: r, col: c });

  return (
    <div className="grid grid-cols-6 gap-1.5 rounded-lg bg-[#0d0b10] p-2">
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
              style={{ minHeight }}
              className={cn("rounded-md border border-dashed border-white/15", moving && "border-yellow-300/70 bg-yellow-300/10 hover:bg-yellow-300/25")}
            />
          );
        return (
          <button
            key={c.key}
            type="button"
            onClick={() => (moving && !sel ? onTarget(row, col) : onSelect(c.key))}
            style={{ background: c.color, color: textOn(c.color), minHeight }}
            className={cn(
              "rounded-md px-1 text-center text-xs leading-tight font-semibold break-words",
              c.dim && "opacity-40",
              sel && "ring-4 ring-yellow-300 ring-offset-2 ring-offset-[#0d0b10]",
              moving && !sel && "outline outline-2 outline-yellow-300/50",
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
