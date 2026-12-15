"use client";

/**
 * Order-screen controls for one button. Used by POS Layout AND the menu editor's item panel, so an
 * item's order-screen settings look and behave the same wherever they are edited.
 */
import { updateItemAction } from "@/app/stores/[storeId]/actions";
import { useChange } from "@/components/editor/use-change";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ResolvedItem } from "@/lib/menu/resolve";
import type { PosData } from "@/lib/order/pos-data";
import { SlotPicker } from "./time-slots";

export const POPUP_RULES = [
  { value: "required", label: "Opens only if it has required choices" },
  { value: "always", label: "Always opens when added" },
  { value: "never", label: "Never opens (use the Mod Bar)" },
] as const;

/** Show · button name · times · modifier pop-up rule for an item. */
export function ItemPosControls({ item, slots }: { item: ResolvedItem; slots: PosData["timeSlots"] }) {
  const { run } = useChange();
  const save = (patch: Record<string, unknown>) => run(() => updateItemAction({ itemId: item.id, patch }));
  return (
    <div className="space-y-2">
      <ShowControls
        hidden={item.posHidden ?? false}
        onHidden={(v) => save({ posHidden: v })}
        name={item.posName}
        nameFallback={item.name}
        onName={(v) => save({ posName: v })}
        slots={slots}
        timeSlotIds={item.timeSlotIds ?? []}
        onSlots={(v) => save({ timeSlotIds: v })}
      />
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Modifier pop-up</span>
        <select value={item.posPopup ?? "required"} onChange={(e) => save({ posPopup: e.target.value as (typeof POPUP_RULES)[number]["value"] })} className="h-8 rounded-md border bg-background px-2">
          {POPUP_RULES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Show on order screen · button name · time slots. */
export function ShowControls({
  hidden,
  onHidden,
  name,
  nameFallback,
  onName,
  slots,
  timeSlotIds,
  onSlots,
}: {
  hidden: boolean;
  onHidden: (v: boolean) => void;
  name?: string | null;
  nameFallback?: string;
  onName?: (v: string | null) => void;
  slots: PosData["timeSlots"];
  timeSlotIds: string[];
  onSlots: (ids: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          <Switch checked={!hidden} onCheckedChange={(v) => onHidden(!v)} aria-label="Show on order screen" /> Show on order screen
        </label>
        {onName && (
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Button name</span>
            <Input
              key={name ?? ""}
              defaultValue={name ?? ""}
              placeholder={nameFallback}
              className="h-8 w-40"
              onBlur={(e) => (e.target.value.trim() || null) !== (name ?? null) && onName(e.target.value.trim() || null)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </label>
        )}
      </div>
      <SlotPicker slots={slots} value={timeSlotIds} onChange={onSlots} />
    </div>
  );
}
