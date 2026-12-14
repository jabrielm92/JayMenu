"use client";

/** Order-screen settings for each modifier in a group: button name, color, show/hide, order. Shared on every item. */
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { moveModifierAction, setModifierPosAction } from "@/app/stores/[storeId]/actions";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { POS_PALETTE } from "@/lib/menu/layout";
import type { TemplateSummary } from "@/lib/menu/resolve";

export function PosModifiers({ template }: { template: TemplateSummary }) {
  const { run } = useChange();
  const mods = template.modifiers;
  if (!mods.length) return null;
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">Modifier buttons</div>
      <ol className="space-y-1">
        {mods.map((m, i) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1 text-sm">
            <span className={`w-32 truncate ${m.posHidden ? "text-muted-foreground line-through" : ""}`}>{m.name}</span>
            <Input
              key={m.posName ?? ""}
              defaultValue={m.posName ?? ""}
              placeholder="Button name"
              aria-label={`${m.name} button name`}
              className="h-7 w-32"
              onBlur={(e) => (e.target.value.trim() || null) !== (m.posName ?? null) && run(() => setModifierPosAction({ modifierId: m.id, patch: { posName: e.target.value.trim() || null } }))}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <select
              value={m.posColor ?? ""}
              aria-label={`${m.name} button color`}
              onChange={(e) => run(() => setModifierPosAction({ modifierId: m.id, patch: { posColor: e.target.value || null } }))}
              className="h-7 rounded-md border bg-background px-1 text-xs"
              style={m.posColor ? { background: m.posColor } : undefined}
            >
              <option value="">Default color</option>
              {POS_PALETTE.map((c) => (
                <option key={c} value={c} style={{ background: c }}>
                  {c}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              <Switch size="sm" checked={!m.posHidden} onCheckedChange={(v) => run(() => setModifierPosAction({ modifierId: m.id, patch: { posHidden: !v } }))} aria-label={`Show ${m.name} on order screen`} />
              Show
            </label>
            <div className="ml-auto flex">
              <Button variant="ghost" size="icon-xs" aria-label={`Move ${m.name} up`} disabled={i === 0} onClick={() => run(() => moveModifierAction({ modifierId: m.id, direction: "up" }))}>
                <ArrowUpIcon />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label={`Move ${m.name} down`} disabled={i === mods.length - 1} onClick={() => run(() => moveModifierAction({ modifierId: m.id, direction: "down" }))}>
                <ArrowDownIcon />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">Order also sets the order on the menu. A button name only changes the order screen.</p>
    </div>
  );
}
