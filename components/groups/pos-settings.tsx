"use client";

/**
 * Order-screen settings for a modifier group. One component, two places — like the name / price editing:
 *  - Modifier Groups library (no `link`): the shared values, used by every item.
 *  - Inside an item (`link` set): that item's values. Its own values show in amber with a reset; each change
 *    asks "This item only / All linked items" through the Scope Prompt.
 * Type, All Mods and time slots are always shared (they describe the group, not one item's pop-up).
 */
import { resetOverridesAction, setGroupPosSettingsAction, setLinkPosHiddenAction } from "@/app/stores/[storeId]/actions";
import { useMenuTemplates, useMenuTimeSlots } from "@/components/editor/menu-data";
import { ColorPicker } from "@/components/layout/color-picker";
import { SlotPicker } from "@/components/layout/time-slots";
import { AMBER, ResetButton } from "@/components/menu/option-row";
import { useGroupEdits } from "@/components/menu/use-group-edits";
import { Switch } from "@/components/ui/switch";
import type { ResolvedGroup, ResolvedItem, TemplateSummary } from "@/lib/menu/resolve";
import { changedRules, DEFAULT_PRICE_RULES, PREFIXES, PRICE_RULE_LABEL, PRICE_RULES, priceRules, type Prefix, type PriceRule } from "@/lib/order/prefixes";
import { cn } from "@/lib/utils";
import { PosModifiers } from "./pos-modifiers";
import { BetaBadge } from "@/components/store/nav-links";

export type PosLinkContext = { item: ResolvedItem; group: ResolvedGroup };

export function PosSettings({ template, link }: { template: TemplateSummary; link?: PosLinkContext }) {
  const edits = useGroupEdits(template, link?.item.id);
  const { run } = edits;
  const g = link?.group;
  const own = new Set(g?.posOverridden ?? []);
  const allowed = new Set(g ? g.allowedPrefixes : template.allowedPrefixes);
  const rules = priceRules(g ? g.prefixPriceRules : template.prefixPriceRules);
  const color = g ? g.posColor : template.posColor;
  const reset = (field: "prefixes" | "prefixRules" | "posColor") => run(() => resetOverridesAction({ linkId: g!.linkId, targets: [{ kind: "pos", field }] }));

  const togglePrefix = (p: Prefix) => {
    const next = PREFIXES.filter((x) => (x === p ? !allowed.has(p) : allowed.has(x)));
    void edits.setGroupPos("prefixes", next, next.join(", ") || "none");
  };
  const setRule = (p: Prefix, r: PriceRule) => {
    const next = changedRules({ ...rules, [p]: r });
    void edits.setGroupPos("prefixRules", g ? next : Object.keys(next).length ? next : null, `${p} ${PRICE_RULE_LABEL[r].toLowerCase()}`);
  };

  return (
    <section className={cn(!link && "rounded-lg border bg-card")}>
      {!link && (
        <div className="border-b px-3 py-2">
          <h3 className="flex items-center gap-2 font-semibold">Order screen <BetaBadge /></h3>
          <p className="text-xs text-muted-foreground">
            Shared by every item with this group. An item can have its own values (open the item → its modifier group → Order screen); those show in amber there.
          </p>
        </div>
      )}
      <div className={cn("space-y-4", link ? "pt-1" : "p-3")}>
        {link ? (
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={!link.group.posHidden}
              onCheckedChange={(v) => run(() => setLinkPosHiddenAction({ linkId: link.group.linkId, posHidden: !v }))}
              aria-label={`Show ${link.group.name} in ${link.item.name}'s pop-up`}
            />
            Show in {link.item.name}&apos;s order-screen pop-up
          </label>
        ) : (
          <SharedOnly template={template} />
        )}

        <div className="space-y-1">
          <span className={cn("flex items-center text-xs text-muted-foreground", own.has("posColor") && AMBER)}>
            Default button color for these modifiers
            {own.has("posColor") && <ResetButton label="Reset color to shared" onClick={() => reset("posColor")} />}
          </span>
          <ColorPicker value={color} onChange={(c) => edits.setGroupPos("posColor", c, c ?? "theme default")} defaultLabel="Theme default" />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={cn("flex w-28 items-center text-muted-foreground", own.has("prefixes") && AMBER)}>
              Prefixes
              {own.has("prefixes") && <ResetButton label="Reset prefixes to shared" onClick={() => reset("prefixes")} />}
            </span>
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
              {own.has("prefixRules") && (
                <span className={cn("flex items-center text-xs", AMBER)}>
                  This item has its own prefix prices <ResetButton label="Reset prefix prices to shared" onClick={() => reset("prefixRules")} />
                </span>
              )}
              {PREFIXES.filter((p) => allowed.has(p)).map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm">
                  <span className="w-12 font-medium">{p}</span>
                  <select value={rules[p]} onChange={(e) => setRule(p, e.target.value as PriceRule)} className={cn("h-8 rounded-md border bg-background px-2", own.has("prefixRules") && AMBER)}>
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
        <PosModifiers template={template} link={link} />
        {link && <p className="text-xs text-muted-foreground">Type, All Mods and order-screen times are shared by every item — edit them in Modifier Groups.</p>}
      </div>
    </section>
  );
}

/** Settings that describe the group itself, so they are always shared. */
function SharedOnly({ template }: { template: TemplateSummary }) {
  const { run } = useGroupEdits(template);
  const templates = useMenuTemplates();
  const slots = useMenuTimeSlots();
  const types = [...new Set(templates.map((t) => t.type).filter((t): t is string => !!t))].sort();
  const save = (patch: Record<string, unknown>) => run(() => setGroupPosSettingsAction({ groupId: template.id, patch }));
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={!template.posHidden} onCheckedChange={(v) => save({ posHidden: !v })} aria-label="Show in All Mods" /> Show in All Mods (Modifier Library)
      </label>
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
    </>
  );
}
