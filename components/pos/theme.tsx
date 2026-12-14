"use client";

/** Order-screen settings (colors, text size, sizes) available to every POS component. */
import { createContext, useContext } from "react";
import { DEFAULT_POS_SETTINGS, type PosSettings } from "@/lib/order/settings";

const PosThemeContext = createContext<PosSettings>(DEFAULT_POS_SETTINGS);
export const PosThemeProvider = PosThemeContext.Provider;
export const usePosTheme = () => useContext(PosThemeContext);

/** Grid columns as inline style (column count is a setting). */
export const colsStyle = (n: number): React.CSSProperties => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` });
