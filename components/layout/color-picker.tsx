"use client";

import { POS_PALETTE, textOn } from "@/lib/menu/layout";
import { cn } from "@/lib/utils";

/** Palette swatches + custom color. `value` null = default color. */
export function ColorPicker({ value, onChange, defaultLabel = "Default" }: { value: string | null; onChange: (v: string | null) => void; defaultLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange(null)}
        className={cn("h-8 rounded-md border px-2 text-xs", value === null ? "border-primary ring-2 ring-primary/40" : "text-muted-foreground")}
      >
        {defaultLabel}
      </button>
      {POS_PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          onClick={() => onChange(c)}
          style={{ background: c, color: textOn(c) }}
          className={cn("size-8 rounded-md border text-[10px]", value?.toLowerCase() === c && "ring-2 ring-primary ring-offset-2")}
        >
          {value?.toLowerCase() === c ? "✓" : ""}
        </button>
      ))}
      <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs text-muted-foreground">
        Custom
        <input type="color" value={value ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} className="size-5 cursor-pointer border-0 bg-transparent p-0" />
      </label>
    </div>
  );
}
