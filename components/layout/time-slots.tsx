"use client";

/** Time slots: named windows (days + times) that control when things show on the order screen. */
import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { createTimeSlotAction, deleteTimeSlotAction, updateTimeSlotAction } from "@/app/stores/[storeId]/actions";
import { useConfirm } from "@/components/editor/confirm";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DAY_NAMES, describeSlot, type TimeSlot } from "@/lib/order/timeslots";
import { cn } from "@/lib/utils";

function DayToggles({ days, onChange }: { days: number[]; onChange: (d: number[]) => void }) {
  return (
    <div className="flex gap-1">
      {DAY_NAMES.map((n, d) => (
        <button
          key={n}
          type="button"
          aria-pressed={days.includes(d)}
          onClick={() => onChange(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}
          className={cn("h-7 w-9 rounded border text-xs", days.includes(d) ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

export function TimeSlotsManager({ storeId, slots }: { storeId: string; slots: TimeSlot[] }) {
  const { run } = useChange();
  const confirm = useConfirm();
  const [draft, setDraft] = useState({ name: "", days: [1, 2, 3, 4, 5], start: "06:00", end: "11:00" });

  return (
    <details className="rounded-lg border">
      <summary className="cursor-pointer list-none px-4 py-3 font-semibold">
        Time slots <span className="text-xs font-normal text-muted-foreground">— when categories, items, folders, Mod Bar pins and modifier groups show ({slots.length})</span>
      </summary>
      <div className="space-y-3 border-t p-4">
        {slots.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
            <Input
              key={s.name}
              defaultValue={s.name}
              aria-label="Time slot name"
              className="h-8 w-36"
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== s.name && run(() => updateTimeSlotAction({ slotId: s.id, patch: { name: e.target.value.trim() } }))}
            />
            <DayToggles days={s.days} onChange={(days) => days.length && run(() => updateTimeSlotAction({ slotId: s.id, patch: { days } }))} />
            <input type="time" defaultValue={s.start} key={`s${s.start}`} aria-label="Start" className="h-8 rounded-md border bg-background px-1" onBlur={(e) => e.target.value !== s.start && run(() => updateTimeSlotAction({ slotId: s.id, patch: { start: e.target.value } }))} />
            <span>–</span>
            <input type="time" defaultValue={s.end} key={`e${s.end}`} aria-label="End" className="h-8 rounded-md border bg-background px-1" onBlur={(e) => e.target.value !== s.end && run(() => updateTimeSlotAction({ slotId: s.id, patch: { end: e.target.value } }))} />
            <span className="text-xs text-muted-foreground">{describeSlot(s)}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto"
              aria-label={`Delete ${s.name}`}
              onClick={async () => {
                if (await confirm({ title: `Delete time slot "${s.name}"?`, description: "Anything using only this slot will show at all times. You can undo before publishing.", confirmLabel: "Delete", destructive: true }))
                  await run(() => deleteTimeSlotAction({ slotId: s.id }));
              }}
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <form
          className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (draft.name.trim() && (await run(() => createTimeSlotAction({ storeId, slot: draft })))) setDraft({ ...draft, name: "" });
          }}
        >
          <Input placeholder="New slot, e.g. Breakfast" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="h-8 w-44" />
          <DayToggles days={draft.days} onChange={(days) => setDraft({ ...draft, days })} />
          <input type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} aria-label="New slot start" className="h-8 rounded-md border bg-background px-1" />
          <span>–</span>
          <input type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} aria-label="New slot end" className="h-8 rounded-md border bg-background px-1" />
          <Button size="sm" type="submit" disabled={!draft.name.trim() || draft.days.length === 0}>
            Add time slot
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">An end time earlier than the start runs past midnight. Same start and end = all day.</p>
      </div>
    </details>
  );
}

/** Pick which time slots something follows. None selected = always shown. */
export function SlotPicker({ slots, value, onChange, label = "Shows" }: { slots: TimeSlot[]; value: string[]; onChange: (ids: string[]) => void; label?: string }) {
  if (!slots.length) return <p className="text-xs text-muted-foreground">{label}: always (add time slots above to limit it)</p>;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <button type="button" onClick={() => onChange([])} className={cn("h-7 rounded-full border px-2.5 text-xs", value.length === 0 ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}>
        Always
      </button>
      {slots.map((s) => {
        const on = value.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            title={describeSlot(s)}
            onClick={() => onChange(on ? value.filter((x) => x !== s.id) : [...value, s.id])}
            className={cn("h-7 rounded-full border px-2.5 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}
          >
            {s.name}
          </button>
        );
      })}
    </div>
  );
}
