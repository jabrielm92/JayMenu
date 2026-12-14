/**
 * Order-screen layout: the 3×6 category bar and each category's 6-column item grid.
 * Saved positions are kept exactly (gaps allowed). Anything without a position — or whose
 * saved cell is already taken — fills the next free cell, row by row. Pure functions.
 */

export const BAR_ROWS = 3;
export const BAR_COLS = 6;
export const GRID_COLS = 6;

export type Cell = { row: number; col: number };
export type Placeable = { id: string; sortOrder: number; name: string; row: number | null; col: number | null };
export type Placed<T> = T & Cell;

const cellKey = (c: Cell) => `${c.row}:${c.col}`;
const valid = (row: number | null, col: number | null, cols: number): row is number =>
  row !== null && col !== null && row >= 1 && col >= 1 && col <= cols;

/** Place things on a grid `cols` wide. Earlier sortOrder wins a contested cell. */
export function place<T extends Placeable>(things: T[], cols: number): Placed<T>[] {
  const ordered = [...things].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const taken = new Set<string>();
  const out = new Map<string, Placed<T>>();
  for (const t of ordered) {
    if (valid(t.row, t.col, cols) && !taken.has(cellKey({ row: t.row, col: t.col! }))) {
      taken.add(cellKey({ row: t.row, col: t.col! }));
      out.set(t.id, { ...t, row: t.row, col: t.col! });
    }
  }
  let cursor = 0; // row-major index of the next cell to try
  for (const t of ordered) {
    if (out.has(t.id)) continue;
    let cell: Cell;
    do {
      cell = { row: Math.floor(cursor / cols) + 1, col: (cursor % cols) + 1 };
      cursor++;
    } while (taken.has(cellKey(cell)));
    taken.add(cellKey(cell));
    out.set(t.id, { ...t, ...cell });
  }
  return ordered.map((t) => out.get(t.id)!);
}

/** Number of rows needed to show placed things (at least `min`). */
export const rowsNeeded = (placed: Cell[], min = 1) => Math.max(min, ...placed.map((p) => p.row));

/** Readable text color for a button background. */
export function textOn(hex: string | null | undefined): "#111111" | "#ffffff" {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return "#111111";
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? "#111111" : "#ffffff";
}

/** Default colors, from the old POS palette. */
export const DEFAULT_ITEM_COLOR = "#e3eaa9";
export const DEFAULT_CATEGORY_COLOR = "#dcd0f3";
export const DEFAULT_FOLDER_COLOR = "#f2c14e";
export const POS_PALETTE = ["#c94a77", "#dcd0f3", "#93d6cf", "#5b78e3", "#a40fe0", "#e3eaa9", "#e8a3bd", "#b9e6e0", "#f2c14e", "#9fd36b", "#f28c5b", "#d9d9d9"];
