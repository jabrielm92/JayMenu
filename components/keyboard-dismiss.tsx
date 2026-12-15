"use client";

/** Touch screens: tapping anywhere outside a text field closes the on-screen keyboard. */
import { useEffect } from "react";

const EDITABLE = "input, textarea, select, [contenteditable=''], [contenteditable='true']";

export function KeyboardDismiss() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !active.matches(EDITABLE)) return;
      const target = e.target as Element | null;
      if (target?.closest(EDITABLE) || target?.closest("label")) return;
      active.blur();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);
  return null;
}
