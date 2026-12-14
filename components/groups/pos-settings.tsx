"use client";

/** Order-screen settings for a modifier group: type tag (Modifier Library grouping), allowed prefixes and their prices. */
import { setGroupPosSettingsAction } from "@/app/stores/[storeId]/actions";
import { useChange } from "@/components/editor/use-change";
import { useMenuTemplates, useMenuTimeSlots } from "@/components/editor/menu-data";
import { ColorPicker } from "@/components/layout/color-picker";
import { SlotPicker } from "@/components/layout/time-slots";
import { Switch } from "@/components/ui/switch";
import { PosModifiers } from "./pos-modifiers";
import type { TemplateSummary } from "@/lib/menu/resolve";
import { changedRules, DEFAULT_PRICE_RULES, PREFIXES, PRICE_RULE_LABEL, PRICE_RULES, priceRules, type Prefix, type PriceRule } from "@/lib/order/prefixes";
import { cn } from "@/lib/utils";

export function PosSettings({ template }: { template: TemplateSummary }) {
  const { run } = useChange();
  const templates = useMenuTemplates();
  const slots = useMenuTimeSlots();
  const types = [...new Set(templates.map((t) => t.type).filter((t): t is string => !!t))].sort();
  const allowed = new Set(template.allowedPrefixes);
  const rules = priceRules(template.prefixPriceRules);
  const save = (patch: Record<string, unknown>) => run(() => setGroupPosSettingsAction({ groupId: template.id, patch }));

  const togglePrefix = (p: Prefix) => {
    const next = PREFIXES.filter((x) => (x === p ? !allowed.has(p) : allowed.has(x)));
    void save({ allowedPrefixes: next });
  };
  const setRule = (p: Prefix, r: PriceRule) => {
    const next = changedRules({ ...rules, [p]: r });
    void save({ prefixPriceRules: Object.keys(next).length ? next : null });
  };

  return (
    <section className="rounded-lg border bg-card">
      <div className="border-b px-3 py-2">
        <h3 className="font-semibold">Order screen</h3>
        <p className="text-xs text-muted-foreground">How this modifier group behaves on the order screen. Applies to every item.</p>
      </div>
      <div className="space-y-4 p-3">
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            <Switch checked={!template.posHidden} onCheckedChange={(v) => save({ posHidden: !v })} aria-label="Show in All Mods" /> Show in All Mods (Modifier Library)
          </label>
        </div>
        <div className="space-y-1">
          <span className="text-xs text-muted-foreground">Default button color for these modifiers</span>
          <ColorPicker value={template.posColor} onChange={(posColor) => save({ posColor })} defaultLabel="Theme default" />
        </div>
        <SlotPicker slots={slots} value={template.timeSlotIds} onChange={(timeSlotIds) => save({ timeSlotIds })} label="Available" />
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-28 text-muted-foreground">Type</span>
          <input
            key={template.type ?? ""}
            list={`types-${template.id}`}
            defaultValue={template.type ?? ""}
            placeholder="e.g. sandwich, pizza, salad"
            onBlur={(e) => e.target.value.trim().toLowerCase() !== (template.type ?? "") && save({ type: e.target.value.trim() || null })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="h-8 w-56 rounded-md border bg-background px-2"
          />
          <datalist id={`types-${template.id}`}>
            {types.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <span className="text-xs text-muted-foreground">Groups the Modifier Library (All Mods).</span>
        </label>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-28 text-muted-foreground">Prefixes</span>
            {PREFIXES.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => togglePrefix(p)}
                className={cn("h-8 rounded-md border px-3 text-sm font-semibold", allowed.has(p) ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                {p}
              </button>
            ))}
          </div>
          {allowed.size > 0 && (
            <div className="grid gap-1.5 pl-0 sm:pl-[7.5rem]">
              {PREFIXES.filter((p) => allowed.has(p)).map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm">
                  <span className="w-12 font-medium">{p}</span>
                  <select value={rules[p]} onChange={(e) => setRule(p, e.target.value as PriceRule)} className="h-8 rounded-md border bg-background px-2">
                    {PRICE_RULES.map((r) => (
                      <option key={r} value={r}>
                        {PRICE_RULE_LABEL[r]}
                        {r === DEFAULT_PRICE_RULES[p] ? " (default)" : ""}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-muted-foreground">e.g. “{p} {template.modifiers[0]?.name ?? "Bacon"}”</span>
                </label>
              ))}
            </div>
          )}
        </div>
        <PosModifiers template={template} />
      </div>
    </section>
  );
}
