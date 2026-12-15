"use client";

/** Online prices & choices for a menu (website / delivery apps). Saved as one undoable change. */
import { useState } from "react";
import { setOnlineSettingsAction } from "@/app/stores/[storeId]/actions";
import { useChange } from "@/components/editor/use-change";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatCents } from "@/lib/money";
import { onlinePrice, ROUNDING_LABEL, ROUNDINGS, type OnlineSettings, type Rounding } from "@/lib/order/online";

export function OnlineSettingsCard({ storeId, settings }: { storeId: string; settings: OnlineSettings }) {
  const [markup, setMarkup] = useState(String(settings.markupPct));
  const [rounding, setRounding] = useState<Rounding>(settings.rounding);
  const [choices, setChoices] = useState(settings.choices);
  const { run, pending } = useChange();
  const pct = Number(markup);
  const valid = markup.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;
  const draft: OnlineSettings = { markupPct: valid ? pct : settings.markupPct, rounding, choices };
  const dirty = draft.markupPct !== settings.markupPct || rounding !== settings.rounding || choices !== settings.choices;

  return (
    <div className="mb-6 grid gap-3 rounded-xl border bg-background p-4">
      <div>
        <h2 className="font-semibold">Online prices &amp; choices</h2>
        <p className="text-xs text-muted-foreground">For the website and delivery apps (sent through Foodhub). In-store prices on the register don&apos;t change.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <div className="grid gap-1">
          <Label htmlFor="markup">Markup %</Label>
          <Input id="markup" inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value)} aria-invalid={!valid} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="rounding">Round item prices</Label>
          <select id="rounding" value={rounding} onChange={(e) => setRounding(e.target.value as Rounding)} className="h-8 rounded-lg border bg-background px-2 text-sm">
            {ROUNDINGS.map((r) => (
              <option key={r} value={r}>
                {ROUNDING_LABEL[r]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <Switch checked={choices} onCheckedChange={setChoices} className="mt-0.5" />
        <span>
          Topping choices from the Mod Bar
          <span className="block text-xs text-muted-foreground">
            Groups that allow 1/2 get Whole / Left half / Right half on each topping; Lite / Extra / Side become Light / Regular / Extra / On the side. Prices use the same rules as the
            register.
          </span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={!dirty || !valid || pending} onClick={() => run(() => setOnlineSettingsAction({ storeId, patch: draft }))}>
          Save
        </Button>
        <span className="text-xs text-muted-foreground">
          Example: {formatCents(899)} in-store → {formatCents(onlinePrice(899, draft, "item"))} online · add-on {formatCents(150)} → {formatCents(onlinePrice(150, draft, "addon"))}
        </span>
      </div>
    </div>
  );
}
