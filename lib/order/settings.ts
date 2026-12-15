/**
 * Order-screen look & layout settings, stored as JSON on the store (Store.posSettings).
 * Anything missing or invalid falls back to the defaults: white background, green buttons.
 */

export type TextSize = "sm" | "md" | "lg";
export type BarPosition = "bottom" | "top";

export type PosSettings = {
  /** Screen background; panels / text / borders are derived from it (light or dark). */
  background: string;
  /** Default button colors (an item / category / folder / modifier can still set its own). */
  itemColor: string;
  categoryColor: string;
  folderColor: string;
  modifierColor: string;
  /** Save order, Done, All Mods */
  accentColor: string;
  textSize: TextSize;
  /** Category bar size */
  barRows: number;
  barCols: number;
  /** Item grid columns when a category doesn't set its own */
  gridCols: number;
  /** Category bar under the items (default) or above them. */
  barPosition: BarPosition;
  /** Bumped when default look changes (used once by start-up to clear old seeded colors) */
  themeVersion?: number;
};

export const THEME_VERSION = 2;

export const DEFAULT_POS_SETTINGS: PosSettings = {
  background: "#ffffff",
  itemColor: "#16a34a",
  categoryColor: "#15803d",
  folderColor: "#4ade80",
  modifierColor: "#dcfce7",
  accentColor: "#16a34a",
  textSize: "md",
  barRows: 3,
  barCols: 6,
  gridCols: 6,
  barPosition: "bottom",
};

const HEX = /^#[0-9a-f]{6}$/i;
const clampInt = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : undefined);

/** Stored JSON → full settings (defaults fill the gaps). */
export function readPosSettings(json: unknown): PosSettings {
  const s = { ...DEFAULT_POS_SETTINGS };
  if (!json || typeof json !== "object") return s;
  const j = json as Record<string, unknown>;
  for (const k of ["background", "itemColor", "categoryColor", "folderColor", "modifierColor", "accentColor"] as const)
    if (typeof j[k] === "string" && HEX.test(j[k] as string)) s[k] = j[k] as string;
  if (j.textSize === "sm" || j.textSize === "md" || j.textSize === "lg") s.textSize = j.textSize;
  s.barRows = clampInt(j.barRows, 1, 6) ?? s.barRows;
  s.barCols = clampInt(j.barCols, 3, 10) ?? s.barCols;
  s.gridCols = clampInt(j.gridCols, 3, 10) ?? s.gridCols;
  if (j.barPosition === "top" || j.barPosition === "bottom") s.barPosition = j.barPosition;
  if (typeof j.themeVersion === "number") s.themeVersion = j.themeVersion;
  return s;
}

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0);
}

/** CSS variables for the order screen, derived from the background (light vs dark). */
export function themeVars(s: PosSettings): Record<string, string> {
  const light = luminance(s.background) > 0.4;
  const accentText = luminance(s.accentColor) > 0.35 ? "#111111" : "#ffffff";
  return light
    ? {
        "--pos-bg": s.background,
        "--pos-panel": "color-mix(in oklab, " + s.background + " 94%, #000)",
        "--pos-soft": "color-mix(in oklab, " + s.background + " 88%, #000)",
        "--pos-text": "#111111",
        "--pos-muted": "#5f6368",
        "--pos-border": "color-mix(in oklab, " + s.background + " 80%, #000)",
        "--pos-accent": s.accentColor,
        "--pos-accent-text": accentText,
      }
    : {
        "--pos-bg": s.background,
        "--pos-panel": "color-mix(in oklab, " + s.background + " 88%, #fff)",
        "--pos-soft": "color-mix(in oklab, " + s.background + " 80%, #fff)",
        "--pos-text": "#ffffff",
        "--pos-muted": "#b8b3bf",
        "--pos-border": "color-mix(in oklab, " + s.background + " 70%, #fff)",
        "--pos-accent": s.accentColor,
        "--pos-accent-text": accentText,
      };
}

export const TEXT_SIZE: Record<TextSize, { text: string; minH: number; label: string }> = {
  sm: { text: "text-[12px]", minH: 48, label: "Small" },
  md: { text: "text-[13px]", minH: 56, label: "Medium" },
  lg: { text: "text-[16px]", minH: 68, label: "Large" },
};
