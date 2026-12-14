"use client";

import { textOn } from "@/lib/menu/layout";
import { TEXT_SIZE } from "@/lib/order/settings";
import { usePosTheme } from "./theme";
import { cn } from "@/lib/utils";

/** Square-ish color button used for categories, items, folders and modifiers. */
export function PosButton({
  color,
  children,
  onClick,
  selected,
  disabled,
  className,
  style,
  title,
}: {
  color: string;
  children: React.ReactNode;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}) {
  const size = TEXT_SIZE[usePosTheme().textSize];
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{ background: color, color: textOn(color), minHeight: size.minH, ...style }}
      className={cn(
        "flex items-center justify-center rounded-md px-1.5 py-1 text-center leading-tight font-semibold break-words shadow-sm transition active:scale-[0.97] disabled:opacity-35",
        size.text,
        selected && "ring-4 ring-[var(--pos-text)] ring-offset-2 ring-offset-[var(--pos-bg)]",
        className,
      )}
    >
      {children}
    </button>
  );
}
