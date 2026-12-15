"use client";

/**
 * The online menu (website + delivery apps) as a customer sees it. Toppings that the register handles
 * with the Mod Bar (1/2, Lite, Extra, Side) get their choices right on the topping: Where (whole /
 * left half / right half) and How much. The order summary shows how the kitchen ticket will read.
 */
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatAddOn, formatCents } from "@/lib/money";
import { choicePrice, ticketWording, type Amount, type OnlineGroup, type OnlineItem, type OnlineMenu, type Placement } from "@/lib/order/online";
import { priceRules } from "@/lib/order/prefixes";
import { cn } from "@/lib/utils";

type Pick = { placement: Placement; amount: Amount };
type Picks = Record<string, Record<string, Pick>>; // groupId → optionId → choice

function rule(g: OnlineGroup) {
  const { minSelect: min, maxSelect: max } = g;
  if (min === 0 && max === null) return "Optional";
  if (min === 0) return `Optional · up to ${max}`;
  if (max === min) return `Required · choose ${min}`;
  if (max === null) return `Required · choose at least ${min}`;
  return `Required · choose ${min}–${max}`;
}

const priceOf = (g: OnlineGroup, base: number, p: Pick) => choicePrice(base, priceRules(g.rules), p.placement, p.amount);

function Chips<K extends string>({ label, value, choices, onPick }: { label: string; value: K; choices: { key: K; label: string; priceCents: number }[]; onPick: (k: K) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-20 text-xs text-muted-foreground">{label}</span>
      {choices.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onPick(c.key)}
          className={cn("rounded-full border px-2.5 py-1 text-xs", value === c.key ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
        >
          {c.key === "left" ? "◐ " : c.key === "right" ? "◑ " : c.key === "whole" ? "● " : ""}
          {c.label}
        </button>
      ))}
    </div>
  );
}

function ItemDialog({ item, onClose }: { item: OnlineItem; onClose: () => void }) {
  const [picks, setPicks] = useState<Picks>({});
  const toggle = (g: OnlineGroup, optId: string) =>
    setPicks((p) => {
      const cur = { ...(p[g.id] ?? {}) };
      if (cur[optId]) delete cur[optId];
      else {
        if (g.maxSelect === 1) for (const k of Object.keys(cur)) delete cur[k];
        else if (g.maxSelect !== null && Object.keys(cur).length >= g.maxSelect) return p;
        cur[optId] = { placement: "whole", amount: "regular" };
      }
      return { ...p, [g.id]: cur };
    });
  const set = (g: OnlineGroup, optId: string, patch: Partial<Pick>) => setPicks((p) => ({ ...p, [g.id]: { ...p[g.id], [optId]: { ...p[g.id][optId], ...patch } } }));

  const lines = item.modifierGroups.flatMap((g) =>
    g.options
      .filter((o) => picks[g.id]?.[o.id])
      .map((o) => {
        const p = picks[g.id][o.id];
        return { group: g.name, text: ticketWording({ name: o.name, placement: p.placement, amount: p.amount }), cents: priceOf(g, o.priceCents, p) };
      }),
  );
  const total = item.priceCents + lines.reduce((s, l) => s + l.cents, 0);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription>{item.description ?? formatCents(item.priceCents)}</DialogDescription>
        </DialogHeader>
        {item.modifierGroups.length === 0 && <p className="text-sm text-muted-foreground">No choices for this item.</p>}
        {item.modifierGroups.map((g) => (
          <fieldset key={g.id} className="space-y-1">
            <legend className="mb-1 flex w-full items-baseline justify-between">
              <span className="font-medium">{g.name}</span>
              <span className="text-xs text-muted-foreground">{rule(g)}</span>
            </legend>
            {g.options.map((o) => {
              const p = picks[g.id]?.[o.id];
              return (
                <div key={o.id} className={cn("rounded-md border text-sm", p && "border-primary")}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                    <input type={g.maxSelect === 1 ? "radio" : "checkbox"} name={g.id} checked={!!p} onChange={() => toggle(g, o.id)} className="accent-primary" />
                    <span className="flex-1">{o.name}</span>
                    <span className="text-muted-foreground">{formatAddOn(p ? priceOf(g, o.priceCents, p) : o.priceCents)}</span>
                  </label>
                  {p && (o.placement || o.amount) && (
                    <div className="grid gap-1.5 border-t px-3 py-2">
                      {o.placement && <Chips label="Where" value={p.placement} choices={o.placement} onPick={(k) => set(g, o.id, { placement: k })} />}
                      {o.amount && <Chips label="How much" value={p.amount} choices={o.amount} onPick={(k) => set(g, o.id, { amount: k })} />}
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>
        ))}
        {lines.length > 0 && (
          <div className="rounded-md bg-muted p-3 font-mono text-xs">
            <p className="mb-1 font-sans text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Kitchen ticket reads</p>
            <p className="font-bold">{item.name}</p>
            {lines.map((l, i) => (
              <p key={i} className="flex justify-between pl-3">
                <span>{l.text}</span>
                <span>{l.cents ? formatCents(l.cents) : ""}</span>
              </p>
            ))}
          </div>
        )}
        <div className="flex justify-between border-t pt-3 font-medium">
          <span>Total (online)</span>
          <span>{formatCents(total)}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function OnlineMenuView({ menu }: { menu: OnlineMenu }) {
  const [open, setOpen] = useState<OnlineItem | null>(null);
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{menu.storeName}</h1>
      <div className="space-y-8">
        {menu.categories.map((c) => (
          <section key={c.id}>
            <h2 className="mb-3 text-lg font-semibold">{c.name}</h2>
            {c.items.length === 0 && <p className="text-sm text-muted-foreground">No items available.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {c.items.map((i) => (
                <button key={i.id} type="button" onClick={() => setOpen(i)} className="rounded-lg border bg-background p-4 text-left shadow-sm transition-shadow hover:shadow-md">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{i.name}</span>
                    <span className="text-right tabular-nums">
                      {formatCents(i.priceCents)}
                      {i.priceCents !== i.inStorePriceCents && <span className="block text-[11px] text-muted-foreground">in-store {formatCents(i.inStorePriceCents)}</span>}
                    </span>
                  </div>
                  {i.description && <p className="mt-1 text-sm text-muted-foreground">{i.description}</p>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {open && <ItemDialog key={open.id} item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
