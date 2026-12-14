"use client";

import { textOn } from "@/lib/menu/layout";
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
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{ background: color, color: textOn(color), ...style }}
      className={cn(
        "flex min-h-[52px] items-center justify-center rounded-md px-1.5 py-1 text-center text-[13px] leading-tight font-semibold break-words shadow-sm transition active:scale-[0.97] disabled:opacity-35",
        selected && "ring-4 ring-white ring-offset-2 ring-offset-[#0d0b10]",
        className,
      )}
    >
      {children}
    </button>
  );
}
