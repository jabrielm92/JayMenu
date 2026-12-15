"use client";

/**
 * Order-screen settings for each modifier: button name, color, show on order screen.
 * Library (no `link`): shared values + order. Inside an item: that item's values (own = amber + reset),
 * changes go through the Scope Prompt; item-only modifiers save straight to that item.
 */
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { moveModifierAction, resetOverridesAction, updateExtraAction } from "@/app/stores/[storeId]/actions";
import { AMBER, ResetButton } from "@/components/menu/option-row";
import { useGroupEdits } from "@/components/menu/use-group-edits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { POS_PALETTE } from "@/lib/menu/layout";
import type { PosModifierField, TemplateSummary } from "@/lib/menu/resolve";
import { cn } from "@/lib/utils";
import type { PosLinkContext } from "./pos-settings";

type Row = {
  key: string;
  name: string;
  modifierId: string | null;
  extraId: string | null;
  posName: string | null;
  posColor: string | null;
  posHidden: boolean;
  own: PosModifierField[];
};

export function PosModifiers({ template, link }: { template: TemplateSummary; link?: PosLinkContext }) {
  const edits = useGroupEdits(template, link?.item.id);
  const { run } = edits;
  const rows: Row[] = link
    ? link.group.modifiers.map((m) => ({
        key: m.modifierId ?? m.extraId!,
        name: m.name,
        modifierId: m.modifierId ?? null,
        extraId: m.extraId ?? null,
        posName: m.posName,
        posColor: m.posColor,
        posHidden: m.posHidden,
        own: m.posOverridden,
      }))
    : template.modifiers.map((m) => ({
        key: m.id,
        name: m.name,
        modifierId: m.id,
        extraId: null,
        posName: m.posName ?? null,
        posColor: m.posColor ?? null,
        posHidden: m.posHidden ?? false,
        own: [],
      }));
  if (!rows.length) return null;

  const set = (r: Row, field: PosModifierField, value: string | boolean | null) =>
    r.extraId
      ? run(() => updateExtraAction({ extraId: r.extraId, patch: { [field]: value } }))
      : edits.setModifierPos(r.modifierId!, r.name, field, value);
  const reset = (r: Row, field: PosModifierField) =>
    run(() => resetOverridesAction({ linkId: link!.group.linkId, targets: [{ kind: "modifier", modifierId: r.modifierId!, field }] }));
  const resetIf = (r: Row, field: PosModifierField) => (r.own.includes(field) ? <ResetButton label="Reset to shared" onClick={() => reset(r, field)} /> : null);

  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">Modifier buttons</div>
      <ol className="space-y-1">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1 text-sm">
            <span className={cn("w-32 truncate", r.posHidden && "text-muted-foreground line-through")}>{r.name}</span>
            {r.extraId && <span className="rounded bg-amber-100 px-1.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">this item only</span>}
            <span className="flex items-center">
              <Input
                key={r.posName ?? ""}
                defaultValue={r.posName ?? ""}
                placeholder="Button name"
                aria-label={`${r.name} button name`}
                className={cn("h-7 w-32", r.own.includes("posName") && AMBER)}
                onBlur={(e) => (e.target.value.trim() || null) !== (r.posName ?? null) && set(r, "posName", e.target.value.trim() || null)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              {resetIf(r, "posName")}
            </span>
            <span className="flex items-center">
              <select
                value={r.posColor ?? ""}
                aria-label={`${r.name} button color`}
                onChange={(e) => set(r, "posColor", e.target.value || null)}
                className={cn("h-7 rounded-md border bg-background px-1 text-xs", r.own.includes("posColor") && AMBER)}
                style={r.posColor ? { background: r.posColor } : undefined}
              >
                <option value="">Default color</option>
                {POS_PALETTE.map((c) => (
                  <option key={c} value={c} style={{ background: c }}>
                    {c}
                  </option>
                ))}
              </select>
              {resetIf(r, "posColor")}
            </span>
            <label className={cn("flex items-center gap-1 text-xs text-muted-foreground", r.own.includes("posHidden") && AMBER)}>
              <Switch size="sm" checked={!r.posHidden} onCheckedChange={(v) => set(r, "posHidden", !v)} aria-label={`Show ${r.name} on order screen`} />
              On order screen
              {resetIf(r, "posHidden")}
            </label>
            {!link && (
              <div className="ml-auto flex">
                <Button variant="ghost" size="icon-xs" aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => run(() => moveModifierAction({ modifierId: r.modifierId!, direction: "up" }))}>
                  <ArrowUpIcon />
                </Button>
                <Button variant="ghost" size="icon-xs" aria-label={`Move ${r.name} down`} disabled={i === rows.length - 1} onClick={() => run(() => moveModifierAction({ modifierId: r.modifierId!, direction: "down" }))}>
                  <ArrowDownIcon />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">
        {link
          ? "“On order screen” only affects the register. To take a modifier off this item everywhere (menu too), use the eye icon in the list above."
          : "Order also sets the order on the menu. A button name only changes the order screen."}
      </p>
    </div>
  );
}
