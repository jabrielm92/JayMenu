"use client";

/** POS Settings: the order screen's look (background, default button colors, accent, text size) and sizes. */
import { setPosSettingsAction } from "@/app/stores/[storeId]/actions";
import { useChange } from "@/components/editor/use-change";
import { DEFAULT_POS_SETTINGS, TEXT_SIZE, type PosSettings, type TextSize } from "@/lib/order/settings";
import { cn } from "@/lib/utils";
import { ColorPicker } from "./color-picker";

const COLOR_FIELDS: { key: keyof PosSettings; label: string; hint: string }[] = [
  { key: "background", label: "Background", hint: "Screen background; panels and text adjust to it" },
  { key: "itemColor", label: "Item buttons", hint: "Default for items without their own color" },
  { key: "categoryColor", label: "Category buttons", hint: "Default for the category bar" },
  { key: "folderColor", label: "Folder buttons", hint: "Default for folders" },
  { key: "modifierColor", label: "Modifier buttons", hint: "Default in modifier pop-ups" },
  { key: "accentColor", label: "Accent", hint: "Save order, Done, All Mods" },
];

function NumberSelect({ value, min, max, onPick, label }: { value: number; min: number; max: number; onPick: (n: number) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="w-36 text-muted-foreground">{label}</span>
      <select value={value} onChange={(e) => onPick(Number(e.target.value))} className="h-8 rounded-md border bg-background px-2">
        {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );
}

export function PosSettingsPanel({ storeId, settings }: { storeId: string; settings: PosSettings }) {
  const { run } = useChange();
  const save = (patch: Partial<PosSettings>) => run(() => setPosSettingsAction({ storeId, patch }));

  return (
    <details className="group rounded-lg border" open>
      <summary className="cursor-pointer list-none px-4 py-3 font-semibold">
        POS Settings <span className="text-xs font-normal text-muted-foreground">— look of the order screen (change any time)</span>
      </summary>
      <div className="grid gap-5 border-t p-4 lg:grid-cols-2">
        <div className="space-y-4">
          {COLOR_FIELDS.map((f) => (
            <div key={f.key} className="space-y-1">
              <div className="text-sm">
                <span className="font-medium">{f.label}</span> <span className="text-xs text-muted-foreground">{f.hint}</span>
              </div>
              <ColorPicker
                value={settings[f.key] as string}
                defaultLabel="Reset"
                onChange={(v) => save({ [f.key]: v ?? (DEFAULT_POS_SETTINGS[f.key] as string) })}
              />
            </div>
          ))}
        </div>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-36 text-muted-foreground">Button text size</span>
            {(Object.keys(TEXT_SIZE) as TextSize[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => save({ textSize: t })}
                className={cn("h-8 rounded-md border px-3", settings.textSize === t ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                {TEXT_SIZE[t].label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-36 text-muted-foreground">Category bar position</span>
            {(
              [
                ["bottom", "Bottom (items on top)"],
                ["top", "Top (items below)"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => save({ barPosition: v })}
                className={cn("h-8 rounded-md border px-3", settings.barPosition === v ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
          <NumberSelect label="Category bar rows" value={settings.barRows} min={1} max={6} onPick={(n) => save({ barRows: n })} />
          <NumberSelect label="Category bar columns" value={settings.barCols} min={3} max={10} onPick={(n) => save({ barCols: n })} />
          <NumberSelect label="Item grid columns" value={settings.gridCols} min={3} max={10} onPick={(n) => save({ gridCols: n })} />
          <p className="text-xs text-muted-foreground">A category can set its own grid columns. Defaults: white background, green buttons.</p>
        </div>
      </div>
    </details>
  );
}
